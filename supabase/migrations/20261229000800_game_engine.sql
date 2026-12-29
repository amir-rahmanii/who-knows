-- GAME-002/003/005/007/008: frozen match start, due-phase advance, immutable answers, scoring, settlement,
-- and a snapshot that exposes the prompt only while live and the key only after settlement.
-- Expected failures return {ok:false,code} so clients can recover. Real faults raise.

-- Scoring policy mvp-v1 (PROD-002). Integer milliseconds. Boundaries: <6s 800, <10s 600, <=15s 400.
create or replace function private.score_award(p_correct boolean, p_elapsed_ms integer)
returns integer language sql immutable set search_path = '' as $$
  select case
    when not coalesce(p_correct, false) or p_elapsed_ms is null or p_elapsed_ms < 0 or p_elapsed_ms > 15000 then 0
    when p_elapsed_ms < 6000 then 800
    when p_elapsed_ms < 10000 then 600
    else 400
  end;
$$;

create or replace function private.reject_answer_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception using errcode = '55000', message = 'Answers are immutable';
end $$;
create trigger answers_immutable before update on private.answers
  for each row execute function private.reject_answer_change();

create or replace function private.start_match(p_request_id uuid, p_room_id uuid, p_expected_revision bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
  v_hash text := md5(p_room_id::text || ':' || coalesce(p_expected_revision::text, ''));
  v_room public.rooms%rowtype;
  v_match private.matches%rowtype;
  v_prev record;
  v_now timestamptz;
  v_active integer; v_ready integer; v_disc integer; v_stale integer;
  v_pool uuid[]; v_match_id uuid; v_response jsonb;
begin
  if v_user is null then raise exception using errcode = '42501', message = 'Authentication required'; end if;
  if p_request_id is null then raise exception using errcode = '22023', message = 'Request ID is required'; end if;

  select response, payload_hash into v_prev from private.request_receipts
    where actor_id = v_user and request_id = p_request_id and operation = 'start_match';
  if found then
    if v_prev.payload_hash <> v_hash then raise exception using errcode = '22023', message = 'Request ID reused with a different payload'; end if;
    return v_prev.response;
  end if;

  select * into v_room from public.rooms where id = p_room_id for update;
  if v_room.id is null or v_room.status = 'expired' then return jsonb_build_object('ok', false, 'code', 'unavailable'); end if;
  if not private.is_room_host(p_room_id) then return jsonb_build_object('ok', false, 'code', 'not_host'); end if;

  -- Second concurrent start waits on the room lock, then lands here and gets the same match.
  if v_room.status in ('playing', 'finished') then
    select * into v_match from private.matches where room_id = p_room_id;
    return jsonb_build_object('ok', true, 'matchId', v_match.id, 'alreadyStarted', true);
  end if;

  perform private.reap_room(p_room_id);
  select * into v_room from public.rooms where id = p_room_id;
  if v_room.status <> 'lobby' then return jsonb_build_object('ok', false, 'code', 'unavailable'); end if;
  if v_room.revision <> p_expected_revision then return jsonb_build_object('ok', false, 'code', 'stale_revision'); end if;

  v_now := clock_timestamp();
  select count(*) filter (where status = 'active'),
         count(*) filter (where status = 'active' and ready),
         count(*) filter (where status = 'disconnected'),
         count(*) filter (where status = 'active' and last_seen_at < v_now - interval '20 seconds')
    into v_active, v_ready, v_disc, v_stale
    from public.room_seats where room_id = p_room_id;
  if v_active < 2 then return jsonb_build_object('ok', false, 'code', 'too_few'); end if;
  if v_active > 8 then return jsonb_build_object('ok', false, 'code', 'unavailable'); end if;
  if v_disc > 0 or v_stale > 0 then return jsonb_build_object('ok', false, 'code', 'stale_leases'); end if;
  if v_ready <> v_active then return jsonb_build_object('ok', false, 'code', 'not_ready'); end if;

  -- Sample without replacement from published, rights-valid, well-formed questions.
  select array_agg(id) into v_pool from (
    select qv.id from private.question_versions qv
    join private.rights_ledger l on l.id = qv.rights_id and l.withdrawn_at is null and l.review_expires_at >= current_date
    where qv.status = 'published' and qv.question_type = 'multiple-choice-trivia'
      and (select count(*) from private.question_options o where o.question_version_id = qv.id) = 4
      and (select count(*) from private.question_options o where o.question_version_id = qv.id and o.is_correct) = 1
    order by random() limit 10
  ) s;
  if coalesce(cardinality(v_pool), 0) < 10 then
    return jsonb_build_object('ok', false, 'code', 'pool_short', 'retryable', true);
  end if;

  insert into private.matches(room_id, phase, current_round, revision, phase_started_at, phase_deadline_at)
  values (p_room_id, 'countdown', 1, 0, v_now, v_now + interval '3 seconds') returning id into v_match_id;
  insert into private.match_players(match_id, seat_id, nickname)
    select v_match_id, id, nickname from public.room_seats where room_id = p_room_id and status = 'active';
  -- Timings are placeholders until each round opens.
  insert into private.match_rounds(match_id, ordinal, question_version_id, phase_started_at, answer_deadline_at, reveal_deadline_at)
    select v_match_id, o::smallint, v_pool[o], v_now + interval '3 seconds', v_now + interval '3 seconds', v_now + interval '3 seconds'
    from generate_series(1, 10) o;
  update public.rooms set status = 'playing', revision = revision + 1, last_activity_at = now(), expires_at = now() + interval '30 minutes'
    where id = p_room_id;

  v_response := jsonb_build_object('ok', true, 'matchId', v_match_id, 'revision', 0);
  insert into private.request_receipts(actor_id, request_id, operation, payload_hash, response)
  values (v_user, p_request_id, 'start_match', v_hash, v_response);
  return v_response;
end $$;

-- Moves one phase per call, only when due by database time and revision matches. Any member may call.
create or replace function private.advance_match(p_room_id uuid, p_expected_revision bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
  v_room public.rooms%rowtype; v_m private.matches%rowtype; v_r private.match_rounds%rowtype;
  v_now timestamptz; v_phase public.match_phase; v_rev bigint;
begin
  if v_user is null then raise exception using errcode = '42501', message = 'Authentication required'; end if;
  if not private.is_room_member(p_room_id) then raise exception using errcode = '42501', message = 'Room membership required'; end if;

  -- Lock order: room, then match, then round rows.
  select * into v_room from public.rooms where id = p_room_id for update;
  select * into v_m from private.matches where room_id = p_room_id for update;
  if v_m.id is null then return jsonb_build_object('ok', true, 'advanced', false, 'reason', 'no_match'); end if;
  v_now := clock_timestamp();

  select * into v_r from private.match_rounds where match_id = v_m.id and ordinal = v_m.current_round for update;

  if v_m.phase in ('finished', 'void') then
    if v_m.phase = 'void' then
      -- A void round pays everyone zero.
      insert into private.awards(round_id, match_id, seat_id, points, correct)
        select v_r.id, v_m.id, mp.seat_id, 0, false from private.match_players mp where mp.match_id = v_m.id
        on conflict do nothing;
      update private.match_rounds set settled_at = coalesce(settled_at, v_now) where id = v_r.id;
      if v_room.status = 'playing' then
        update public.rooms set status = 'finished', revision = revision + 1 where id = p_room_id;
      end if;
    end if;
    return jsonb_build_object('ok', true, 'advanced', false, 'reason', 'terminal', 'phase', v_m.phase);
  end if;

  if v_m.revision <> p_expected_revision then
    return jsonb_build_object('ok', true, 'advanced', false, 'reason', 'stale', 'revision', v_m.revision);
  end if;
  if v_now < v_m.phase_deadline_at then
    return jsonb_build_object('ok', true, 'advanced', false, 'reason', 'early', 'revision', v_m.revision);
  end if;

  if v_m.phase = 'countdown' then
    update private.match_rounds set phase_started_at = v_now,
      answer_deadline_at = v_now + interval '15 seconds', reveal_deadline_at = v_now + interval '20 seconds'
      where id = v_r.id;
    v_phase := 'answering';
    update private.matches set phase = v_phase, phase_started_at = v_now, phase_deadline_at = v_now + interval '15 seconds', revision = revision + 1
      where id = v_m.id returning revision into v_rev;

  elsif v_m.phase = 'answering' then
    -- Settle exactly once: one ledger row per seat, missing answers included.
    insert into private.awards(round_id, match_id, seat_id, points, correct)
      select v_r.id, v_m.id, mp.seat_id,
             private.score_award(coalesce(o.is_correct, false), a.elapsed_ms), coalesce(o.is_correct, false)
      from private.match_players mp
      left join private.answers a on a.round_id = v_r.id and a.seat_id = mp.seat_id
      left join private.question_options o on o.id = a.option_id
      where mp.match_id = v_m.id
      on conflict do nothing;
    update private.match_players mp set final_score =
      (select coalesce(sum(aw.points), 0) from private.awards aw where aw.match_id = mp.match_id and aw.seat_id = mp.seat_id)
      where mp.match_id = v_m.id;
    update private.match_rounds set settled_at = v_now, reveal_deadline_at = v_now + interval '5 seconds' where id = v_r.id;
    v_phase := 'reveal';
    update private.matches set phase = v_phase, phase_started_at = v_now, phase_deadline_at = v_now + interval '5 seconds', revision = revision + 1
      where id = v_m.id returning revision into v_rev;

  elsif v_m.current_round >= 10 then
    v_phase := 'finished';
    update private.matches set phase = v_phase, phase_started_at = v_now, phase_deadline_at = v_now, revision = revision + 1
      where id = v_m.id returning revision into v_rev;
    update public.rooms set status = 'finished' where id = p_room_id;

  else
    v_phase := 'countdown';
    update private.matches set phase = v_phase, current_round = current_round + 1,
      phase_started_at = v_now, phase_deadline_at = v_now + interval '3 seconds', revision = revision + 1
      where id = v_m.id returning revision into v_rev;
  end if;

  update public.rooms set revision = revision + 1, last_activity_at = now() where id = p_room_id;
  return jsonb_build_object('ok', true, 'advanced', true, 'phase', v_phase, 'revision', v_rev);
end $$;

-- First accepted selection per seat and round. Receipt never carries correctness.
create or replace function private.submit_answer(p_request_id uuid, p_room_id uuid, p_round smallint, p_option_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
  v_hash text := md5(p_room_id::text || ':' || coalesce(p_round::text, '') || ':' || coalesce(p_option_id::text, ''));
  v_prev record; v_room public.rooms%rowtype; v_m private.matches%rowtype; v_r private.match_rounds%rowtype;
  v_seat uuid; v_now timestamptz; v_response jsonb;
begin
  if v_user is null then raise exception using errcode = '42501', message = 'Authentication required'; end if;
  if p_request_id is null or p_option_id is null or p_round is null then raise exception using errcode = '22023', message = 'Request ID, round and option are required'; end if;

  select response, payload_hash into v_prev from private.request_receipts
    where actor_id = v_user and request_id = p_request_id and operation = 'submit_answer';
  if found then
    if v_prev.payload_hash <> v_hash then raise exception using errcode = '22023', message = 'Request ID reused with a different payload'; end if;
    return v_prev.response;
  end if;

  select * into v_room from public.rooms where id = p_room_id for update;
  if v_room.id is null then return jsonb_build_object('ok', false, 'code', 'unavailable'); end if;
  select * into v_m from private.matches where room_id = p_room_id;
  if v_m.id is null then return jsonb_build_object('ok', false, 'code', 'no_match'); end if;
  select mp.seat_id into v_seat from private.match_players mp
    join public.room_seats s on s.id = mp.seat_id where mp.match_id = v_m.id and s.user_id = v_user;
  if v_seat is null then return jsonb_build_object('ok', false, 'code', 'not_player'); end if;

  select * into v_r from private.match_rounds where match_id = v_m.id and ordinal = v_m.current_round for update;
  v_now := clock_timestamp(); -- sampled after the locks

  if v_m.phase <> 'answering' then return jsonb_build_object('ok', false, 'code', 'not_open'); end if;
  if p_round <> v_m.current_round then return jsonb_build_object('ok', false, 'code', 'wrong_round'); end if;
  if v_now > v_r.answer_deadline_at then return jsonb_build_object('ok', false, 'code', 'late'); end if;
  if not exists (select 1 from private.question_options o where o.id = p_option_id and o.question_version_id = v_r.question_version_id) then
    return jsonb_build_object('ok', false, 'code', 'bad_option');
  end if;
  if exists (select 1 from private.answers a where a.round_id = v_r.id and a.seat_id = v_seat) then
    return jsonb_build_object('ok', false, 'code', 'already_answered');
  end if;

  insert into private.answers(round_id, match_id, seat_id, option_id, request_id, elapsed_ms)
  values (v_r.id, v_m.id, v_seat, p_option_id, p_request_id,
          least(15000, floor(extract(epoch from (v_now - v_r.phase_started_at)) * 1000)::integer));

  v_response := jsonb_build_object('ok', true, 'round', p_round, 'optionId', p_option_id);
  insert into private.request_receipts(actor_id, request_id, operation, payload_hash, response)
  values (v_user, p_request_id, 'submit_answer', v_hash, v_response);
  return v_response;
end $$;

create or replace function private.room_snapshot(p_room_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
  v_room public.rooms%rowtype; v_players jsonb;
  v_m private.matches%rowtype; v_r private.match_rounds%rowtype;
  v_match jsonb := null; v_standings jsonb; v_prompt jsonb := null; v_options jsonb := null;
  v_key uuid := null; v_mine jsonb := null; v_award jsonb := null; v_suspended boolean;
begin
  if not private.is_room_member(p_room_id) then raise exception using errcode = '42501', message = 'Room membership required'; end if;
  perform private.reap_room(p_room_id);
  select * into v_room from public.rooms where id = p_room_id and status <> 'expired';
  if v_room.id is null then raise exception using errcode = 'P0002', message = 'Room unavailable'; end if;

  select * into v_m from private.matches where room_id = p_room_id;
  if v_m.phase = 'void' and v_room.status = 'playing' then
    update public.rooms set status = 'finished', revision = revision + 1 where id = p_room_id returning * into v_room;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('seatId', id, 'nickname', nickname, 'role', role, 'ready', ready,
      'connected', status = 'active', 'isSelf', user_id = v_user) order by joined_at, id), '[]'::jsonb)
    into v_players from public.room_seats where room_id = p_room_id and status in ('active', 'disconnected');

  if v_m.id is not null then
    -- Totals only change at settlement, so showing them is safe in every phase.
    select coalesce(jsonb_agg(jsonb_build_object('seatId', s.seat_id, 'nickname', s.nickname, 'score', s.final_score, 'rank', s.rank)
        order by s.rank, s.nickname), '[]'::jsonb)
      into v_standings from (
        select mp.seat_id, mp.nickname, mp.final_score,
               1 + (select count(*) from private.match_players x where x.match_id = mp.match_id and x.final_score > mp.final_score) as rank
        from private.match_players mp where mp.match_id = v_m.id) s;

    select * into v_r from private.match_rounds where match_id = v_m.id and ordinal = v_m.current_round;
    select exists (select 1 from private.question_versions where id = v_r.question_version_id and status = 'suspended') into v_suspended;

    if not v_suspended and v_m.phase in ('answering', 'reveal') then
      select jsonb_build_object('text', qv.prompt->>'text') into v_prompt from private.question_versions qv where qv.id = v_r.question_version_id;
      select jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label) order by o.position) into v_options
        from private.question_options o where o.question_version_id = v_r.question_version_id;
      if v_m.phase = 'reveal' then
        select o.id into v_key from private.question_options o where o.question_version_id = v_r.question_version_id and o.is_correct;
      end if;
    end if;

    select jsonb_build_object('optionId', a.option_id) into v_mine
      from private.answers a join public.room_seats s on s.id = a.seat_id where a.round_id = v_r.id and s.user_id = v_user;
    if v_m.phase = 'reveal' then
      select jsonb_build_object('points', aw.points, 'correct', aw.correct) into v_award
        from private.awards aw join public.room_seats s on s.id = aw.seat_id where aw.round_id = v_r.id and s.user_id = v_user;
    end if;

    v_match := jsonb_build_object('id', v_m.id, 'phase', v_m.phase, 'revision', v_m.revision, 'round', v_m.current_round,
      'totalRounds', 10, 'phaseStartedAt', v_m.phase_started_at, 'phaseDeadlineAt', v_m.phase_deadline_at,
      'prompt', v_prompt, 'options', v_options, 'correctOptionId', v_key, 'mine', v_mine, 'award', v_award, 'standings', v_standings);
  end if;

  return jsonb_build_object('protocolVersion', 'v1', 'roomId', v_room.id, 'code', v_room.code, 'phase', v_room.status,
    'revision', v_room.revision, 'serverTime', clock_timestamp(), 'hostSeatId', v_room.host_seat_id,
    'players', v_players, 'settings', v_room.settings, 'match', v_match);
end $$;

-- Janitor also voids matches nobody advanced for ten minutes, so abandoned rooms free their codes.
create or replace function private.cleanup_expired()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_rooms integer; v_receipts integer; v_quota integer; v_guests integer; v_void integer;
begin
  update private.matches set phase = 'void', revision = revision + 1
    where phase in ('countdown', 'answering', 'reveal') and phase_deadline_at < now() - interval '10 minutes';
  get diagnostics v_void = row_count;
  update public.rooms set status = 'expired', revision = revision + 1
    where status in ('lobby', 'playing') and expires_at < now()
      and not exists (select 1 from private.matches m where m.room_id = rooms.id and m.phase in ('countdown', 'answering', 'reveal'));
  get diagnostics v_rooms = row_count;
  delete from private.request_receipts where created_at < now() - interval '7 days';
  get diagnostics v_receipts = row_count;
  delete from private.quota_hits where window_start < now() - interval '1 day';
  get diagnostics v_quota = row_count;
  delete from auth.users u
    where u.is_anonymous and u.created_at < now() - interval '1 day'
      and not exists (select 1 from public.room_seats s where s.user_id = u.id)
      and not exists (select 1 from public.rooms r where r.owner_user_id = u.id);
  get diagnostics v_guests = row_count;
  return jsonb_build_object('rooms', v_rooms, 'receipts', v_receipts, 'quota', v_quota, 'guests', v_guests, 'voided', v_void);
end $$;

create or replace function public.start_match(p_request_id uuid, p_room_id uuid, p_expected_revision bigint)
returns jsonb language sql security invoker set search_path = public, private as $$ select private.start_match($1, $2, $3); $$;
create or replace function public.advance_match(p_room_id uuid, p_expected_revision bigint)
returns jsonb language sql security invoker set search_path = public, private as $$ select private.advance_match($1, $2); $$;
create or replace function public.submit_answer(p_request_id uuid, p_room_id uuid, p_round smallint, p_option_id uuid)
returns jsonb language sql security invoker set search_path = public, private as $$ select private.submit_answer($1, $2, $3, $4); $$;

revoke all on function private.score_award(boolean, integer), private.reject_answer_change(),
  private.start_match(uuid, uuid, bigint), private.advance_match(uuid, bigint), private.submit_answer(uuid, uuid, smallint, uuid),
  public.start_match(uuid, uuid, bigint), public.advance_match(uuid, bigint), public.submit_answer(uuid, uuid, smallint, uuid)
  from public, anon, authenticated;
grant execute on function private.start_match(uuid, uuid, bigint), private.advance_match(uuid, bigint), private.submit_answer(uuid, uuid, smallint, uuid),
  public.start_match(uuid, uuid, bigint), public.advance_match(uuid, bigint), public.submit_answer(uuid, uuid, smallint, uuid) to authenticated;

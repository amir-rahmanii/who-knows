-- Persist the real per-player preparation state for the synchronized UI.
alter table private.match_players add column audio_state text check (audio_state in ('downloading', 'ready', 'failed'));
alter table private.match_players add column audio_state_round smallint;
alter table private.matches add column audio_ready_at timestamptz;

create or replace function public.update_audio_state(p_room_id uuid, p_round smallint, p_state text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
  v_match private.matches%rowtype;
  v_seat uuid;
  v_ready integer;
  v_players integer;
begin
  if v_user is null or not private.is_room_member(p_room_id) then
    raise exception using errcode = '42501', message = 'Room membership required';
  end if;
  if p_state not in ('downloading', 'ready', 'failed') then
    raise exception using errcode = '22023', message = 'Invalid audio state';
  end if;
  select * into v_match from private.matches where room_id = p_room_id;
  if v_match.id is null or v_match.phase <> 'countdown' or p_round <> v_match.current_round then
    return jsonb_build_object('ok', false, 'code', 'not_preparing');
  end if;
  select id into v_seat from public.room_seats where room_id = p_room_id and user_id = v_user and status = 'active';
  if v_seat is null then raise exception using errcode = '42501', message = 'Active room seat required'; end if;

  update private.match_players
    set audio_state = p_state, audio_state_round = p_round,
        audio_ready_round = case when p_state = 'ready' then p_round else null end
    where match_id = v_match.id and seat_id = v_seat;

  if p_state = 'ready' then
    select count(*) into v_players from private.match_players where match_id = v_match.id;
    select count(*) filter (where audio_state = 'ready' and audio_state_round = p_round)
      into v_ready from private.match_players where match_id = v_match.id;
    if v_ready = v_players then
      update private.matches
        set audio_ready_at = coalesce(audio_ready_at, clock_timestamp()),
            phase_deadline_at = greatest(phase_deadline_at, clock_timestamp() + interval '3 seconds')
        where id = v_match.id;
    end if;
  end if;
  update public.rooms set revision = revision + 1, last_activity_at = now() where id = p_room_id;
  return jsonb_build_object('ok', true, 'round', p_round, 'state', p_state);
end $$;

revoke all on function public.update_audio_state(uuid, smallint, text) from public, anon, authenticated;
grant execute on function public.update_audio_state(uuid, smallint, text) to authenticated;

-- Keep the existing readiness RPC as a compatibility wrapper for callers already deployed.
create or replace function public.mark_audio_ready(p_room_id uuid, p_round smallint)
returns jsonb language sql security definer set search_path = public, private as $$
  select public.update_audio_state($1, $2, 'ready');
$$;
revoke all on function public.mark_audio_ready(uuid, smallint) from public, anon, authenticated;
grant execute on function public.mark_audio_ready(uuid, smallint) to authenticated;

-- Expose only preparation state and whether the hidden round is audio. Prompt text and answers remain hidden.
do $$
declare
  v_definition text := pg_get_functiondef('private.room_snapshot_base(uuid)'::regprocedure);
  v_target text;
begin
  v_target := '''connected'', status = ''active'', ''isSelf'', user_id = v_user';
  if position(v_target in v_definition) = 0 then raise exception 'Missing player snapshot target'; end if;
  v_definition := replace(v_definition, v_target,
    '''connected'', status = ''active'', ''isSelf'', user_id = v_user, ''audioState'', (select mp.audio_state from private.match_players mp where mp.match_id = v_m.id and mp.seat_id = id), ''audioStateRound'', (select mp.audio_state_round from private.match_players mp where mp.match_id = v_m.id and mp.seat_id = id)');

  v_target := '''prompt'', v_prompt, ''options'', v_options';
  if position(v_target in v_definition) = 0 then raise exception 'Missing match snapshot target'; end if;
  v_definition := replace(v_definition, v_target,
    '''prompt'', v_prompt, ''audio'', exists(select 1 from private.question_versions aq where aq.id = v_r.question_version_id and aq.prompt->>''kind'' = ''audio''), ''options'', v_options');
  execute v_definition;
end $$;

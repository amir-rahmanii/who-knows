-- ROOM-001..004, 008, 010, 011: code allocation, quotas, join/leave, leases, host transfer, expiry.
-- Expected failures return {ok:false,...} instead of raising, so quota hits commit even when no seat is created.

create table private.quota_hits (
  actor_id uuid not null,
  bucket text not null,
  window_start timestamptz not null default now(),
  hits integer not null default 0,
  primary key (actor_id, bucket)
);
alter table private.quota_hits disable row level security;

-- Returns 0 when allowed, else seconds until the window resets. Every call counts.
create or replace function private.consume_quota(p_actor uuid, p_bucket text, p_max integer, p_window interval)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_hits integer; v_start timestamptz;
begin
  insert into private.quota_hits as q (actor_id, bucket, window_start, hits)
  values (p_actor, p_bucket, now(), 1)
  on conflict (actor_id, bucket) do update set
    hits = case when q.window_start < now() - p_window then 1 else q.hits + 1 end,
    window_start = case when q.window_start < now() - p_window then now() else q.window_start end
  returning hits, window_start into v_hits, v_start;
  if v_hits <= p_max then return 0; end if;
  return greatest(1, ceil(extract(epoch from (v_start + p_window - now())))::integer);
end $$;

create or replace function private.random_code()
returns text language sql volatile security definer set search_path = '' as $$
  select lpad(floor(random() * 1000000)::integer::text, 6, '0');
$$;

-- Moves host rights to the earliest active seat other than the current host. Caller holds the room lock.
create or replace function private.transfer_host(p_room_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_old uuid; v_new uuid;
begin
  select host_seat_id into v_old from public.rooms where id = p_room_id;
  select id into v_new from public.room_seats
    where room_id = p_room_id and status = 'active' and id is distinct from v_old
    order by joined_at, id limit 1;
  if v_new is null then return false; end if;
  update public.room_seats set role = 'guest' where id = v_old;
  update public.room_seats set role = 'host' where id = v_new;
  update public.rooms set host_seat_id = v_new, revision = revision + 1 where id = p_room_id;
  return true;
end $$;

-- Applies leases under the room lock: expiry, disconnect marking, seat release, host transfer.
create or replace function private.reap_room(p_room_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_room public.rooms%rowtype; v_host public.room_seats%rowtype; v_changed boolean := false; v_n integer;
begin
  select * into v_room from public.rooms where id = p_room_id for update;
  if v_room.id is null or v_room.status not in ('lobby', 'playing') then return; end if;

  if v_room.expires_at < now() and not exists (
    select 1 from private.matches m where m.room_id = p_room_id and m.phase in ('countdown', 'answering', 'reveal')
  ) then
    update public.rooms set status = 'expired', revision = revision + 1 where id = p_room_id;
    return;
  end if;

  update public.room_seats set status = 'disconnected', disconnected_at = coalesce(disconnected_at, now())
    where room_id = p_room_id and status = 'active' and last_seen_at < now() - interval '20 seconds';
  get diagnostics v_n = row_count; v_changed := v_n > 0;

  if v_room.status = 'lobby' then
    update public.room_seats set status = 'left', ready = false
      where room_id = p_room_id and status = 'disconnected' and disconnected_at < now() - interval '30 seconds';
    get diagnostics v_n = row_count; v_changed := v_changed or v_n > 0;
  end if;

  select * into v_host from public.room_seats where id = v_room.host_seat_id;
  if v_host.status = 'left' or (v_host.status = 'disconnected' and v_host.disconnected_at < now() - interval '30 seconds') then
    if private.transfer_host(p_room_id) then v_changed := false; end if;
  end if;
  if v_changed then update public.rooms set revision = revision + 1 where id = p_room_id; end if;
end $$;

create or replace function private.create_room(p_request_id uuid, p_nickname text, p_settings jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user_id uuid := (select auth.uid());
  v_default jsonb := jsonb_build_object('mode', 'anime-series-quiz', 'rounds', 10, 'secondsPerQuestion', 15, 'choicesPerQuestion', 4);
  v_settings jsonb := coalesce(p_settings, jsonb_build_object('mode', 'anime-series-quiz', 'rounds', 10, 'secondsPerQuestion', 15, 'choicesPerQuestion', 4));
  v_room_id uuid; v_seat_id uuid; v_code text; v_response jsonb; v_retry integer; v_attempt integer;
begin
  if v_user_id is null then raise exception using errcode = '42501', message = 'Authentication required'; end if;
  if p_request_id is null then raise exception using errcode = '22023', message = 'Request ID is required'; end if;
  if char_length(btrim(p_nickname)) not between 2 and 24 then raise exception using errcode = '22023', message = 'Nickname must be 2 to 24 characters'; end if;
  if v_settings <> v_default then raise exception using errcode = '22023', message = 'Unsupported room settings'; end if;

  select response into v_response from private.request_receipts where actor_id = v_user_id and request_id = p_request_id and operation = 'create_room';
  if v_response is not null then return v_response; end if;

  v_retry := private.consume_quota(v_user_id, 'create', 5, interval '10 minutes');
  if v_retry > 0 then return jsonb_build_object('ok', false, 'code', 'rate_limited', 'retryAfter', v_retry); end if;

  insert into public.profiles(id, nickname) values (v_user_id, btrim(p_nickname))
  on conflict (id) do update set nickname = excluded.nickname, updated_at = now();

  for v_attempt in 1..5 loop
    v_code := private.random_code();
    begin
      insert into public.rooms(code, owner_user_id, settings) values (v_code, v_user_id, v_settings) returning id into v_room_id;
      exit;
    exception when unique_violation then
      v_room_id := null;
    end;
  end loop;
  if v_room_id is null then
    return jsonb_build_object('ok', false, 'code', 'code_exhausted', 'retryable', true, 'retryAfter', 1);
  end if;

  insert into public.room_seats(room_id, user_id, nickname, role, ready) values (v_room_id, v_user_id, btrim(p_nickname), 'host', false) returning id into v_seat_id;
  update public.rooms set host_seat_id = v_seat_id where id = v_room_id;
  v_response := jsonb_build_object('ok', true, 'roomId', v_room_id, 'seatId', v_seat_id, 'code', v_code, 'revision', 0);
  insert into private.request_receipts(actor_id, request_id, operation, payload_hash, response)
  values (v_user_id, p_request_id, 'create_room', md5(p_nickname || v_settings::text), v_response);
  return v_response;
end $$;

create or replace function private.join_room(p_request_id uuid, p_code text, p_nickname text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user_id uuid := (select auth.uid());
  v_room public.rooms%rowtype; v_seat public.room_seats%rowtype;
  v_response jsonb; v_count integer; v_retry integer; v_seat_id uuid;
  v_unavailable jsonb := jsonb_build_object('ok', false, 'code', 'unavailable');
begin
  if v_user_id is null then raise exception using errcode = '42501', message = 'Authentication required'; end if;
  if p_request_id is null then raise exception using errcode = '22023', message = 'Request ID is required'; end if;
  if char_length(btrim(p_nickname)) not between 2 and 24 then raise exception using errcode = '22023', message = 'Nickname must be 2 to 24 characters'; end if;

  select response into v_response from private.request_receipts where actor_id = v_user_id and request_id = p_request_id and operation = 'join_room';
  if v_response is not null then return v_response; end if;

  -- Every attempt counts, including malformed codes, so probing cannot go unmetered.
  v_retry := private.consume_quota(v_user_id, 'join', 10, interval '1 minute');
  if v_retry > 0 then return jsonb_build_object('ok', false, 'code', 'rate_limited', 'retryAfter', v_retry); end if;
  if p_code is null or p_code !~ '^[0-9]{6}$' then return v_unavailable; end if;

  select * into v_room from public.rooms where code = p_code and status in ('lobby', 'playing') for update;
  if v_room.id is null then return v_unavailable; end if;
  perform private.reap_room(v_room.id);
  select * into v_room from public.rooms where id = v_room.id;
  if v_room.status not in ('lobby', 'playing') then return v_unavailable; end if;

  select * into v_seat from public.room_seats where room_id = v_room.id and user_id = v_user_id;
  if v_seat.id is not null and v_seat.status <> 'left' then
    v_seat_id := v_seat.id;
    update public.room_seats set status = 'active', last_seen_at = now(), disconnected_at = null, nickname = btrim(p_nickname) where id = v_seat_id;
  else
    if v_room.status <> 'lobby' then return v_unavailable; end if;
    select count(*) into v_count from public.room_seats where room_id = v_room.id and status in ('active', 'disconnected');
    if v_count >= 8 then return v_unavailable; end if;
    if v_seat.id is not null then
      v_seat_id := v_seat.id;
      update public.room_seats set status = 'active', ready = false, last_seen_at = now(), disconnected_at = null, nickname = btrim(p_nickname), joined_at = now() where id = v_seat_id;
    else
      insert into public.room_seats(room_id, user_id, nickname) values (v_room.id, v_user_id, btrim(p_nickname)) returning id into v_seat_id;
    end if;
  end if;

  insert into public.profiles(id, nickname) values (v_user_id, btrim(p_nickname))
  on conflict (id) do update set nickname = excluded.nickname, updated_at = now();
  update public.rooms set revision = revision + 1, last_activity_at = now(), expires_at = now() + interval '30 minutes' where id = v_room.id;
  v_response := jsonb_build_object('ok', true, 'roomId', v_room.id, 'seatId', v_seat_id, 'code', v_room.code, 'revision', v_room.revision + 1);
  insert into private.request_receipts(actor_id, request_id, operation, payload_hash, response)
  values (v_user_id, p_request_id, 'join_room', md5(p_code || p_nickname), v_response);
  return v_response;
end $$;

create or replace function private.heartbeat_room(p_request_id uuid, p_room_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_user_id uuid := (select auth.uid()); v_seat_id uuid; v_status public.room_status;
begin
  if v_user_id is null then raise exception using errcode = '42501', message = 'Authentication required'; end if;
  perform private.reap_room(p_room_id);
  select status into v_status from public.rooms where id = p_room_id;
  if v_status is null or v_status = 'expired' then raise exception using errcode = 'P0002', message = 'Room unavailable'; end if;
  select id into v_seat_id from public.room_seats where room_id = p_room_id and user_id = v_user_id and status in ('active', 'disconnected');
  if v_seat_id is null then raise exception using errcode = '42501', message = 'Room seat required'; end if;
  update public.room_seats set status = 'active', last_seen_at = now(), disconnected_at = null where id = v_seat_id;
  update public.rooms set last_activity_at = now(), expires_at = now() + interval '30 minutes' where id = p_room_id and status in ('lobby', 'playing');
  return jsonb_build_object('roomId', p_room_id, 'seatId', v_seat_id, 'serverTime', now());
end $$;

create or replace function private.leave_room(p_request_id uuid, p_room_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_user_id uuid := (select auth.uid()); v_room public.rooms%rowtype; v_seat public.room_seats%rowtype;
begin
  if v_user_id is null then raise exception using errcode = '42501', message = 'Authentication required'; end if;
  select * into v_room from public.rooms where id = p_room_id and status in ('lobby', 'playing') for update;
  if v_room.id is null then raise exception using errcode = 'P0002', message = 'Room unavailable'; end if;
  select * into v_seat from public.room_seats where room_id = p_room_id and user_id = v_user_id and status in ('active', 'disconnected');
  if v_seat.id is null then raise exception using errcode = '42501', message = 'Room seat required'; end if;

  if v_room.status = 'lobby' then
    update public.room_seats set status = 'left', ready = false where id = v_seat.id;
  else
    -- Frozen match seats survive; only the lease is released.
    update public.room_seats set status = 'disconnected', disconnected_at = now() - interval '31 seconds' where id = v_seat.id;
  end if;
  update public.rooms set revision = revision + 1, last_activity_at = now() where id = p_room_id;
  if v_room.host_seat_id = v_seat.id then
    if not private.transfer_host(p_room_id) and v_room.status = 'lobby' then
      update public.rooms set status = 'expired' where id = p_room_id;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'roomId', p_room_id);
end $$;

create or replace function private.room_snapshot(p_room_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_room public.rooms%rowtype; v_players jsonb;
begin
  if not private.is_room_member(p_room_id) then raise exception using errcode = '42501', message = 'Room membership required'; end if;
  perform private.reap_room(p_room_id);
  select * into v_room from public.rooms where id = p_room_id and status <> 'expired';
  if v_room.id is null then raise exception using errcode = 'P0002', message = 'Room unavailable'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('seatId', id, 'nickname', nickname, 'role', role, 'ready', ready, 'connected', status = 'active', 'isSelf', user_id = (select auth.uid())) order by joined_at, id), '[]'::jsonb)
    into v_players from public.room_seats where room_id = p_room_id and status in ('active', 'disconnected');
  return jsonb_build_object('protocolVersion', 'v1', 'roomId', v_room.id, 'code', v_room.code, 'phase', v_room.status, 'revision', v_room.revision,
    'serverTime', now(), 'hostSeatId', v_room.host_seat_id, 'players', v_players, 'settings', v_room.settings);
end $$;

-- Operator/cron cleanup. Spares rooms with an unfinished match.
create or replace function private.cleanup_expired()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_rooms integer; v_receipts integer; v_quota integer; v_guests integer;
begin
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
  return jsonb_build_object('rooms', v_rooms, 'receipts', v_receipts, 'quota', v_quota, 'guests', v_guests);
end $$;

create or replace function public.leave_room(p_request_id uuid, p_room_id uuid)
returns jsonb language sql security invoker set search_path = public, private as $$ select private.leave_room($1, $2); $$;
create or replace function public.cleanup_expired()
returns jsonb language sql security invoker set search_path = public, private as $$ select private.cleanup_expired(); $$;

revoke all on function private.consume_quota(uuid, text, integer, interval), private.random_code(), private.transfer_host(uuid), private.reap_room(uuid),
  private.leave_room(uuid, uuid), private.cleanup_expired(), public.leave_room(uuid, uuid), public.cleanup_expired() from public, anon, authenticated;
grant execute on function private.leave_room(uuid, uuid), public.leave_room(uuid, uuid) to authenticated;
grant execute on function private.cleanup_expired(), public.cleanup_expired() to service_role;

create or replace function public.create_room(
  p_request_id uuid,
  p_nickname text,
  p_settings jsonb default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_room_id uuid;
  v_seat_id uuid;
  v_code text;
  v_settings jsonb := coalesce(p_settings, jsonb_build_object('mode', 'anime-series-quiz', 'rounds', 10, 'secondsPerQuestion', 15, 'choicesPerQuestion', 4));
  v_response jsonb;
begin
  if v_user_id is null then raise exception using errcode = '42501', message = 'Authentication required'; end if;
  if p_request_id is null then raise exception using errcode = '22023', message = 'Request ID is required'; end if;
  if char_length(btrim(p_nickname)) not between 2 and 24 then raise exception using errcode = '22023', message = 'Nickname must be 2 to 24 characters'; end if;
  if v_settings <> jsonb_build_object('mode', 'anime-series-quiz', 'rounds', 10, 'secondsPerQuestion', 15, 'choicesPerQuestion', 4) then raise exception using errcode = '22023', message = 'Unsupported room settings'; end if;

  select response into v_response from private.request_receipts where actor_id = v_user_id and request_id = p_request_id and operation = 'create_room';
  if v_response is not null then return v_response; end if;

  insert into public.profiles(id, nickname) values (v_user_id, btrim(p_nickname))
  on conflict (id) do update set nickname = excluded.nickname, updated_at = now();

  for v_code in select lpad(g::text, 6, '0') from (select floor(random() * 1000000)::int g) candidates loop
    begin
      insert into public.rooms(code, owner_user_id, settings) values (v_code, v_user_id, v_settings) returning id into v_room_id;
      exit;
    exception when unique_violation then
      v_code := null;
    end;
  end loop;
  if v_room_id is null then raise exception using errcode = '55P03', message = 'Could not allocate a room code'; end if;

  insert into public.room_seats(room_id, user_id, nickname, role) values (v_room_id, v_user_id, btrim(p_nickname), 'host') returning id into v_seat_id;
  update public.rooms set host_seat_id = v_seat_id where id = v_room_id;
  v_response := jsonb_build_object('roomId', v_room_id, 'seatId', v_seat_id, 'code', v_code, 'revision', 0);
  insert into private.request_receipts(actor_id, request_id, operation, payload_hash, response) values (v_user_id, p_request_id, 'create_room', md5(p_nickname || v_settings::text), v_response);
  return v_response;
end;
$$;

create or replace function public.join_room(
  p_request_id uuid,
  p_code text,
  p_nickname text
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_room public.rooms%rowtype;
  v_seat_id uuid;
  v_response jsonb;
  v_count integer;
begin
  if v_user_id is null then raise exception using errcode = '42501', message = 'Authentication required'; end if;
  if p_request_id is null or p_code is null or p_code !~ '^[0-9]{6}$' then raise exception using errcode = '22023', message = 'A six-digit room code is required'; end if;
  if char_length(btrim(p_nickname)) not between 2 and 24 then raise exception using errcode = '22023', message = 'Nickname must be 2 to 24 characters'; end if;

  select response into v_response from private.request_receipts where actor_id = v_user_id and request_id = p_request_id and operation = 'join_room';
  if v_response is not null then return v_response; end if;

  select * into v_room from public.rooms where code = p_code and status = 'lobby' for update;
  if v_room.id is null then raise exception using errcode = 'P0002', message = 'Room unavailable'; end if;
  select id into v_seat_id from public.room_seats where room_id = v_room.id and user_id = v_user_id;
  if v_seat_id is not null then
    update public.room_seats set status = 'active', last_seen_at = now(), nickname = btrim(p_nickname) where id = v_seat_id;
  else
    select count(*) into v_count from public.room_seats where room_id = v_room.id and status in ('active', 'disconnected');
    if v_count >= 8 then raise exception using errcode = '54000', message = 'Room is full'; end if;
    insert into public.room_seats(room_id, user_id, nickname) values (v_room.id, v_user_id, btrim(p_nickname)) returning id into v_seat_id;
  end if;
  update public.profiles set nickname = btrim(p_nickname), updated_at = now() where id = v_user_id;
  update public.rooms set revision = revision + 1, last_activity_at = now(), expires_at = now() + interval '30 minutes' where id = v_room.id;
  v_response := jsonb_build_object('roomId', v_room.id, 'seatId', v_seat_id, 'code', v_room.code, 'revision', v_room.revision + 1);
  insert into private.request_receipts(actor_id, request_id, operation, payload_hash, response) values (v_user_id, p_request_id, 'join_room', md5(p_code || p_nickname), v_response);
  return v_response;
end;
$$;

create or replace function public.set_ready(p_request_id uuid, p_room_id uuid, p_ready boolean, p_expected_revision bigint)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_user_id uuid := (select auth.uid()); v_room public.rooms%rowtype; v_seat_id uuid; v_response jsonb;
begin
  if v_user_id is null then raise exception using errcode = '42501', message = 'Authentication required'; end if;
  select response into v_response from private.request_receipts where actor_id = v_user_id and request_id = p_request_id and operation = 'set_ready'; if v_response is not null then return v_response; end if;
  select * into v_room from public.rooms where id = p_room_id and status = 'lobby' for update;
  if v_room.id is null then raise exception using errcode = 'P0002', message = 'Room unavailable'; end if;
  if v_room.revision <> p_expected_revision then raise exception using errcode = '40001', message = 'Room changed; refresh and retry'; end if;
  select id into v_seat_id from public.room_seats where room_id = p_room_id and user_id = v_user_id and status = 'active';
  if v_seat_id is null then raise exception using errcode = '42501', message = 'Active room seat required'; end if;
  update public.room_seats set ready = p_ready, last_seen_at = now() where id = v_seat_id;
  update public.rooms set revision = revision + 1, last_activity_at = now() where id = p_room_id;
  v_response := jsonb_build_object('roomId', p_room_id, 'revision', v_room.revision + 1, 'ready', p_ready);
  insert into private.request_receipts(actor_id, request_id, operation, payload_hash, response) values (v_user_id, p_request_id, 'set_ready', md5(p_room_id::text || p_ready::text), v_response);
  return v_response;
end;
$$;

create or replace function public.update_room_settings(p_request_id uuid, p_room_id uuid, p_settings jsonb, p_expected_revision bigint)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_user_id uuid := (select auth.uid()); v_room public.rooms%rowtype; v_response jsonb;
 v_expected jsonb := jsonb_build_object('mode', 'anime-series-quiz', 'rounds', 10, 'secondsPerQuestion', 15, 'choicesPerQuestion', 4);
begin
  if v_user_id is null then raise exception using errcode = '42501', message = 'Authentication required'; end if;
  if p_settings <> v_expected then raise exception using errcode = '22023', message = 'Unsupported room settings'; end if;
  select response into v_response from private.request_receipts where actor_id = v_user_id and request_id = p_request_id and operation = 'update_room_settings'; if v_response is not null then return v_response; end if;
  select * into v_room from public.rooms where id = p_room_id and status = 'lobby' for update;
  if v_room.id is null then raise exception using errcode = 'P0002', message = 'Room unavailable'; end if;
  if v_room.revision <> p_expected_revision then raise exception using errcode = '40001', message = 'Room changed; refresh and retry'; end if;
  if not private.is_room_host(p_room_id) then raise exception using errcode = '42501', message = 'Host permission required'; end if;
  update public.rooms set settings = p_settings, revision = revision + 1, last_activity_at = now() where id = p_room_id;
  update public.room_seats set ready = false where room_id = p_room_id;
  v_response := jsonb_build_object('roomId', p_room_id, 'revision', v_room.revision + 1, 'settings', p_settings);
  insert into private.request_receipts(actor_id, request_id, operation, payload_hash, response) values (v_user_id, p_request_id, 'update_room_settings', md5(p_room_id::text || p_settings::text), v_response);
  return v_response;
end;
$$;

create or replace function public.heartbeat_room(p_request_id uuid, p_room_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_user_id uuid := (select auth.uid()); v_seat_id uuid; v_response jsonb;
begin
  if v_user_id is null then raise exception using errcode = '42501', message = 'Authentication required'; end if;
  select id into v_seat_id from public.room_seats where room_id = p_room_id and user_id = v_user_id and status in ('active', 'disconnected');
  if v_seat_id is null then raise exception using errcode = '42501', message = 'Room seat required'; end if;
  update public.room_seats set status = 'active', last_seen_at = now(), disconnected_at = null where id = v_seat_id;
  update public.rooms set last_activity_at = now(), expires_at = now() + interval '30 minutes' where id = p_room_id and status in ('lobby', 'playing');
  v_response := jsonb_build_object('roomId', p_room_id, 'seatId', v_seat_id, 'serverTime', now());
  return v_response;
end;
$$;

create or replace function public.room_snapshot(p_room_id uuid)
returns jsonb
language plpgsql security definer stable set search_path = ''
as $$
declare v_room public.rooms%rowtype; v_players jsonb;
begin
  if not private.is_room_member(p_room_id) then raise exception using errcode = '42501', message = 'Room membership required'; end if;
  select * into v_room from public.rooms where id = p_room_id and status <> 'expired';
  if v_room.id is null then raise exception using errcode = 'P0002', message = 'Room unavailable'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('seatId', id, 'nickname', nickname, 'role', role, 'ready', ready, 'connected', status = 'active') order by joined_at), '[]'::jsonb) into v_players from public.room_seats where room_id = p_room_id and status in ('active', 'disconnected');
  return jsonb_build_object('protocolVersion', 'v1', 'roomId', v_room.id, 'code', v_room.code, 'phase', v_room.status, 'revision', v_room.revision, 'serverTime', now(), 'hostSeatId', v_room.host_seat_id, 'players', v_players, 'settings', v_room.settings);
end;
$$;

revoke all on all functions in schema public from public, anon, authenticated;
grant execute on function public.create_room(uuid, text, jsonb), public.join_room(uuid, text, text), public.set_ready(uuid, uuid, boolean, bigint), public.update_room_settings(uuid, uuid, jsonb, bigint), public.heartbeat_room(uuid, uuid), public.room_snapshot(uuid) to authenticated;

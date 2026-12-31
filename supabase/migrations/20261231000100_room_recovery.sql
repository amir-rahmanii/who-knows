-- Keep Postgres Changes limited to revision hints. Seat identities are only
-- needed inside the membership predicate and the caller-specific snapshot.
alter policy "room members read private hints" on realtime.messages using (
  extension = 'broadcast' and case
    when realtime.topic() ~ '^room:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    then private.is_room_member(split_part(realtime.topic(), ':', 2)::uuid)
    else false end
);
revoke select on public.rooms, public.room_seats from authenticated;
grant select(id,revision) on public.rooms to authenticated;
revoke execute on function private.consume_match_quota(uuid,uuid,text) from authenticated;

-- Serialize retries before reading the receipt. The primary key is shared
-- across operations, so reject reuse with a different operation or payload.
create function private.lock_request(actor uuid, request uuid, op text, fingerprint text)
returns void language plpgsql set search_path = '' as $$
begin
  if request is null or fingerprint is null then
    raise exception using errcode='22023', message='Missing command parameters';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text || request::text,0));
  if exists(select from private.request_receipts where actor_id=actor and request_id=request
            and (operation<>op or payload_hash<>fingerprint)) then
    raise exception using errcode='22023', message='Request ID reused with a different payload';
  end if;
end $$;
revoke all on function private.lock_request(uuid,uuid,text,text) from public,anon,authenticated;

-- Apply small changes to the installed engine (including its audio pool
-- selection). Fail migration on definition drift instead of silently skipping.
create or replace function pg_temp.patch_recovery(f regprocedure, old_text text, new_text text)
returns void language plpgsql as $$
declare def text := pg_get_functiondef(f);
begin
  if position(old_text in def)=0 then raise exception 'Missing patch target in %', f; end if;
  execute replace(def,old_text,new_text);
end $$;

do $$
declare cmd record;
begin
  for cmd in select * from (values
    ('create_room','uuid,text,jsonb','v_user_id','md5(p_nickname || v_settings::text)'),
    ('join_room','uuid,text,text','v_user_id','md5(p_code || p_nickname)'),
    ('set_ready','uuid,uuid,boolean,bigint','v_user_id','md5(p_room_id::text || p_ready::text)'),
    ('update_room_settings','uuid,uuid,jsonb,bigint','v_user_id','md5(p_room_id::text || p_settings::text)'),
    ('start_match','uuid,uuid,bigint','v_user','v_hash'),
    ('submit_answer','uuid,uuid,smallint,uuid','v_user','v_hash')
  ) as commands(op,args,actor,fingerprint) loop
    perform pg_temp.patch_recovery(format('private.%s(%s)',cmd.op,cmd.args)::regprocedure,
      'select response', format('perform private.lock_request(%s,p_request_id,%L,%s); select response',
      cmd.actor,cmd.op,cmd.fingerprint));
  end loop;
end $$;

-- Guard null revisions (SQL comparisons otherwise evaluate to UNKNOWN).
-- Count new attempts only. Keep the bucket bounded even for arbitrary room IDs.
do $$
declare cmd record; target text;
begin
  for cmd in select * from (values
    ('start_match','uuid,uuid,bigint','v_user'),
    ('advance_match','uuid,bigint','v_user'),
    ('submit_answer','uuid,uuid,smallint,uuid','v_user'),
    ('set_ready','uuid,uuid,boolean,bigint','v_user_id'),
    ('update_room_settings','uuid,uuid,jsonb,bigint','v_user_id')
  ) as commands(op,args,actor) loop
    if cmd.op in ('start_match','advance_match','update_room_settings') then
      perform pg_temp.patch_recovery(format('private.%s(%s)',cmd.op,cmd.args)::regprocedure,
        'begin', $q$begin
        if p_expected_revision is null then raise exception using errcode='22023', message='Revision required'; end if;$q$);
    end if;
    target := 'select * into v_room from public.rooms where id = p_room_id' ||
      case when cmd.op in ('set_ready','update_room_settings') then ' and status = ''lobby''' else '' end || ' for update;';
    perform pg_temp.patch_recovery(format('private.%s(%s)',cmd.op,cmd.args)::regprocedure,
      target, format($q$
      if private.consume_quota(%s,%L,30,interval '10 seconds') > 0 then
        return jsonb_build_object('ok',false,'code','rate_limited');
      end if;
      %s$q$,cmd.actor,cmd.op,target));
  end loop;
end $$;

-- Recheck authority after waiting for the lock and processing expired leases.
select pg_temp.patch_recovery('private.start_match(uuid,uuid,bigint)',
  'if v_room.revision <> p_expected_revision', $q$
  if not private.is_room_host(p_room_id) then return jsonb_build_object('ok',false,'code','not_host'); end if;
  if v_room.revision <> p_expected_revision$q$);
select pg_temp.patch_recovery('private.room_snapshot_base(uuid)',
  'perform private.reap_room(p_room_id);', $q$perform private.reap_room(p_room_id);
  if not private.is_room_member(p_room_id) then
    raise exception using errcode='42501',message='Room membership required';
  end if;$q$);

-- A heartbeat that restores a lease changes the visible roster. Ordinary
-- heartbeats keep their revision. Recover a vacant host after a quiet lobby.
select pg_temp.patch_recovery('private.heartbeat_room(uuid,uuid)',
  'update public.room_seats set status', $q$
  if exists(select from public.room_seats where id=v_seat_id and status='disconnected') then
    update public.rooms set revision=revision+1 where id=p_room_id;
  end if;
  update public.room_seats set status$q$);
select pg_temp.patch_recovery('private.heartbeat_room(uuid,uuid)',
  'update public.rooms set last_activity_at', $q$
  if v_status='lobby' and exists(
    select from public.rooms r join public.room_seats s on s.id=r.host_seat_id
    where r.id=p_room_id and s.status='left'
  ) then perform private.transfer_host(p_room_id); end if;
  update public.rooms set last_activity_at$q$);
select pg_temp.patch_recovery('private.join_room(uuid,text,text)',
  'insert into public.profiles', $q$
  if exists(select from public.room_seats where id=v_room.host_seat_id and status='left') then
    perform private.transfer_host(v_room.id);
    select revision into v_room.revision from public.rooms where id=v_room.id;
  end if;
  insert into public.profiles$q$);

-- Synchronize the same player's other tabs immediately without sending choices.
select pg_temp.patch_recovery('private.submit_answer(uuid,uuid,smallint,uuid)',
  'v_response := jsonb_build_object', $q$
  update public.rooms set revision=revision+1 where id=p_room_id;
  v_response := jsonb_build_object$q$);

-- Keep noisy tabs from monopolizing the room lock. Allow bursts for clip
-- range requests and concurrent answer hints.
select pg_temp.patch_recovery('private.room_snapshot_base(uuid)',
  'perform private.reap_room(p_room_id);', $q$
  if private.consume_quota(v_user,'snapshot',90,interval '10 seconds')>0 then
    return jsonb_build_object('ok',false,'code','rate_limited');
  end if;
  perform private.reap_room(p_room_id);$q$);
select pg_temp.patch_recovery('private.heartbeat_room(uuid,uuid)',
  'perform private.reap_room(p_room_id);', $q$
  if private.consume_quota(v_user_id,'heartbeat',30,interval '10 seconds')>0 then
    return jsonb_build_object('ok',false,'code','rate_limited');
  end if;
  perform private.reap_room(p_room_id);$q$);

-- A late retry of leave must not disconnect a seat that has since rejoined.
select pg_temp.patch_recovery('private.leave_room(uuid,uuid)',
  'select * into v_room', $q$
  perform private.lock_request(v_user_id,p_request_id,'leave_room',p_room_id::text);
  if exists(select from private.request_receipts where actor_id=v_user_id and request_id=p_request_id) then
    return jsonb_build_object('ok',true,'roomId',p_room_id);
  end if;
  if private.consume_quota(v_user_id,'leave',30,interval '10 seconds')>0 then
    return jsonb_build_object('ok',false,'code','rate_limited');
  end if;
  select * into v_room$q$);
select pg_temp.patch_recovery('private.leave_room(uuid,uuid)',
  $q$return jsonb_build_object('ok', true, 'roomId', p_room_id);$q$, $q$
  insert into private.request_receipts(actor_id,request_id,operation,payload_hash,response)
  values(v_user_id,p_request_id,'leave_room',p_room_id::text,jsonb_build_object('ok',true,'roomId',p_room_id));
  return jsonb_build_object('ok',true,'roomId',p_room_id);$q$);

-- Preserve the reconnect grace period if the host leaves while all
-- remaining seats are disconnected. The first restored lease takes over.
select pg_temp.patch_recovery('private.leave_room(uuid,uuid)',
  $q$if not private.transfer_host(p_room_id) and v_room.status = 'lobby' then$q$,
  $q$if not private.transfer_host(p_room_id) and v_room.status = 'lobby'
     and not exists(select from public.room_seats where room_id=p_room_id and status='disconnected') then$q$);

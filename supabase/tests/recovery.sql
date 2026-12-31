set t.room=:'room';
insert into realtime.messages values ('broadcast');
set role authenticated;
select set_config('app.topic','room:'||current_setting('t.room'),false);
do $$
declare room uuid:=current_setting('t.room')::uuid; a jsonb; b jsonb; opt uuid;
begin
  assert not exists(select from realtime.messages);
  assert not exists(select id from public.rooms);
  begin
    perform public.room_snapshot(room);
    raise exception 'nonmember read succeeded';
  exception when insufficient_privilege then null;
  end;
  perform set_config('app.uid','00000000-0000-0000-0000-000000000002',false);
  assert exists(select from realtime.messages);
  assert exists(select id,revision from public.rooms where id=room);
  assert not has_column_privilege('public.rooms','owner_user_id','select');
  assert not has_column_privilege('public.room_seats','user_id','select');
  begin
    insert into realtime.messages values('broadcast');
    raise exception 'client published a hint';
  exception when insufficient_privilege then null;
  end;
  a:=public.room_snapshot(room)->'match';
  assert a->>'phase'='answering' and a->>'revision'='1';
  opt:=(a#>>'{options,0,id}')::uuid;
  assert (a#>>'{mine,optionId}')::uuid=opt;
  assert a->>'correctOptionId' is null;
  assert (a#>>'{prompt,endTime}')::numeric-(a#>>'{prompt,startTime}')::numeric=15;
  assert public.submit_answer(gen_random_uuid(),room,1::smallint,opt)->>'code'='already_answered';
  perform set_config('app.uid','00000000-0000-0000-0000-000000000003',false);
  b:=public.room_snapshot(room)->'match';
  assert a-'mine'=b-'mine' and b->>'mine' is null;
  assert public.submit_answer(gen_random_uuid(),room,2::smallint,opt)->>'code'='wrong_round';
  assert public.submit_answer(gen_random_uuid(),room,1::smallint,gen_random_uuid())->>'code'='bad_option';
  assert public.advance_match(room,0)->>'reason'='stale';
  begin
    perform public.advance_match(room,null);
    raise exception 'null revision accepted';
  exception when invalid_parameter_value then null;
  end;
end $$;
reset role;
do $$
declare room uuid:=current_setting('t.room')::uuid; host uuid; snap jsonb;
begin
  select host_seat_id into host from public.rooms where id=room;
  update public.room_seats set status='disconnected', disconnected_at=now()-interval '31 seconds' where id=host;
  snap:=public.room_snapshot(room);
  assert (snap->>'hostSeatId')::uuid<>host;
  assert jsonb_array_length(snap->'players')=3;
  perform set_config('app.uid','00000000-0000-0000-0000-000000000001',false);
  perform public.heartbeat_room(gen_random_uuid(),room);
  assert public.room_snapshot(room)->>'hostSeatId'=snap->>'hostSeatId';
  assert (select count(*)=1 from private.answers a join private.matches m on a.match_id=m.id where m.room_id=room);
  for i in 1..30 loop perform public.advance_match(room,0); end loop;
  assert public.advance_match(room,0)->>'code'='rate_limited';
end $$;

do $$
declare receipt jsonb; room uuid; request uuid:=gen_random_uuid(); snap jsonb;
begin
  receipt:=public.create_room(gen_random_uuid(),'Host');
  room:=(receipt->>'roomId')::uuid;
  perform set_config('app.uid','00000000-0000-0000-0000-000000000002',false);
  perform public.join_room(gen_random_uuid(),receipt->>'code','Guest');
  perform public.leave_room(request,room);
  perform public.join_room(gen_random_uuid(),receipt->>'code','Guest');
  perform public.leave_room(request,room);
  snap:=public.room_snapshot(room);
  assert jsonb_array_length(snap->'players')=2;
  update public.room_seats set status='disconnected', disconnected_at=now()-interval '31 seconds'
    where room_id=room and role='host';
  snap:=public.room_snapshot(room);
  assert snap#>>'{players,0,role}'='host' and snap#>>'{players,0,isSelf}'='true';
  assert jsonb_array_length(snap->'players')=1;
end $$;

-- The local Realtime stub records the transaction's actual trigger arguments.
do $$
declare room uuid:=current_setting('t.room')::uuid; n integer;
begin
  assert exists(select from realtime.sent where event='revision' and topic='room:'||room and private);
  assert not exists(select from realtime.sent where event<>'revision' or not private
    or topic<>'room:'||(payload->>'roomId')
    or payload->>'eventId'<>(payload->>'roomId')||':'||(payload->>'revision')
    or payload - array['eventId','eventType','roomId','gameId','revision','timestamp'] <> '{}'::jsonb);
  assert not exists(select payload->>'eventId' from realtime.sent group by 1 having count(*)>1);
  select count(*) into n from realtime.sent;
  perform public.heartbeat_room(gen_random_uuid(),room);
  assert (select count(*) from realtime.sent)=n;
  assert private.can_join_room_topic('room:'||room);
  assert not private.can_join_room_topic('room:'||room||':extra');
  assert not private.can_join_room_topic('room:------------------------------------');
end $$;

-- A host departure during a guest's brief outage must preserve the lobby.
do $$
declare receipt jsonb; room uuid; snap jsonb;
begin
  receipt:=public.create_room(gen_random_uuid(),'Host');
  room:=(receipt->>'roomId')::uuid;
  perform set_config('app.uid','00000000-0000-0000-0000-000000000003',false);
  perform public.join_room(gen_random_uuid(),receipt->>'code','Guest');
  update public.room_seats set status='disconnected',disconnected_at=now() where room_id=room and role='guest';
  perform set_config('app.uid','00000000-0000-0000-0000-000000000002',false);
  perform public.leave_room(gen_random_uuid(),room);
  perform set_config('app.uid','00000000-0000-0000-0000-000000000003',false);
  perform public.heartbeat_room(gen_random_uuid(),room);
  snap:=public.room_snapshot(room);
  assert snap#>>'{players,0,role}'='host' and snap#>>'{players,0,isSelf}'='true';
end $$;

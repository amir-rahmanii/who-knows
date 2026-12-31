-- Heartbeat revision reconciliation.
do $$
declare receipt jsonb; room uuid; beat jsonb; rev bigint; sent integer;
begin
  perform set_config('app.uid','00000000-0000-0000-0000-000000000001',false);
  receipt:=public.create_room(gen_random_uuid(),'Host');
  room:=(receipt->>'roomId')::uuid;
  perform set_config('app.uid','00000000-0000-0000-0000-000000000002',false);
  perform public.join_room(gen_random_uuid(),receipt->>'code','Guest');

  select revision into rev from public.rooms where id=room;
  select count(*) into sent from realtime.sent;
  beat:=public.heartbeat_room(gen_random_uuid(),room);
  assert (beat->>'revision')::bigint=rev, 'heartbeat must report the current revision';
  assert (select count(*) from realtime.sent)=sent, 'quiet heartbeat must not broadcast';

  -- A change made by someone else is visible to the next heartbeat.
  update public.rooms set revision=revision+1 where id=room;
  assert (public.heartbeat_room(gen_random_uuid(),room)->>'revision')::bigint=rev+1;

  -- Restoring a lapsed lease reports the revision that the restore produced.
  update public.room_seats set status='disconnected', disconnected_at=now()
    where room_id=room and user_id=auth.uid();
  beat:=public.heartbeat_room(gen_random_uuid(),room);
  assert (beat->>'revision')::bigint=rev+2;
  assert (beat->>'revision')::bigint=(select revision from public.rooms where id=room);

  -- Outsiders still learn nothing.
  perform set_config('app.uid','00000000-0000-0000-0000-000000000003',false);
  begin
    perform public.heartbeat_room(gen_random_uuid(),room);
    raise exception 'nonmember heartbeat succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Answers stay private to their owner; takedowns are visible to the whole room.
do $$
declare receipt jsonb; room uuid; rev bigint; sent integer; snap jsonb; opt uuid; pack text;
  host constant text := '00000000-0000-0000-0000-000000000001';
  guest constant text := '00000000-0000-0000-0000-000000000002';
begin
  delete from private.quota_hits;
  perform set_config('app.uid',host,false);
  receipt:=public.create_room(gen_random_uuid(),'Host');
  room:=(receipt->>'roomId')::uuid;
  perform set_config('app.uid',guest,false);
  perform public.join_room(gen_random_uuid(),receipt->>'code','Guest');
  perform public.set_ready(gen_random_uuid(),room,true,(select revision from public.rooms where id=room));
  perform set_config('app.uid',host,false);
  perform public.set_ready(gen_random_uuid(),room,true,(select revision from public.rooms where id=room));
  assert (public.start_match(gen_random_uuid(),room,(select revision from public.rooms where id=room))->>'ok')::boolean;
  update private.matches set phase_started_at=now()-interval '4s', phase_deadline_at=now()-interval '1s' where room_id=room;
  perform public.advance_match(room,0);
  snap:=public.room_snapshot(room);
  opt:=(snap#>>'{match,options,0,id}')::uuid;
  rev:=(snap->>'revision')::bigint;
  select count(*) into sent from realtime.sent;

  assert (public.submit_answer(gen_random_uuid(),room,1::smallint,opt)->>'ok')::boolean;
  assert (select revision from public.rooms where id=room)=rev, 'answer must not bump the room revision';
  assert (select count(*) from realtime.sent)=sent, 'answer must not broadcast';
  assert (public.heartbeat_room(gen_random_uuid(),room)->>'revision')::bigint=rev;
  -- Another tab of the same player reads the answer and cannot replace it.
  assert (public.room_snapshot(room)#>>'{match,mine,optionId}')::uuid=opt;
  assert public.submit_answer(gen_random_uuid(),room,1::smallint,opt)->>'code'='already_answered';
  perform set_config('app.uid',guest,false);
  assert public.room_snapshot(room)#>>'{match,mine}' is null;

  select qv.pack_key into pack from private.match_rounds r
    join private.question_versions qv on qv.id=r.question_version_id
    join private.matches m on m.id=r.match_id where m.room_id=room and r.ordinal=1;
  perform private.suspend_content(null,pack,'test takedown','tester');
  assert (select phase='void' from private.matches where room_id=room);
  assert (public.heartbeat_room(gen_random_uuid(),room)->>'revision')::bigint>rev, 'takedown must be detectable';
end $$;

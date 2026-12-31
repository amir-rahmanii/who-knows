do $$
declare room uuid := current_setting('t.room')::uuid; rev bigint; res jsonb;
begin
  perform pg_temp.u(2);
  assert public.start_match(gen_random_uuid(),room,2)->>'code' = 'not_host';
  update public.room_seats set last_seen_at=now()-interval '25 seconds' where user_id=auth.uid();
  perform pg_temp.u(1);
  res:=public.room_snapshot(room);
  assert res#>>'{players,1,connected}'='false';
  rev:=(res->>'revision')::bigint;
  perform pg_temp.u(2);
  perform public.heartbeat_room(gen_random_uuid(),room);
  res:=public.room_snapshot(room);
  assert res#>>'{players,1,connected}'='true';
  assert (res->>'revision')::bigint>rev, 'reconnection must notify other players';
  perform pg_temp.u(1);
  begin
    perform public.start_match(gen_random_uuid(),room,null);
    raise exception 'missing start revision accepted';
  exception when invalid_parameter_value then null;
  end;
end $$;

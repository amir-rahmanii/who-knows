-- Only the exact canonical topic of a currently seated caller may be joined.
-- The room UUID and invite code alone confer no access.
create function private.can_join_room_topic(topic text)
returns boolean language sql stable security definer set search_path='' as $$
  select case when topic ~ '^room:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    then exists (
      select from public.rooms r join public.room_seats s on s.room_id=r.id
      where r.id=split_part(topic,':',2)::uuid and s.user_id=auth.uid()
        and s.status in ('active','disconnected') and r.status in ('lobby','playing')
        and (r.status='playing' or r.expires_at>now())
    ) else false end;
$$;
revoke all on function private.can_join_room_topic(text) from public,anon;
grant execute on function private.can_join_room_topic(text) to authenticated;

alter policy "room members read private hints" on realtime.messages using (
  extension in ('broadcast','presence') and private.can_join_room_topic((select realtime.topic()))
);
-- Replace the former always-false INSERT policy. Only Presence is writable.
alter policy "room clients cannot publish" on realtime.messages with check (
  extension='presence' and private.can_join_room_topic((select realtime.topic()))
);
-- Permissive policies combine with OR. Keep unrelated policies from opening
-- room topics if another feature adds broad permissions later.
create policy "room read boundary" on realtime.messages as restrictive for select to authenticated
using (realtime.topic() not like 'room:%' or private.can_join_room_topic((select realtime.topic())));
create policy "room write boundary" on realtime.messages as restrictive for insert to authenticated
with check (realtime.topic() not like 'room:%' or
  (extension='presence' and private.can_join_room_topic((select realtime.topic()))));

-- One small invalidation per revision. No raw row, answer, identity or code.
-- realtime.send writes in this transaction. Delivery is best effort.
create function private.notify_room_revision()
returns trigger language plpgsql security definer set search_path='' as $$
declare game_id uuid;
begin
  if new.status in ('playing','finished') then
    select id into game_id from private.matches where room_id=new.id;
  end if;
  perform realtime.send(
    jsonb_build_object('roomId',new.id,'gameId',game_id,'revision',new.revision,
      'eventId',new.id::text || ':' || new.revision::text,
      'eventType','revision','timestamp',clock_timestamp()),
    'revision','room:' || new.id::text,true);
  return new;
exception when others then
  raise warning 'Room notification unavailable (%)',sqlstate;
  return new;
end $$;
revoke all on function private.notify_room_revision() from public,anon,authenticated;
create trigger room_revision_broadcast after update of revision on public.rooms
  for each row when (new.revision > old.revision) execute function private.notify_room_revision();

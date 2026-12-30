-- SYNC-001/002/006: private room topics, revision-only hints and bounded match traffic.
-- Browser clients may subscribe to a room topic only while they hold an active seat.
create policy "room members read private hints"
on realtime.messages for select to authenticated
using (
  realtime.messages.extension = 'broadcast'
  and split_part(realtime.topic(), ':', 1) = 'room'
  and exists (
    select 1 from public.room_seats s
    where s.user_id = auth.uid()
      and s.room_id = case when split_part(realtime.topic(), ':', 2) ~* '^[0-9a-f-]{36}$' then split_part(realtime.topic(), ':', 2)::uuid end
      and s.status in ('active', 'disconnected')
  )
);

-- Clients never publish room events. Server-side jobs and triggers use the service role.
create policy "room clients cannot publish"
on realtime.messages for insert to authenticated
with check (false);

create or replace function private.consume_match_quota(p_actor uuid, p_room uuid, p_kind text)
returns integer language sql security definer set search_path = '' as $$
  select private.consume_quota(p_actor, 'match:' || p_room::text || ':' || p_kind, 30, interval '10 seconds');
$$;

revoke all on function private.consume_match_quota(uuid, uuid, text) from public, anon, authenticated;
grant execute on function private.consume_match_quota(uuid, uuid, text) to authenticated;

-- Revision hints contain only the room UUID and the committed revision. Call this after a
-- successful transaction from the authoritative room command, never from a heartbeat.
create or replace function private.room_revision_hint(p_room_id uuid, p_revision bigint)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('roomId', p_room_id, 'revision', p_revision);
$$;


-- Realtime clients also consume room UPDATE events. RLS on public.rooms limits these
-- changes to current room members, and only revision changes cause an app refresh.
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'rooms') then
    alter publication supabase_realtime add table public.rooms;
  end if;
end $$;

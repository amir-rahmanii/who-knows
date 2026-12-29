-- Anonymous guests sign in as `authenticated`. Defaults granted every table privilege to anon and
-- authenticated; RLS covers row access but not TRUNCATE. Keep only what the app reads directly.
revoke all on public.profiles, public.rooms, public.room_seats from anon, authenticated;
grant select on public.profiles, public.rooms, public.room_seats to authenticated;
grant update (nickname) on public.profiles to authenticated;

-- Private tables are unreachable through the API schema and have no grants to app roles.
-- Schema-level denial is the access boundary here, so redundant RLS flags create false-positive lints.
alter table private.content_works disable row level security;
alter table private.question_versions disable row level security;
alter table private.question_options disable row level security;
alter table private.matches disable row level security;
alter table private.match_players disable row level security;
alter table private.match_rounds disable row level security;
alter table private.answers disable row level security;
alter table private.awards disable row level security;
alter table private.request_receipts disable row level security;

-- Keep implementation functions outside the exposed public API schema.
alter function public.create_room(uuid, text, jsonb) set schema private;
alter function public.join_room(uuid, text, text) set schema private;
alter function public.set_ready(uuid, uuid, boolean, bigint) set schema private;
alter function public.update_room_settings(uuid, uuid, jsonb, bigint) set schema private;
alter function public.heartbeat_room(uuid, uuid) set schema private;
alter function public.room_snapshot(uuid) set schema private;

-- The exposed names are invoker functions. They delegate to private implementations,
-- where the transaction can cross the private schema without leaking table access.
create or replace function public.create_room(p_request_id uuid, p_nickname text, p_settings jsonb default null)
returns jsonb language sql security invoker set search_path = public, private as $$
  select private.create_room($1, $2, $3);
$$;
create or replace function public.join_room(p_request_id uuid, p_code text, p_nickname text)
returns jsonb language sql security invoker set search_path = public, private as $$
  select private.join_room($1, $2, $3);
$$;
create or replace function public.set_ready(p_request_id uuid, p_room_id uuid, p_ready boolean, p_expected_revision bigint)
returns jsonb language sql security invoker set search_path = public, private as $$
  select private.set_ready($1, $2, $3, $4);
$$;
create or replace function public.update_room_settings(p_request_id uuid, p_room_id uuid, p_settings jsonb, p_expected_revision bigint)
returns jsonb language sql security invoker set search_path = public, private as $$
  select private.update_room_settings($1, $2, $3, $4);
$$;
create or replace function public.heartbeat_room(p_request_id uuid, p_room_id uuid)
returns jsonb language sql security invoker set search_path = public, private as $$
  select private.heartbeat_room($1, $2);
$$;
create or replace function public.room_snapshot(p_room_id uuid)
returns jsonb language sql security invoker set search_path = public, private as $$
  select private.room_snapshot($1);
$$;

revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.create_room(uuid, text, jsonb), private.join_room(uuid, text, text), private.set_ready(uuid, uuid, boolean, bigint), private.update_room_settings(uuid, uuid, jsonb, bigint), private.heartbeat_room(uuid, uuid), private.room_snapshot(uuid) to authenticated;
revoke all on function public.create_room(uuid, text, jsonb), public.join_room(uuid, text, text), public.set_ready(uuid, uuid, boolean, bigint), public.update_room_settings(uuid, uuid, jsonb, bigint), public.heartbeat_room(uuid, uuid), public.room_snapshot(uuid) from public, anon;
grant execute on function public.create_room(uuid, text, jsonb), public.join_room(uuid, text, text), public.set_ready(uuid, uuid, boolean, bigint), public.update_room_settings(uuid, uuid, jsonb, bigint), public.heartbeat_room(uuid, uuid), public.room_snapshot(uuid) to authenticated;

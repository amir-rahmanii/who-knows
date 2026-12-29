-- CONTENT-006 takedown switch, CONTENT-007 private media bucket.

alter table private.question_versions drop constraint question_versions_status_check;
alter table private.question_versions add constraint question_versions_status_check
  check (status in ('draft', 'published', 'retired', 'suspended'));
alter table private.question_versions add column suspended_from text;

create table private.takedown_log (
  id uuid primary key default gen_random_uuid(),
  action text not null check (action in ('suspend', 'restore')),
  rights_external_id text,
  pack_key text,
  reason text not null,
  actor text not null,
  approver text,
  affected_versions integer not null default 0,
  voided_matches integer not null default 0,
  created_at timestamptz not null default now(),
  check (action <> 'restore' or (approver is not null and approver <> actor))
);
alter table private.takedown_log disable row level security;

-- Suspend by rights grant or pack key. Keeps rows and answers as audit evidence.
create or replace function private.suspend_content(p_rights_external_id text, p_pack_key text, p_reason text, p_actor text)
returns jsonb language plpgsql security definer set search_path = private, public as $$
declare v_versions int; v_voided int;
begin
  if p_rights_external_id is null and p_pack_key is null then
    raise exception 'rights id or pack key required';
  end if;
  if coalesce(trim(p_reason), '') = '' or coalesce(trim(p_actor), '') = '' then
    raise exception 'reason and actor required';
  end if;

  if p_rights_external_id is not null then
    update rights_ledger set withdrawn_at = coalesce(withdrawn_at, now()) where external_id = p_rights_external_id;
  end if;

  with u as (
    update question_versions qv set suspended_from = qv.status, status = 'suspended'
    where qv.status in ('published', 'draft')
      and (p_pack_key is null or qv.pack_key = p_pack_key)
      and (p_rights_external_id is null or qv.rights_id = (select id from rights_ledger where external_id = p_rights_external_id))
    returning qv.id)
  select count(*) into v_versions from u;

  -- Void unsettled live rounds that use a suspended question.
  with m as (
    update matches set phase = 'void', revision = revision + 1
    where phase in ('countdown', 'answering', 'reveal')
      and id in (select r.match_id from match_rounds r join question_versions qv on qv.id = r.question_version_id
                 where qv.status = 'suspended' and r.settled_at is null)
    returning room_id)
  select count(*) into v_voided from m;

  insert into takedown_log (action, rights_external_id, pack_key, reason, actor, affected_versions, voided_matches)
  values ('suspend', p_rights_external_id, p_pack_key, p_reason, p_actor, v_versions, v_voided);
  return jsonb_build_object('suspended', v_versions, 'voidedMatches', v_voided);
end $$;

-- Restore needs a second person and a non-expired grant.
create or replace function private.restore_content(p_rights_external_id text, p_pack_key text, p_actor text, p_approver text)
returns jsonb language plpgsql security definer set search_path = private, public as $$
declare v_versions int;
begin
  if coalesce(trim(p_approver), '') = '' or p_approver = p_actor then
    raise exception 'restore needs an approver different from the actor';
  end if;
  if p_rights_external_id is not null then
    update rights_ledger set withdrawn_at = null where external_id = p_rights_external_id and review_expires_at >= current_date;
  end if;
  with u as (
    update question_versions qv set status = coalesce(qv.suspended_from, 'draft'), suspended_from = null
    where qv.status = 'suspended'
      and (p_pack_key is null or qv.pack_key = p_pack_key)
      and (p_rights_external_id is null or qv.rights_id = (select id from rights_ledger where external_id = p_rights_external_id))
      and exists (select 1 from rights_ledger l where l.id = qv.rights_id and l.withdrawn_at is null and l.review_expires_at >= current_date)
    returning qv.id)
  select count(*) into v_versions from u;
  insert into takedown_log (action, rights_external_id, pack_key, reason, actor, approver, affected_versions)
  values ('restore', p_rights_external_id, p_pack_key, 'restore', p_actor, p_approver, v_versions);
  return jsonb_build_object('restored', v_versions);
end $$;

create or replace function public.suspend_content(p_rights_external_id text, p_pack_key text, p_reason text, p_actor text)
returns jsonb language sql security invoker set search_path = public, private as $$ select private.suspend_content($1, $2, $3, $4); $$;
create or replace function public.restore_content(p_rights_external_id text, p_pack_key text, p_actor text, p_approver text)
returns jsonb language sql security invoker set search_path = public, private as $$ select private.restore_content($1, $2, $3, $4); $$;

revoke all on function private.suspend_content(text, text, text, text), private.restore_content(text, text, text, text),
  public.suspend_content(text, text, text, text), public.restore_content(text, text, text, text) from public, anon, authenticated;
grant execute on function private.suspend_content(text, text, text, text), private.restore_content(text, text, text, text),
  public.suspend_content(text, text, text, text), public.restore_content(text, text, text, text) to service_role;

-- Private media bucket: not public, no policies for anon or authenticated.
-- Reads happen only through server-issued short-lived signed URLs (service role).
insert into storage.buckets (id, name, public, file_size_limit)
values ('round-media', 'round-media', false, 5242880)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

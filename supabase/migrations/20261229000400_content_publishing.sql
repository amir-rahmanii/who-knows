-- CONTENT-001 / CONTENT-004: rights ledger and atomic, operator-only pack import.

create table private.rights_ledger (
  id uuid primary key default gen_random_uuid(),
  external_id text not null unique,
  owner text not null,
  provenance text not null check (provenance in ('original', 'licensed', 'public-domain')),
  evidence text not null,
  permitted_uses text[] not null check (cardinality(permitted_uses) > 0),
  territories text[] not null check (cardinality(territories) > 0),
  credit text not null,
  reviewed_at date not null,
  review_expires_at date not null,
  withdrawn_at timestamptz,
  created_at timestamptz not null default now(),
  check (review_expires_at >= reviewed_at)
);

alter table private.content_works add constraint content_works_kind_title_key unique (kind, title);

-- A work can carry many questions; identity is (pack_key, version) instead.
alter table private.question_versions drop constraint question_versions_work_id_version_key;

alter table private.question_versions
  add column pack_key text,
  add column content_hash text,
  add column rights_id uuid references private.rights_ledger(id),
  add column reviewed_by text,
  add column spoiler_level text check (spoiler_level in ('none', 'mild', 'major')),
  add column language text,
  add column source text;
create unique index question_versions_pack_key_version on private.question_versions(pack_key, version) where pack_key is not null;

alter table private.rights_ledger disable row level security;

-- Operator-only: executes as the table owner, granted to service_role alone.
create or replace function private.import_pack(p_pack jsonb, p_publish boolean, p_reviewer text)
returns jsonb language plpgsql security definer set search_path = private, public as $$
declare
  r jsonb; q jsonb; o jsonb;
  v_rights_id uuid; v_work_id uuid; v_version_id uuid; v_hash text; v_existing text;
  v_version int := (p_pack->>'packVersion')::int;
  v_created int := 0; v_unchanged int := 0; i int;
begin
  if p_publish and coalesce(trim(p_reviewer), '') = '' then
    raise exception 'publishing requires a reviewer';
  end if;

  for r in select * from jsonb_array_elements(p_pack->'rights') loop
    insert into rights_ledger (external_id, owner, provenance, evidence, permitted_uses, territories, credit, reviewed_at, review_expires_at, withdrawn_at)
    values (r->>'id', r->>'owner', r->>'provenance', r->>'evidence',
      array(select jsonb_array_elements_text(r->'permittedUses')),
      array(select jsonb_array_elements_text(r->'territories')),
      r->>'credit', (r->>'reviewedAt')::date, (r->>'reviewExpiresAt')::date,
      case when (r->>'withdrawn')::boolean then now() end)
    on conflict (external_id) do update set
      owner = excluded.owner, provenance = excluded.provenance, evidence = excluded.evidence,
      permitted_uses = excluded.permitted_uses, territories = excluded.territories, credit = excluded.credit,
      reviewed_at = excluded.reviewed_at, review_expires_at = excluded.review_expires_at,
      withdrawn_at = coalesce(rights_ledger.withdrawn_at, excluded.withdrawn_at);
  end loop;

  for q in select * from jsonb_array_elements(p_pack->'questions') loop
    select id into v_rights_id from rights_ledger
      where external_id = q->>'rightsId' and withdrawn_at is null and review_expires_at >= current_date;
    if v_rights_id is null then
      raise exception 'question %: rights grant missing, withdrawn or expired', q->>'key';
    end if;
    if jsonb_array_length(q->'options') <> 4 then
      raise exception 'question %: needs exactly four options', q->>'key';
    end if;
    if (select count(*) from jsonb_array_elements(q->'options') e where (e->>'correct')::boolean) <> 1 then
      raise exception 'question %: needs exactly one key', q->>'key';
    end if;

    v_hash := md5(q::text);
    select content_hash into v_existing from question_versions where pack_key = q->>'key' and version = v_version;
    if v_existing is not null then
      if v_existing <> v_hash then
        raise exception 'question % version % already imported with different content; bump packVersion', q->>'key', v_version;
      end if;
      v_unchanged := v_unchanged + 1;
      continue;
    end if;

    insert into content_works (title, aliases, kind)
    values (q->'work'->>'title', array(select jsonb_array_elements_text(q->'work'->'aliases')), q->'work'->>'kind')
    on conflict (kind, title) do update set aliases = excluded.aliases
    returning id into v_work_id;

    insert into question_versions (work_id, question_type, prompt, status, rights_reviewed_at, version, pack_key, content_hash, rights_id, reviewed_by, spoiler_level, language, source)
    values (v_work_id,
      case q->>'mode'
        when 'audio' then 'audio-recognition'
        when 'image' then 'image-recognition'
        when 'dialogue' then 'dialogue-recognition'
        when 'voice' then 'voice-recognition'
        else 'multiple-choice-trivia'
      end,
      case q->>'mode'
        when 'audio' then jsonb_build_object('kind', 'audio', 'mediaKey', q->>'mediaKey', 'provider', case when q->>'mediaProvider' = 'soundcloud' then 'soundcloud' end, 'mediaUrl', q->>'mediaUrl')
        when 'image' then jsonb_build_object('kind', 'image', 'mediaKey', q->>'mediaKey', 'alt', q->>'mediaAlt')
        when 'dialogue' then jsonb_build_object('kind', 'dialogue', 'mediaKey', q->>'mediaKey', 'transcript', q->>'transcript')
        when 'voice' then jsonb_build_object('kind', 'voice', 'mediaKey', q->>'mediaKey', 'transcript', q->>'transcript')
        when 'test-only' then jsonb_build_object('kind', 'test-only', 'text', q->>'prompt')
        else jsonb_build_object('kind', 'text', 'text', q->>'prompt', 'verificationNote', q->>'verificationNote')
      end,
      case when p_publish then 'published' else 'draft' end,
      case when p_publish then now() end,
      v_version, q->>'key', v_hash, v_rights_id,
      case when p_publish then p_reviewer end,
      q->>'spoilerLevel', q->>'language', q->>'source')
    returning id into v_version_id;

    i := 0;
    for o in select * from jsonb_array_elements(q->'options') loop
      insert into question_options (question_version_id, label, position, is_correct)
      values (v_version_id, o->>'label', i, (o->>'correct')::boolean);
      i := i + 1;
    end loop;
    v_created := v_created + 1;
  end loop;

  return jsonb_build_object('created', v_created, 'unchanged', v_unchanged, 'published', p_publish);
end $$;

create or replace function private.retire_pack_version(p_version int, p_pack_key text default null)
returns integer language sql security definer set search_path = private, public as $$
  with u as (
    update question_versions set status = 'retired'
    where version = p_version and pack_key is not null and (p_pack_key is null or pack_key = p_pack_key) and status <> 'retired'
    returning 1)
  select count(*)::int from u;
$$;

create or replace function public.import_pack(p_pack jsonb, p_publish boolean default false, p_reviewer text default null)
returns jsonb language sql security invoker set search_path = public, private as $$
  select private.import_pack($1, $2, $3);
$$;
create or replace function public.retire_pack_version(p_version int, p_pack_key text default null)
returns integer language sql security invoker set search_path = public, private as $$
  select private.retire_pack_version($1, $2);
$$;

revoke all on function private.import_pack(jsonb, boolean, text), private.retire_pack_version(int, text) from public, anon, authenticated;
revoke all on function public.import_pack(jsonb, boolean, text), public.retire_pack_version(int, text) from public, anon, authenticated;
grant usage on schema private to service_role;
grant execute on function private.import_pack(jsonb, boolean, text), private.retire_pack_version(int, text) to service_role;
grant execute on function public.import_pack(jsonb, boolean, text), public.retire_pack_version(int, text) to service_role;

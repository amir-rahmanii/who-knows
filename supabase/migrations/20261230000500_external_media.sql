-- External (hotlinked) media, kept apart from question rows, and audio questions in the match draw.

alter table private.rights_ledger drop constraint rights_ledger_provenance_check;
alter table private.rights_ledger add constraint rights_ledger_provenance_check
  check (provenance in ('original', 'licensed', 'public-domain', 'third-party-stream'));

-- themeType (opening/ending), difficulty, song, artists. Content type itself stays in question_type.
alter table private.question_versions add column metadata jsonb not null default '{}';

create table private.media_assets (
  key text primary key,
  url text not null check (url like 'https://%'),
  mime text not null,
  video_url text,
  video_mime text,
  video_resolution integer,
  source_url text not null,
  rights_id uuid not null references private.rights_ledger(id),
  updated_at timestamptz not null default now()
);
alter table private.media_assets enable row level security;
revoke all on private.media_assets from public, anon, authenticated;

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

  for r in select * from jsonb_array_elements(coalesce(p_pack->'media', '[]'::jsonb)) loop
    select id into v_rights_id from rights_ledger where external_id = r->>'rightsId';
    insert into media_assets (key, url, mime, video_url, video_mime, video_resolution, source_url, rights_id)
    values (r->>'key', r->>'url', r->>'mime', r->>'videoUrl', r->>'videoMime', (r->>'videoResolution')::int, r->>'sourceUrl', v_rights_id)
    on conflict (key) do update set url = excluded.url, mime = excluded.mime, video_url = excluded.video_url,
      video_mime = excluded.video_mime, video_resolution = excluded.video_resolution,
      source_url = excluded.source_url, rights_id = excluded.rights_id, updated_at = now();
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
      if p_publish then
        update question_versions set status = 'published', rights_reviewed_at = now(), reviewed_by = p_reviewer
        where pack_key = q->>'key' and version = v_version and status = 'draft';
      end if;
      v_unchanged := v_unchanged + 1;
      continue;
    end if;

    insert into content_works (title, aliases, kind)
    values (q->'work'->>'title', array(select jsonb_array_elements_text(q->'work'->'aliases')), q->'work'->>'kind')
    on conflict (kind, title) do update set aliases = excluded.aliases
    returning id into v_work_id;

    insert into question_versions (work_id, question_type, prompt, status, rights_reviewed_at, version, pack_key, content_hash, rights_id, reviewed_by, spoiler_level, language, source, metadata)
    values (v_work_id,
      case q->>'mode'
        when 'audio' then 'audio-recognition'
        when 'image' then 'image-recognition'
        when 'dialogue' then 'dialogue-recognition'
        when 'voice' then 'voice-recognition'
        else 'multiple-choice-trivia'
      end,
      case q->>'mode'
        when 'audio' then jsonb_strip_nulls(jsonb_build_object('kind', 'audio', 'mediaKey', q->>'mediaKey', 'provider', case when q->>'mediaProvider' = 'soundcloud' then 'soundcloud' end, 'mediaUrl', q->>'mediaUrl', 'text', q->>'prompt', 'themeType', q->>'themeType'))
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
      q->>'spoilerLevel', q->>'language', q->>'source',
      coalesce(q->'metadata', '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object('themeType', q->>'themeType', 'difficulty', q->>'difficulty')))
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

create or replace function private.start_match(p_request_id uuid, p_room_id uuid, p_expected_revision bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
  v_hash text := md5(p_room_id::text || ':' || coalesce(p_expected_revision::text, ''));
  v_room public.rooms%rowtype;
  v_match private.matches%rowtype;
  v_prev record;
  v_now timestamptz;
  v_active integer; v_ready integer; v_disc integer; v_stale integer;
  v_pool uuid[]; v_match_id uuid; v_response jsonb;
begin
  if v_user is null then raise exception using errcode = '42501', message = 'Authentication required'; end if;
  if p_request_id is null then raise exception using errcode = '22023', message = 'Request ID is required'; end if;

  select response, payload_hash into v_prev from private.request_receipts
    where actor_id = v_user and request_id = p_request_id and operation = 'start_match';
  if found then
    if v_prev.payload_hash <> v_hash then raise exception using errcode = '22023', message = 'Request ID reused with a different payload'; end if;
    return v_prev.response;
  end if;

  select * into v_room from public.rooms where id = p_room_id for update;
  if v_room.id is null or v_room.status = 'expired' then return jsonb_build_object('ok', false, 'code', 'unavailable'); end if;
  if not private.is_room_host(p_room_id) then return jsonb_build_object('ok', false, 'code', 'not_host'); end if;

  -- Second concurrent start waits on the room lock, then lands here and gets the same match.
  if v_room.status in ('playing', 'finished') then
    select * into v_match from private.matches where room_id = p_room_id;
    return jsonb_build_object('ok', true, 'matchId', v_match.id, 'alreadyStarted', true);
  end if;

  perform private.reap_room(p_room_id);
  select * into v_room from public.rooms where id = p_room_id;
  if v_room.status <> 'lobby' then return jsonb_build_object('ok', false, 'code', 'unavailable'); end if;
  if v_room.revision <> p_expected_revision then return jsonb_build_object('ok', false, 'code', 'stale_revision'); end if;

  v_now := clock_timestamp();
  select count(*) filter (where status = 'active'),
         count(*) filter (where status = 'active' and ready),
         count(*) filter (where status = 'disconnected'),
         count(*) filter (where status = 'active' and last_seen_at < v_now - interval '20 seconds')
    into v_active, v_ready, v_disc, v_stale
    from public.room_seats where room_id = p_room_id;
  if v_active < 2 then return jsonb_build_object('ok', false, 'code', 'too_few'); end if;
  if v_active > 8 then return jsonb_build_object('ok', false, 'code', 'unavailable'); end if;
  if v_disc > 0 or v_stale > 0 then return jsonb_build_object('ok', false, 'code', 'stale_leases'); end if;
  if v_ready <> v_active then return jsonb_build_object('ok', false, 'code', 'not_ready'); end if;

  -- Sample without replacement from published, rights-valid, well-formed questions.
  select array_agg(id) into v_pool from (
    select qv.id from private.question_versions qv
    join private.rights_ledger l on l.id = qv.rights_id and l.withdrawn_at is null and l.review_expires_at >= current_date
    where qv.status = 'published'
      and (qv.question_type = 'multiple-choice-trivia'
        or (qv.question_type = 'audio-recognition'
          and exists (select 1 from private.media_assets m where m.key = qv.prompt->>'mediaKey')))
      and (select count(*) from private.question_options o where o.question_version_id = qv.id) = 4
      and (select count(*) from private.question_options o where o.question_version_id = qv.id and o.is_correct) = 1
    order by random() limit 10
  ) s;
  if coalesce(cardinality(v_pool), 0) < 10 then
    return jsonb_build_object('ok', false, 'code', 'pool_short', 'retryable', true);
  end if;

  insert into private.matches(room_id, phase, current_round, revision, phase_started_at, phase_deadline_at)
  values (p_room_id, 'countdown', 1, 0, v_now, v_now + interval '3 seconds') returning id into v_match_id;
  insert into private.match_players(match_id, seat_id, nickname)
    select v_match_id, id, nickname from public.room_seats where room_id = p_room_id and status = 'active';
  -- Timings are placeholders until each round opens.
  insert into private.match_rounds(match_id, ordinal, question_version_id, phase_started_at, answer_deadline_at, reveal_deadline_at)
    select v_match_id, o::smallint, v_pool[o], v_now + interval '3 seconds', v_now + interval '3 seconds', v_now + interval '3 seconds'
    from generate_series(1, 10) o;
  update public.rooms set status = 'playing', revision = revision + 1, last_activity_at = now(), expires_at = now() + interval '30 minutes'
    where id = p_room_id;

  v_response := jsonb_build_object('ok', true, 'matchId', v_match_id, 'revision', 0);
  insert into private.request_receipts(actor_id, request_id, operation, payload_hash, response)
  values (v_user, p_request_id, 'start_match', v_hash, v_response);
  return v_response;
end $$;

-- The base snapshot already limits the prompt to live rounds; this only resolves its media URL.
alter function private.room_snapshot(uuid) rename to room_snapshot_base;
revoke all on function private.room_snapshot_base(uuid) from public, anon, authenticated;

create function private.room_snapshot(p_room_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_snapshot jsonb := private.room_snapshot_base(p_room_id); v_url text;
begin
  select url into v_url from private.media_assets where key = v_snapshot #>> '{match,prompt,mediaKey}';
  if v_url is not null then
    v_snapshot := jsonb_set(v_snapshot, '{match,prompt,mediaUrl}', to_jsonb(v_url));
  end if;
  return v_snapshot;
end $$;
revoke all on function private.room_snapshot(uuid) from public, anon;
grant execute on function private.room_snapshot(uuid) to authenticated;

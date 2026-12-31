-- Each audio round gets one random 15-second clip, chosen on the server and shared by all players.

alter table private.media_assets add column duration_seconds numeric(8,3) check (duration_seconds > 0);
-- On the round, not the question: a new match picks a new clip for the same song.
alter table private.match_rounds add column clip_start_seconds numeric(8,3) check (clip_start_seconds >= 0);

-- Runs once per round row, inside start_match, so refreshes and races cannot pick a second clip.
create function private.pick_round_clip()
returns trigger language plpgsql set search_path = '' as $$
declare v_duration numeric;
begin
  select m.duration_seconds into v_duration
    from private.question_versions qv
    join private.media_assets m on m.key = qv.prompt->>'mediaKey'
    where qv.id = new.question_version_id;
  -- 15s clip plus 1s clear of the end, where themes usually fade out.
  if v_duration >= 16 then
    new.clip_start_seconds := round((random() * (v_duration - 16))::numeric, 3);
  end if;
  return new;
end $$;
revoke all on function private.pick_round_clip() from public, anon, authenticated;
create trigger match_rounds_clip before insert on private.match_rounds
  for each row execute function private.pick_round_clip();

-- Patch the two existing functions in place. Each replacement must match, or the migration fails.
create function pg_temp.patch(p_function regprocedure, p_old text, p_new text)
returns void language plpgsql as $$
declare v_definition text := pg_get_functiondef(p_function);
begin
  if position(p_old in v_definition) = 0 then raise exception 'patch text not found in %: %', p_function, p_old; end if;
  execute replace(v_definition, p_old, p_new);
end $$;

-- A song is drawn only when its track is long enough for a clip.
select pg_temp.patch('private.start_match(uuid, uuid, bigint)',
  $q$where m.key = qv.prompt->>'mediaKey')$q$,
  $q$where m.key = qv.prompt->>'mediaKey' and m.duration_seconds >= 16)$q$);

-- Import stores the track length; a re-import without one keeps the old value.
select pg_temp.patch('private.import_pack(jsonb, boolean, text)',
  $q$video_resolution, source_url, rights_id)$q$,
  $q$video_resolution, source_url, rights_id, duration_seconds)$q$);
select pg_temp.patch('private.import_pack(jsonb, boolean, text)',
  $q$r->>'sourceUrl', v_rights_id)$q$,
  $q$r->>'sourceUrl', v_rights_id, (r->>'durationSeconds')::numeric)$q$);
select pg_temp.patch('private.import_pack(jsonb, boolean, text)',
  $q$rights_id = excluded.rights_id, updated_at = now();$q$,
  $q$rights_id = excluded.rights_id,
      duration_seconds = coalesce(excluded.duration_seconds, media_assets.duration_seconds), updated_at = now();$q$);

create or replace function private.room_snapshot(p_room_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_snapshot jsonb := private.room_snapshot_base(p_room_id); v_prompt jsonb; v_clip numeric; v_url text; v_duration numeric;
begin
  -- A null prompt means the round is not live or is suspended; leave it hidden.
  if v_snapshot #>> '{match,prompt}' is null then return v_snapshot; end if;

  select qv.prompt - 'verificationNote', r.clip_start_seconds into v_prompt, v_clip
    from private.match_rounds r
    join private.question_versions qv on qv.id = r.question_version_id
    where r.match_id = (v_snapshot #>> '{match,id}')::uuid and r.ordinal = (v_snapshot #>> '{match,round}')::smallint;

  select url, duration_seconds into v_url, v_duration from private.media_assets where key = v_prompt->>'mediaKey';
  if v_url is not null then
    v_prompt := v_prompt || jsonb_build_object('mediaUrl', v_url);
  end if;
  -- Send times only while they still fit the track (the media source can be replaced).
  if v_clip + 15 <= v_duration then
    v_prompt := v_prompt || jsonb_build_object('startTime', v_clip, 'endTime', v_clip + 15);
  end if;
  return jsonb_set(v_snapshot, '{match,prompt}', v_prompt);
end $$;

-- The hosted snapshot function returned only the prompt text, so media prompts rendered as plain text.
-- Send the whole stored prompt (minus authoring notes) whenever the base snapshot shows one.
create or replace function private.room_snapshot(p_room_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_snapshot jsonb := private.room_snapshot_base(p_room_id); v_prompt jsonb; v_url text;
begin
  -- A null prompt means the round is not live or is suspended; leave it hidden.
  if v_snapshot #>> '{match,prompt}' is null then return v_snapshot; end if;

  select qv.prompt - 'verificationNote' into v_prompt
    from private.match_rounds r
    join private.question_versions qv on qv.id = r.question_version_id
    where r.match_id = (v_snapshot #>> '{match,id}')::uuid and r.ordinal = (v_snapshot #>> '{match,round}')::smallint;

  select url into v_url from private.media_assets where key = v_prompt->>'mediaKey';
  if v_url is not null then
    v_prompt := v_prompt || jsonb_build_object('mediaUrl', v_url);
  end if;
  return jsonb_set(v_snapshot, '{match,prompt}', v_prompt);
end $$;

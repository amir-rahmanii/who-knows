-- Authorize background loading of only the current or immediately next clip.
create or replace function public.room_clip_preload(p_room_id uuid, p_round smallint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
  v_match private.matches%rowtype;
  v_round private.match_rounds%rowtype;
  v_prompt jsonb;
  v_url text;
begin
  if v_user is null or not private.is_room_member(p_room_id) then
    raise exception using errcode = '42501', message = 'Room membership required';
  end if;

  select * into v_match from private.matches where room_id = p_room_id;
  if v_match.id is null or v_match.phase not in ('countdown', 'answering', 'reveal') then
    return null;
  end if;
  if p_round <> v_match.current_round and p_round <> v_match.current_round + 1 then
    return null;
  end if;
  if v_match.phase = 'countdown' and p_round <> v_match.current_round then
    return null;
  end if;

  select * into v_round
    from private.match_rounds
    where match_id = v_match.id and ordinal = p_round;
  if v_round.id is null then return null; end if;

  select qv.prompt into v_prompt
    from private.question_versions qv
    where qv.id = v_round.question_version_id and qv.status <> 'suspended';
  select url into v_url from private.media_assets where key = v_prompt->>'mediaKey';
  if v_url is null or v_round.clip_start_seconds is null then return null; end if;

  return jsonb_build_object(
    'matchId', v_match.id,
    'round', p_round,
    'mediaUrl', v_url,
    'startTime', v_round.clip_start_seconds,
    'endTime', v_round.clip_start_seconds + 15
  );
end $$;

revoke all on function public.room_clip_preload(uuid, smallint) from public, anon, authenticated;
grant execute on function public.room_clip_preload(uuid, smallint) to authenticated;

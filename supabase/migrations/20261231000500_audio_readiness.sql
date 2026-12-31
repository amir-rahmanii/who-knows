-- A round may open only after every player has downloaded its audio clip,
-- with a bounded preparation timeout for unavailable clients.
alter table private.match_players add column audio_ready_round smallint;

create or replace function public.mark_audio_ready(p_room_id uuid, p_round smallint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
  v_match private.matches%rowtype;
  v_seat uuid;
begin
  if v_user is null or not private.is_room_member(p_room_id) then
    raise exception using errcode = '42501', message = 'Room membership required';
  end if;
  select * into v_match from private.matches where room_id = p_room_id;
  if v_match.id is null or v_match.phase <> 'countdown' or p_round <> v_match.current_round then
    return jsonb_build_object('ok', false, 'code', 'not_preparing');
  end if;
  select id into v_seat from public.room_seats where room_id = p_room_id and user_id = v_user and status = 'active';
  if v_seat is null then
    raise exception using errcode = '42501', message = 'Active room seat required';
  end if;
  update private.match_players set audio_ready_round = p_round where match_id = v_match.id and seat_id = v_seat;
  update public.rooms set revision = revision + 1, last_activity_at = now() where id = p_room_id;
  return jsonb_build_object('ok', true, 'round', p_round);
end $$;

revoke all on function public.mark_audio_ready(uuid, smallint) from public, anon, authenticated;
grant execute on function public.mark_audio_ready(uuid, smallint) to authenticated;

do $$
declare
  v_definition text := pg_get_functiondef('private.advance_match(uuid,bigint)'::regprocedure);
  v_target text;
begin
  v_target := 'v_now timestamptz; v_phase public.match_phase; v_rev bigint;';
  if position(v_target in v_definition) = 0 then raise exception 'Missing advance declaration'; end if;
  v_definition := replace(v_definition, v_target,
    'v_now timestamptz; v_phase public.match_phase; v_rev bigint; v_audio boolean; v_ready integer; v_players integer;');

  v_target := 'select * into v_r from private.match_rounds where match_id = v_m.id and ordinal = v_m.current_round for update;';
  if position(v_target in v_definition) = 0 then raise exception 'Missing advance round lookup'; end if;
  v_definition := replace(v_definition, v_target, v_target || E'\n\n  select (qv.prompt->>''kind'') = ''audio'' into v_audio from private.question_versions qv where qv.id = v_r.question_version_id;\n  select count(*) into v_players from private.match_players where match_id = v_m.id;\n  select count(*) filter (where audio_ready_round = v_m.current_round) into v_ready from private.match_players where match_id = v_m.id;');

  v_target := 'if v_m.phase = ''countdown'' then';
  if position(v_target in v_definition) = 0 then raise exception 'Missing countdown branch'; end if;
  v_definition := replace(v_definition, v_target, $q$if v_m.phase = 'countdown' then
    if v_audio and v_ready < v_players and v_now < v_m.phase_started_at + interval '8 seconds' then
      update private.matches
        set phase_deadline_at = least(v_m.phase_started_at + interval '8 seconds', v_now + interval '500 milliseconds'),
            revision = revision + 1
        where id = v_m.id
        returning revision into v_rev;
      return jsonb_build_object('ok', true, 'advanced', false, 'reason', 'audio_preparing', 'revision', v_rev);
    end if;$q$);
  execute v_definition;
end $$;

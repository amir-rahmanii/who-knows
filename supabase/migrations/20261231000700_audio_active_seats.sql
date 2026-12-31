-- Readiness is a barrier for active seats. A disconnected seat is shown in the
-- UI, but cannot hold the room indefinitely while it is away.
do $$
declare
  v_definition text;
  v_target text;
begin
  v_definition := pg_get_functiondef('private.advance_match(uuid,bigint)'::regprocedure);
  v_target := 'select count(*) into v_players from private.match_players where match_id = v_m.id;';
  if position(v_target in v_definition) = 0 then raise exception 'Missing active-player count'; end if;
  v_definition := replace(v_definition, v_target,
    'select count(*) into v_players from private.match_players mp join public.room_seats s on s.id = mp.seat_id and s.status = ''active'' where mp.match_id = v_m.id;');
  v_target := 'select count(*) filter (where audio_ready_round = v_m.current_round) into v_ready from private.match_players where match_id = v_m.id;';
  if position(v_target in v_definition) = 0 then raise exception 'Missing active-ready count'; end if;
  v_definition := replace(v_definition, v_target,
    'select count(*) filter (where mp.audio_ready_round = v_m.current_round) into v_ready from private.match_players mp join public.room_seats s on s.id = mp.seat_id and s.status = ''active'' where mp.match_id = v_m.id;');
  execute v_definition;

  v_definition := pg_get_functiondef('public.update_audio_state(uuid,smallint,text)'::regprocedure);
  v_target := 'select count(*) into v_players from private.match_players where match_id = v_match.id;';
  if position(v_target in v_definition) = 0 then raise exception 'Missing update active-player count'; end if;
  v_definition := replace(v_definition, v_target,
    'select count(*) into v_players from private.match_players mp join public.room_seats s on s.id = mp.seat_id and s.status = ''active'' where mp.match_id = v_match.id;');
  v_target := E'select count(*) filter (where audio_state = ''ready'' and audio_state_round = p_round)\n      into v_ready from private.match_players where match_id = v_match.id;';
  if position(v_target in v_definition) = 0 then raise exception 'Missing update active-ready count'; end if;
  v_definition := replace(v_definition, v_target,
    'select count(*) filter (where mp.audio_state = ''ready'' and mp.audio_state_round = p_round) into v_ready from private.match_players mp join public.room_seats s on s.id = mp.seat_id and s.status = ''active'' where mp.match_id = v_match.id;');
  execute v_definition;
end $$;

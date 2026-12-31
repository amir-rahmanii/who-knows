-- audio_ready_at was written but never read by the server or client.
alter table private.matches drop column if exists audio_ready_at;

do $$
declare
  v_definition text := pg_get_functiondef('public.update_audio_state(uuid,smallint,text)'::regprocedure);
  v_target text := 'set audio_ready_at = coalesce(audio_ready_at, clock_timestamp()),
            phase_deadline_at = greatest(phase_deadline_at, clock_timestamp() + interval ''3 seconds'')';
begin
  if position(v_target in v_definition) = 0 then raise exception 'Missing unused audio_ready_at assignment'; end if;
  v_definition := replace(v_definition, v_target,
    'set phase_deadline_at = greatest(phase_deadline_at, clock_timestamp() + interval ''3 seconds'')');
  execute v_definition;
end $$;

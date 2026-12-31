-- Players who click ready at the same moment must not reject each other.
-- set_ready changes only the caller's own seat, under the room lock, to an explicit value, so a room
-- revision that moved in the meantime cannot make the write wrong. start_match still checks the revision.
do $$
declare
  v_function regprocedure := 'private.set_ready(uuid, uuid, boolean, bigint)';
  v_definition text := pg_get_functiondef(v_function);
  v_patched text := regexp_replace(v_definition, '\n[^\n]*v_room\.revision <> p_expected_revision[^\n]*', '');
begin
  if v_patched = v_definition then raise exception 'revision check not found in %', v_function; end if;
  execute v_patched;
end $$;

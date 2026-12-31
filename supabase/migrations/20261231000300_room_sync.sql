-- Let the 10s heartbeat double as a missed-Broadcast detector. The revision is
-- read after reaping, lease restore and host transfer, under the room row lock
-- that reap_room takes, so it covers every change made by this call.
do $$
declare
  v_function regprocedure := 'private.heartbeat_room(uuid,uuid)';
  v_definition text := pg_get_functiondef(v_function);
  v_target text := $q$'serverTime', now());$q$;
begin
  if position(v_target in v_definition) = 0 then raise exception 'Missing patch target in %', v_function; end if;
  execute replace(v_definition, v_target,
    $q$'serverTime', now(), 'revision', (select revision from public.rooms where id = p_room_id));$q$);
end $$;

-- An answer is visible only to its owner, so it must not make the whole room
-- re-read. The submitting tab reads explicitly. The owner's other tabs catch up
-- on focus, at the next poll, or at the reveal transition.
do $$
declare
  v_function regprocedure := 'private.submit_answer(uuid,uuid,smallint,uuid)';
  v_definition text := pg_get_functiondef(v_function);
  v_target text := 'update public.rooms set revision=revision+1 where id=p_room_id;';
begin
  if position(v_target in v_definition) = 0 then raise exception 'Missing patch target in %', v_function; end if;
  execute replace(v_definition, v_target, '');
end $$;

-- A takedown voids matches, so it must move the room revision clients compare.
-- Lock rooms first: advance_match takes the room lock before the match lock.
do $$
declare
  v_function regprocedure := 'private.suspend_content(text,text,text,text)';
  v_definition text := pg_get_functiondef(v_function);
  v_update text := 'with m as (';
  v_count text := 'select count(*) into v_voided from m;';
begin
  if position(v_update in v_definition) = 0 or position(v_count in v_definition) = 0 then
    raise exception 'Missing patch target in %', v_function;
  end if;
  v_definition := replace(v_definition, v_update,
    $q$perform 1 from rooms where id in (select room_id from matches where phase in ('countdown', 'answering', 'reveal'))
    order by id for update;

  with m as ($q$);
  execute replace(v_definition, v_count,
    $q$, bumped as (update rooms set revision = revision + 1 where id in (select room_id from m))
  select count(*) into v_voided from m;$q$);
end $$;

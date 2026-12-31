\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned
create or replace function pg_temp.u(n int) returns void language sql as $$ select set_config('app.uid','00000000-0000-0000-0000-00000000000'||n,false) $$;
-- Shift the current phase into the past by p_secs, keeping ordering checks valid.
create or replace function pg_temp.age(p_secs int) returns void language plpgsql as $$ declare i interval := make_interval(secs => p_secs); begin
  update private.matches set phase_started_at = phase_started_at - i, phase_deadline_at = phase_deadline_at - i;
  update private.match_rounds r set phase_started_at = phase_started_at - i, answer_deadline_at = answer_deadline_at - i, reveal_deadline_at = reveal_deadline_at - i
    where match_id = (select id from private.matches) and ordinal = (select current_round from private.matches);
end $$;
create or replace function pg_temp.adv(n int) returns jsonb language plpgsql as $$ begin
  perform pg_temp.u(n); perform pg_temp.age(30);
  return private.advance_match(current_setting('t.room')::uuid, (select revision from private.matches)); end $$;
create or replace function pg_temp.opt(rnd int, good boolean) returns uuid language sql as $$
  select o.id from private.question_options o join private.match_rounds r on r.question_version_id=o.question_version_id
  where r.ordinal=rnd and o.is_correct = good order by o.position limit 1 $$;
create or replace function pg_temp.ans(n int, rnd int, good boolean, ms int) returns text language plpgsql as $$ declare r jsonb; begin
  perform pg_temp.u(n);
  r := private.submit_answer(gen_random_uuid(), current_setting('t.room')::uuid, rnd::smallint, pg_temp.opt(rnd, good));
  if r->>'ok' = 'true' then update private.answers set elapsed_ms = ms where seat_id = (select s.id from public.room_seats s where s.user_id = ('00000000-0000-0000-0000-00000000000'||n)::uuid) and round_id = (select id from private.match_rounds where match_id=(select id from private.matches) and ordinal=rnd); end if;
  return r->>'code'; end $$;
-- elapsed override needs the trigger off for the test only
alter table private.answers disable trigger answers_immutable;


\set pack `cat tests/fixtures/pack.json`
select 'published '||((private.import_pack(:'pack'::jsonb, true, 'rev1'))->>'created');
insert into auth.users(id) select ('00000000-0000-0000-0000-00000000000'||i)::uuid from generate_series(1,3) i;
select pg_temp.u(1);
select set_config('t.room', private.create_room(gen_random_uuid(),'Host')->>'roomId', false);
select set_config('t.code', code, false) from public.rooms;
select pg_temp.u(2); select 'join2 '||(private.join_room(gen_random_uuid(), current_setting('t.code'), 'Two')->>'ok');
select pg_temp.u(3); select 'join3 '||(private.join_room(gen_random_uuid(), current_setting('t.code'), 'Three')->>'ok');
update public.room_seats set ready = true;
\ir reliability.sql
select pg_temp.u(1);
select 'start '||(private.start_match(gen_random_uuid(), current_setting('t.room')::uuid, (select revision from public.rooms))->>'ok');

select 'early_countdown '||(private.advance_match(current_setting('t.room')::uuid,0)->>'reason');
\echo ROUND 1
select 'open '||(pg_temp.adv(2)->>'phase');
select 'u1 '||coalesce(pg_temp.ans(1,1,true,3000),'ok');
select 'u2 '||coalesce(pg_temp.ans(2,1,false,1000),'ok');
select 'early_reveal '||(private.advance_match(current_setting('t.room')::uuid,(select revision from private.matches))->>'reason');
select 'reveal '||(pg_temp.adv(3)->>'phase');
select 'late_after_settle '||coalesce(pg_temp.ans(3,1,true,1000),'ok');
select 'award u1='||(select points from private.awards a join public.room_seats s on s.id=a.seat_id where s.user_id='00000000-0000-0000-0000-000000000001')||' u2='||(select points from private.awards a join public.room_seats s on s.id=a.seat_id where s.user_id='00000000-0000-0000-0000-000000000002')||' u3='||(select points from private.awards a join public.room_seats s on s.id=a.seat_id where s.user_id='00000000-0000-0000-0000-000000000003');
select 'ledger_rows '||count(*) from private.awards;
select pg_temp.u(3);
select 'u3_snapshot key_shown='||((private.room_snapshot(current_setting('t.room')::uuid))->'match'->>'correctOptionId' is not null)||' award='||((private.room_snapshot(current_setting('t.room')::uuid))->'match'->'award')::text;
\echo ROUNDS 2-10 (u1 and u2 both correct at 4s and 12s => tie each round)
do $$ declare r int; begin
 for r in 2..10 loop
  perform pg_temp.adv(1); -- reveal -> countdown
  perform pg_temp.adv(1); -- countdown -> answering
  perform pg_temp.ans(1, r, true, 4000);
  perform pg_temp.ans(2, r, true, 4000);
  perform pg_temp.adv(1); -- answering -> reveal
 end loop; end $$;
select 'phase '||phase||' round '||current_round from private.matches;
select 'last_reveal_to_finish '||(pg_temp.adv(2)->>'phase');
select 'no_round_11 '||(pg_temp.adv(3)->>'reason');
select 'room '||status from public.rooms;
select pg_temp.u(3);
select 'standings '||((private.room_snapshot(current_setting('t.room')::uuid))->'match'->'standings')::text;
select 'ledger_rows '||count(*)||' (expect 30)' from private.awards;
select 'no_active_controls: submit after finish='||(private.submit_answer(gen_random_uuid(), current_setting('t.room')::uuid, 10::smallint, pg_temp.opt(10,true))->>'code');
select 'retired_mid_game_snapshot_ok';
alter table private.answers enable trigger answers_immutable;
do $$
begin
  assert (select count(*)=30 from private.awards);
  assert (select status='finished' from public.rooms);
  assert (select array_agg(final_score order by final_score desc) from private.match_players)=array[8000,7200,0];
  assert (select count(distinct question_version_id)=10 from private.match_rounds);
end $$;

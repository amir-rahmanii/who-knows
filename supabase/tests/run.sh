#!/usr/bin/env bash
# Runs migrations plus the game engine scenario against a throwaway local Postgres. No Docker, no Supabase.
# usage: supabase/tests/run.sh   (from repo root; needs postgres binaries on PATH)
set -euo pipefail
DIR=$(mktemp -d)
trap 'pg_ctl -D "$DIR/data" -m fast stop >/dev/null 2>&1 || true; rm -rf "$DIR"' EXIT
initdb -D "$DIR/data" -A trust -U postgres >/dev/null
pg_ctl -D "$DIR/data" -o "-c listen_addresses='' -c wal_level=logical -p 54998 -k $DIR" -l "$DIR/log" -w start >/dev/null
P="psql -h $DIR -p 54998 -U postgres -X -v ON_ERROR_STOP=1 -q"
$P -c "create database t"
P="$P -d t"
$P -v ON_ERROR_STOP=1 -f supabase/tests/auth_stub.sql
for f in supabase/migrations/*.sql; do $P -v ON_ERROR_STOP=1 -f "$f" >/dev/null; done
$P -f supabase/tests/game_engine.sql
# Exercise the public RPCs in competing authenticated sessions.
sql() { $P -Atc "$1"; }
player() { sql "set role authenticated; set app.uid='00000000-0000-0000-0000-00000000000$1'; select $2"; }
race() {
  player "$1" "$2" >"$DIR/a" & local a=$!
  player "$3" "$4" >"$DIR/b" & local b=$!
  wait "$a"
  wait "$b"
  grep -qx true "$DIR/a"
  grep -qx true "$DIR/b"
}
sql "insert into private.media_assets(key,url,mime,source_url,rights_id,duration_seconds)
  select 'fixture','https://example.invalid/test','audio/ogg','fixture',id,90 from private.rights_ledger limit 1;
  update private.question_versions set question_type='audio-recognition',
    prompt=jsonb_build_object('kind','audio','mediaKey','fixture');"
create="public.create_room('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Host')->>'ok'"
race 1 "$create" 1 "$create"
room=$(sql "select id from public.rooms where status='lobby'")
code=$(sql "select code from public.rooms where id='$room'")
race 2 "public.join_room(gen_random_uuid(),'$code','Two')->>'ok'" 3 "public.join_room(gen_random_uuid(),'$code','Three')->>'ok'"
ready="public.set_ready(gen_random_uuid(),'$room',true,2)->>'ready'"
race 2 "$ready" 3 "$ready"
player 1 "$ready" | grep -qx true
start="public.start_match(gen_random_uuid(),'$room',5)->>'ok'"
race 1 "$start" 1 "$start"
sql "update private.matches set phase_started_at=now()-interval '4s',phase_deadline_at=now()-interval '1s' where room_id='$room'"
advance="public.advance_match('$room',0)->>'ok'"
race 2 "$advance" 3 "$advance"
option=$(player 1 "public.room_snapshot('$room')#>>'{match,options,0,id}'")
answer="public.submit_answer('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','$room',1::smallint,'$option')->>'ok'"
race 2 "$answer" 2 "$answer"
pg_ctl -D "$DIR/data" -m fast -l "$DIR/log" -w restart >/dev/null
$P -v room="$room" -f supabase/tests/recovery.sql
$P -f supabase/tests/sync.sql

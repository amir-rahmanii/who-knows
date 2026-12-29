#!/usr/bin/env bash
# Runs migrations plus the game engine scenario against a throwaway local Postgres. No Docker, no Supabase.
# usage: supabase/tests/run.sh   (from repo root; needs postgres binaries on PATH)
set -euo pipefail
DIR=$(mktemp -d)
trap 'pg_ctl -D "$DIR/data" -m fast stop >/dev/null 2>&1 || true; rm -rf "$DIR"' EXIT
initdb -D "$DIR/data" -A trust -U postgres >/dev/null
pg_ctl -D "$DIR/data" -o "-p 54998 -k $DIR" -l "$DIR/log" -w start >/dev/null
P="psql -h $DIR -p 54998 -U postgres -q"
$P -c "create database t"
P="$P -d t"
$P -v ON_ERROR_STOP=1 -f supabase/tests/auth_stub.sql
for f in supabase/migrations/*.sql; do $P -v ON_ERROR_STOP=1 -f "$f" 2>&1 | grep -v NOTICE || true; done
$P -f supabase/tests/game_engine.sql

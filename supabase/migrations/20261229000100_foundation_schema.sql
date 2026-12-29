create extension if not exists pgcrypto;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create type public.room_status as enum ('lobby', 'playing', 'finished', 'expired');
create type public.seat_role as enum ('host', 'guest');
create type public.seat_status as enum ('active', 'disconnected', 'left');
create type public.match_phase as enum ('countdown', 'answering', 'reveal', 'finished', 'void');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nickname text not null check (char_length(btrim(nickname)) between 2 and 24),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null check (code ~ '^[0-9]{6}$'),
  owner_user_id uuid not null references auth.users(id),
  host_seat_id uuid,
  status public.room_status not null default 'lobby',
  settings jsonb not null default jsonb_build_object(
    'mode', 'anime-series-quiz',
    'rounds', 10,
    'secondsPerQuestion', 15,
    'choicesPerQuestion', 4
  ),
  revision bigint not null default 0 check (revision >= 0),
  last_activity_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 minutes'),
  unique (id, owner_user_id)
);

create unique index rooms_active_code_key on public.rooms (code)
where status in ('lobby', 'playing');

create table public.room_seats (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  nickname text not null check (char_length(btrim(nickname)) between 2 and 24),
  role public.seat_role not null default 'guest',
  status public.seat_status not null default 'active',
  ready boolean not null default false,
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  disconnected_at timestamptz,
  unique (room_id, user_id)
);

alter table public.rooms
  add constraint rooms_host_seat_fk foreign key (host_seat_id) references public.room_seats(id) deferrable initially deferred;

create index room_seats_room_idx on public.room_seats(room_id, joined_at);
create index room_seats_user_idx on public.room_seats(user_id);

create table private.content_works (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  aliases text[] not null default '{}',
  kind text not null check (kind in ('anime', 'series', 'character', 'fact')),
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create table private.question_versions (
  id uuid primary key default gen_random_uuid(),
  work_id uuid references private.content_works(id),
  question_type text not null check (question_type in ('multiple-choice-trivia', 'audio-recognition', 'image-recognition', 'voice-recognition', 'dialogue-recognition')),
  prompt jsonb not null,
  status text not null default 'draft' check (status in ('draft', 'published', 'retired')),
  rights_reviewed_at timestamptz,
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  unique (work_id, version)
);

create table private.question_options (
  id uuid primary key default gen_random_uuid(),
  question_version_id uuid not null references private.question_versions(id) on delete cascade,
  label text not null,
  target_id uuid references private.content_works(id),
  position smallint not null check (position between 0 and 3),
  is_correct boolean not null default false,
  unique (question_version_id, position),
  unique (question_version_id, id)
);

create unique index one_published_answer_key on private.question_options(question_version_id)
where is_correct;

create table private.matches (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null unique references public.rooms(id) on delete cascade,
  phase public.match_phase not null default 'countdown',
  rules_version text not null default 'mvp-v1',
  current_round smallint not null default 0 check (current_round >= 0 and current_round <= 10),
  revision bigint not null default 0 check (revision >= 0),
  phase_started_at timestamptz not null,
  phase_deadline_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (phase_deadline_at >= phase_started_at)
);

create table private.match_players (
  match_id uuid not null references private.matches(id) on delete cascade,
  seat_id uuid not null references public.room_seats(id),
  nickname text not null,
  final_score integer not null default 0 check (final_score >= 0),
  primary key (match_id, seat_id)
);

create table private.match_rounds (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references private.matches(id) on delete cascade,
  ordinal smallint not null check (ordinal between 1 and 10),
  question_version_id uuid not null references private.question_versions(id),
  phase_started_at timestamptz not null,
  answer_deadline_at timestamptz not null,
  reveal_deadline_at timestamptz not null,
  settled_at timestamptz,
  unique (match_id, ordinal),
  unique (match_id, id),
  check (answer_deadline_at >= phase_started_at),
  check (reveal_deadline_at >= answer_deadline_at)
);

create table private.answers (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null,
  match_id uuid not null,
  seat_id uuid not null,
  option_id uuid not null,
  request_id uuid not null,
  submitted_at timestamptz not null default now(),
  elapsed_ms integer not null check (elapsed_ms >= 0),
  unique (round_id, seat_id),
  unique (seat_id, request_id),
  foreign key (match_id, round_id) references private.match_rounds(match_id, id),
  foreign key (match_id, seat_id) references private.match_players(match_id, seat_id)
);

create table private.awards (
  round_id uuid not null,
  match_id uuid not null,
  seat_id uuid not null,
  points integer not null default 0 check (points >= 0),
  correct boolean not null,
  created_at timestamptz not null default now(),
  primary key (round_id, seat_id),
  foreign key (match_id, round_id) references private.match_rounds(match_id, id),
  foreign key (match_id, seat_id) references private.match_players(match_id, seat_id)
);

create table private.request_receipts (
  actor_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  operation text not null,
  payload_hash text not null,
  response jsonb not null,
  created_at timestamptz not null default now(),
  primary key (actor_id, request_id)
);

create index matches_room_idx on private.matches(room_id);
create index rounds_match_idx on private.match_rounds(match_id, ordinal);
create index answers_round_idx on private.answers(round_id);

alter table public.profiles enable row level security;
alter table public.rooms enable row level security;
alter table public.room_seats enable row level security;
alter table private.content_works enable row level security;
alter table private.question_versions enable row level security;
alter table private.question_options enable row level security;
alter table private.matches enable row level security;
alter table private.match_players enable row level security;
alter table private.match_rounds enable row level security;
alter table private.answers enable row level security;
alter table private.awards enable row level security;
alter table private.request_receipts enable row level security;

create or replace function private.is_room_member(p_room_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.room_seats
    where room_id = p_room_id
      and user_id = (select auth.uid())
      and status in ('active', 'disconnected')
  );
$$;

create or replace function private.is_room_host(p_room_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.room_seats s
    join public.rooms r on r.host_seat_id = s.id
    where r.id = p_room_id
      and s.user_id = (select auth.uid())
      and s.status = 'active'
  );
$$;

create policy profiles_self_select on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy profiles_self_update on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy room_member_select on public.rooms for select to authenticated using (private.is_room_member(id));
create policy seat_member_select on public.room_seats for select to authenticated using (private.is_room_member(room_id));

revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all sequences in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant usage on schema private to postgres;
grant execute on function private.is_room_member(uuid), private.is_room_host(uuid) to authenticated;
revoke all on function private.is_room_member(uuid), private.is_room_host(uuid) from public, anon;

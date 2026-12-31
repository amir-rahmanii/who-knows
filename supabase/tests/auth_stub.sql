do $$ begin create role anon nologin; exception when duplicate_object then null; end $$; do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$; do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;
create schema auth; create schema storage;
create table auth.users(id uuid primary key default gen_random_uuid(), is_anonymous boolean default true, created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint);

-- Enough Realtime objects to install the publication and exercise topic RLS locally.
create schema realtime;
create table realtime.messages(extension text);
alter table realtime.messages enable row level security;
create function realtime.topic() returns text language sql stable as $$ select current_setting('app.topic', true) $$;
grant usage on schema realtime, auth to authenticated;
grant select,insert on realtime.messages to authenticated;
create publication supabase_realtime;
create table realtime.sent(payload jsonb,event text,topic text,private boolean);
create function realtime.send(jsonb,text,text,boolean) returns void language sql as $$
  insert into realtime.sent values ($1,$2,$3,$4)
$$;

\set ON_ERROR_STOP on

-- Schema mínimo de dependências para as migrações reais da Jornada.
-- No teste HTTP o GoTrue cria auth.users antes deste arquivo.
select 'create role ' || role_name
from unnest(array['anon', 'authenticated', 'service_role', 'authenticator']) as role_name
where not exists (select from pg_roles where rolname = role_name)
\gexec
grant anon, authenticated to authenticator;
create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role;
\if :{?with_gotrue}
-- O GoTrue fornece auth.users e auth.uid() na homologação HTTP.
\else
create table if not exists auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);

create or replace function auth.uid()
returns uuid language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
  )::uuid;
$$;
\endif

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  role text default 'user'
);
alter table public.profiles enable row level security;
create function public.is_admin_master() returns boolean language sql stable
security definer set search_path = pg_catalog as $$
  select coalesce((select role = 'master' from public.profiles where id = auth.uid()), false);
$$;
create table public.bible_reading_progress (user_id uuid, book_id text, chapter integer, is_read boolean);
create table public.bible_completed_books (user_id uuid, book_id text);
create table public.courses (
  id uuid primary key, title text, is_paid boolean default false, is_published boolean default true,
  lesson_count integer, lessons jsonb, price_cents integer
);
create table public.course_access (user_id uuid, course_id uuid, status text);
create table public.user_lesson_progress (user_id uuid, course_id uuid, lesson_index integer, completed boolean);
create table public.events (id uuid primary key, is_published boolean, is_active boolean);
create table public.event_attendances (id uuid primary key, event_id uuid, user_id uuid);
alter table public.event_attendances enable row level security;
create policy "Presenças - leitura pública" on public.event_attendances for select using (true);

\ir ../../supabase/migrations/20260702143000_create_spiritual_progress.sql
\ir ../../supabase/migrations/20260702152000_create_daily_challenges.sql
\ir ../../supabase/migrations/20260706103000_profile_public_bio.sql
\ir ../../supabase/migrations/20260924123815_make_public_profiles_view_security_invoker.sql
\ir ../../supabase/migrations/20260924130216_reconcile_auth_profile_registration.sql
-- Esta coluna existe no Supabase ADPEL e é usada pela RPC anterior.
alter table public.user_daily_challenges add column updated_at timestamptz;
\ir ../../supabase/migrations/20260928114737_secure_daily_missions.sql
\ir ../../supabase/migrations/20260928115305_tighten_daily_mission_grants.sql
\ir ../../supabase/migrations/20261125184236_add_privacy_safe_ranking_and_attendance_projections.sql
\ir ../../supabase/migrations/20261125205332_complete_member_privacy_raw_table_restrictions.sql

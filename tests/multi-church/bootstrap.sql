\set ON_ERROR_STOP on
-- Somente para um PostgreSQL local descartável. Não inclui dados reais.
SELECT 'create role ' || role_name FROM unnest(ARRAY['anon','authenticated','service_role']) role_name
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=role_name)
\gexec
\if :{?with_gotrue}
-- GoTrue real já criou auth.users e auth.uid() no teste HTTP.
\else
CREATE SCHEMA auth;
\endif
CREATE SCHEMA adpel_private;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA adpel_private TO anon, authenticated;
\if :{?with_gotrue}
\else
CREATE TABLE auth.users (
  id uuid PRIMARY KEY,
  email text,
  email_confirmed_at timestamptz,
  confirmed_at timestamptz GENERATED ALWAYS AS (email_confirmed_at) STORED,
  is_anonymous boolean NOT NULL DEFAULT false,
  deleted_at timestamptz,
  banned_until timestamptz,
  raw_user_meta_data jsonb
);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid;
$$;
\endif
CREATE FUNCTION public.is_admin_master() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE TABLE public.members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name text, email text, phone text, birth_date date,
  role text, status text,
  CONSTRAINT members_status_check CHECK (status IN ('ativo','removido'))
);
CREATE TABLE public.member_account_links (
  member_id uuid PRIMARY KEY REFERENCES public.members(id),
  user_id uuid UNIQUE REFERENCES auth.users(id),
  linked_by uuid REFERENCES auth.users(id)
);
-- Executa a migration real que criou congregações e o cadastro confirmado.
\ir ../../supabase/migrations/20261126002839_prepare_congregation_and_confirmed_registration_intake.sql
INSERT INTO public.members(id, full_name, role, status)
VALUES ('11111111-1111-4111-8111-111111111111','Ficha antiga de teste','membro','ativo');

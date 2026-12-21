-- Fundação e autorização multi-igrejas. Homologar antes de executar no banco remoto.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

-- Falhar sem alterar nada se a instalação não for a ADPEL conhecida.
DO $preflight$
BEGIN
  IF (SELECT count(*) FROM public.congregations) <> 1 OR
     NOT EXISTS (SELECT 1 FROM public.congregations WHERE slug = 'adpel-santo-andre' AND active IS TRUE) THEN
    RAISE EXCEPTION 'Fundação multi-igrejas: conferir as congregações existentes antes de migrar.';
  END IF;
END
$preflight$;

CREATE TABLE public.churches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) <= 80),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  state text NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT now(),
  -- A instalação atual é a única permitida em operação na fase 1.
  CONSTRAINT churches_phase1_state CHECK (
    (id = '8ba1cae0-d8b2-4b5f-9502-9042437f3047'::uuid AND slug = 'adpel' AND state = 'legacy')
    OR (id <> '8ba1cae0-d8b2-4b5f-9502-9042437f3047'::uuid AND slug <> 'adpel' AND state = 'draft')
  )
);
ALTER TABLE public.churches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.churches FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.churches TO anon, authenticated;
CREATE POLICY churches_legacy_read ON public.churches
  FOR SELECT TO anon, authenticated USING (state = 'legacy');

INSERT INTO public.churches(id, slug, name, state)
VALUES ('8ba1cae0-d8b2-4b5f-9502-9042437f3047', 'adpel', 'ADPEL', 'legacy');

-- Preserva a congregação, o UUID, as fichas e os vínculos existentes.
ALTER TABLE public.congregations ADD COLUMN church_id uuid;
UPDATE public.congregations SET church_id = '8ba1cae0-d8b2-4b5f-9502-9042437f3047'::uuid
  WHERE slug = 'adpel-santo-andre';
ALTER TABLE public.congregations
  ALTER COLUMN church_id SET NOT NULL,
  ADD CONSTRAINT congregations_church_fk FOREIGN KEY (church_id)
    REFERENCES public.churches(id) ON DELETE RESTRICT,
  ADD CONSTRAINT congregations_church_id_unique UNIQUE (church_id, id),
  -- O cadastro legado resolve congregation_slug no servidor e o aniversário
  -- usa a única congregação ativa. Nenhuma segunda pode ficar ativa ainda.
  ADD CONSTRAINT congregations_phase1_guard CHECK (
    active IS NOT TRUE OR (church_id = '8ba1cae0-d8b2-4b5f-9502-9042437f3047'::uuid AND slug = 'adpel-santo-andre')
  );
-- A policy anterior já exige active=true. A condição explícita em ambas as
-- camadas conserva a inscrição existente e limita futuras leituras públicas.
ALTER POLICY congregations_active_read ON public.congregations
  USING (active IS TRUE AND church_id = '8ba1cae0-d8b2-4b5f-9502-9042437f3047'::uuid);

CREATE TABLE public.church_memberships (
  church_id uuid NOT NULL REFERENCES public.churches(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'participant' CHECK (role IN ('participant', 'church_admin')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'suspended')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (church_id, user_id)
);
CREATE INDEX church_memberships_user_idx ON public.church_memberships(user_id);
ALTER TABLE public.church_memberships ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.church_memberships FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.church_memberships TO authenticated;
CREATE POLICY church_memberships_self_read ON public.church_memberships
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

CREATE TABLE public.congregation_memberships (
  church_id uuid NOT NULL,
  congregation_id uuid NOT NULL,
  user_id uuid NOT NULL,
  role text NOT NULL DEFAULT 'visitor'
    CHECK (role IN ('visitor', 'member', 'leader', 'pastor', 'congregation_admin')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'suspended')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (congregation_id, user_id),
  CONSTRAINT congregation_memberships_church_membership_fk FOREIGN KEY (church_id, user_id)
    REFERENCES public.church_memberships(church_id, user_id) ON DELETE CASCADE,
  CONSTRAINT congregation_memberships_congregation_fk FOREIGN KEY (church_id, congregation_id)
    REFERENCES public.congregations(church_id, id) ON DELETE RESTRICT
);
CREATE INDEX congregation_memberships_user_idx ON public.congregation_memberships(user_id);
CREATE INDEX congregation_memberships_church_user_idx ON public.congregation_memberships(church_id, user_id);
CREATE INDEX congregation_memberships_church_congregation_idx ON public.congregation_memberships(church_id, congregation_id);
ALTER TABLE public.congregation_memberships ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.congregation_memberships FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.congregation_memberships TO authenticated;
CREATE POLICY congregation_memberships_self_read ON public.congregation_memberships
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

-- Nenhum vínculo é presumido por cadastro, campo de profile ou cargo eclesiástico.
-- Nenhuma policy existente usa os novos papéis: não há delegação de privilégios.
-- Autorizações de plataforma e de igreja são independentes dos perfis legados.
CREATE TABLE public.platform_admins (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.platform_admins FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.platform_admins TO authenticated;
CREATE POLICY platform_admins_self_read ON public.platform_admins
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

-- A única leitura privilegiada é uma verificação da própria conta. O Auth
-- controla as colunas; nenhum campo de metadados/profile concede autorização.
CREATE FUNCTION adpel_private.tenant_account_is_eligible()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM auth.users u
    WHERE u.id = (SELECT auth.uid())
      AND u.confirmed_at IS NOT NULL
      AND u.is_anonymous IS FALSE
      AND u.deleted_at IS NULL
      AND (u.banned_until IS NULL OR u.banned_until <= now())
  );
$$;
REVOKE ALL ON FUNCTION adpel_private.tenant_account_is_eligible()
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION adpel_private.tenant_account_is_eligible() TO authenticated;

-- Não confundir esta autorização com is_admin_master() ou profiles.role.
-- Não há bootstrap automático nem privilégio sobre os módulos legados.
CREATE FUNCTION public.is_platform_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT (SELECT adpel_private.tenant_account_is_eligible()) AND EXISTS (
    SELECT 1 FROM public.platform_admins a
    WHERE a.user_id = (SELECT auth.uid()) AND a.active IS TRUE
  );
$$;
REVOKE ALL ON FUNCTION public.is_platform_admin() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated;

-- Catálogo exclusivamente dos escopos operacionais autorizados da própria conta.
-- A matriz é um escopo com congregation_id NULL; a seleção local é explícita.
-- A policy da congregação e o estado da igreja continuam bloqueando rascunhos.
CREATE FUNCTION public.get_my_church_scopes()
RETURNS TABLE (
  church_id uuid, church_slug text, church_name text, church_role text,
  congregation_id uuid, congregation_slug text, congregation_name text,
  congregation_role text, can_manage_church boolean, can_manage_congregation boolean
) LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  WITH my_churches AS (
    SELECT c.id, c.slug, c.name, m.role
    FROM public.church_memberships m
    JOIN public.churches c ON c.id = m.church_id
    WHERE m.user_id = (SELECT auth.uid())
      AND m.status = 'active'
      AND c.state = 'legacy'
      AND (SELECT adpel_private.tenant_account_is_eligible())
  )
  SELECT c.id, c.slug, c.name, c.role,
    NULL::uuid, NULL::text, NULL::text, NULL::text,
    c.role = 'church_admin', false
  FROM my_churches c
  UNION ALL
  SELECT c.id, c.slug, c.name, c.role, g.id, g.slug, g.name, cm.role,
    c.role = 'church_admin',
    c.role = 'church_admin' OR COALESCE(cm.role = 'congregation_admin', false)
  FROM my_churches c
  JOIN public.congregations g ON g.church_id = c.id AND g.active IS TRUE
  LEFT JOIN public.congregation_memberships cm
    ON cm.church_id = c.id AND cm.congregation_id = g.id
    AND cm.user_id = (SELECT auth.uid()) AND cm.status = 'active'
  WHERE c.role = 'church_admin' OR cm.user_id IS NOT NULL;
$$;
REVOKE ALL ON FUNCTION public.get_my_church_scopes() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_my_church_scopes() TO authenticated;

CREATE FUNCTION public.resolve_my_church_scope(p_church_id uuid, p_congregation_id uuid DEFAULT NULL)
RETURNS TABLE (
  church_id uuid, church_slug text, church_name text, church_role text,
  congregation_id uuid, congregation_slug text, congregation_name text,
  congregation_role text, can_manage_church boolean, can_manage_congregation boolean
) LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT s.* FROM public.get_my_church_scopes() s
  WHERE s.church_id = p_church_id AND s.congregation_id IS NOT DISTINCT FROM p_congregation_id;
$$;
REVOKE ALL ON FUNCTION public.resolve_my_church_scope(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.resolve_my_church_scope(uuid, uuid) TO authenticated;

-- Predicados reutilizáveis em RLS de tabelas de domínio futuras. Não utilizar
-- nas próprias tabelas de identidade/escopo consultadas pelos RPCs (recursão).
CREATE FUNCTION adpel_private.has_church_scope(p_church_id uuid, p_congregation_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM public.resolve_my_church_scope(p_church_id, p_congregation_id));
$$;
CREATE FUNCTION adpel_private.can_manage_church_scope(p_church_id uuid, p_congregation_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.resolve_my_church_scope(p_church_id, p_congregation_id) s
    WHERE CASE WHEN p_congregation_id IS NULL THEN s.can_manage_church ELSE s.can_manage_congregation END
  );
$$;
REVOKE ALL ON FUNCTION adpel_private.has_church_scope(uuid, uuid),
  adpel_private.can_manage_church_scope(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION adpel_private.has_church_scope(uuid, uuid),
  adpel_private.can_manage_church_scope(uuid, uuid) TO authenticated;

-- Não criar vínculos nem administradores a partir das fichas existentes ou de
-- perfis globais. Aprovar e provisionar contas por processo separado e auditado.

NOTIFY pgrst, 'reload schema';
COMMIT;

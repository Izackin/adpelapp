-- Fase 1: fundação multi-igrejas, somente para homologação.
-- NÃO aplicar ao banco remoto. Promover a uma migration versionada após revisão.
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
NOTIFY pgrst, 'reload schema';
COMMIT;

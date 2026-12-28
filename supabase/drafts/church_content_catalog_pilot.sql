-- Candidato de homologação: catálogo de metadados, não entrega de aulas,
-- arquivos, licenças ou certificados. Não aplicar em produção.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE public.church_content_catalog (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid REFERENCES public.churches(id) ON DELETE RESTRICT,
  congregation_id uuid,
  kind text NOT NULL CHECK (kind IN ('course','library')),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  summary text NOT NULL DEFAULT '' CHECK (char_length(summary) <= 2000),
  is_published boolean NOT NULL DEFAULT false,
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT church_content_catalog_scope CHECK (church_id IS NOT NULL OR congregation_id IS NULL),
  CONSTRAINT church_content_catalog_congregation_fk FOREIGN KEY (church_id, congregation_id)
    REFERENCES public.congregations(church_id, id) ON DELETE RESTRICT
);
CREATE INDEX church_content_catalog_scope_idx ON public.church_content_catalog(church_id, congregation_id, kind, id);
CREATE INDEX church_content_catalog_creator_idx ON public.church_content_catalog(created_by);
ALTER TABLE public.church_content_catalog ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.church_content_catalog FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT (id, church_id, congregation_id, kind, title, summary, is_published, created_at)
  ON public.church_content_catalog TO anon, authenticated;
GRANT INSERT (church_id, congregation_id, kind, title, summary, is_published)
  ON public.church_content_catalog TO authenticated;
GRANT UPDATE (title, summary, is_published) ON public.church_content_catalog TO authenticated;
-- No hard delete in the pilot; scope/kind/author/identity are immutable for clients.
-- Null church means explicitly platform-wide; null congregation with a church
-- means its matrix, not all congregations.
CREATE POLICY church_content_catalog_public_read ON public.church_content_catalog FOR SELECT TO anon, authenticated
  USING (church_id IS NULL AND congregation_id IS NULL AND is_published IS TRUE);
CREATE POLICY church_content_catalog_private_read ON public.church_content_catalog FOR SELECT TO authenticated
  USING (
    CASE WHEN church_id IS NULL THEN (SELECT public.is_platform_admin())
    ELSE adpel_private.can_manage_church_scope(church_id, congregation_id)
      OR (is_published IS TRUE AND adpel_private.has_church_scope(church_id, congregation_id))
    END
  );
CREATE POLICY church_content_catalog_insert ON public.church_content_catalog FOR INSERT TO authenticated
  WITH CHECK (
    created_by = (SELECT auth.uid()) AND
    CASE WHEN church_id IS NULL THEN congregation_id IS NULL AND (SELECT public.is_platform_admin())
    ELSE adpel_private.can_manage_church_scope(church_id, congregation_id) END
  );
CREATE POLICY church_content_catalog_update ON public.church_content_catalog FOR UPDATE TO authenticated
  USING (CASE WHEN church_id IS NULL THEN (SELECT public.is_platform_admin())
    ELSE adpel_private.can_manage_church_scope(church_id, congregation_id) END)
  WITH CHECK (CASE WHEN church_id IS NULL THEN congregation_id IS NULL AND (SELECT public.is_platform_admin())
    ELSE adpel_private.can_manage_church_scope(church_id, congregation_id) END);

NOTIFY pgrst, 'reload schema';
COMMIT;

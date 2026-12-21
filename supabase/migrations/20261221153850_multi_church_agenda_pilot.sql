-- Piloto multi-igrejas: domínio isolado, sem copiar ou modificar agenda legada.
-- Não aplicar em produção antes da homologação do schema real e do plano de corte.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE public.church_agenda_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES public.churches(id) ON DELETE RESTRICT,
  congregation_id uuid,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  description text CHECK (char_length(description) <= 10000),
  location text CHECK (char_length(location) <= 500),
  category text NOT NULL DEFAULT 'evento' CHECK (char_length(btrim(category)) BETWEEN 1 AND 80),
  event_date date NOT NULL,
  event_time time,
  end_date date,
  end_time time,
  image_url text CHECK (char_length(image_url) <= 2048),
  maps_url text CHECK (char_length(maps_url) <= 2048),
  is_featured boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  is_published boolean NOT NULL DEFAULT false,
  visibility text NOT NULL DEFAULT 'members' CHECK (visibility IN ('members','public')),
  display_order integer NOT NULL DEFAULT 0,
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT church_agenda_events_congregation_fk FOREIGN KEY (church_id, congregation_id)
    REFERENCES public.congregations(church_id, id) ON DELETE RESTRICT,
  CONSTRAINT church_agenda_events_church_id_unique UNIQUE (church_id, id),
  CONSTRAINT church_agenda_events_dates CHECK (
    (end_date IS NULL OR end_date >= event_date) AND
    (end_time IS NULL OR event_time IS NULL OR COALESCE(end_date,event_date) > event_date OR end_time >= event_time)
  )
);
CREATE INDEX church_agenda_events_scope_date_idx ON public.church_agenda_events(church_id, congregation_id, event_date, id);
CREATE INDEX church_agenda_events_creator_idx ON public.church_agenda_events(created_by);

CREATE TABLE public.church_agenda_announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES public.churches(id) ON DELETE RESTRICT,
  congregation_id uuid,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  message text CHECK (char_length(message) <= 10000),
  image_url text CHECK (char_length(image_url) <= 2048),
  link text CHECK (char_length(link) <= 2048),
  start_date date,
  end_date date,
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal','high','urgent')),
  is_active boolean NOT NULL DEFAULT true,
  is_published boolean NOT NULL DEFAULT false,
  visibility text NOT NULL DEFAULT 'members' CHECK (visibility IN ('members','public')),
  display_order integer NOT NULL DEFAULT 0,
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT church_agenda_announcements_congregation_fk FOREIGN KEY (church_id, congregation_id)
    REFERENCES public.congregations(church_id, id) ON DELETE RESTRICT,
  CONSTRAINT church_agenda_announcements_dates CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
);
CREATE INDEX church_agenda_announcements_scope_idx ON public.church_agenda_announcements(church_id, congregation_id, start_date, id);
CREATE INDEX church_agenda_announcements_creator_idx ON public.church_agenda_announcements(created_by);

-- A confirmação herda o escopo do pai; o FK composto impede declarar outra
-- igreja para um event_id. Não armazena nome, e-mail, metadados ou cargo.
CREATE TABLE public.church_agenda_attendances (
  church_id uuid NOT NULL,
  event_id uuid NOT NULL,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id),
  CONSTRAINT church_agenda_attendances_event_fk FOREIGN KEY (church_id, event_id)
    REFERENCES public.church_agenda_events(church_id, id) ON DELETE CASCADE
);
CREATE INDEX church_agenda_attendances_user_idx ON public.church_agenda_attendances(user_id);
CREATE INDEX church_agenda_attendances_parent_idx ON public.church_agenda_attendances(church_id, event_id);

ALTER TABLE public.church_agenda_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.church_agenda_announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.church_agenda_attendances ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.church_agenda_events, public.church_agenda_announcements, public.church_agenda_attendances
  FROM PUBLIC, anon, authenticated, service_role;

-- Colunas de escopo, autoria e ID não podem ser modificadas pelo cliente.
-- SELECT explícito não apresenta o identificador do autor aos leitores.
GRANT SELECT (id, church_id, congregation_id, title, description, location, category,
  event_date, event_time, end_date, end_time, image_url, maps_url, is_featured, is_active,
  is_published, visibility, display_order, created_at, updated_at) ON public.church_agenda_events TO authenticated;
GRANT INSERT (church_id, congregation_id, title, description, location, category, event_date,
  event_time, end_date, end_time, image_url, maps_url, is_featured, is_active, is_published,
  visibility, display_order) ON public.church_agenda_events TO authenticated;
GRANT UPDATE (title, description, location, category, event_date, event_time, end_date, end_time,
  image_url, maps_url, is_featured, is_active, is_published, visibility, display_order)
  ON public.church_agenda_events TO authenticated;
GRANT DELETE ON public.church_agenda_events TO authenticated;

GRANT SELECT (id, church_id, congregation_id, title, message, image_url, link, start_date, end_date,
  priority, is_active, is_published, visibility, display_order, created_at, updated_at)
  ON public.church_agenda_announcements TO authenticated;
GRANT INSERT (church_id, congregation_id, title, message, image_url, link, start_date, end_date,
  priority, is_active, is_published, visibility, display_order) ON public.church_agenda_announcements TO authenticated;
GRANT UPDATE (title, message, image_url, link, start_date, end_date, priority, is_active,
  is_published, visibility, display_order) ON public.church_agenda_announcements TO authenticated;
GRANT DELETE ON public.church_agenda_announcements TO authenticated;

GRANT SELECT, DELETE ON public.church_agenda_attendances TO authenticated;
GRANT INSERT (church_id, event_id) ON public.church_agenda_attendances TO authenticated;

CREATE POLICY church_agenda_events_read ON public.church_agenda_events FOR SELECT TO authenticated
  USING (adpel_private.can_manage_church_scope(church_id, congregation_id) OR
    (is_active IS TRUE AND is_published IS TRUE AND adpel_private.has_church_scope(church_id, congregation_id)));
CREATE POLICY church_agenda_events_insert ON public.church_agenda_events FOR INSERT TO authenticated
  WITH CHECK (created_by = (SELECT auth.uid()) AND adpel_private.can_manage_church_scope(church_id, congregation_id));
CREATE POLICY church_agenda_events_update ON public.church_agenda_events FOR UPDATE TO authenticated
  USING (adpel_private.can_manage_church_scope(church_id, congregation_id))
  WITH CHECK (adpel_private.can_manage_church_scope(church_id, congregation_id));
CREATE POLICY church_agenda_events_delete ON public.church_agenda_events FOR DELETE TO authenticated
  USING (adpel_private.can_manage_church_scope(church_id, congregation_id));

CREATE POLICY church_agenda_announcements_read ON public.church_agenda_announcements FOR SELECT TO authenticated
  USING (adpel_private.can_manage_church_scope(church_id, congregation_id) OR
    (is_active IS TRUE AND is_published IS TRUE
     AND (start_date IS NULL OR start_date <= (now() AT TIME ZONE 'America/Sao_Paulo')::date)
     AND (end_date IS NULL OR end_date >= (now() AT TIME ZONE 'America/Sao_Paulo')::date)
     AND adpel_private.has_church_scope(church_id, congregation_id)));
CREATE POLICY church_agenda_announcements_insert ON public.church_agenda_announcements FOR INSERT TO authenticated
  WITH CHECK (created_by = (SELECT auth.uid()) AND adpel_private.can_manage_church_scope(church_id, congregation_id));
CREATE POLICY church_agenda_announcements_update ON public.church_agenda_announcements FOR UPDATE TO authenticated
  USING (adpel_private.can_manage_church_scope(church_id, congregation_id))
  WITH CHECK (adpel_private.can_manage_church_scope(church_id, congregation_id));
CREATE POLICY church_agenda_announcements_delete ON public.church_agenda_announcements FOR DELETE TO authenticated
  USING (adpel_private.can_manage_church_scope(church_id, congregation_id));

-- O titular pode consultar/cancelar uma confirmação que já fez, inclusive
-- depois de suspensão do vínculo. Só administrador do evento pode ler as
-- demais confirmações. Não existe alteração de confirmação por UPDATE.
CREATE POLICY church_agenda_attendances_read ON public.church_agenda_attendances FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR EXISTS (
    SELECT 1 FROM public.church_agenda_events e
    WHERE e.id = event_id AND e.church_id = church_agenda_attendances.church_id
      AND adpel_private.can_manage_church_scope(e.church_id, e.congregation_id)));
CREATE POLICY church_agenda_attendances_insert ON public.church_agenda_attendances FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND EXISTS (
    SELECT 1 FROM public.church_agenda_events e
    WHERE e.id = event_id AND e.church_id = church_agenda_attendances.church_id
      AND e.is_active IS TRUE AND e.is_published IS TRUE
      AND COALESCE(e.end_date,e.event_date) >= (now() AT TIME ZONE 'America/Sao_Paulo')::date
      AND adpel_private.has_church_scope(e.church_id, e.congregation_id)));
CREATE POLICY church_agenda_attendances_delete ON public.church_agenda_attendances FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE FUNCTION adpel_private.set_church_agenda_updated_at()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION adpel_private.set_church_agenda_updated_at() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER church_agenda_events_updated_at BEFORE UPDATE ON public.church_agenda_events
  FOR EACH ROW EXECUTE FUNCTION adpel_private.set_church_agenda_updated_at();
CREATE TRIGGER church_agenda_announcements_updated_at BEFORE UPDATE ON public.church_agenda_announcements
  FOR EACH ROW EXECUTE FUNCTION adpel_private.set_church_agenda_updated_at();

-- Projeções públicas somente por slug explícito e estado operacional. São
-- deliberadamente estreitas e não abrem SELECT irrestrito nas tabelas.
-- O estado operacional atual é 'legacy'; ampliar só no rollout multi-igrejas.
CREATE FUNCTION adpel_private.resolve_public_agenda_scope(p_church_slug text, p_congregation_slug text)
RETURNS TABLE(church_id uuid, congregation_id uuid)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT c.id, NULL::uuid FROM public.churches c
  WHERE c.slug=p_church_slug AND c.state='legacy' AND p_congregation_slug IS NULL
  UNION ALL
  SELECT c.id, g.id FROM public.churches c
  JOIN public.congregations g ON g.church_id=c.id AND g.active IS TRUE
  WHERE c.slug=p_church_slug AND c.state='legacy' AND g.slug=p_congregation_slug;
$$;
REVOKE ALL ON FUNCTION adpel_private.resolve_public_agenda_scope(text,text) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION adpel_private.list_public_church_events(p_church_slug text, p_congregation_slug text, p_from date, p_through date)
RETURNS TABLE(id uuid, title text, description text, location text, category text, event_date date,
  event_time time, end_date date, end_time time, image_url text, maps_url text, is_featured boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT e.id,e.title,e.description,e.location,e.category,e.event_date,e.event_time,e.end_date,e.end_time,
    e.image_url,e.maps_url,e.is_featured
  FROM adpel_private.resolve_public_agenda_scope(p_church_slug,p_congregation_slug) s
  JOIN public.church_agenda_events e ON e.church_id=s.church_id AND e.congregation_id IS NOT DISTINCT FROM s.congregation_id
  WHERE e.visibility='public' AND e.is_active IS TRUE AND e.is_published IS TRUE
    AND p_through-p_from BETWEEN 0 AND 365
    AND e.event_date <= p_through AND COALESCE(e.end_date,e.event_date) >= p_from
  ORDER BY e.event_date,e.event_time NULLS LAST,e.display_order,e.id
  LIMIT 100;
$$;
CREATE FUNCTION public.list_public_church_events(p_church_slug text,p_congregation_slug text,p_from date,p_through date)
RETURNS TABLE(id uuid, title text, description text, location text, category text, event_date date,
  event_time time, end_date date, end_time time, image_url text, maps_url text, is_featured boolean)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT * FROM adpel_private.list_public_church_events(p_church_slug,p_congregation_slug,p_from,p_through);
$$;
REVOKE ALL ON FUNCTION adpel_private.list_public_church_events(text,text,date,date),
  public.list_public_church_events(text,text,date,date) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION adpel_private.list_public_church_events(text,text,date,date),
  public.list_public_church_events(text,text,date,date) TO anon, authenticated;

CREATE FUNCTION adpel_private.list_public_church_announcements(p_church_slug text,p_congregation_slug text)
RETURNS TABLE(id uuid,title text,message text,image_url text,link text,start_date date,end_date date,priority text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT a.id,a.title,a.message,a.image_url,a.link,a.start_date,a.end_date,a.priority
  FROM adpel_private.resolve_public_agenda_scope(p_church_slug,p_congregation_slug) s
  JOIN public.church_agenda_announcements a ON a.church_id=s.church_id AND a.congregation_id IS NOT DISTINCT FROM s.congregation_id
  WHERE a.visibility='public' AND a.is_active IS TRUE AND a.is_published IS TRUE
    AND (a.start_date IS NULL OR a.start_date <= (now() AT TIME ZONE 'America/Sao_Paulo')::date)
    AND (a.end_date IS NULL OR a.end_date >= (now() AT TIME ZONE 'America/Sao_Paulo')::date)
  ORDER BY a.display_order,a.created_at DESC,a.id
  LIMIT 100;
$$;
CREATE FUNCTION public.list_public_church_announcements(p_church_slug text,p_congregation_slug text)
RETURNS TABLE(id uuid,title text,message text,image_url text,link text,start_date date,end_date date,priority text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT * FROM adpel_private.list_public_church_announcements(p_church_slug,p_congregation_slug);
$$;
REVOKE ALL ON FUNCTION adpel_private.list_public_church_announcements(text,text),
  public.list_public_church_announcements(text,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION adpel_private.list_public_church_announcements(text,text),
  public.list_public_church_announcements(text,text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;

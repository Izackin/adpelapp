-- Phase 6: isolated member directory; no copy or mutation of legacy records.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';

-- Ecclesiastical titles belong to a church, not to Auth or platform roles.
CREATE TABLE public.church_member_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES public.churches(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT church_member_roles_church_id_unique UNIQUE (church_id,id)
);
CREATE UNIQUE INDEX church_member_roles_name_unique
  ON public.church_member_roles(church_id,lower(btrim(name)));
CREATE INDEX church_member_roles_creator_idx ON public.church_member_roles(created_by);

-- An identified member record is sensitive and belongs to exactly one
-- congregation. A matrix is not a wildcard or a congregation.
CREATE TABLE public.church_member_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES public.churches(id) ON DELETE RESTRICT,
  congregation_id uuid NOT NULL,
  member_number text CHECK (member_number IS NULL OR char_length(btrim(member_number)) BETWEEN 1 AND 40),
  full_name text NOT NULL CHECK (char_length(btrim(full_name)) BETWEEN 2 AND 160),
  birth_date date,
  phone text CHECK (phone IS NULL OR char_length(btrim(phone)) BETWEEN 3 AND 40),
  email text CHECK (email IS NULL OR char_length(btrim(email)) BETWEEN 3 AND 254),
  entry_date date,
  ecclesiastical_role_id uuid,
  status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','ativo','afastado','transferido','falecido','removido')),
  baptized boolean NOT NULL DEFAULT false,
  baptism_date date,
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT church_member_records_church_id_unique UNIQUE (church_id,id),
  CONSTRAINT church_member_records_unit_fk FOREIGN KEY (church_id,congregation_id)
    REFERENCES public.congregations(church_id,id) ON DELETE RESTRICT,
  CONSTRAINT church_member_records_role_fk FOREIGN KEY (church_id,ecclesiastical_role_id)
    REFERENCES public.church_member_roles(church_id,id) ON DELETE RESTRICT,
  CONSTRAINT church_member_records_dates CHECK (
    (birth_date IS NULL OR entry_date IS NULL OR entry_date >= birth_date) AND
    (baptism_date IS NULL OR (baptized IS TRUE AND (birth_date IS NULL OR baptism_date >= birth_date)))
  )
);
CREATE UNIQUE INDEX church_member_records_number_unique
  ON public.church_member_records(church_id,lower(btrim(member_number))) WHERE member_number IS NOT NULL;
CREATE INDEX church_member_records_scope_idx
  ON public.church_member_records(church_id,congregation_id,status,full_name,id);
CREATE INDEX church_member_records_role_idx ON public.church_member_records(church_id,ecclesiastical_role_id);
CREATE INDEX church_member_records_creator_idx ON public.church_member_records(created_by);

-- Internal transfers are append-only, durable and idempotent by request.
-- No names, contacts or free-text reasons are stored in this history.
CREATE TABLE public.church_member_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES public.churches(id) ON DELETE RESTRICT,
  member_id uuid NOT NULL,
  from_congregation_id uuid NOT NULL,
  to_congregation_id uuid NOT NULL,
  request_id uuid NOT NULL,
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT church_member_transfers_request_unique UNIQUE (church_id,request_id),
  CONSTRAINT church_member_transfers_distinct_units CHECK (from_congregation_id <> to_congregation_id),
  CONSTRAINT church_member_transfers_member_fk FOREIGN KEY (church_id,member_id)
    REFERENCES public.church_member_records(church_id,id) ON DELETE RESTRICT,
  CONSTRAINT church_member_transfers_from_fk FOREIGN KEY (church_id,from_congregation_id)
    REFERENCES public.congregations(church_id,id) ON DELETE RESTRICT,
  CONSTRAINT church_member_transfers_to_fk FOREIGN KEY (church_id,to_congregation_id)
    REFERENCES public.congregations(church_id,id) ON DELETE RESTRICT
);
CREATE INDEX church_member_transfers_member_idx ON public.church_member_transfers(church_id,member_id,created_at);
CREATE INDEX church_member_transfers_from_idx ON public.church_member_transfers(church_id,from_congregation_id);
CREATE INDEX church_member_transfers_to_idx ON public.church_member_transfers(church_id,to_congregation_id);
CREATE INDEX church_member_transfers_creator_idx ON public.church_member_transfers(created_by);

ALTER TABLE public.church_member_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.church_member_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.church_member_transfers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.church_member_roles,public.church_member_records,public.church_member_transfers
  FROM PUBLIC,anon,authenticated,service_role;

-- No raw anonymous/public/member/platform-master access; only scoped admins.
-- Explicit projections omit authors and never allow a direct change of scope.
GRANT SELECT (id,church_id,name,is_active,created_at,updated_at) ON public.church_member_roles TO authenticated;
GRANT INSERT (church_id,name,is_active) ON public.church_member_roles TO authenticated;
GRANT UPDATE (name,is_active) ON public.church_member_roles TO authenticated;

GRANT SELECT (id,church_id,congregation_id,member_number,full_name,birth_date,phone,email,
  entry_date,ecclesiastical_role_id,status,baptized,baptism_date,created_at,updated_at)
  ON public.church_member_records TO authenticated;
GRANT INSERT (church_id,congregation_id,member_number,full_name,birth_date,phone,email,entry_date,
  ecclesiastical_role_id,status,baptized,baptism_date) ON public.church_member_records TO authenticated;
GRANT UPDATE (member_number,full_name,birth_date,phone,email,entry_date,ecclesiastical_role_id,
  status,baptized,baptism_date) ON public.church_member_records TO authenticated;
GRANT SELECT (id,church_id,member_id,from_congregation_id,to_congregation_id,request_id,created_at)
  ON public.church_member_transfers TO authenticated;

CREATE POLICY church_member_roles_read ON public.church_member_roles FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.get_my_church_scopes() s WHERE s.church_id=church_member_roles.church_id
    AND (s.can_manage_church OR s.can_manage_congregation)));
CREATE POLICY church_member_roles_create ON public.church_member_roles FOR INSERT TO authenticated
  WITH CHECK (created_by=(SELECT auth.uid()) AND adpel_private.can_manage_church_scope(church_id,NULL));
CREATE POLICY church_member_roles_edit ON public.church_member_roles FOR UPDATE TO authenticated
  USING (adpel_private.can_manage_church_scope(church_id,NULL))
  WITH CHECK (adpel_private.can_manage_church_scope(church_id,NULL));

CREATE POLICY church_member_records_read ON public.church_member_records FOR SELECT TO authenticated
  USING (adpel_private.can_manage_church_scope(church_id,congregation_id));
CREATE POLICY church_member_records_create ON public.church_member_records FOR INSERT TO authenticated
  WITH CHECK (created_by=(SELECT auth.uid()) AND adpel_private.can_manage_church_scope(church_id,congregation_id));
CREATE POLICY church_member_records_edit ON public.church_member_records FOR UPDATE TO authenticated
  USING (adpel_private.can_manage_church_scope(church_id,congregation_id))
  WITH CHECK (adpel_private.can_manage_church_scope(church_id,congregation_id));

-- History is restricted to the administrator of the church, not either local
-- administrator (who can only consult the record in its current unit).
CREATE POLICY church_member_transfers_read ON public.church_member_transfers FOR SELECT TO authenticated
  USING (adpel_private.can_manage_church_scope(church_id,NULL));

CREATE FUNCTION adpel_private.validate_church_member_record()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE v_today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF NEW.birth_date>v_today OR NEW.baptism_date>v_today THEN
    RAISE EXCEPTION 'Data da ficha inválida.' USING ERRCODE='22023';
  END IF;
  -- The optional number is unique church-wide. Local administrators must not
  -- probe another unit through uniqueness errors: only the church administrator
  -- can assign/change/remove it. Local edits preserve any existing number.
  IF TG_OP='INSERT' THEN
    IF NEW.member_number IS NOT NULL AND NOT adpel_private.can_manage_church_scope(NEW.church_id,NULL) THEN
      RAISE EXCEPTION 'Somente a administração da igreja pode atribuir matrícula.' USING ERRCODE='42501';
    END IF;
  ELSIF NEW.member_number IS DISTINCT FROM OLD.member_number AND NOT adpel_private.can_manage_church_scope(NEW.church_id,NULL) THEN
    RAISE EXCEPTION 'Somente a administração da igreja pode alterar matrícula.' USING ERRCODE='42501';
  END IF;
  IF NEW.ecclesiastical_role_id IS NOT NULL THEN
    IF TG_OP='INSERT' OR NEW.ecclesiastical_role_id IS DISTINCT FROM OLD.ecclesiastical_role_id THEN
      -- A deactivated title remains on historical records; only new assignments
      -- require an active title, and the FK enforces the same church.
      IF NOT EXISTS (SELECT 1 FROM public.church_member_roles r
        WHERE r.church_id=NEW.church_id AND r.id=NEW.ecclesiastical_role_id AND r.is_active IS TRUE) THEN
        RAISE EXCEPTION 'Cargo não disponível nesta igreja.' USING ERRCODE='22023';
      END IF;
    END IF;
  END IF;
  NEW.updated_at:=now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION adpel_private.validate_church_member_record() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER church_member_records_validate BEFORE INSERT OR UPDATE ON public.church_member_records
  FOR EACH ROW EXECUTE FUNCTION adpel_private.validate_church_member_record();

CREATE FUNCTION adpel_private.set_church_member_role_updated_at()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
  NEW.updated_at:=now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION adpel_private.set_church_member_role_updated_at() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER church_member_roles_updated_at BEFORE UPDATE ON public.church_member_roles
  FOR EACH ROW EXECUTE FUNCTION adpel_private.set_church_member_role_updated_at();

-- The only way a client can move a record. The function deliberately does
-- not transfer any Auth membership, account link, historical course, ranking,
-- donation, consent or any legacy data. Re-check authorization after locking.
CREATE FUNCTION adpel_private.transfer_church_member(
  p_church_id uuid,p_member_id uuid,p_from_congregation_id uuid,p_to_congregation_id uuid,p_request_id uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid := auth.uid();
  current_unit uuid; current_status text; prior record; movement_id uuid;
BEGIN
  IF actor IS NULL OR p_church_id IS NULL OR p_member_id IS NULL OR p_request_id IS NULL
    OR p_from_congregation_id IS NULL OR p_to_congregation_id IS NULL
    OR p_from_congregation_id=p_to_congregation_id
    OR NOT adpel_private.can_manage_church_scope(p_church_id,NULL)
    OR NOT adpel_private.can_manage_church_scope(p_church_id,p_from_congregation_id)
    OR NOT adpel_private.can_manage_church_scope(p_church_id,p_to_congregation_id) THEN
    RAISE EXCEPTION 'Transferência não autorizada para este escopo.' USING ERRCODE='42501';
  END IF;
  SELECT m.congregation_id,m.status INTO current_unit,current_status
    FROM public.church_member_records m WHERE m.church_id=p_church_id AND m.id=p_member_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ficha indisponível neste escopo.' USING ERRCODE='42501';
  END IF;
  IF NOT adpel_private.can_manage_church_scope(p_church_id,NULL)
    OR NOT adpel_private.can_manage_church_scope(p_church_id,p_from_congregation_id)
    OR NOT adpel_private.can_manage_church_scope(p_church_id,p_to_congregation_id) THEN
    RAISE EXCEPTION 'Transferência não autorizada para este escopo.' USING ERRCODE='42501';
  END IF;
  SELECT t.id,t.member_id,t.from_congregation_id,t.to_congregation_id,t.created_by INTO prior
    FROM public.church_member_transfers t WHERE t.church_id=p_church_id AND t.request_id=p_request_id;
  IF FOUND THEN
    IF prior.member_id=p_member_id AND prior.from_congregation_id=p_from_congregation_id
      AND prior.to_congregation_id=p_to_congregation_id AND prior.created_by=actor THEN
      RETURN prior.id;
    END IF;
    RAISE EXCEPTION 'Identificador de transferência já utilizado.' USING ERRCODE='22023';
  END IF;
  IF current_unit IS DISTINCT FROM p_from_congregation_id OR current_status NOT IN ('ativo','afastado') THEN
    RAISE EXCEPTION 'Origem ou situação da ficha não permite transferência.' USING ERRCODE='22023';
  END IF;
  UPDATE public.church_member_records SET congregation_id=p_to_congregation_id
    WHERE church_id=p_church_id AND id=p_member_id;
  INSERT INTO public.church_member_transfers(church_id,member_id,from_congregation_id,to_congregation_id,request_id,created_by)
    VALUES(p_church_id,p_member_id,p_from_congregation_id,p_to_congregation_id,p_request_id,actor)
    RETURNING id INTO movement_id;
  RETURN movement_id;
END;
$$;
REVOKE ALL ON FUNCTION adpel_private.transfer_church_member(uuid,uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION adpel_private.transfer_church_member(uuid,uuid,uuid,uuid,uuid) TO authenticated;
CREATE FUNCTION public.transfer_church_member(
  p_church_id uuid,p_member_id uuid,p_from_congregation_id uuid,p_to_congregation_id uuid,p_request_id uuid
) RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$
  SELECT adpel_private.transfer_church_member(p_church_id,p_member_id,p_from_congregation_id,p_to_congregation_id,p_request_id);
$$;
REVOKE ALL ON FUNCTION public.transfer_church_member(uuid,uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.transfer_church_member(uuid,uuid,uuid,uuid,uuid) TO authenticated;

NOTIFY pgrst,'reload schema';
COMMIT;

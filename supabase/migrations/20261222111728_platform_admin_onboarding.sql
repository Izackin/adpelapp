-- Central preparada para release; aplicar apenas após backup, homologação e aprovação explícita.
-- Administração central prepara rascunhos; nenhum caminho de ativação ou concessão de papéis.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';

CREATE TABLE adpel_private.platform_church_setup (
  church_id uuid PRIMARY KEY REFERENCES public.churches(id) ON DELETE RESTRICT,
  primary_color text NOT NULL CHECK (primary_color ~ '^#[0-9a-f]{6}$'),
  secondary_color text NOT NULL CHECK (secondary_color ~ '^#[0-9a-f]{6}$'),
  desired_modules text[] NOT NULL CHECK (
    cardinality(desired_modules)<=9 AND array_position(desired_modules,NULL) IS NULL
    AND desired_modules <@ ARRAY['bible','hymnal','library','courses','certificates','agenda','offerings','members','notifications']::text[]
  ),
  revision integer NOT NULL DEFAULT 1 CHECK (revision>0)
);
CREATE TABLE adpel_private.platform_admin_candidates (
  church_id uuid NOT NULL REFERENCES public.churches(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  state text NOT NULL CHECK (state IN ('proposed','cancelled')),
  PRIMARY KEY(church_id,user_id)
);
CREATE INDEX platform_admin_candidates_user_idx ON adpel_private.platform_admin_candidates(user_id);
CREATE TABLE adpel_private.platform_onboarding_audit (
  request_id uuid PRIMARY KEY,
  actor_id uuid NOT NULL, -- retained after account deletion, subject to future retention policy
  church_id uuid NOT NULL REFERENCES public.churches(id) ON DELETE RESTRICT,
  action text NOT NULL CHECK(action IN ('create_church','configure_church','create_unit','rename_unit','propose_admin','cancel_admin')),
  input jsonb NOT NULL,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX platform_onboarding_audit_church_idx ON adpel_private.platform_onboarding_audit(church_id,created_at DESC,request_id);
ALTER TABLE adpel_private.platform_church_setup ENABLE ROW LEVEL SECURITY;
ALTER TABLE adpel_private.platform_admin_candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE adpel_private.platform_onboarding_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON adpel_private.platform_church_setup,adpel_private.platform_admin_candidates,adpel_private.platform_onboarding_audit
  FROM PUBLIC,anon,authenticated,service_role;

-- All privileged functions live outside the Data API schema. Explicit actor
-- checks are required even if directly invoked via SQL as authenticated.
CREATE FUNCTION adpel_private.require_onboarding_admin(p_write boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=auth.uid();
BEGIN
  IF actor IS NULL OR NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Administração de plataforma não autorizada.' USING ERRCODE='42501';
  END IF;
  IF p_write THEN
    -- Serialize against revocation of the platform role, re-check after lock.
    PERFORM 1 FROM public.platform_admins a WHERE a.user_id=actor AND a.active IS TRUE FOR SHARE;
    IF NOT FOUND OR NOT public.is_platform_admin() THEN
      RAISE EXCEPTION 'Administração de plataforma não autorizada.' USING ERRCODE='42501';
    END IF;
  END IF;
  RETURN actor;
END;
$$;
REVOKE ALL ON FUNCTION adpel_private.require_onboarding_admin(boolean) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION adpel_private.platform_onboarding_catalog(p_kind text,p_church_id uuid,p_page integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE items jsonb;
BEGIN
  PERFORM adpel_private.require_onboarding_admin(false);
  IF p_page IS NULL OR p_page NOT BETWEEN 0 AND 1000 OR p_kind IS NULL THEN
    RAISE EXCEPTION 'Consulta inválida.' USING ERRCODE='22023';
  END IF;
  IF p_kind='churches' AND p_church_id IS NULL THEN
    SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.name,q.id),'[]'::jsonb) INTO items FROM (
      SELECT c.id,c.slug,c.name,c.state,
        s.primary_color,s.secondary_color,s.desired_modules,coalesce(s.revision,0) AS revision
      FROM public.churches c LEFT JOIN adpel_private.platform_church_setup s ON s.church_id=c.id
      ORDER BY c.name,c.id LIMIT 100 OFFSET p_page*100
    ) q;
  ELSIF p_church_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.churches c WHERE c.id=p_church_id) THEN
    CASE p_kind
      WHEN 'units' THEN
        SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.name,q.id),'[]'::jsonb) INTO items FROM (
          SELECT g.id,g.church_id,g.slug,g.name,g.active FROM public.congregations g
          WHERE g.church_id=p_church_id ORDER BY g.name,g.id LIMIT 100 OFFSET p_page*100
        ) q;
      WHEN 'candidates' THEN
        SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.user_id),'[]'::jsonb) INTO items FROM (
          SELECT c.church_id,c.user_id,c.state FROM adpel_private.platform_admin_candidates c
          WHERE c.church_id=p_church_id ORDER BY c.user_id LIMIT 100 OFFSET p_page*100
        ) q;
      WHEN 'audit' THEN
        SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC,q.request_id),'[]'::jsonb) INTO items FROM (
          SELECT a.request_id,a.actor_id,a.church_id,a.action,a.input,a.result,a.created_at
          FROM adpel_private.platform_onboarding_audit a WHERE a.church_id=p_church_id
          ORDER BY a.created_at DESC,a.request_id LIMIT 100 OFFSET p_page*100
        ) q;
      ELSE RAISE EXCEPTION 'Consulta inválida.' USING ERRCODE='22023';
    END CASE;
  ELSE
    RAISE EXCEPTION 'Consulta inválida.' USING ERRCODE='22023';
  END IF;
  RETURN items;
END;
$$;
REVOKE ALL ON FUNCTION adpel_private.platform_onboarding_catalog(text,uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION adpel_private.platform_onboarding_catalog(text,uuid,integer) TO authenticated;

CREATE FUNCTION adpel_private.platform_onboarding_command(p_request_id uuid,p_action text,p_church_id uuid,p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; prior adpel_private.platform_onboarding_audit%ROWTYPE;
  target_church public.churches%ROWTYPE; unit_row public.congregations%ROWTYPE;
  expected_revision integer; current_revision integer; next_revision integer;
  unit_id uuid; target_user uuid; name_value text; slug_value text; modules text[];
  color_one text; color_two text; output jsonb; keys text[]; expected_keys text[];
BEGIN
  actor:=adpel_private.require_onboarding_admin(true);
  IF p_request_id IS NULL OR p_church_id IS NULL OR p_action IS NULL OR
     jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR octet_length(p_payload::text)>4096 THEN
    RAISE EXCEPTION 'Comando inválido.' USING ERRCODE='22023';
  END IF;
  -- Bounded payload, exact field allowlist, explicit actions; no dynamic SQL.
  expected_keys:=CASE p_action
    WHEN 'create_church' THEN ARRAY['name','slug']
    WHEN 'configure_church' THEN ARRAY['name','primary_color','secondary_color','desired_modules','expected_revision']
    WHEN 'create_unit' THEN ARRAY['unit_id','name','slug']
    WHEN 'rename_unit' THEN ARRAY['unit_id','name','expected_name']
    WHEN 'propose_admin' THEN ARRAY['user_id']
    WHEN 'cancel_admin' THEN ARRAY['user_id']
    ELSE NULL END;
  SELECT array_agg(k ORDER BY k) INTO keys FROM jsonb_object_keys(p_payload) k;
  IF expected_keys IS NULL OR keys IS NULL OR NOT (keys @> expected_keys AND keys <@ expected_keys) THEN
    RAISE EXCEPTION 'Comando ou campos inválidos.' USING ERRCODE='22023';
  END IF;
  IF p_church_id='8ba1cae0-d8b2-4b5f-9502-9042437f3047'::uuid THEN
    RAISE EXCEPTION 'Igreja em operação não pode ser modificada por este piloto.' USING ERRCODE='42501';
  END IF;
  -- Serialize replay of the exact UUID. Collisions in lock hash only serialize.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_request_id::text,812));
  SELECT * INTO prior FROM adpel_private.platform_onboarding_audit a WHERE a.request_id=p_request_id;
  IF FOUND THEN
    IF prior.actor_id=actor AND prior.church_id=p_church_id AND prior.action=p_action AND prior.input=p_payload THEN
      RETURN prior.result;
    END IF;
    RAISE EXCEPTION 'Identificador de operação já utilizado.' USING ERRCODE='22023';
  END IF;
  IF p_action IN ('create_church','configure_church','create_unit','rename_unit') THEN
    name_value:=btrim(p_payload->>'name');
    IF jsonb_typeof(p_payload->'name') IS DISTINCT FROM 'string' OR char_length(name_value) NOT BETWEEN 1 AND 120
       OR name_value ~ '[[:cntrl:]]' THEN
      RAISE EXCEPTION 'Nome inválido.' USING ERRCODE='22023';
    END IF;
  END IF;
  IF p_action IN ('create_church','create_unit') THEN
    slug_value:=p_payload->>'slug';
    IF jsonb_typeof(p_payload->'slug') IS DISTINCT FROM 'string' OR char_length(slug_value)>80
       OR slug_value !~ '^[a-z0-9]+(-[a-z0-9]+)*$' THEN
      RAISE EXCEPTION 'Slug inválido.' USING ERRCODE='22023';
    END IF;
  END IF;
  IF p_action='create_church' THEN
    INSERT INTO public.churches(id,slug,name,state) VALUES(p_church_id,slug_value,name_value,'draft');
    output:=jsonb_build_object('church_id',p_church_id,'state','draft');
  ELSE
    SELECT * INTO target_church FROM public.churches c WHERE c.id=p_church_id FOR UPDATE;
    IF NOT FOUND OR target_church.state IS DISTINCT FROM 'draft' THEN
      RAISE EXCEPTION 'Somente igrejas em rascunho podem ser preparadas.' USING ERRCODE='42501';
    END IF;
    IF p_action='configure_church' THEN
      color_one:=lower(p_payload->>'primary_color'); color_two:=lower(p_payload->>'secondary_color');
      IF jsonb_typeof(p_payload->'primary_color') IS DISTINCT FROM 'string' OR color_one !~ '^#[0-9a-f]{6}$'
         OR jsonb_typeof(p_payload->'secondary_color') IS DISTINCT FROM 'string' OR color_two !~ '^#[0-9a-f]{6}$'
         OR jsonb_typeof(p_payload->'desired_modules') IS DISTINCT FROM 'array'
         OR jsonb_typeof(p_payload->'expected_revision') IS DISTINCT FROM 'number'
         OR (p_payload->>'expected_revision') !~ '^[0-9]{1,9}$' THEN
        RAISE EXCEPTION 'Configuração inválida.' USING ERRCODE='22023';
      END IF;
      IF jsonb_array_length(p_payload->'desired_modules')>9 OR EXISTS(
          SELECT FROM jsonb_array_elements(p_payload->'desired_modules') m WHERE jsonb_typeof(m)<>'string') THEN
        RAISE EXCEPTION 'Módulos inválidos.' USING ERRCODE='22023';
      END IF;
      SELECT coalesce(array_agg(DISTINCT m ORDER BY m),ARRAY[]::text[]) INTO modules
        FROM jsonb_array_elements_text(p_payload->'desired_modules') m;
      IF NOT modules <@ ARRAY['bible','hymnal','library','courses','certificates','agenda','offerings','members','notifications']::text[]
        OR cardinality(modules)<>jsonb_array_length(p_payload->'desired_modules') THEN
        RAISE EXCEPTION 'Módulos inválidos.' USING ERRCODE='22023';
      END IF;
      expected_revision:=(p_payload->>'expected_revision')::integer;
      SELECT revision INTO current_revision FROM adpel_private.platform_church_setup s WHERE s.church_id=p_church_id;
      IF coalesce(current_revision,0)<>expected_revision THEN
        RAISE EXCEPTION 'Configuração desatualizada; consulte novamente.' USING ERRCODE='40001';
      END IF;
      next_revision:=expected_revision+1;
      UPDATE public.churches SET name=name_value WHERE id=p_church_id;
      INSERT INTO adpel_private.platform_church_setup(church_id,primary_color,secondary_color,desired_modules,revision)
        VALUES(p_church_id,color_one,color_two,modules,next_revision)
        ON CONFLICT(church_id) DO UPDATE SET primary_color=excluded.primary_color,secondary_color=excluded.secondary_color,
          desired_modules=excluded.desired_modules,revision=excluded.revision;
      output:=jsonb_build_object('church_id',p_church_id,'revision',next_revision);
    ELSIF p_action IN ('create_unit','rename_unit') THEN
      IF jsonb_typeof(p_payload->'unit_id') IS DISTINCT FROM 'string' THEN
        RAISE EXCEPTION 'Identificador inválido.' USING ERRCODE='22023';
      END IF;
      unit_id:=(p_payload->>'unit_id')::uuid;
      IF p_action='create_unit' THEN
        INSERT INTO public.congregations(id,church_id,slug,name,active) VALUES(unit_id,p_church_id,slug_value,name_value,false);
      ELSE
        IF jsonb_typeof(p_payload->'expected_name') IS DISTINCT FROM 'string' THEN
          RAISE EXCEPTION 'Nome anterior obrigatório.' USING ERRCODE='22023';
        END IF;
        SELECT * INTO unit_row FROM public.congregations g WHERE g.id=unit_id AND g.church_id=p_church_id FOR UPDATE;
        IF NOT FOUND OR unit_row.active IS TRUE THEN
          RAISE EXCEPTION 'Unidade indisponível para preparação.' USING ERRCODE='42501';
        END IF;
        IF unit_row.name IS DISTINCT FROM p_payload->>'expected_name' THEN
          RAISE EXCEPTION 'Unidade desatualizada; consulte novamente.' USING ERRCODE='40001';
        END IF;
        UPDATE public.congregations SET name=name_value WHERE id=unit_id AND church_id=p_church_id;
      END IF;
      output:=jsonb_build_object('church_id',p_church_id,'unit_id',unit_id,'active',false);
    ELSE
      IF jsonb_typeof(p_payload->'user_id') IS DISTINCT FROM 'string' THEN
        RAISE EXCEPTION 'Identificador inválido.' USING ERRCODE='22023';
      END IF;
      target_user:=(p_payload->>'user_id')::uuid;
      IF p_action='propose_admin' THEN
        IF NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=target_user AND u.confirmed_at IS NOT NULL
           AND u.is_anonymous IS FALSE AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=now())) THEN
          RAISE EXCEPTION 'Conta indisponível para indicação.' USING ERRCODE='22023';
        END IF;
        INSERT INTO adpel_private.platform_admin_candidates(church_id,user_id,state) VALUES(p_church_id,target_user,'proposed')
          ON CONFLICT(church_id,user_id) DO UPDATE SET state='proposed';
      ELSE
        UPDATE adpel_private.platform_admin_candidates SET state='cancelled' WHERE church_id=p_church_id AND user_id=target_user;
        IF NOT FOUND THEN RAISE EXCEPTION 'Indicação não encontrada.' USING ERRCODE='22023'; END IF;
      END IF;
      output:=jsonb_build_object('church_id',p_church_id,'user_id',target_user,'state',
        CASE WHEN p_action='propose_admin' THEN 'proposed' ELSE 'cancelled' END);
    END IF;
  END IF;
  INSERT INTO adpel_private.platform_onboarding_audit(request_id,actor_id,church_id,action,input,result)
    VALUES(p_request_id,actor,p_church_id,p_action,p_payload,output);
  RETURN output;
END;
$$;
REVOKE ALL ON FUNCTION adpel_private.platform_onboarding_command(uuid,text,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION adpel_private.platform_onboarding_command(uuid,text,uuid,jsonb) TO authenticated;

CREATE FUNCTION public.platform_onboarding_catalog(p_kind text,p_church_id uuid DEFAULT NULL,p_page integer DEFAULT 0)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$
  SELECT adpel_private.platform_onboarding_catalog(p_kind,p_church_id,p_page);
$$;
CREATE FUNCTION public.platform_onboarding_command(p_request_id uuid,p_action text,p_church_id uuid,p_payload jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$
  SELECT adpel_private.platform_onboarding_command(p_request_id,p_action,p_church_id,p_payload);
$$;
REVOKE ALL ON FUNCTION public.platform_onboarding_catalog(text,uuid,integer),
  public.platform_onboarding_command(uuid,text,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.platform_onboarding_catalog(text,uuid,integer),
  public.platform_onboarding_command(uuid,text,uuid,jsonb) TO authenticated;

-- Bootstrap operacional separado do onboarding. Nenhuma conta é provisionada
-- ao aplicar a migration; somente o proprietário autorizado do banco pode
-- conceder a primeira permissão após conferir a identidade e aprovar o release.
CREATE TABLE adpel_private.platform_admin_bootstrap_audit (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton IS TRUE),
  user_id uuid NOT NULL,
  database_role name NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE adpel_private.platform_admin_bootstrap_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON adpel_private.platform_admin_bootstrap_audit FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION adpel_private.bootstrap_first_platform_admin(p_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $bootstrap$
BEGIN
  -- Sem SECURITY DEFINER e sem grants ao cliente; o operador deve possuir
  -- explicitamente as tabelas privadas e o papel de administrador no banco.
  LOCK TABLE public.platform_admins IN SHARE ROW EXCLUSIVE MODE;
  IF EXISTS (SELECT 1 FROM public.platform_admins) OR
     EXISTS (SELECT 1 FROM adpel_private.platform_admin_bootstrap_audit) THEN
    RAISE EXCEPTION 'Primeiro administrador já provisionado; revisar auditoria antes de qualquer alteração.' USING ERRCODE='42501';
  END IF;
  IF p_user_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM auth.users u WHERE u.id=p_user_id
      AND u.confirmed_at IS NOT NULL AND u.is_anonymous IS FALSE
      AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until <= now())
  ) THEN
    RAISE EXCEPTION 'Conta Auth confirmada e elegível obrigatória.' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.platform_admins(user_id,active) VALUES (p_user_id,true);
  INSERT INTO adpel_private.platform_admin_bootstrap_audit(user_id,database_role)
    VALUES (p_user_id,current_user);
END;
$bootstrap$;
REVOKE ALL ON FUNCTION adpel_private.bootstrap_first_platform_admin(uuid)
  FROM PUBLIC,anon,authenticated,service_role;

NOTIFY pgrst,'reload schema';
COMMIT;

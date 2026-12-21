\set ON_ERROR_STOP on
BEGIN;
SELECT id AS legacy_congregation_id FROM public.congregations WHERE slug='adpel-santo-andre' \gset
INSERT INTO public.churches(id,slug,name) VALUES('22222222-2222-4222-8222-222222222222','igreja-teste','Igreja de teste');
INSERT INTO public.congregations(id,slug,name,active,church_id)
  VALUES('33333333-3333-4333-8333-333333333333','igreja-teste-centro','Centro de teste',false,'22222222-2222-4222-8222-222222222222');

-- Contas artificiais: 1 participante; 2 administrador da igreja; 3 admin local;
-- 4 pendente; 5 suspenso; 6 não confirmado; 7 master plataforma; 8 metadados
-- forjados; 9 anônima; 10 banida; 11 excluída; 12 suspensa na congregação;
-- 13 vinculada somente ao rascunho; 14 pastor sem permissão de admin.
INSERT INTO auth.users(id,email,email_confirmed_at,is_anonymous,banned_until,deleted_at,raw_user_meta_data)
SELECT ('00000000-0000-4000-8000-' || lpad(i::text,12,'0'))::uuid,
       i::text || '@example.invalid', CASE WHEN i=6 THEN NULL ELSE now() END,
       i=9, CASE WHEN i=10 THEN now()+interval '1 day' ELSE NULL END,
       CASE WHEN i=11 THEN now() ELSE NULL END,
       CASE WHEN i=8 THEN '{"role":"master","church_admin":true,"platform_admin":true}'::jsonb ELSE '{}'::jsonb END
FROM generate_series(1,14) i;
INSERT INTO public.church_memberships(church_id,user_id,role,status)
SELECT CASE WHEN i=13 THEN '22222222-2222-4222-8222-222222222222'::uuid ELSE '8ba1cae0-d8b2-4b5f-9502-9042437f3047'::uuid END,
       ('00000000-0000-4000-8000-' || lpad(i::text,12,'0'))::uuid,
       CASE WHEN i=2 OR i=13 THEN 'church_admin' ELSE 'participant' END,
       CASE WHEN i=4 THEN 'pending' WHEN i=5 THEN 'suspended' ELSE 'active' END
FROM generate_series(1,14) i WHERE i NOT IN (7,8);
INSERT INTO public.congregation_memberships(church_id,congregation_id,user_id,role,status)
SELECT CASE WHEN i=13 THEN '22222222-2222-4222-8222-222222222222'::uuid ELSE '8ba1cae0-d8b2-4b5f-9502-9042437f3047'::uuid END,
       CASE WHEN i=13 THEN '33333333-3333-4333-8333-333333333333'::uuid ELSE :'legacy_congregation_id'::uuid END,
       ('00000000-0000-4000-8000-' || lpad(i::text,12,'0'))::uuid,
       CASE WHEN i=3 THEN 'congregation_admin' WHEN i=14 THEN 'pastor' ELSE 'member' END,
       CASE WHEN i=12 THEN 'suspended' ELSE 'active' END
FROM generate_series(1,14) i WHERE i NOT IN (2,7,8);
INSERT INTO public.platform_admins(user_id,active) VALUES
 ('00000000-0000-4000-8000-000000000007',true),
 ('00000000-0000-4000-8000-000000000008',false),
 ('00000000-0000-4000-8000-000000000010',true);

-- Uma tabela de domínio descartável comprova a composição real com RLS;
-- não cria nenhuma policy nova nos módulos produtivos.
CREATE TABLE public.scope_probe (
  id int PRIMARY KEY,
  church_id uuid NOT NULL,
  congregation_id uuid,
  label text NOT NULL
);
INSERT INTO public.scope_probe VALUES
 (1,'8ba1cae0-d8b2-4b5f-9502-9042437f3047',NULL,'matriz'),
 (2,'8ba1cae0-d8b2-4b5f-9502-9042437f3047',:'legacy_congregation_id','congregação'),
 (3,'22222222-2222-4222-8222-222222222222',NULL,'rascunho'),
 (4,'8ba1cae0-d8b2-4b5f-9502-9042437f3047','33333333-3333-4333-8333-333333333333','escopo incompatível');
ALTER TABLE public.scope_probe ENABLE ROW LEVEL SECURITY;
GRANT SELECT, UPDATE ON public.scope_probe TO authenticated;
CREATE POLICY probe_read ON public.scope_probe FOR SELECT TO authenticated
 USING (adpel_private.has_church_scope(church_id,congregation_id));
CREATE POLICY probe_update ON public.scope_probe FOR UPDATE TO authenticated
 USING (adpel_private.can_manage_church_scope(church_id,congregation_id))
 WITH CHECK (adpel_private.can_manage_church_scope(church_id,congregation_id));
-- Matriz de expectativas por conta, a verificação usa SET ROLE (RLS efetiva).
DO $test$
DECLARE
  r record; actual_count integer; seen integer; modified integer;
  c_id uuid; u_id uuid;
BEGIN
  SELECT id INTO c_id FROM public.congregations WHERE slug='adpel-santo-andre';
  IF has_function_privilege('anon','public.get_my_church_scopes()','EXECUTE')
     OR has_function_privilege('anon','public.resolve_my_church_scope(uuid,uuid)','EXECUTE')
     OR has_function_privilege('anon','public.is_platform_admin()','EXECUTE')
     OR has_function_privilege('service_role','public.is_platform_admin()','EXECUTE')
     OR has_table_privilege('anon','public.platform_admins','SELECT')
     OR has_table_privilege('authenticated','public.platform_admins','INSERT')
     OR has_table_privilege('authenticated','public.platform_admins','UPDATE') THEN
    RAISE EXCEPTION 'grants inseguros';
  END IF;
  FOR r IN SELECT * FROM (VALUES
    -- conta, escopos, matriz_read, local_read, matriz_admin, local_admin, master
    (1,2,true,true,false,false,false),
    (2,2,true,true,true,true,false),
    (3,2,true,true,false,true,false),
    (4,0,false,false,false,false,false),
    (5,0,false,false,false,false,false),
    (6,0,false,false,false,false,false),
    (7,0,false,false,false,false,true),
    (8,0,false,false,false,false,false),
    (9,0,false,false,false,false,false),
    (10,0,false,false,false,false,false),
    (11,0,false,false,false,false,false),
    (12,1,true,false,false,false,false),
    (13,0,false,false,false,false,false),
    (14,2,true,true,false,false,false)
  ) v(i,n,root_read,local_read,root_admin,local_admin,platform_admin)
  LOOP
    u_id := ('00000000-0000-4000-8000-' || lpad(r.i::text,12,'0'))::uuid;
    PERFORM set_config('request.jwt.claim.sub',u_id::text,true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    SELECT count(*) INTO actual_count FROM public.get_my_church_scopes();
    IF actual_count <> r.n
       OR adpel_private.has_church_scope('8ba1cae0-d8b2-4b5f-9502-9042437f3047',NULL) IS DISTINCT FROM r.root_read
       OR adpel_private.has_church_scope('8ba1cae0-d8b2-4b5f-9502-9042437f3047',c_id) IS DISTINCT FROM r.local_read
       OR adpel_private.can_manage_church_scope('8ba1cae0-d8b2-4b5f-9502-9042437f3047',NULL) IS DISTINCT FROM r.root_admin
       OR adpel_private.can_manage_church_scope('8ba1cae0-d8b2-4b5f-9502-9042437f3047',c_id) IS DISTINCT FROM r.local_admin
       OR public.is_platform_admin() IS DISTINCT FROM r.platform_admin
       OR adpel_private.has_church_scope('22222222-2222-4222-8222-222222222222',NULL)
       OR adpel_private.has_church_scope('8ba1cae0-d8b2-4b5f-9502-9042437f3047','33333333-3333-4333-8333-333333333333')
       OR adpel_private.has_church_scope(NULL,NULL) THEN
      RAISE EXCEPTION 'escopo incorreto da conta sintética %',r.i;
    END IF;
    SELECT count(*) INTO seen FROM public.scope_probe;
    IF seen<>r.n THEN RAISE EXCEPTION 'RLS de domínio leu escopo incorreto: %',r.i; END IF;
    UPDATE public.scope_probe SET label=label || '.' WHERE id=1;
    GET DIAGNOSTICS modified=ROW_COUNT;
    IF (modified=1) IS DISTINCT FROM r.root_admin THEN RAISE EXCEPTION 'RLS de matriz incorreta: %',r.i; END IF;
    UPDATE public.scope_probe SET label=label || '.' WHERE id=2;
    GET DIAGNOSTICS modified=ROW_COUNT;
    IF (modified=1) IS DISTINCT FROM r.local_admin THEN RAISE EXCEPTION 'RLS local incorreta: %',r.i; END IF;
    IF (SELECT count(*) FROM public.platform_admins WHERE user_id<>u_id)<>0 THEN
      RAISE EXCEPTION 'listagem de outros masters';
    END IF;
    EXECUTE 'RESET ROLE';
  END LOOP;

  -- Admin de matriz não pode mover o registro para um tenant não autorizado.
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    UPDATE public.scope_probe SET church_id='22222222-2222-4222-8222-222222222222' WHERE id=1;
    RAISE EXCEPTION 'admin alterou escopo para outra igreja';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'RESET ROLE';
  -- Admin local não pode mover um registro de sua unidade para a matriz.
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    UPDATE public.scope_probe SET congregation_id=NULL WHERE id=2;
    RAISE EXCEPTION 'admin local alterou escopo para matriz';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'RESET ROLE';

  -- Mesmo token, status revogado no banco. Deve refletir imediatamente.
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
  UPDATE public.church_memberships SET status='suspended'
   WHERE church_id='8ba1cae0-d8b2-4b5f-9502-9042437f3047' AND user_id='00000000-0000-4000-8000-000000000002';
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF EXISTS(SELECT 1 FROM public.get_my_church_scopes()) OR
    adpel_private.can_manage_church_scope('8ba1cae0-d8b2-4b5f-9502-9042437f3047',c_id) THEN
    RAISE EXCEPTION 'revogação do admin não teve efeito';
  END IF;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000007',true);
  UPDATE public.platform_admins SET active=false WHERE user_id='00000000-0000-4000-8000-000000000007';
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF public.is_platform_admin() THEN RAISE EXCEPTION 'revogação do master não teve efeito'; END IF;
  BEGIN
    UPDATE public.platform_admins SET active=true;
    RAISE EXCEPTION 'auto-promoção para master da plataforma';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'RESET ROLE';

  PERFORM set_config('request.jwt.claim.sub','',true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF public.is_platform_admin() OR EXISTS(SELECT 1 FROM public.get_my_church_scopes()) THEN
    RAISE EXCEPTION 'sessão sem usuário não deveria ter escopo';
  END IF;
  EXECUTE 'RESET ROLE';
END
$test$;
ROLLBACK;
SELECT 'Autorização multi-igrejas: PASS';

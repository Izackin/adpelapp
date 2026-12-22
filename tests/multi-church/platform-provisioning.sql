\set ON_ERROR_STOP on
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at,raw_user_meta_data) VALUES
 ('00000000-0000-4000-8000-000000000081','bootstrap-eligible@example.invalid',now(),'{}'),
 ('00000000-0000-4000-8000-000000000082','bootstrap-unconfirmed@example.invalid',NULL,'{"role":"master"}'),
 ('00000000-0000-4000-8000-000000000083','bootstrap-other@example.invalid',now(),'{}');
DO $test$
DECLARE a uuid:='00000000-0000-4000-8000-000000000081'; b uuid:='00000000-0000-4000-8000-000000000082';
  c uuid:='00000000-0000-4000-8000-000000000083'; denied boolean;
BEGIN
  IF EXISTS (SELECT FROM public.platform_admins) OR EXISTS (SELECT FROM adpel_private.platform_admin_bootstrap_audit) THEN
    RAISE EXCEPTION 'migration não deve provisionar conta';
  END IF;
  IF has_function_privilege('anon','adpel_private.bootstrap_first_platform_admin(uuid)','EXECUTE')
    OR has_function_privilege('authenticated','adpel_private.bootstrap_first_platform_admin(uuid)','EXECUTE')
    OR has_function_privilege('service_role','adpel_private.bootstrap_first_platform_admin(uuid)','EXECUTE')
    OR has_table_privilege('authenticated','adpel_private.platform_admin_bootstrap_audit','SELECT')
    OR has_table_privilege('service_role','public.platform_admins','INSERT') THEN
    RAISE EXCEPTION 'grants incongruentes no provisionamento';
  END IF;
  denied:=false;
  BEGIN PERFORM adpel_private.bootstrap_first_platform_admin(b); EXCEPTION WHEN invalid_parameter_value THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'conta não confirmada provisionada'; END IF;
  PERFORM set_config('request.jwt.claim.sub',a::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  denied:=false;
  BEGIN PERFORM adpel_private.bootstrap_first_platform_admin(a); EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'cliente provisionou administrador'; END IF;
  EXECUTE 'RESET ROLE';
  PERFORM adpel_private.bootstrap_first_platform_admin(a);
  IF (SELECT count(*) FROM public.platform_admins WHERE active AND user_id=a)<>1
    OR (SELECT count(*) FROM adpel_private.platform_admin_bootstrap_audit WHERE user_id=a)<>1
    OR EXISTS(SELECT FROM public.platform_admins WHERE user_id<>a)
    OR EXISTS(SELECT FROM public.church_memberships)
    OR EXISTS(SELECT FROM public.congregation_memberships) THEN
    RAISE EXCEPTION 'provisionamento não isolado ou auditoria ausente';
  END IF;
  PERFORM set_config('request.jwt.claim.sub',a::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF public.is_platform_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'permissão não confirmada'; END IF;
  IF jsonb_array_length(public.platform_onboarding_catalog('churches',NULL,0))<>1 THEN RAISE EXCEPTION 'catálogo inicial errado'; END IF;
  EXECUTE 'RESET ROLE';
  denied:=false;
  BEGIN PERFORM adpel_private.bootstrap_first_platform_admin(c); EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'segundo bootstrap aceito'; END IF;
  UPDATE public.platform_admins SET active=false WHERE user_id=a;
  denied:=false;
  BEGIN PERFORM adpel_private.bootstrap_first_platform_admin(c); EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'revogação permitiu novo bootstrap'; END IF;
END
$test$;
ROLLBACK;
\echo PASS provisionamento inicial exclusivamente do operador, auditoria e bloqueio de segundo bootstrap

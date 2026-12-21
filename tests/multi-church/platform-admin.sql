\set ON_ERROR_STOP on
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at,raw_user_meta_data) VALUES
 ('00000000-0000-4000-8000-000000000001','platform@example.invalid',now(),'{}'),
 ('00000000-0000-4000-8000-000000000002','ordinary@example.invalid',now(),'{"platform_admin":true,"role":"master"}'),
 ('00000000-0000-4000-8000-000000000003','unconfirmed@example.invalid',NULL,'{}'),
 ('00000000-0000-4000-8000-000000000004','other-platform@example.invalid',now(),'{}');
INSERT INTO public.platform_admins(user_id,active) VALUES
 ('00000000-0000-4000-8000-000000000001',true),
 ('00000000-0000-4000-8000-000000000004',true);
INSERT INTO public.church_memberships(church_id,user_id,role,status) VALUES
 ('8ba1cae0-d8b2-4b5f-9502-9042437f3047','00000000-0000-4000-8000-000000000002','church_admin','active');

DO $test$
DECLARE a uuid:='00000000-0000-4000-8000-000000000001'; b uuid:='00000000-0000-4000-8000-000000000002';
  other_admin uuid:='00000000-0000-4000-8000-000000000004';
  c uuid:='22222222-2222-4222-8222-222222222222'; d uuid:='33333333-3333-4333-8333-333333333333';
  u uuid:='44444444-4444-4444-8444-444444444444'; req uuid:='55555555-5555-4555-8555-555555555555';
  legacy uuid:='8ba1cae0-d8b2-4b5f-9502-9042437f3047'; r jsonb; setup jsonb; denied boolean;
BEGIN
  IF has_function_privilege('anon','public.platform_onboarding_command(uuid,text,uuid,jsonb)','EXECUTE')
    OR has_function_privilege('service_role','public.platform_onboarding_command(uuid,text,uuid,jsonb)','EXECUTE')
    OR has_function_privilege('anon','public.platform_onboarding_catalog(text,uuid,integer)','EXECUTE')
    OR has_function_privilege('authenticated','adpel_private.require_onboarding_admin(boolean)','EXECUTE')
    OR has_table_privilege('authenticated','adpel_private.platform_onboarding_audit','SELECT')
    OR has_table_privilege('authenticated','adpel_private.platform_church_setup','UPDATE')
    OR has_table_privilege('authenticated','adpel_private.platform_admin_candidates','INSERT') THEN
    RAISE EXCEPTION 'grants inseguros';
  END IF;
  PERFORM set_config('request.jwt.claim.sub',b::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  denied:=false;
  BEGIN PERFORM public.platform_onboarding_catalog('churches',NULL,0); EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'admin local/igreja ou metadata abriu catálogo'; END IF;
  denied:=false;
  BEGIN PERFORM public.platform_onboarding_command(req,'create_church',c,'{"name":"Teste","slug":"teste-c"}'); EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'admin igreja criou organização'; END IF;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub',a::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF jsonb_array_length(public.platform_onboarding_catalog('churches',NULL,0))<>1 THEN RAISE EXCEPTION 'catálogo inicial incorreto'; END IF;
  r:=public.platform_onboarding_command(req,'create_church',c,'{"name":"Teste C","slug":"teste-c"}');
  IF r->>'state'<>'draft' OR r IS DISTINCT FROM public.platform_onboarding_command(req,'create_church',c,'{"name":"Teste C","slug":"teste-c"}') THEN
    RAISE EXCEPTION 'replay não idempotente';
  END IF;
  denied:=false;
  BEGIN PERFORM public.platform_onboarding_command(req,'create_church',c,'{"name":"Outro","slug":"teste-c"}'); EXCEPTION WHEN invalid_parameter_value THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'replay aceitou payload divergente'; END IF;
  PERFORM public.platform_onboarding_command(gen_random_uuid(),'create_church',d,'{"name":"Teste D","slug":"teste-d"}');
  setup:='{"name":"Teste ajustado","primary_color":"#123ABC","secondary_color":"#001122","desired_modules":["agenda","members"],"expected_revision":0}';
  r:=public.platform_onboarding_command(gen_random_uuid(),'configure_church',c,setup);
  IF r->>'revision'<>'1' THEN RAISE EXCEPTION 'revisão inválida'; END IF;
  denied:=false;
  BEGIN PERFORM public.platform_onboarding_command(gen_random_uuid(),'configure_church',c,setup); EXCEPTION WHEN serialization_failure THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'configuração obsoleta aceita'; END IF;
  denied:=false;
  BEGIN PERFORM public.platform_onboarding_command(gen_random_uuid(),'configure_church',c,setup||'{"expected_revision":1,"desired_modules":["admin"]}'); EXCEPTION WHEN invalid_parameter_value THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'módulo não permitido aceito'; END IF;
  denied:=false;
  BEGIN PERFORM public.platform_onboarding_command(gen_random_uuid(),'configure_church',legacy,setup); EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'legado configurado'; END IF;
  denied:=false;
  BEGIN PERFORM public.platform_onboarding_command(gen_random_uuid(),'create_church',gen_random_uuid(),'{"name":"Invasão","slug":"invasao","state":"legacy"}'); EXCEPTION WHEN invalid_parameter_value THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'ativação por campo arbitrário aceita'; END IF;
  PERFORM public.platform_onboarding_command(gen_random_uuid(),'create_unit',c,jsonb_build_object('unit_id',u,'name','Centro','slug','teste-c-centro'));
  PERFORM public.platform_onboarding_command(gen_random_uuid(),'rename_unit',c,jsonb_build_object('unit_id',u,'name','Centro Novo','expected_name','Centro'));
  denied:=false;
  BEGIN PERFORM public.platform_onboarding_command(gen_random_uuid(),'rename_unit',d,jsonb_build_object('unit_id',u,'name','Invasão','expected_name','Centro Novo')); EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'edição de unidade entre igrejas aceita'; END IF;
  PERFORM public.platform_onboarding_command(gen_random_uuid(),'propose_admin',c,jsonb_build_object('user_id',b));
  denied:=false;
  BEGIN PERFORM public.platform_onboarding_command(gen_random_uuid(),'propose_admin',c,'{"user_id":"00000000-0000-4000-8000-000000000003"}'); EXCEPTION WHEN invalid_parameter_value THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'conta não confirmada indicada'; END IF;
  IF public.platform_onboarding_catalog('candidates',c,0)->0->>'state'<>'proposed' OR
     public.platform_onboarding_catalog('units',c,0)->0->>'active'<>'false' THEN RAISE EXCEPTION 'catálogo de rascunho inválido'; END IF;
  PERFORM public.platform_onboarding_command(gen_random_uuid(),'cancel_admin',c,jsonb_build_object('user_id',b));
  IF public.platform_onboarding_catalog('candidates',c,0)->0->>'state'<>'cancelled' THEN RAISE EXCEPTION 'cancelamento inválido'; END IF;
  IF jsonb_array_length(public.platform_onboarding_catalog('audit',c,0))<>6 THEN RAISE EXCEPTION 'auditoria divergente'; END IF;
  IF EXISTS(SELECT FROM public.churches WHERE id=c) OR EXISTS(SELECT FROM public.congregations WHERE id=u) THEN RAISE EXCEPTION 'rascunho exposto por tabela'; END IF;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub',other_admin::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  denied:=false;
  BEGIN PERFORM public.platform_onboarding_command(req,'create_church',c,'{"name":"Teste C","slug":"teste-c"}'); EXCEPTION WHEN invalid_parameter_value THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'replay por outro admin aceito'; END IF;
  EXECUTE 'RESET ROLE';
  IF EXISTS(SELECT FROM public.church_memberships WHERE church_id=c) OR EXISTS(SELECT FROM public.congregation_memberships WHERE church_id=c)
     OR (SELECT state FROM public.churches WHERE id=c)<>'draft' OR (SELECT active FROM public.congregations WHERE id=u) THEN
    RAISE EXCEPTION 'rascunho recebeu autorização ou ativação';
  END IF;
  UPDATE public.platform_admins SET active=false WHERE user_id=a;
  PERFORM set_config('request.jwt.claim.sub',a::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  denied:=false;
  BEGIN PERFORM public.platform_onboarding_catalog('churches',NULL,0); EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'revogação não aplicada'; END IF;
  denied:=false;
  BEGIN PERFORM public.platform_onboarding_command(req,'create_church',c,'{"name":"Teste C","slug":"teste-c"}'); EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'replay após revogação aceito'; END IF;
  EXECUTE 'RESET ROLE';
  IF (SELECT name FROM public.churches WHERE id=legacy)<>'ADPEL' OR (SELECT count(*) FROM public.members)<>1
     OR (SELECT count(*) FROM public.member_account_links)<>0 THEN RAISE EXCEPTION 'legado alterado'; END IF;
END
$test$;
ROLLBACK;
\echo PASS administração central: rascunhos, configuração, indicação sem acesso, auditoria e revogação

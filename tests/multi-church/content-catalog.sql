\set ON_ERROR_STOP on
BEGIN;
SELECT id AS a_local FROM public.congregations WHERE slug='adpel-santo-andre' \gset
INSERT INTO public.churches(id,slug,name) VALUES('22222222-2222-4222-8222-222222222222','igreja-piloto-b','Igreja piloto B');
INSERT INTO public.congregations(id,slug,name,active,church_id)
  VALUES('33333333-3333-4333-8333-333333333333','piloto-b-centro','Congregação B',false,'22222222-2222-4222-8222-222222222222');
INSERT INTO auth.users(id,email,email_confirmed_at,raw_user_meta_data)
SELECT ('00000000-0000-4000-9000-' || lpad(i::text,12,'0'))::uuid,
  i::text || '@example.invalid',now(),'{}'::jsonb FROM generate_series(1,6) i;
-- 1 platform admin, 2 admin A, 3 member A, 4 admin B, 5 independent, 6 local admin A.
INSERT INTO public.platform_admins(user_id,active) VALUES('00000000-0000-4000-9000-000000000001',true);
INSERT INTO public.church_memberships(church_id,user_id,role,status)
SELECT CASE WHEN i=4 THEN '22222222-2222-4222-8222-222222222222'::uuid ELSE '8ba1cae0-d8b2-4b5f-9502-9042437f3047'::uuid END,
 ('00000000-0000-4000-9000-' || lpad(i::text,12,'0'))::uuid,
 CASE WHEN i IN (2,4) THEN 'church_admin' ELSE 'participant' END,'active'
FROM unnest(ARRAY[2,3,4,6]) i;
INSERT INTO public.congregation_memberships(church_id,congregation_id,user_id,role,status)
VALUES('8ba1cae0-d8b2-4b5f-9502-9042437f3047',:'a_local','00000000-0000-4000-9000-000000000006','congregation_admin','active');
INSERT INTO public.church_content_catalog(church_id,congregation_id,kind,title,is_published) VALUES
(NULL,NULL,'course','publico',true),(NULL,NULL,'library','rascunho-global',false),
('8ba1cae0-d8b2-4b5f-9502-9042437f3047',NULL,'course','A-publicado',true),
('8ba1cae0-d8b2-4b5f-9502-9042437f3047',NULL,'course','A-rascunho',false),
('8ba1cae0-d8b2-4b5f-9502-9042437f3047',:'a_local','library','A-unidade',false),
('22222222-2222-4222-8222-222222222222',NULL,'library','B-publicado',true);
SET LOCAL ROLE anon;
DO $$ BEGIN
 IF (SELECT array_agg(title ORDER BY title) FROM public.church_content_catalog) IS DISTINCT FROM ARRAY['publico'] THEN RAISE EXCEPTION 'anon: escopo incorreto'; END IF;
 BEGIN
 INSERT INTO public.church_content_catalog(kind,title) VALUES('course','indevido');
 RAISE EXCEPTION 'anon gravou'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
-- Admin de B não opera enquanto B for rascunho.
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-9000-000000000004',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF (SELECT count(id) FROM public.church_content_catalog) <> 1 THEN RAISE EXCEPTION 'rascunho B vazou'; END IF;
END $$;
RESET ROLE;
-- Somente fixture: simula segunda organização ativa; rollback ao final.
ALTER TABLE public.churches DROP CONSTRAINT churches_phase1_state;
ALTER TABLE public.congregations DROP CONSTRAINT congregations_phase1_guard;
ALTER POLICY congregations_active_read ON public.congregations USING (active IS TRUE);
UPDATE public.churches SET state='legacy' WHERE id='22222222-2222-4222-8222-222222222222';
UPDATE public.congregations SET active=true WHERE id='33333333-3333-4333-8333-333333333333';
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF (SELECT array_agg(title ORDER BY title) FROM public.church_content_catalog) IS DISTINCT FROM ARRAY['B-publicado','publico'] THEN RAISE EXCEPTION 'B: isolamento inválido'; END IF;
 UPDATE public.church_content_catalog SET title='indevido' WHERE title='A-publicado';
 IF FOUND THEN RAISE EXCEPTION 'B editou A'; END IF;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-9000-000000000001',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF (SELECT array_agg(title ORDER BY title) FROM public.church_content_catalog) IS DISTINCT FROM ARRAY['publico','rascunho-global'] THEN RAISE EXCEPTION 'master acessou igreja'; END IF;
 INSERT INTO public.church_content_catalog(kind,title) VALUES('course','novo-global');
 BEGIN
 INSERT INTO public.church_content_catalog(church_id,kind,title) VALUES('8ba1cae0-d8b2-4b5f-9502-9042437f3047','course','indevido');
 RAISE EXCEPTION 'master criou em igreja'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-9000-000000000002',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF (SELECT array_agg(title ORDER BY title) FROM public.church_content_catalog) IS DISTINCT FROM ARRAY['A-publicado','A-rascunho','A-unidade','publico'] THEN RAISE EXCEPTION 'admin A: escopo incorreto'; END IF;
 UPDATE public.church_content_catalog SET is_published=true WHERE title='A-rascunho';
 IF NOT FOUND THEN RAISE EXCEPTION 'admin não publicou'; END IF;
 UPDATE public.church_content_catalog SET title='indevido' WHERE title='B-publicado';
 IF FOUND THEN RAISE EXCEPTION 'admin A editou B'; END IF;
 BEGIN
 UPDATE public.church_content_catalog SET church_id=NULL WHERE title='A-publicado';
 RAISE EXCEPTION 'escopo mutável'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
 INSERT INTO public.church_content_catalog(kind,title) VALUES('course','global indevido');
 RAISE EXCEPTION 'admin igreja criou global'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-9000-000000000003',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF (SELECT array_agg(title ORDER BY title) FROM public.church_content_catalog) IS DISTINCT FROM ARRAY['A-publicado','A-rascunho','publico'] THEN RAISE EXCEPTION 'membro viu escopo indevido'; END IF;
 UPDATE public.church_content_catalog SET title='indevido' WHERE title='A-publicado';
 IF FOUND THEN RAISE EXCEPTION 'membro editou'; END IF;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-9000-000000000006',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF NOT EXISTS(SELECT id FROM public.church_content_catalog WHERE title='A-unidade') THEN RAISE EXCEPTION 'admin local não viu rascunho local'; END IF;
 UPDATE public.church_content_catalog SET title='indevido' WHERE title='A-publicado';
 IF FOUND THEN RAISE EXCEPTION 'admin local editou matriz'; END IF;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-9000-000000000005',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF (SELECT array_agg(title ORDER BY title) FROM public.church_content_catalog) IS DISTINCT FROM ARRAY['publico'] THEN RAISE EXCEPTION 'conta independente viu dados privados'; END IF;
END $$;
RESET ROLE;
UPDATE public.church_memberships SET status='suspended' WHERE user_id='00000000-0000-4000-9000-000000000003';
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-9000-000000000003',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF (SELECT array_agg(title ORDER BY title) FROM public.church_content_catalog) IS DISTINCT FROM ARRAY['publico'] THEN RAISE EXCEPTION 'revogação não efetiva'; END IF;
END $$;
RESET ROLE;
ROLLBACK;

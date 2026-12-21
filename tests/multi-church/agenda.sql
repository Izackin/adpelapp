\set ON_ERROR_STOP on
BEGIN;
SELECT id AS a_local FROM public.congregations WHERE slug='adpel-santo-andre' \gset
INSERT INTO public.churches(id,slug,name) VALUES('22222222-2222-4222-8222-222222222222','igreja-piloto-b','Igreja piloto B');
INSERT INTO public.congregations(id,slug,name,active,church_id)
  VALUES('33333333-3333-4333-8333-333333333333','piloto-b-centro','Congregação B',false,'22222222-2222-4222-8222-222222222222');
INSERT INTO auth.users(id,email,email_confirmed_at,raw_user_meta_data)
SELECT ('00000000-0000-4000-9000-' || lpad(i::text,12,'0'))::uuid,
  i::text || '@example.invalid',now(),'{}'::jsonb
FROM generate_series(1,9) i;
-- 1 admin A, 2 admin local A, 3 membro A, 4 admin B, 5 membro B,
-- 6 sem vínculo, 7 participante de ambas, 8 master da plataforma, 9 suspenso A.
INSERT INTO public.church_memberships(church_id,user_id,role,status)
SELECT CASE WHEN i IN(4,5) THEN '22222222-2222-4222-8222-222222222222'::uuid ELSE '8ba1cae0-d8b2-4b5f-9502-9042437f3047'::uuid END,
  ('00000000-0000-4000-9000-' || lpad(i::text,12,'0'))::uuid,
  CASE WHEN i IN(1,4) THEN 'church_admin' ELSE 'participant' END,
  CASE WHEN i=9 THEN 'suspended' ELSE 'active' END
FROM generate_series(1,9) i WHERE i NOT IN(6,8);
INSERT INTO public.church_memberships(church_id,user_id,status)
  VALUES('22222222-2222-4222-8222-222222222222','00000000-0000-4000-9000-000000000007','active');
INSERT INTO public.congregation_memberships(church_id,congregation_id,user_id,role,status)
SELECT CASE WHEN i=5 THEN '22222222-2222-4222-8222-222222222222'::uuid ELSE '8ba1cae0-d8b2-4b5f-9502-9042437f3047'::uuid END,
  CASE WHEN i=5 THEN '33333333-3333-4333-8333-333333333333'::uuid ELSE :'a_local'::uuid END,
  ('00000000-0000-4000-9000-' || lpad(i::text,12,'0'))::uuid,
  CASE WHEN i=2 THEN 'congregation_admin' ELSE 'member' END,'active'
FROM unnest(ARRAY[2,3,5,7,9]) i;
INSERT INTO public.congregation_memberships(church_id,congregation_id,user_id,role,status)
  VALUES('22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333','00000000-0000-4000-9000-000000000007','member','active');
INSERT INTO public.platform_admins(user_id,active) VALUES('00000000-0000-4000-9000-000000000008',true);
INSERT INTO public.church_agenda_events(church_id,congregation_id,title,event_date,is_published,visibility)
  VALUES('22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333','B-local-publico',current_date+5,true,'public');
INSERT INTO public.church_agenda_announcements(church_id,congregation_id,title,is_published,visibility)
  VALUES('22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333','B-aviso-local-publico',true,'public');

-- A migração real mantém a segunda igreja bloqueada. Nem seu admin poderá
-- ler/criar agenda, e nem os slugs públicos revelam o rascunho.
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-9000-000000000004',true);
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  IF EXISTS(SELECT id FROM public.church_agenda_events)
    OR EXISTS(SELECT id FROM public.church_agenda_announcements) THEN
    RAISE EXCEPTION 'rascunho visível ao admin';
  END IF;
  BEGIN
    INSERT INTO public.church_agenda_events(church_id,title,event_date)
    VALUES('22222222-2222-4222-8222-222222222222','rascunho indevido',current_date+1);
    RAISE EXCEPTION 'rascunho aceita escrita de admin';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END;
$$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $$
BEGIN
  IF EXISTS(SELECT id FROM public.list_public_church_events('igreja-piloto-b','piloto-b-centro',current_date,current_date+30))
     OR EXISTS(SELECT id FROM public.list_public_church_announcements('igreja-piloto-b','piloto-b-centro')) THEN
    RAISE EXCEPTION 'rascunho público';
  END IF;
END;
$$;
RESET ROLE;

-- SOMENTE neste banco de teste e dentro da transação descartável, simular
-- a posterior liberação de duas igrejas operacionais. O SQL de produção
-- não remove nem altera nenhum destes guardas.
ALTER TABLE public.churches DROP CONSTRAINT churches_phase1_state;
ALTER TABLE public.congregations DROP CONSTRAINT congregations_phase1_guard;
ALTER POLICY congregations_active_read ON public.congregations USING (active IS TRUE);
UPDATE public.churches SET state='legacy' WHERE id='22222222-2222-4222-8222-222222222222';
UPDATE public.congregations SET active=true WHERE id='33333333-3333-4333-8333-333333333333';
INSERT INTO public.congregations(id,slug,name,active,church_id)
  VALUES('99999999-9999-4999-8999-999999999999','unidade-inativa','Inativa A',false,'8ba1cae0-d8b2-4b5f-9502-9042437f3047');

INSERT INTO public.church_agenda_events(church_id,congregation_id,title,event_date,is_published,is_active,visibility)
VALUES
 ('8ba1cae0-d8b2-4b5f-9502-9042437f3047',NULL,'A-matriz-publico',current_date+5,true,true,'public'),
 ('8ba1cae0-d8b2-4b5f-9502-9042437f3047',NULL,'A-matriz-membros',current_date+5,true,true,'members'),
 ('8ba1cae0-d8b2-4b5f-9502-9042437f3047',NULL,'A-matriz-rascunho',current_date+5,false,true,'public'),
 ('8ba1cae0-d8b2-4b5f-9502-9042437f3047',:'a_local','A-local-publico',current_date+5,true,true,'public'),
 ('8ba1cae0-d8b2-4b5f-9502-9042437f3047',:'a_local','A-local-membros',current_date+5,true,true,'members'),
 ('8ba1cae0-d8b2-4b5f-9502-9042437f3047',:'a_local','A-local-inativo',current_date+5,true,false,'public'),
 ('8ba1cae0-d8b2-4b5f-9502-9042437f3047','99999999-9999-4999-8999-999999999999','A-unidade-inativa',current_date+5,true,true,'public'),
 ('22222222-2222-4222-8222-222222222222',NULL,'B-matriz-publico',current_date+5,true,true,'public'),
 ('22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333','B-local-membros',current_date+5,true,true,'members'),
 ('22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333','B-local-rascunho',current_date+5,false,true,'public'),
 ('22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333','B-local-inativo',current_date+5,true,false,'public');

INSERT INTO public.church_agenda_announcements(church_id,congregation_id,title,is_published,visibility,start_date,end_date)
VALUES
 ('8ba1cae0-d8b2-4b5f-9502-9042437f3047',NULL,'A-aviso-matriz-publico',true,'public',current_date-2,current_date+2),
 ('8ba1cae0-d8b2-4b5f-9502-9042437f3047',NULL,'A-aviso-matriz-membros',true,'members',current_date-2,current_date+2),
 ('8ba1cae0-d8b2-4b5f-9502-9042437f3047',NULL,'A-aviso-matriz-expirado',true,'public',current_date-5,current_date-3),
 ('8ba1cae0-d8b2-4b5f-9502-9042437f3047',:'a_local','A-aviso-local-publico',true,'public',NULL,NULL),
 ('8ba1cae0-d8b2-4b5f-9502-9042437f3047',:'a_local','A-aviso-local-rascunho',false,'public',NULL,NULL),
 ('22222222-2222-4222-8222-222222222222',NULL,'B-aviso-matriz-publico',true,'public',NULL,NULL),
 ('22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333','B-aviso-local-membros',true,'members',NULL,NULL),
 ('22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333','B-aviso-local-futuro',true,'public',current_date+3,NULL);

-- Integridade referencial do pai: mesmo o proprietário não pode cruzar igreja/unidade.
DO $$
BEGIN
  BEGIN
    INSERT INTO public.church_agenda_events(church_id,congregation_id,title,event_date)
    VALUES('8ba1cae0-d8b2-4b5f-9502-9042437f3047','33333333-3333-4333-8333-333333333333','cruzamento',current_date+1);
    RAISE EXCEPTION 'FK do evento permite outra igreja';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.church_agenda_announcements(church_id,congregation_id,title)
    VALUES('8ba1cae0-d8b2-4b5f-9502-9042437f3047','33333333-3333-4333-8333-333333333333','cruzamento');
    RAISE EXCEPTION 'FK do aviso permite outra igreja';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
END;
$$;

-- O visitante só consulta conteúdo público intencionalmente publicado e por
-- igreja/unidade explícita. Sem SELECT direto, sem fallback e sem dados privados.
SET LOCAL ROLE anon;
DO $$
BEGIN
  IF has_column_privilege(current_user,'public.church_agenda_events','id','SELECT')
     OR has_column_privilege(current_user,'public.church_agenda_announcements','id','SELECT')
     OR has_table_privilege(current_user,'public.church_agenda_attendances','SELECT') THEN
    RAISE EXCEPTION 'anon tem acesso direto';
  END IF;
  IF (SELECT count(*) FROM public.list_public_church_events('adpel',NULL,current_date,current_date+30))<>1
     OR (SELECT count(*) FROM public.list_public_church_events('adpel','adpel-santo-andre',current_date,current_date+30))<>1
     OR (SELECT count(*) FROM public.list_public_church_events('igreja-piloto-b',NULL,current_date,current_date+30))<>1
     OR (SELECT count(*) FROM public.list_public_church_events('igreja-piloto-b','piloto-b-centro',current_date,current_date+30))<>1
     OR EXISTS(SELECT 1 FROM public.list_public_church_events('adpel','piloto-b-centro',current_date,current_date+30))
     OR EXISTS(SELECT 1 FROM public.list_public_church_events('adpel','unidade-inativa',current_date,current_date+30))
     OR EXISTS(SELECT 1 FROM public.list_public_church_events(NULL,NULL,current_date,current_date+30))
     OR EXISTS(SELECT 1 FROM public.list_public_church_events('adpel',NULL,current_date,current_date+366))
     OR EXISTS(SELECT 1 FROM public.list_public_church_events('adpel',NULL,current_date+10,current_date))
     OR (SELECT count(*) FROM public.list_public_church_announcements('adpel',NULL))<>1
     OR (SELECT count(*) FROM public.list_public_church_announcements('adpel','adpel-santo-andre'))<>1
     OR (SELECT count(*) FROM public.list_public_church_announcements('igreja-piloto-b',NULL))<>1
     OR (SELECT count(*) FROM public.list_public_church_announcements('igreja-piloto-b','piloto-b-centro'))<>1
     OR EXISTS(SELECT 1 FROM public.list_public_church_announcements('adpel','piloto-b-centro')) THEN
    RAISE EXCEPTION 'consulta pública não respeita escopo, visibilidade ou datas';
  END IF;
END;
$$;
RESET ROLE;

DO $test$
DECLARE
  r record; nr_events integer; nr_ann integer; modified integer;
  a_local uuid; a_root_event uuid; a_local_event uuid; b_local_event uuid; b_draft_event uuid;
  b_notice uuid; a_root_notice uuid; d uuid;
BEGIN
  SELECT id INTO a_local FROM public.congregations WHERE slug='adpel-santo-andre';
  SELECT id INTO a_root_event FROM public.church_agenda_events WHERE title='A-matriz-publico';
  SELECT id INTO a_local_event FROM public.church_agenda_events WHERE title='A-local-publico';
  SELECT id INTO b_local_event FROM public.church_agenda_events WHERE title='B-local-publico';
  SELECT id INTO b_draft_event FROM public.church_agenda_events WHERE title='B-local-rascunho';
  SELECT id INTO b_notice FROM public.church_agenda_announcements WHERE title='B-aviso-local-publico';
  SELECT id INTO a_root_notice FROM public.church_agenda_announcements WHERE title='A-aviso-matriz-publico';

  FOR r IN SELECT * FROM (VALUES
    (1,6,5), (2,5,4), (3,4,3), (4,5,4), (5,3,3),
    (6,0,0), (7,7,6), (8,0,0), (9,0,0)
  ) t(i,events,announcements) LOOP
    PERFORM set_config('request.jwt.claim.sub',('00000000-0000-4000-9000-' || lpad(r.i::text,12,'0')),true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    SELECT count(id) INTO nr_events FROM public.church_agenda_events;
    SELECT count(id) INTO nr_ann FROM public.church_agenda_announcements;
    IF nr_events<>r.events OR nr_ann<>r.announcements THEN
      RAISE EXCEPTION 'RLS conta %: eventos %, avisos %, esperado %/%',r.i,nr_events,nr_ann,r.events,r.announcements;
    END IF;
    EXECUTE 'RESET ROLE';
  END LOOP;

  PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-9000-000000000001',true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  INSERT INTO public.church_agenda_events(church_id,title,event_date)
    VALUES('8ba1cae0-d8b2-4b5f-9502-9042437f3047','novo admin A',current_date+1) RETURNING id INTO d;
  UPDATE public.church_agenda_events SET title='editado admin A' WHERE id=d;
  GET DIAGNOSTICS modified=ROW_COUNT; IF modified<>1 THEN RAISE EXCEPTION 'admin A não edita'; END IF;
  DELETE FROM public.church_agenda_events WHERE id=d;
  GET DIAGNOSTICS modified=ROW_COUNT; IF modified<>1 THEN RAISE EXCEPTION 'admin A não exclui'; END IF;

  INSERT INTO public.church_agenda_announcements(church_id,title) VALUES('8ba1cae0-d8b2-4b5f-9502-9042437f3047','novo aviso admin A') RETURNING id INTO d;
  UPDATE public.church_agenda_announcements SET title='editado aviso A' WHERE id=d;
  GET DIAGNOSTICS modified=ROW_COUNT; IF modified<>1 THEN RAISE EXCEPTION 'admin A não edita aviso'; END IF;
  DELETE FROM public.church_agenda_announcements WHERE id=d;
  GET DIAGNOSTICS modified=ROW_COUNT; IF modified<>1 THEN RAISE EXCEPTION 'admin A não exclui aviso'; END IF;

  UPDATE public.church_agenda_events SET title='cruzado' WHERE id=b_local_event;
  GET DIAGNOSTICS modified=ROW_COUNT; IF modified<>0 THEN RAISE EXCEPTION 'edição entre igrejas'; END IF;
  DELETE FROM public.church_agenda_announcements WHERE id=b_notice;
  GET DIAGNOSTICS modified=ROW_COUNT; IF modified<>0 THEN RAISE EXCEPTION 'exclusão entre igrejas'; END IF;
  BEGIN
    INSERT INTO public.church_agenda_events(church_id, title,event_date) VALUES('22222222-2222-4222-8222-222222222222','cruzado',current_date+1);
    RAISE EXCEPTION 'inserção entre igrejas';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE public.church_agenda_events SET church_id='22222222-2222-4222-8222-222222222222' WHERE id=a_root_event;
    RAISE EXCEPTION 'escopo editável';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM created_by FROM public.church_agenda_events WHERE id=a_root_event;
    RAISE EXCEPTION 'autor exposto';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'RESET ROLE';

  PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-9000-000000000002',true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  UPDATE public.church_agenda_events SET title=title WHERE id=a_local_event;
  GET DIAGNOSTICS modified=ROW_COUNT; IF modified<>1 THEN RAISE EXCEPTION 'admin local não gerencia unidade'; END IF;
  UPDATE public.church_agenda_announcements SET title='cruzado' WHERE id=a_root_notice;
  GET DIAGNOSTICS modified=ROW_COUNT; IF modified<>0 THEN RAISE EXCEPTION 'admin local gerencia matriz'; END IF;
  BEGIN
    INSERT INTO public.church_agenda_announcements(church_id,title) VALUES('8ba1cae0-d8b2-4b5f-9502-9042437f3047','cruzado');
    RAISE EXCEPTION 'admin local cria na matriz';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'RESET ROLE';

  PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-9000-000000000003',true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    INSERT INTO public.church_agenda_events(church_id,title,event_date) VALUES('8ba1cae0-d8b2-4b5f-9502-9042437f3047','membro indevido',current_date+1);
    RAISE EXCEPTION 'membro publica';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  INSERT INTO public.church_agenda_attendances(church_id,event_id) VALUES('8ba1cae0-d8b2-4b5f-9502-9042437f3047',a_root_event),('8ba1cae0-d8b2-4b5f-9502-9042437f3047',a_local_event);
  BEGIN
    INSERT INTO public.church_agenda_attendances(church_id,event_id) VALUES('8ba1cae0-d8b2-4b5f-9502-9042437f3047',a_root_event);
    RAISE EXCEPTION 'duplicidade aceita';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.church_agenda_attendances(church_id,event_id) VALUES('22222222-2222-4222-8222-222222222222',b_local_event);
    RAISE EXCEPTION 'confirmação em outra igreja';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.church_agenda_attendances(church_id,event_id) VALUES('22222222-2222-4222-8222-222222222222',a_root_event);
    RAISE EXCEPTION 'FK da confirmação aceita outro tenant';
  EXCEPTION WHEN insufficient_privilege OR foreign_key_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.church_agenda_attendances(church_id,event_id,user_id) VALUES('8ba1cae0-d8b2-4b5f-9502-9042437f3047',a_root_event,'00000000-0000-4000-9000-000000000002');
    RAISE EXCEPTION 'identidade falsificada';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'RESET ROLE';

  PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-9000-000000000005',true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  INSERT INTO public.church_agenda_attendances(church_id,event_id) VALUES('22222222-2222-4222-8222-222222222222',b_local_event);
  IF (SELECT count(*) FROM public.church_agenda_attendances)<>1 THEN RAISE EXCEPTION 'membro B lê confirmações de A'; END IF;
  BEGIN
    INSERT INTO public.church_agenda_attendances(church_id,event_id) VALUES('22222222-2222-4222-8222-222222222222',b_draft_event);
    RAISE EXCEPTION 'confirmação de rascunho';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'RESET ROLE';

  PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-9000-000000000004',true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF (SELECT count(*) FROM public.church_agenda_attendances)<>1 THEN RAISE EXCEPTION 'admin B lê lista de A'; END IF;
  EXECUTE 'RESET ROLE';

  PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-9000-000000000001',true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF (SELECT count(*) FROM public.church_agenda_attendances)<>2 THEN RAISE EXCEPTION 'admin A não vê somente suas confirmações'; END IF;
  DELETE FROM public.church_agenda_attendances WHERE event_id=a_root_event;
  GET DIAGNOSTICS modified=ROW_COUNT; IF modified<>0 THEN RAISE EXCEPTION 'admin cancelou em nome de outro'; END IF;
  EXECUTE 'RESET ROLE';

  UPDATE public.church_memberships SET status='suspended' WHERE church_id='8ba1cae0-d8b2-4b5f-9502-9042437f3047'
    AND user_id='00000000-0000-4000-9000-000000000003';
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-9000-000000000003',true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF EXISTS(SELECT id FROM public.church_agenda_events) THEN RAISE EXCEPTION 'revogação não bloqueou agenda'; END IF;
  DELETE FROM public.church_agenda_attendances WHERE event_id=a_root_event;
  GET DIAGNOSTICS modified=ROW_COUNT; IF modified<>1 THEN RAISE EXCEPTION 'titular não pode revogar sua presença'; END IF;
  BEGIN
    INSERT INTO public.church_agenda_attendances(church_id,event_id) VALUES('8ba1cae0-d8b2-4b5f-9502-9042437f3047',a_root_event);
    RAISE EXCEPTION 'vínculo revogado confirmou presença';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'RESET ROLE';
END
$test$;
ROLLBACK;
SELECT 'Piloto de agenda multi-igrejas: PASS';

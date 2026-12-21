\set ON_ERROR_STOP on
BEGIN;
-- IDs sintéticos e privados; todas as mutações serão revertidas.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.congregations WHERE slug='adpel-santo-andre' AND active
    AND church_id='8ba1cae0-d8b2-4b5f-9502-9042437f3047') THEN RAISE EXCEPTION 'congregação original não preservada'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.members WHERE id='11111111-1111-4111-8111-111111111111' AND congregation_id IS NULL)
    THEN RAISE EXCEPTION 'ficha antiga alterada'; END IF;
  IF EXISTS (SELECT 1 FROM public.church_memberships) OR EXISTS (SELECT 1 FROM public.congregation_memberships)
    THEN RAISE EXCEPTION 'vínculos criados sem aprovação'; END IF;
END;
$$;

INSERT INTO public.churches(id,slug,name)
  VALUES('22222222-2222-4222-8222-222222222222','igreja-teste','Igreja teste');
INSERT INTO public.congregations(id,slug,name,active,church_id)
  VALUES('33333333-3333-4333-8333-333333333333','igreja-teste-centro','Centro teste',false,'22222222-2222-4222-8222-222222222222');
DO $$
BEGIN
  BEGIN
    UPDATE public.churches SET state='legacy' WHERE slug='igreja-teste';
    RAISE EXCEPTION 'segunda igreja em operação';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE public.congregations SET active=true WHERE slug='igreja-teste-centro';
    RAISE EXCEPTION 'segunda congregação ativa';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE public.congregations SET church_id='22222222-2222-4222-8222-222222222222' WHERE slug='adpel-santo-andre';
    RAISE EXCEPTION 'congregação ativa movida a outra igreja';
  EXCEPTION WHEN check_violation THEN NULL; END;
END;
$$;

-- Acesso público conserva a opção do cadastro legado; igreja em rascunho não aparece.
SET LOCAL ROLE anon;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.churches)<>1 OR (SELECT count(*) FROM public.congregations)<>1 THEN
    RAISE EXCEPTION 'catálogo público incorreto';
  END IF;
  IF has_table_privilege(current_user,'public.church_memberships','SELECT') THEN
    RAISE EXCEPTION 'anon pode consultar vínculos';
  END IF;
END;
$$;
RESET ROLE;

-- Um cadastro confirmado para a igreja real ainda cria a ficha pendente.
-- Um cadastro declarado para a igreja em rascunho não entra nesse fluxo.
INSERT INTO auth.users(id,email,email_confirmed_at,raw_user_meta_data) VALUES
('44444444-4444-4444-8444-444444444444','a@example.invalid',now(),
 '{"registration_version":"1","full_name":"Pessoa Teste A","declared_type":"membro","registration_whatsapp":"11981234567","registration_privacy_ack":true,"congregation_slug":"adpel-santo-andre","role":"church_admin"}'),
('55555555-5555-4555-8555-555555555555','b@example.invalid',now(),
 '{"registration_version":"1","full_name":"Pessoa Teste B","declared_type":"membro","registration_whatsapp":"11981234568","registration_privacy_ack":true,"congregation_slug":"igreja-teste-centro","role":"church_admin"}');
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.member_registration_intakes WHERE user_id='44444444-4444-4444-8444-444444444444')
     OR EXISTS (SELECT 1 FROM public.member_registration_intakes WHERE user_id='55555555-5555-4555-8555-555555555555')
     OR EXISTS (SELECT 1 FROM public.church_memberships) THEN
    RAISE EXCEPTION 'regressão de cadastro ou promoção automática indevida';
  END IF;
END;
$$;
INSERT INTO public.church_memberships(church_id,user_id,role,status) VALUES
('8ba1cae0-d8b2-4b5f-9502-9042437f3047','44444444-4444-4444-8444-444444444444','participant','active'),
('22222222-2222-4222-8222-222222222222','55555555-5555-4555-8555-555555555555','church_admin','pending');

INSERT INTO public.congregation_memberships(church_id,congregation_id,user_id,role,status)
  SELECT church_id,id,'44444444-4444-4444-8444-444444444444','member','active'
  FROM public.congregations WHERE slug='adpel-santo-andre';
INSERT INTO public.congregation_memberships(church_id,congregation_id,user_id)
  VALUES('22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333','55555555-5555-4555-8555-555555555555');
DO $$
BEGIN
  BEGIN
    INSERT INTO public.congregation_memberships(church_id,congregation_id,user_id) VALUES
      ('8ba1cae0-d8b2-4b5f-9502-9042437f3047','33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444');
    RAISE EXCEPTION 'FK permitiu cruzar igrejas';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
END;
$$;

-- A e B só conseguem ler os próprios vínculos, mesmo em uma igreja em rascunho.
SELECT set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',true);
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.church_memberships)<>1
    OR (SELECT count(*) FROM public.congregation_memberships)<>1
    OR EXISTS(SELECT 1 FROM public.church_memberships WHERE user_id='55555555-5555-4555-8555-555555555555') THEN
    RAISE EXCEPTION 'isolamento de leitura falhou';
  END IF;
  BEGIN
    UPDATE public.church_memberships SET role='church_admin';
    RAISE EXCEPTION 'auto-promoção possível';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.church_memberships(church_id,user_id)
    VALUES('22222222-2222-4222-8222-222222222222','44444444-4444-4444-8444-444444444444');
    RAISE EXCEPTION 'auto-vínculo possível';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM public.congregation_memberships;
    RAISE EXCEPTION 'exclusão possível';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE public.congregations SET active=true;
    RAISE EXCEPTION 'ativação pelo cliente possível';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.churches(slug,name) VALUES('fraude','Fraude');
    RAISE EXCEPTION 'criação de igreja pelo cliente possível';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END;
$$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','55555555-5555-4555-8555-555555555555',true);
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.church_memberships)<>1
    OR (SELECT count(*) FROM public.congregation_memberships)<>1
    OR EXISTS(SELECT 1 FROM public.church_memberships WHERE user_id='44444444-4444-4444-8444-444444444444') THEN
    RAISE EXCEPTION 'isolamento da segunda conta falhou';
  END IF;
END;
$$;
RESET ROLE;

ROLLBACK;
SELECT 'Fundação multi-igrejas: PASS';

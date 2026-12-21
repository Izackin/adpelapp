\set ON_ERROR_STOP on
BEGIN;
DO $test$
DECLARE
  a constant uuid:='8ba1cae0-d8b2-4b5f-9502-9042437f3047';
  b constant uuid:='22222222-2222-4222-8222-222222222222';
  a1 uuid;
  a2 constant uuid:='44444444-4444-4444-8444-444444444444';
  b1 constant uuid:='33333333-3333-4333-8333-333333333333';
  inactive_unit constant uuid:='55555555-5555-4555-8555-555555555555';
  admin_a constant uuid:='00000000-0000-4000-9000-000000000001';
  local_a constant uuid:='00000000-0000-4000-9000-000000000002';
  member_a constant uuid:='00000000-0000-4000-9000-000000000003';
  admin_b constant uuid:='00000000-0000-4000-9000-000000000004';
  local_dest constant uuid:='00000000-0000-4000-9000-000000000005';
  platform_only constant uuid:='00000000-0000-4000-9000-000000000006';
  pastor_a constant uuid:='00000000-0000-4000-9000-000000000007';
  role_a uuid; role_b uuid; record_a uuid; record_b uuid; pending_a uuid;
  request_one constant uuid:='77777777-7777-4777-8777-777777777777';
  request_two constant uuid:='88888888-8888-4888-8888-888888888888';
  movement uuid; replay uuid; affected integer; actor uuid;
BEGIN
  SELECT id INTO a1 FROM public.congregations WHERE slug='adpel-santo-andre';
  INSERT INTO public.churches(id,slug,name) VALUES(b,'igreja-b','Igreja B');
  INSERT INTO public.congregations(id,church_id,slug,name,active)
    VALUES(a2,a,'a-segunda','Unidade A2',false),(b1,b,'b-primeira','Unidade B1',false),
      (inactive_unit,a,'a-inativa','Unidade inativa',false);
  INSERT INTO auth.users(id,email,email_confirmed_at,raw_user_meta_data)
    SELECT ('00000000-0000-4000-9000-'||lpad(i::text,12,'0'))::uuid,
      'members-'||i||'@example.invalid',now(),'{"role":"master"}'::jsonb FROM generate_series(1,7) i;
  INSERT INTO public.church_memberships(church_id,user_id,role,status)
    VALUES(a,admin_a,'church_admin','active'),(a,local_a,'participant','active'),(a,member_a,'participant','active'),
      (b,admin_b,'church_admin','active'),(a,local_dest,'participant','active'),(a,pastor_a,'participant','active');
  INSERT INTO public.congregation_memberships(church_id,congregation_id,user_id,role,status)
    VALUES(a,a1,local_a,'congregation_admin','active'),(a,a1,member_a,'member','active'),
      (a,a2,local_dest,'congregation_admin','active'),(a,a1,pastor_a,'pastor','active');
  INSERT INTO public.platform_admins(user_id,active) VALUES(platform_only,true);
  -- Draft church cannot read or create its own records even with a role.
  INSERT INTO public.church_member_roles(church_id,name) VALUES(b,'Membro') RETURNING id INTO role_b;
  INSERT INTO public.church_member_records(church_id,congregation_id,full_name,ecclesiastical_role_id)
    VALUES(b,b1,'Ficha B sintética',role_b) RETURNING id INTO record_b;
  PERFORM set_config('request.jwt.claim.sub',admin_b::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF EXISTS(SELECT id FROM public.church_member_roles) OR EXISTS(SELECT id FROM public.church_member_records) THEN
    RAISE EXCEPTION 'igreja rascunho visível';
  END IF;
  BEGIN
    INSERT INTO public.church_member_roles(church_id,name) VALUES(b,'Não permitido');
    RAISE EXCEPTION 'rascunho aceita escrita';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'RESET ROLE';

  -- Never remove these guards outside this rolled-back fixture.
  ALTER TABLE public.churches DROP CONSTRAINT churches_phase1_state;
  ALTER TABLE public.congregations DROP CONSTRAINT congregations_phase1_guard;
  ALTER POLICY congregations_active_read ON public.congregations USING (active IS TRUE);
  UPDATE public.churches SET state='legacy' WHERE id=b;
  UPDATE public.congregations SET active=true WHERE id IN(a2,b1);

  PERFORM set_config('request.jwt.claim.sub',admin_a::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  INSERT INTO public.church_member_roles(church_id,name) VALUES(a,'Pastor') RETURNING id INTO role_a;
  BEGIN
    INSERT INTO public.church_member_roles(church_id,name) VALUES(a,' PASTOR ');
    RAISE EXCEPTION 'cargo duplicado';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  IF (SELECT count(id) FROM public.church_member_roles)<>1 THEN RAISE EXCEPTION 'catálogo cruzado'; END IF;
  INSERT INTO public.church_member_records(church_id,congregation_id,full_name,member_number,status,ecclesiastical_role_id)
    VALUES(a,a1,'Ficha A sintética','M-100','ativo',role_a) RETURNING id INTO record_a;
  INSERT INTO public.church_member_records(church_id,congregation_id,full_name)
    VALUES(a,a1,'Ficha pendente') RETURNING id INTO pending_a;
  BEGIN
    INSERT INTO public.church_member_records(church_id,congregation_id,full_name,member_number)
    VALUES(a,a2,'Duplicado',' m-100 ');
    RAISE EXCEPTION 'matrícula duplicada';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.church_member_records(church_id,congregation_id,full_name,ecclesiastical_role_id)
    VALUES(a,a1,'Cargo cruzado',role_b);
    RAISE EXCEPTION 'cargo de outra igreja';
  EXCEPTION WHEN invalid_parameter_value OR foreign_key_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.church_member_records(church_id,congregation_id,full_name)
    VALUES(a,inactive_unit,'Inativa');
    RAISE EXCEPTION 'unidade inativa';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.church_member_records(church_id,congregation_id,full_name)
    VALUES(a,NULL,'Matriz');
    RAISE EXCEPTION 'matriz sem unidade';
  EXCEPTION WHEN insufficient_privilege OR not_null_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.church_member_records(church_id,congregation_id,full_name,birth_date)
    VALUES(a,a1,'Data inválida',current_date+10);
    RAISE EXCEPTION 'nascimento futuro';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    UPDATE public.church_member_records SET congregation_id=a2 WHERE id=record_a;
    RAISE EXCEPTION 'mudança de unidade direta';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM public.church_member_records WHERE id=record_a;
    RAISE EXCEPTION 'exclusão direta';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.transfer_church_member(a,record_a,a1,b1,request_one);
    RAISE EXCEPTION 'transferência cruzada';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.transfer_church_member(a,record_a,a1,inactive_unit,request_one);
    RAISE EXCEPTION 'transferência para inativa';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.transfer_church_member(a,pending_a,a1,a2,request_one);
    RAISE EXCEPTION 'pendente transferido';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  UPDATE public.church_member_roles SET is_active=false WHERE id=role_a;
  UPDATE public.church_member_records SET phone='(62) 90000-0000' WHERE id=record_a;
  IF (SELECT ecclesiastical_role_id FROM public.church_member_records WHERE id=record_a)<>role_a THEN
    RAISE EXCEPTION 'cargo histórico perdido';
  END IF;
  BEGIN
    UPDATE public.church_member_records SET ecclesiastical_role_id=role_a WHERE id=pending_a;
    RAISE EXCEPTION 'atribuição de cargo inativo';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  EXECUTE 'RESET ROLE';

  PERFORM set_config('request.jwt.claim.sub',local_a::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF (SELECT count(id) FROM public.church_member_records)<>2 OR (SELECT count(id) FROM public.church_member_roles)<>1 THEN
    RAISE EXCEPTION 'escopo local incorreto';
  END IF;
  BEGIN
    INSERT INTO public.church_member_records(church_id,congregation_id,full_name,member_number)
    VALUES(a,a1,'Sondagem de matrícula','M-100');
    RAISE EXCEPTION 'admin local sondou matrícula por unicidade';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE public.church_member_records SET member_number='M-999' WHERE id=record_a;
    RAISE EXCEPTION 'admin local alterou matrícula';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE public.church_member_records SET full_name='Ficha editada' WHERE id=record_a;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>1 THEN RAISE EXCEPTION 'local não edita sua ficha'; END IF;
  BEGIN
    INSERT INTO public.church_member_records(church_id,congregation_id,full_name) VALUES(a,a2,'Outra unidade');
    RAISE EXCEPTION 'escrita cruzada local';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.church_member_roles(church_id,name) VALUES(a,'Admin');
    RAISE EXCEPTION 'admin local criou cargo da igreja';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE public.church_member_roles SET is_active=true WHERE id=role_a;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>0 THEN RAISE EXCEPTION 'local editou cargo'; END IF;
  BEGIN
    PERFORM public.transfer_church_member(a,record_a,a1,a2,request_one);
    RAISE EXCEPTION 'local transferiu ficha';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'RESET ROLE';

  -- Titles, metadata, platform admin and ordinary membership are not permissions.
  FOR actor IN SELECT unnest(ARRAY[member_a,pastor_a,platform_only]) LOOP
    PERFORM set_config('request.jwt.claim.sub',actor::text,true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    IF EXISTS(SELECT id FROM public.church_member_records) OR EXISTS(SELECT id FROM public.church_member_roles)
      OR EXISTS(SELECT id FROM public.church_member_transfers) THEN
      RAISE EXCEPTION 'conta sem autorização leu fichas';
    END IF;
    EXECUTE 'RESET ROLE';
  END LOOP;
  PERFORM set_config('request.jwt.claim.sub',admin_a::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  movement:=public.transfer_church_member(a,record_a,a1,a2,request_one);
  replay:=public.transfer_church_member(a,record_a,a1,a2,request_one);
  IF movement IS NULL OR movement IS DISTINCT FROM replay OR (SELECT count(id) FROM public.church_member_transfers)<>1
    OR (SELECT congregation_id FROM public.church_member_records WHERE id=record_a)<>a2 THEN
    RAISE EXCEPTION 'transferência ou idempotência incorreta';
  END IF;
  BEGIN
    INSERT INTO public.church_member_transfers(church_id,member_id,from_congregation_id,to_congregation_id,request_id)
    VALUES(a,record_a,a2,a1,request_two);
    RAISE EXCEPTION 'histórico fabricado';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'RESET ROLE';

  PERFORM set_config('request.jwt.claim.sub',local_a::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF EXISTS(SELECT id FROM public.church_member_records WHERE id=record_a) OR EXISTS(SELECT id FROM public.church_member_transfers) THEN
    RAISE EXCEPTION 'origem reteve acesso após transferência';
  END IF;
  UPDATE public.church_member_records SET full_name='Não permitido' WHERE id=record_a;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>0 THEN RAISE EXCEPTION 'origem editou após transferência'; END IF;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub',local_dest::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF (SELECT count(id) FROM public.church_member_records WHERE id=record_a AND congregation_id=a2)<>1
    OR EXISTS(SELECT id FROM public.church_member_transfers) THEN RAISE EXCEPTION 'destino incorreto'; END IF;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub',admin_a::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.transfer_church_member(a,record_a,a2,a1,request_two);
  PERFORM public.transfer_church_member(a,record_a,a1,a2,request_one);
  IF (SELECT congregation_id FROM public.church_member_records WHERE id=record_a)<>a1
    OR (SELECT count(id) FROM public.church_member_transfers)<>2 THEN RAISE EXCEPTION 'replay movimentou novamente'; END IF;
  EXECUTE 'RESET ROLE';
  IF (SELECT created_by FROM public.church_member_transfers WHERE id=movement)<>admin_a THEN
    RAISE EXCEPTION 'autor não registrado pelo banco';
  END IF;

  UPDATE public.church_memberships SET status='suspended' WHERE church_id=a AND user_id=admin_a;
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF EXISTS (SELECT id FROM public.church_member_records) THEN RAISE EXCEPTION 'acesso após revogação'; END IF;
  BEGIN
    PERFORM public.transfer_church_member(a,record_a,a1,a2,request_one);
    RAISE EXCEPTION 'replay após revogação';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'RESET ROLE';

  EXECUTE 'SET LOCAL ROLE anon';
  IF has_column_privilege(current_user,'public.church_member_records','id','SELECT')
    OR has_column_privilege(current_user,'public.church_member_roles','id','SELECT')
    OR has_function_privilege(current_user,'public.transfer_church_member(uuid,uuid,uuid,uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'leitura/transferência pública';
  END IF;
  EXECUTE 'RESET ROLE';
  IF (SELECT count(*) FROM public.members)<>1 OR EXISTS(SELECT 1 FROM public.member_account_links) THEN
    RAISE EXCEPTION 'piloto alterou fichas ou vínculos legados';
  END IF;
END;
$test$;
ROLLBACK;
\echo 'PASS piloto multi-igrejas: fichas, cargos, permissões, transferência, idempotência e proteção dos dados legados'

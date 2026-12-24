\set ON_ERROR_STOP on
do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
end $$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant usage on schema auth to anon,authenticated;
create table public.profiles(id uuid primary key,role text not null);
insert into public.profiles values ('00000000-0000-0000-0000-000000000001','master'),('00000000-0000-0000-0000-000000000002','user');
alter table public.profiles enable row level security;
grant select on public.profiles to authenticated;
create policy own_profile on public.profiles for select to authenticated using(id=auth.uid());
\ir ../supabase/drafts/infrastructure_center.sql
begin;
set local role anon;
do $$ begin
 begin perform public.amenfy_infra_master('status');raise exception 'anon master access'; exception when insufficient_privilege then null; end;
 begin perform public.amenfy_infra_worker(repeat('a',64),'poll');raise exception 'unprovisioned agent'; exception when insufficient_privilege then null; end;
 begin perform 1 from amenfy_infra_private.jobs;raise exception 'private jobs access'; exception when insufficient_privilege then null; end;
end $$;
reset role;
insert into amenfy_infra_private.agent(digest) values(sha256(convert_to(repeat('a',64),'UTF8')));
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
set local role authenticated;
do $$ begin
 begin perform public.amenfy_infra_master('status');raise exception 'member master access'; exception when insufficient_privilege then null; end;
 begin perform public.amenfy_infra_worker(repeat('a',64),'poll');raise exception 'member worker access'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
set local role authenticated;
do $$ declare a jsonb;b jsonb; begin
 a:=public.amenfy_infra_master('request','backup','10000000-0000-0000-0000-000000000001');
 b:=public.amenfy_infra_master('request','backup','10000000-0000-0000-0000-000000000001');
 if a is distinct from b or a->>'id' is null then raise exception 'idempotency'; end if;
 begin perform public.amenfy_infra_master('request','verify','10000000-0000-0000-0000-000000000002');raise exception 'second queued job'; exception when object_not_in_prerequisite_state then null; end;
 begin update amenfy_infra_private.jobs set state='succeeded';raise exception 'master modified private jobs'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$ declare a jsonb;b jsonb; begin
 begin perform public.amenfy_infra_worker(repeat('b',64),'poll');raise exception 'wrong token'; exception when insufficient_privilege then null; end;
 a:=public.amenfy_infra_worker(repeat('a',64),'poll');
 if a->>'kind'<>'backup' or a->>'lease' is null then raise exception 'claim'; end if;
 if public.amenfy_infra_worker(repeat('a',64),'poll') is not null then raise exception 'double-claim'; end if;
 begin perform public.amenfy_infra_worker(repeat('a',64),'finish',(a->>'id')::uuid,gen_random_uuid(),'{"state":"failed","error_code":"local_failure"}');raise exception 'bad lease'; exception when serialization_failure then null; end;
 begin perform public.amenfy_infra_worker(repeat('a',64),'finish',(a->>'id')::uuid,(a->>'lease')::uuid,'{"state":"succeeded","secret":"never"}');raise exception 'invalid report'; exception when invalid_parameter_value then null; end;
 b:=public.amenfy_infra_worker(repeat('a',64),'finish',(a->>'id')::uuid,(a->>'lease')::uuid,jsonb_build_object('state','succeeded','snapshot',repeat('f',64),'bytes',123,'objects',2));
 if b is distinct from '{"ok":true}'::jsonb then raise exception 'finish'; end if;
end $$;
reset role;
set local role authenticated;
do $$ declare a jsonb; begin
 a:=public.amenfy_infra_master('status');
 if a->'jobs'->0->>'state'<>'succeeded' or a::text like '%"lease"%' or a::text like '%"digest"%' or a::text like '%"actor"%' then raise exception 'unsafe projection'; end if;
 begin perform public.amenfy_infra_master('request','backup','10000000-0000-0000-0000-000000000003');raise exception 'cooldown bypass'; exception when object_not_in_prerequisite_state then null; end;
end $$;
reset role;
update amenfy_infra_private.jobs set created_at=now()-interval '25 hours',started_at=now()-interval '25 hours';
set local role anon;
do $$ declare a jsonb; begin
 a:=public.amenfy_infra_worker(repeat('a',64),'poll',p_automatic=>true);
 if a->>'kind'<>'backup' then raise exception 'automatic schedule'; end if;
end $$;
reset role;
update amenfy_infra_private.jobs set started_at=now()-interval '3 hours' where state='running';
set local role anon;
select public.amenfy_infra_worker(repeat('a',64),'poll',p_automatic=>true);
reset role;
do $$ begin
 if not exists(select 1 from amenfy_infra_private.jobs where state='failed' and error_code='expired') then raise exception 'lease expiry'; end if;
end $$;
rollback;

-- Candidate only. Do not apply before validated backup and explicit authorization.
begin;
create schema amenfy_infra_private;
revoke all on schema amenfy_infra_private from public,anon,authenticated,service_role;
grant usage on schema amenfy_infra_private to anon,authenticated;
create table amenfy_infra_private.agent (
 singleton boolean primary key default true check(singleton),
 digest bytea not null check(octet_length(digest)=32),
 heartbeat timestamptz, automatic boolean not null default false
);
create table amenfy_infra_private.jobs (
 id uuid primary key default gen_random_uuid(),
 request_id uuid unique,
 actor uuid,
 kind text not null check(kind in ('backup','verify')),
 state text not null default 'queued' check(state in ('queued','running','succeeded','failed')),
 created_at timestamptz not null default now(),
 started_at timestamptz, finished_at timestamptz, lease uuid,
 snapshot text check(snapshot ~ '^[a-f0-9]{64}$'),
 bytes bigint check(bytes between 0 and 1000000000000),
 objects integer check(objects between 0 and 1000000),
 error_code text check(error_code in ('local_failure','expired','quota','configuration'))
);
alter table amenfy_infra_private.agent enable row level security;
alter table amenfy_infra_private.jobs enable row level security;
revoke all on all tables in schema amenfy_infra_private from public,anon,authenticated,service_role;
-- No public table access. Master authority is the real protected profile, not email or JWT user_metadata.
create function amenfy_infra_private.master(p_action text,p_kind text,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; existing amenfy_infra_private.jobs%rowtype;
begin
 if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and role='master')
 then raise exception 'not authorized' using errcode='42501'; end if;
 if p_action='status' then
   select jsonb_build_object('configured',exists(select 1 from amenfy_infra_private.agent),
     'heartbeat',(select heartbeat from amenfy_infra_private.agent),
     'automatic',coalesce((select automatic from amenfy_infra_private.agent),false),
     'jobs',coalesce((select jsonb_agg(to_jsonb(j) order by j.created_at desc) from (
       select id,kind,state,created_at,started_at,finished_at,snapshot,bytes,objects,error_code
       from amenfy_infra_private.jobs order by created_at desc limit 30) j),'[]'::jsonb)) into result;
   return result;
 end if;
 if p_action is distinct from 'request' or p_kind is null or p_kind not in ('backup','verify') or p_request is null
 then raise exception 'invalid request' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(731122);
 select * into existing from amenfy_infra_private.jobs where request_id=p_request;
 if found then
   if existing.actor is distinct from auth.uid() or existing.kind<>p_kind then raise exception 'conflict' using errcode='23505'; end if;
   return jsonb_build_object('id',existing.id);
 end if;
 if not exists(select 1 from amenfy_infra_private.agent) then raise exception 'agent not configured' using errcode='55000'; end if;
 if exists(select 1 from amenfy_infra_private.jobs where state in ('queued','running'))
 then raise exception 'job already pending' using errcode='55000'; end if;
 -- Limit backup starts/requests even for Master; automatic cadence is enforced separately.
 if exists(select 1 from amenfy_infra_private.jobs where kind=p_kind and coalesce(started_at,created_at)>now()-(case when p_kind='backup' then interval '6 hours' else interval '1 hour' end))
 then raise exception 'cooldown' using errcode='55000'; end if;
 insert into amenfy_infra_private.jobs(request_id,actor,kind) values(p_request,auth.uid(),p_kind) returning id into existing.id;
 return jsonb_build_object('id',existing.id);
end $$;
revoke all on function amenfy_infra_private.master(text,text,uuid) from public,anon,authenticated,service_role;
grant execute on function amenfy_infra_private.master(text,text,uuid) to authenticated;
create function public.amenfy_infra_master(p_action text,p_kind text default null,p_request uuid default null) returns jsonb
language sql security invoker set search_path='' as $$ select amenfy_infra_private.master(p_action,p_kind,p_request) $$;
revoke all on function public.amenfy_infra_master(text,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.amenfy_infra_master(text,text,uuid) to authenticated;
-- Dedicated 256-bit capability, provisioned offline by owner; only fixed job operations.
create function amenfy_infra_private.worker(p_token text,p_action text,p_job uuid,p_lease uuid,p_result jsonb,p_automatic boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare j amenfy_infra_private.jobs%rowtype;
begin
 if p_token is null or length(p_token)<>64 or p_token !~ '^[a-f0-9]{64}$' or not exists(
 select 1 from amenfy_infra_private.agent where digest=pg_catalog.sha256(pg_catalog.convert_to(p_token,'UTF8')))
 then raise exception 'not authorized' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(731122);
 if p_action='poll' then
   update amenfy_infra_private.agent set heartbeat=now(),automatic=coalesce(p_automatic,false);
   update amenfy_infra_private.jobs set state='failed',finished_at=now(),error_code='expired',lease=null
    where state='running' and started_at<now()-interval '2 hours';
   if exists(select 1 from amenfy_infra_private.jobs where state='running') then return null; end if;
   if p_automatic is true and not exists(select 1 from amenfy_infra_private.jobs where state='queued' or (kind='backup' and coalesce(started_at,created_at)>now()-interval '24 hours'))
   then insert into amenfy_infra_private.jobs(kind) values('backup'); end if;
   select * into j from amenfy_infra_private.jobs where state='queued' order by created_at limit 1 for update;
   if not found then return null; end if;
   update amenfy_infra_private.jobs set state='running',started_at=now(),lease=gen_random_uuid() where id=j.id returning * into j;
   return jsonb_build_object('id',j.id,'kind',j.kind,'lease',j.lease);
 elsif p_action='finish' then
   select * into j from amenfy_infra_private.jobs where id=p_job and lease=p_lease and state='running' and started_at>now()-interval '2 hours' for update;
   if not found then raise exception 'lease unavailable' using errcode='40001'; end if;
   if p_result is null or jsonb_typeof(p_result)<>'object' or octet_length(p_result::text)>500
   then raise exception 'invalid result' using errcode='22023'; end if;
   if p_result->>'state'='failed' and p_result->>'error_code' in ('local_failure','quota','configuration')
     and not exists(select 1 from jsonb_object_keys(p_result) k where k not in ('state','error_code')) then
     update amenfy_infra_private.jobs set state='failed',finished_at=now(),error_code=p_result->>'error_code',lease=null where id=j.id;
   elsif p_result->>'state'='succeeded' and not exists(select 1 from jsonb_object_keys(p_result) k where k not in ('state','snapshot','bytes','objects'))
      and coalesce(p_result->>'snapshot' ~ '^[a-f0-9]{64}$',false)
      and coalesce(p_result->>'bytes' ~ '^[0-9]{1,12}$',false) and coalesce(p_result->>'objects' ~ '^[0-9]{1,7}$',false) then
     update amenfy_infra_private.jobs set state='succeeded',finished_at=now(),snapshot=p_result->>'snapshot',
       bytes=(p_result->>'bytes')::bigint,objects=(p_result->>'objects')::integer,lease=null where id=j.id;
   else raise exception 'invalid result' using errcode='22023'; end if;
   update amenfy_infra_private.agent set heartbeat=now();
   return jsonb_build_object('ok',true);
 end if;
 raise exception 'invalid action' using errcode='22023';
end $$;
revoke all on function amenfy_infra_private.worker(text,text,uuid,uuid,jsonb,boolean) from public,anon,authenticated,service_role;
grant execute on function amenfy_infra_private.worker(text,text,uuid,uuid,jsonb,boolean) to anon;
create function public.amenfy_infra_worker(p_token text,p_action text,p_job uuid default null,p_lease uuid default null,p_result jsonb default null,p_automatic boolean default false) returns jsonb
language sql security invoker set search_path='' as $$ select amenfy_infra_private.worker(p_token,p_action,p_job,p_lease,p_result,p_automatic) $$;
revoke all on function public.amenfy_infra_worker(text,text,uuid,uuid,jsonb,boolean) from public,anon,authenticated,service_role;
grant execute on function public.amenfy_infra_worker(text,text,uuid,uuid,jsonb,boolean) to anon;
commit;

-- Candidate only. Apply after 20261223230000 and explicit release approval.
begin;
-- Preserve original public seeds; prerequisite migration inserts them atomically.
-- Never resurrect intentionally withdrawn content.
alter table public.portal_articles add column seo_title text check (seo_title is null or char_length(btrim(seo_title)) between 5 and 120),
 add column seo_description text check (seo_description is null or char_length(btrim(seo_description)) between 15 and 300);
grant insert(seo_title,seo_description),update(seo_title,seo_description) on public.portal_articles to authenticated;
create schema portal_private;
revoke all on schema portal_private from public,anon,authenticated;
grant usage on schema portal_private to anon,authenticated;
create table portal_private.tokens (
 purpose text primary key check(purpose in ('draft','indexnow')),
 digest bytea not null check(octet_length(digest)=32)
);
alter table portal_private.tokens enable row level security;
revoke all on portal_private.tokens from public,anon,authenticated;
create function portal_private.token_ok(p_purpose text,p_token text) returns boolean
 language sql stable security invoker set search_path='' as $$
 select coalesce(length(p_token)=64 and p_token ~ '^[a-f0-9]{64}$' and exists (
 select 1 from portal_private.tokens where purpose=p_purpose and digest=pg_catalog.sha256(pg_catalog.convert_to(p_token,'UTF8'))),false)
$$;
revoke all on function portal_private.token_ok(text,text) from public,anon,authenticated;
create table public.portal_proposals (
 request_id uuid primary key, payload jsonb not null,
 base_revision bigint, state text not null default 'pending' check(state in ('pending','accepted','rejected')),
 created_at timestamptz not null default now(), reviewed_at timestamptz, reviewed_by uuid,
 check(jsonb_typeof(payload)='object' and octet_length(payload::text)<=100000)
);
alter table public.portal_proposals enable row level security;
revoke all on public.portal_proposals from public,anon,authenticated;
grant select on public.portal_proposals to authenticated;
grant update(state,reviewed_at,reviewed_by) on public.portal_proposals to authenticated;
create policy proposal_master_select on public.portal_proposals for select to authenticated using
 (exists(select 1 from public.profiles where id=(select auth.uid()) and role='master'));
create policy proposal_master_review on public.portal_proposals for update to authenticated using
 (state='pending' and exists(select 1 from public.profiles where id=(select auth.uid()) and role='master'))
 with check(state in ('accepted','rejected') and reviewed_by=(select auth.uid()) and reviewed_at is not null
 and exists(select 1 from public.profiles where id=(select auth.uid()) and role='master'));
-- Only specific ingestion capability can insert. No read, edit, or publish for Dot.
create function portal_private.submit_draft(p_token text,p_request uuid,p_payload jsonb) returns boolean
 language plpgsql security definer set search_path='' as $$
declare existing jsonb; rev bigint;
begin
 if not portal_private.token_ok('draft',p_token) then raise exception 'not authorized' using errcode='42501'; end if;
 if p_request is null or p_payload is null or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>100000
 or not (p_payload ?& array['slug','title','summary','body','category','image'])
 or exists(select 1 from jsonb_object_keys(p_payload) k where k not in ('slug','title','summary','body','category','image','seo_title','seo_description'))
 or exists(select 1 from jsonb_each(p_payload) x where jsonb_typeof(x.value)<>'string')
 or not coalesce(p_payload->>'slug' ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(p_payload->>'slug') between 3 and 100
 and length(btrim(p_payload->>'title')) between 5 and 120 and length(btrim(p_payload->>'summary')) between 15 and 300
 and length(btrim(p_payload->>'body')) between 30 and 30000 and p_payload->>'category' in ('blog','noticias')
 and p_payload->>'image' in ('bible-reading.webp','library-reading.webp','community-fellowship.webp','course-learning.webp','journey-path.webp')
 and (not (p_payload ? 'seo_title') or length(btrim(p_payload->>'seo_title')) between 5 and 120)
 and (not (p_payload ? 'seo_description') or length(btrim(p_payload->>'seo_description')) between 15 and 300),false)
 then raise exception 'invalid draft' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(417112);
 select payload into existing from public.portal_proposals where request_id=p_request;
 if found then
   if existing<>p_payload then raise exception 'idempotency conflict' using errcode='23505'; end if;
   return true;
 end if;
 if (select count(*) from public.portal_proposals where created_at>now()-interval '24 hours')>=20
 or (select count(*) from public.portal_proposals where state='pending')>=100 then raise exception 'draft capacity reached' using errcode='54000'; end if;
 select revision into rev from public.portal_articles where slug=p_payload->>'slug';
 insert into public.portal_proposals(request_id,payload,base_revision) values(p_request,p_payload,rev);
 return true;
end $$;
revoke all on function portal_private.submit_draft(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function portal_private.submit_draft(text,uuid,jsonb) to anon;
create function public.portal_submit_draft(p_token text,p_request uuid,p_payload jsonb) returns boolean
 language sql security invoker set search_path='' as $$ select portal_private.submit_draft(p_token,p_request,p_payload) $$;
revoke all on function public.portal_submit_draft(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.portal_submit_draft(text,uuid,jsonb) to anon;
-- Atomic human review. RLS remains active; not accessible to the integration token.
create function public.portal_review_proposal(p_request uuid,p_payload jsonb,p_status text) returns boolean
 language plpgsql security invoker set search_path='' as $$
declare proposal public.portal_proposals%rowtype; changed integer;
begin
 if not exists(select 1 from public.profiles where id=(select auth.uid()) and role='master') then raise exception 'not authorized' using errcode='42501'; end if;
 select * into proposal from public.portal_proposals where request_id=p_request and state='pending' for update;
 if not found then raise exception 'proposal unavailable' using errcode='40001'; end if;
 if p_status='rejected' then
 update public.portal_proposals set state='rejected',reviewed_at=now(),reviewed_by=auth.uid() where request_id=p_request;
 return true;
 end if;
 if p_status not in ('draft','published') or p_payload->>'slug' is distinct from proposal.payload->>'slug' then raise exception 'invalid review' using errcode='22023'; end if;
 if proposal.base_revision is null then
 insert into public.portal_articles(slug,title,summary,body,category,image,status,seo_title,seo_description)
 values(p_payload->>'slug',p_payload->>'title',p_payload->>'summary',p_payload->>'body',p_payload->>'category',p_payload->>'image',p_status,nullif(p_payload->>'seo_title',''),nullif(p_payload->>'seo_description',''));
 else
 update public.portal_articles set title=p_payload->>'title',summary=p_payload->>'summary',body=p_payload->>'body',category=p_payload->>'category',image=p_payload->>'image',status=p_status,seo_title=nullif(p_payload->>'seo_title',''),seo_description=nullif(p_payload->>'seo_description','')
 where slug=p_payload->>'slug' and revision=proposal.base_revision;
 get diagnostics changed=row_count;
 if changed<>1 then raise exception 'article changed; request a fresh proposal' using errcode='40001'; end if;
 end if;
 update public.portal_proposals set state='accepted',reviewed_at=now(),reviewed_by=auth.uid() where request_id=p_request;
 return true;
end $$;
revoke all on function public.portal_review_proposal(uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.portal_review_proposal(uuid,jsonb,text) to authenticated;

-- One persistent row per canonical URL; content hash identifies the current revision.
create table portal_private.index_queue (
 path text primary key check(path ~ '^/($|pulpito-digital/$|noticias/$|blog/$|blog/[a-z0-9]+(-[a-z0-9]+)*/$)' and length(path)<=110),
 fingerprint text not null check(fingerprint ~ '^[a-f0-9]{64}$'),
 removed boolean not null default false, accepted text,
 attempts integer not null default 0, next_at timestamptz not null default now(),
 lease uuid, lease_until timestamptz, failed boolean not null default false,
 last_checked timestamptz not null default now()
);
alter table portal_private.index_queue enable row level security;
revoke all on portal_private.index_queue from public,anon,authenticated;
-- A separate token only permits this URL queue, never articles or other database data.
create function portal_private.index_op(p_token text,p_op text,p_data jsonb) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare item jsonb; result jsonb; paths text[];
begin
 if not portal_private.token_ok('indexnow',p_token) then raise exception 'not authorized' using errcode='42501'; end if;
 if p_op='paths' then
 return coalesce((select jsonb_agg(jsonb_build_object('path',path,'checked',last_checked,'removed',removed,'pending',accepted is distinct from fingerprint and not failed and attempts<6) order by last_checked,path) from portal_private.index_queue),'[]'::jsonb);
 elsif p_op='observe' then
 if jsonb_typeof(p_data)<>'array' or jsonb_array_length(p_data)>20 then raise exception 'invalid observations'; end if;
 for item in select value from jsonb_array_elements(p_data) loop
 if coalesce((item->>'removed')::boolean,false) and not exists(select 1 from portal_private.index_queue where path=item->>'path') then continue; end if;
 insert into portal_private.index_queue(path,fingerprint,removed)
 values(item->>'path',item->>'fingerprint',coalesce((item->>'removed')::boolean,false))
 on conflict(path) do update set last_checked=now(), removed=excluded.removed,
 fingerprint=excluded.fingerprint,
 attempts=case when index_queue.fingerprint<>excluded.fingerprint then 0 else index_queue.attempts end,
 next_at=case when index_queue.fingerprint<>excluded.fingerprint then now() else index_queue.next_at end,
 failed=case when index_queue.fingerprint<>excluded.fingerprint then false else index_queue.failed end,
 lease=case when index_queue.fingerprint<>excluded.fingerprint then null else index_queue.lease end,
 lease_until=case when index_queue.fingerprint<>excluded.fingerprint then null else index_queue.lease_until end;
 end loop;
 select array_agg(value->>'path') into paths from jsonb_array_elements(p_data);
 with candidates as (select path from portal_private.index_queue where path=any(paths) and accepted is distinct from fingerprint and not failed and attempts<6 and next_at<=now() and (lease_until is null or lease_until<now()) order by next_at,path for update skip locked limit 20),
 claimed as (update portal_private.index_queue q set lease=gen_random_uuid(),lease_until=now()+interval '5 minutes',attempts=attempts+1 from candidates c where q.path=c.path returning q.path,q.lease,q.attempts,q.fingerprint)
 select coalesce(jsonb_agg(to_jsonb(claimed)),'[]'::jsonb) into result from claimed;
 return result;
 elsif p_op='finish' then
 if jsonb_typeof(p_data)<>'array' or jsonb_array_length(p_data)>20 then raise exception 'invalid receipts'; end if;
 for item in select value from jsonb_array_elements(p_data) loop
 if item->>'outcome' not in ('accepted','retry','failed') then raise exception 'invalid receipt'; end if;
 update portal_private.index_queue set
 accepted=case when item->>'outcome'='accepted' then fingerprint else accepted end,
 failed=(item->>'outcome'='failed' or (item->>'outcome'='retry' and attempts>=6)),
 next_at=now()+make_interval(secs=>greatest(60,least(604800,coalesce((item->>'delay')::integer,60)))),
 lease=null,lease_until=null
 where path=item->>'path' and lease=(item->>'lease')::uuid and fingerprint=item->>'fingerprint';
 end loop;
 return 'true'::jsonb;
 end if;
 raise exception 'invalid operation';
end $$;
revoke all on function portal_private.index_op(text,text,jsonb) from public,anon,authenticated;
grant execute on function portal_private.index_op(text,text,jsonb) to anon;
create function public.portal_index_op(p_token text,p_op text,p_data jsonb) returns jsonb
 language sql security invoker set search_path='' as $$ select portal_private.index_op(p_token,p_op,p_data) $$;
revoke all on function public.portal_index_op(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.portal_index_op(text,text,jsonb) to anon;
notify pgrst, 'reload schema';
commit;

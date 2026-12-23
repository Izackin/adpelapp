-- Disposable database only. Minimal Auth/profile fixtures, no production connection.
\set ON_ERROR_STOP on
do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
end $$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant usage on schema auth to anon,authenticated;
create table public.profiles(id uuid primary key,role text not null);
insert into public.profiles values ('00000000-0000-0000-0000-000000000001','master'),('00000000-0000-0000-0000-000000000002','user');
grant select on public.profiles to authenticated;
alter table public.profiles enable row level security;
create policy profile_self on public.profiles for select to authenticated using (id=auth.uid());
\ir ../supabase/migrations/20261223230000_portal_editorial.sql
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
insert into public.portal_articles(slug,title,summary,category,body) values ('private-draft','Draft example','A private editorial summary','blog','A private draft should not be public yet.');
do $$ begin
 if not exists (select 1 from public.portal_articles where slug='private-draft' and status='draft') then raise exception 'master cannot read draft'; end if;
end $$;
reset role;
set local role anon;
do $$ begin
 if exists(select 1 from public.portal_articles where slug='private-draft') then raise exception 'anon sees draft'; end if;
 if (select count(*) from public.portal_articles)<>3 then raise exception 'published seed absent'; end if;
 begin
 insert into public.portal_articles(slug,title,summary,category,body) values ('evil','Not allowed','Unauthenticated editorial write','blog','This should not be written by an anon.');
 raise exception 'anon insertion succeeded';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
set local role authenticated;
do $$ declare n integer; begin
 if exists(select 1 from public.portal_articles where slug='private-draft') then raise exception 'user sees draft'; end if;
 update public.portal_articles set title='Unauthorized title' where slug='como-preparar-uma-pregacao';
 get diagnostics n=row_count; if n<>0 then raise exception 'user updated published article'; end if;
 begin
 insert into public.portal_articles(slug,title,summary,category,body) values ('evil','Not allowed','Unauthorized editorial write','blog','This should not be written by a user.');
 raise exception 'user insertion succeeded';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
set local role authenticated;
update public.portal_articles set status='published' where slug='private-draft' and revision=1;
do $$ begin
 if not exists(select 1 from public.portal_articles where slug='private-draft' and revision=2 and published_at is not null) then raise exception 'publication stamp failed'; end if;
 begin update public.portal_articles set slug='new-slug' where slug='private-draft'; raise exception 'slug changed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$ begin if not exists(select 1 from public.portal_articles where slug='private-draft') then raise exception 'published article unavailable'; end if; end $$;
reset role;
set local role authenticated;
update public.portal_articles set status='draft' where slug='private-draft' and revision=2;
reset role;
set local role anon;
do $$ begin if exists(select 1 from public.portal_articles where slug='private-draft') then raise exception 'withdrawn article visible'; end if; end $$;
rollback;
select 'portal editorial RLS: PASS' as result;
\ir ../supabase/drafts/portal_editorial_v11.sql
begin;
insert into portal_private.tokens(purpose,digest) values
 ('draft',sha256(convert_to(repeat('a',64),'UTF8'))),
 ('indexnow',sha256(convert_to(repeat('b',64),'UTF8')));
set local role anon;
do $$
declare a jsonb:='{"slug":"como-preparar-uma-pregacao","title":"Revised example","summary":"Updated editorial summary","body":"Longer example text for review only.","category":"blog","image":"bible-reading.webp","seo_title":"Revised search title"}';
begin
 begin perform public.portal_submit_draft(repeat('b',64),'00000000-0000-0000-0000-000000000010',a); raise exception 'wrong token accepted'; exception when insufficient_privilege then null; end;
 begin perform public.portal_submit_draft(repeat('a',64),'00000000-0000-0000-0000-000000000010',a||'{"status":"published"}'); raise exception 'publish field accepted'; exception when invalid_parameter_value then null; end;
 perform public.portal_submit_draft(repeat('a',64),'00000000-0000-0000-0000-000000000010',a);
 perform public.portal_submit_draft(repeat('a',64),'00000000-0000-0000-0000-000000000010',a);
 begin perform public.portal_submit_draft(repeat('a',64),'00000000-0000-0000-0000-000000000010',a||'{"title":"Another title"}'); raise exception 'conflicting replay accepted'; exception when unique_violation then null; end;
 if exists(select 1 from public.portal_articles where title='Revised example') then raise exception 'proposal leaked'; end if;
 begin perform 1 from public.portal_proposals; raise exception 'anonymous sees proposals'; exception when insufficient_privilege then null; end;
 begin perform public.portal_index_op(repeat('a',64),'paths',null); raise exception 'draft token accesses queue'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
set local role authenticated;
do $$ begin
 if exists(select 1 from public.portal_proposals) then raise exception 'ordinary user sees proposal'; end if;
 begin perform public.portal_review_proposal('00000000-0000-0000-0000-000000000010','{}','published'); raise exception 'ordinary user reviews'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
set local role authenticated;
do $$ declare a jsonb; original timestamptz; begin
 select payload into a from public.portal_proposals where request_id='00000000-0000-0000-0000-000000000010';
 select published_at into original from public.portal_articles where slug=a->>'slug';
 perform public.portal_review_proposal('00000000-0000-0000-0000-000000000010',a,'published');
 if not exists(select 1 from public.portal_articles where slug=a->>'slug' and title=a->>'title' and published_at=original and seo_title=a->>'seo_title') then raise exception 'review failed'; end if;
 if not exists(select 1 from public.portal_proposals where state='accepted') then raise exception 'review not recorded'; end if;
end $$;
reset role;
set local role anon;
do $$ declare j jsonb; receipt jsonb; observation jsonb:=jsonb_build_array(jsonb_build_object('path','/blog/como-preparar-uma-pregacao/','fingerprint',repeat('c',64),'removed',false)); begin
 if not exists(select 1 from public.portal_articles where title='Revised example') then raise exception 'approved article not public'; end if;
 j:=public.portal_index_op(repeat('b',64),'observe',observation);
 if jsonb_array_length(j)<>1 then raise exception 'claim missing'; end if;
 if jsonb_array_length(public.portal_index_op(repeat('b',64),'observe',observation))<>0 then raise exception 'double claim'; end if;
 receipt:=jsonb_build_array(j->0||'{"outcome":"accepted","delay":60}');
 perform public.portal_index_op(repeat('b',64),'finish',receipt);
 if jsonb_array_length(public.portal_index_op(repeat('b',64),'observe',observation))<>0 then raise exception 'accepted duplicate'; end if;
 j:=public.portal_index_op(repeat('b',64),'observe',jsonb_build_array(jsonb_build_object('path','/blog/como-preparar-uma-pregacao/','fingerprint',repeat('d',64),'removed',true)));
 if jsonb_array_length(j)<>1 then raise exception 'withdrawal not queued'; end if;
 perform public.portal_index_op(repeat('b',64),'finish',jsonb_build_array(j->0||'{"outcome":"retry","delay":3600}'));
 if jsonb_array_length(public.portal_index_op(repeat('b',64),'observe',jsonb_build_array(jsonb_build_object('path','/blog/como-preparar-uma-pregacao/','fingerprint',repeat('d',64),'removed',true))))<>0 then raise exception 'retry bypassed'; end if;
 begin perform public.portal_index_op(repeat('b',64),'observe','[{"path":"/admin/","fingerprint":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"}]'); raise exception 'private route accepted'; exception when check_violation then null; end;
end $$;
rollback;
select 'portal editorial v1.1 scoped draft, approval, queue: PASS' as result;

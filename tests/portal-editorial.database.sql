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

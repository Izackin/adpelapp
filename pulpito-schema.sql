-- Púlpito v1: execute uma vez antes de publicar o frontend. Não altera tabelas existentes.
begin;
create table public.sermon_outlines (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 title text not null default '' check (char_length(title)<=200),
 reference text not null default '' check (char_length(reference)<=200),
 model text not null check (model in ('Livre','Temática','Expositiva','Textual','Evangelística','Estudo bíblico / EBD')),
 status text not null default 'draft' check (status in ('draft','ready')),
 blocks jsonb not null default '[]'::jsonb check (jsonb_typeof(blocks)='array' and jsonb_array_length(blocks)<=60 and octet_length(blocks::text)<=900000),
 revision integer not null default 1 check (revision>=1),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index sermon_outlines_owner_updated_idx on public.sermon_outlines(user_id,updated_at desc,id);
alter table public.sermon_outlines enable row level security;
revoke all on public.sermon_outlines from public, anon, authenticated;
grant select, delete on public.sermon_outlines to authenticated;
grant insert (user_id,title,reference,model,status,blocks) on public.sermon_outlines to authenticated;
grant update (title,reference,model,status,blocks,revision) on public.sermon_outlines to authenticated;
create policy sermon_select_own on public.sermon_outlines for select to authenticated using ((select auth.uid())=user_id);
create policy sermon_insert_own on public.sermon_outlines for insert to authenticated with check ((select auth.uid())=user_id);
create policy sermon_update_own on public.sermon_outlines for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create policy sermon_delete_own on public.sermon_outlines for delete to authenticated using ((select auth.uid())=user_id);
create function public.sermon_outlines_touch() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.revision<>old.revision+1 then raise exception 'Invalid revision'; end if;
 new.updated_at=now();
 return new;
end; $$;
revoke all on function public.sermon_outlines_touch() from public, anon, authenticated;
create trigger sermon_outlines_touch before update on public.sermon_outlines for each row execute function public.sermon_outlines_touch();
notify pgrst,'reload schema';
commit;

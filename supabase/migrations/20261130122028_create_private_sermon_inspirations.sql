create table public.sermon_inspirations (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 title text not null check (char_length(btrim(title)) between 1 and 200),
 category text not null check (category in ('Pensamento','Versículo','Frase de impacto','Ilustração','Aplicação prática','Tema de mensagem','Anotação')),
 reference text not null default '' check (char_length(reference)<=200),
 content text not null default '' check (char_length(content)<=8000),
 favorite boolean not null default false,
 revision integer not null default 1 check (revision>=1),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index sermon_inspirations_owner_updated_idx on public.sermon_inspirations(user_id,updated_at desc,id);
alter table public.sermon_inspirations enable row level security;
revoke all on public.sermon_inspirations from public, anon, authenticated;
grant select, delete on public.sermon_inspirations to authenticated;
grant insert (title,category,reference,content,favorite) on public.sermon_inspirations to authenticated;
grant update (title,category,reference,content,favorite,revision) on public.sermon_inspirations to authenticated;
create policy inspiration_select_own on public.sermon_inspirations for select to authenticated using ((select auth.uid())=user_id);
create policy inspiration_insert_own on public.sermon_inspirations for insert to authenticated with check ((select auth.uid())=user_id);
create policy inspiration_update_own on public.sermon_inspirations for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create policy inspiration_delete_own on public.sermon_inspirations for delete to authenticated using ((select auth.uid())=user_id);
create function public.sermon_inspirations_touch() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.revision<>old.revision+1 then raise exception 'Invalid revision'; end if;
 new.updated_at=now();
 return new;
end; $$;
revoke all on function public.sermon_inspirations_touch() from public, anon, authenticated;
create trigger sermon_inspirations_touch before update on public.sermon_inspirations for each row execute function public.sermon_inspirations_touch();
notify pgrst,'reload schema';
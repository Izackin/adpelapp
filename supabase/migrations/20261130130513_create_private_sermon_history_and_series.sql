create table public.sermon_history (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 title text not null check (char_length(btrim(title)) between 1 and 200),
 reference text not null default '' check(char_length(reference)<=200),
 preached_on date not null check(preached_on between date '1900-01-01' and date '2200-12-31'),
 place text not null default '' check(char_length(place)<=200),
 occasion text not null default '' check(char_length(occasion)<=120),
 duration_minutes integer check(duration_minutes between 1 and 1440),
 notes text not null default '' check(char_length(notes)<=4000),
 created_at timestamptz not null default now()
);
create index sermon_history_owner_date_idx on public.sermon_history(user_id,preached_on desc,id);
create table public.sermon_series (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 title text not null check(char_length(btrim(title)) between 1 and 200),
 description text not null default '' check(char_length(description)<=2000),
 created_at timestamptz not null default now()
);
create index sermon_series_owner_created_idx on public.sermon_series(user_id,created_at desc,id);
create table public.sermon_series_items (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 series_id uuid not null references public.sermon_series(id) on delete cascade,
 outline_id uuid not null references public.sermon_outlines(id) on delete cascade,
 position integer not null default 1 check(position between 1 and 9999),
 unique(series_id,outline_id)
);
create index sermon_series_items_owner_idx on public.sermon_series_items(user_id,series_id,position,id);
create index sermon_series_items_outline_idx on public.sermon_series_items(outline_id);
alter table public.sermon_history enable row level security;
alter table public.sermon_series enable row level security;
alter table public.sermon_series_items enable row level security;
revoke all on public.sermon_history,public.sermon_series,public.sermon_series_items from public,anon,authenticated;
grant select,delete on public.sermon_history,public.sermon_series,public.sermon_series_items to authenticated;
grant insert(title,reference,preached_on,place,occasion,duration_minutes,notes),update(title,reference,preached_on,place,occasion,duration_minutes,notes) on public.sermon_history to authenticated;
grant insert(title,description),update(title,description) on public.sermon_series to authenticated;
grant insert(series_id,outline_id,position),update(position) on public.sermon_series_items to authenticated;
create policy sermon_history_select on public.sermon_history for select to authenticated using ((select auth.uid())=user_id);
create policy sermon_history_insert on public.sermon_history for insert to authenticated with check ((select auth.uid())=user_id);
create policy sermon_history_update on public.sermon_history for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create policy sermon_history_delete on public.sermon_history for delete to authenticated using ((select auth.uid())=user_id);
create policy sermon_series_select on public.sermon_series for select to authenticated using ((select auth.uid())=user_id);
create policy sermon_series_insert on public.sermon_series for insert to authenticated with check ((select auth.uid())=user_id);
create policy sermon_series_update on public.sermon_series for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create policy sermon_series_delete on public.sermon_series for delete to authenticated using ((select auth.uid())=user_id);
create policy series_items_select on public.sermon_series_items for select to authenticated using ((select auth.uid())=user_id);
create policy series_items_insert on public.sermon_series_items for insert to authenticated with check (
 (select auth.uid())=user_id
 and exists(select 1 from public.sermon_series s where s.id=series_id and s.user_id=(select auth.uid()))
 and exists(select 1 from public.sermon_outlines o where o.id=outline_id and o.user_id=(select auth.uid()))
);
create policy series_items_update on public.sermon_series_items for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create policy series_items_delete on public.sermon_series_items for delete to authenticated using ((select auth.uid())=user_id);
notify pgrst,'reload schema';

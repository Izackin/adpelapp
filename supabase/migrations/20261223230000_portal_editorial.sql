-- Editorial content is GLOBAL, never a congregation notice or member-data store.
-- Requires explicit authorization before remote application.
begin;
create table public.portal_articles (
 slug text primary key check (char_length(slug) between 3 and 100 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
 title text not null check (char_length(btrim(title)) between 5 and 120),
 summary text not null check (char_length(btrim(summary)) between 15 and 300),
 category text not null check (category in ('blog','noticias')),
 body text not null check (char_length(btrim(body)) between 30 and 30000),
 image text not null default 'bible-reading.webp' check (image in ('bible-reading.webp','library-reading.webp','community-fellowship.webp','course-learning.webp','journey-path.webp')),
 status text not null default 'draft' check (status in ('draft','published')),
 published_at timestamptz,
 updated_at timestamptz not null default now(),
 revision bigint not null default 1,
 check ((status='published')=(published_at is not null))
);
alter table public.portal_articles enable row level security;
revoke all on public.portal_articles from public, anon, authenticated;
grant select on public.portal_articles to anon, authenticated;
grant insert (slug,title,summary,category,body,image,status), update (title,summary,category,body,image,status) on public.portal_articles to authenticated;
create policy portal_read_published on public.portal_articles for select to anon, authenticated
 using (status='published' and published_at<=now());
create policy portal_master_read on public.portal_articles for select to authenticated
 using (exists (select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='master'));
create policy portal_master_insert on public.portal_articles for insert to authenticated
 with check (exists (select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='master'));
create policy portal_master_update on public.portal_articles for update to authenticated
 using (exists (select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='master'))
 with check (exists (select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='master'));
create index portal_published_idx on public.portal_articles (published_at desc,slug) where status='published';
create function public.portal_article_stamp() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='UPDATE' then
   new.revision:=old.revision+1;
   if new.status='published' then
     new.published_at:=coalesce(old.published_at,now());
   else new.published_at:=null;
   end if;
 else
   new.revision:=1;
   if new.status='published' then new.published_at:=coalesce(new.published_at,now());
   else new.published_at:=null;
   end if;
 end if;
 new.updated_at:=now();
 return new;
end;
$$;
revoke all on function public.portal_article_stamp() from public, anon, authenticated;
create trigger portal_article_stamp before insert or update on public.portal_articles
 for each row execute function public.portal_article_stamp();
insert into public.portal_articles (slug,title,summary,category,body,image,status,published_at) values
 ('como-preparar-uma-pregacao','Como preparar uma pregação: do estudo ao púlpito','Um roteiro prático para estudar o texto bíblico, organizar ideias e preparar uma mensagem com clareza.','blog','Uma boa preparação começa com a leitura atenta do texto, não com a escolha de um título. Reserve tempo para observar, interpretar e aplicar a passagem.

## 1. Estude o contexto

Leia os versículos anteriores e posteriores. Observe quem escreve, para quem e qual problema está sendo tratado. Anote dúvidas antes de consultar comentários.

## 2. Defina a ideia central

Resuma a mensagem do texto em uma frase. Escolha pontos que sustentem essa ideia e evite incluir temas que desviem da passagem.

## 3. Organize o esboço

Prepare uma introdução, dois ou três pontos principais e uma conclusão com aplicação concreta. Registre referências e indique onde pretende fazer uma pausa.

## 4. Revise antes de pregar

Verifique as referências, leia o esboço em voz alta e ajuste a duração. Use uma ferramenta digital para organizar suas anotações sem substituir o estudo pessoal.','bible-reading.webp','published','2026-12-23T00:00:00Z'),
 ('modelo-de-esboco-de-pregacao','Modelo de esboço de pregação para começar','Uma estrutura editável de introdução, desenvolvimento e aplicação para organizar uma mensagem bíblica.','blog','Use este modelo como ponto de partida e adapte a estrutura ao texto, ao contexto da igreja e ao tempo disponível.

## Tema e passagem

Anote o tema, a referência principal, a ideia central e o objetivo da mensagem.

## Introdução

Apresente o contexto da passagem e uma pergunta que conecte o texto à realidade dos ouvintes.

## Desenvolvimento

Ponto 1: explique o significado da passagem.

Ponto 2: relacione a ideia central ao restante do texto.

Ponto 3: proponha uma aplicação coerente com a passagem.

## Conclusão

Retome a ideia central, apresente um próximo passo e reserve espaço para oração. Revise todas as referências antes de compartilhar o esboço.','library-reading.webp','published','2026-12-23T00:00:00Z'),
 ('conheca-amenfy','Conheça a Amenfy e seu portal de conteúdo','Um espaço para acompanhar novidades, encontrar guias e explorar ferramentas para a jornada cristã.','noticias','A Amenfy nasceu como uma ferramenta para a igreja e evoluiu para uma plataforma que reúne recursos para a jornada cristã.

## Conteúdo e ferramentas

O portal reúne guias para pregadores e notícias sobre a plataforma. Os artigos podem ser consultados pelo navegador, sem exigir uma conta.

## Acompanhe pelo aplicativo

A área de conteúdo na página inicial da Amenfy direciona para os artigos completos. O aplicativo continua oferecendo seus recursos de leitura, formação e organização.','community-fellowship.webp','published','2026-12-23T00:00:00Z');
commit;

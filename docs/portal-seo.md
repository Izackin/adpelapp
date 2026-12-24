# Amenfy — Portal de Conteúdo e SEO 1.0

Referência de diagnóstico: relatório OpenSEO ed6aabc2-dc12-49e0-a000-803db299cb0f. Prioridade: aplicativo para pregadores; evitar páginas em massa de textos bíblicos e hinos enquanto licenças não verificadas. O portal não é uma área por congregação nem substitui os avisos internos existentes.

| URL | Comportamento |
|---|---|
| /blog/ | HTML dos artigos publicados |
| /noticias/ | HTML da categoria notícias (noindex quando vazia) |
| /blog/:slug/ | HTML de artigo, canonical individual, OG e Article JSON-LD |
| /pulpito-digital/ | landing estática, acesso direto ao app |
| /robots.txt | descoberta do sitemap; permite rastrear noindex |
| /sitemap.xml | XML dinâmico, somente URLs públicas; atualização por publicação |
| /portal-feed.json | projeção pública de até 12 artigos, sem corpo, noindex |
| /editorial-admin.html | CMS master, noindex, sem cache de conteúdo privado |

O handler usa somente a chave **publicável** que já existe em supabase.js, sem service-role. Antes da migração, apenas erro explícito de tabela ausente habilita três artigos originais versionados; demais falhas retornam 503. Quando a tabela existir, a fonte será exclusivamente o banco, inclusive se ficar vazia. O conteúdo editorial não utiliza HTML livre; escape também no JSON-LD. Não coloque dados pessoais ou material sem licença no CMS. Não há agendamento, upload livre, exclusão definitiva, nem edição de slug nesta versão. Rascunhos e publicações têm RLS e atualização concorrente por revision. A escrita não é autorizada por e-mail, cargo eclesiástico ou vínculo congregacional.

No PWA, acesse **Mais → Blog** (ou o atalho lateral no desktop). O feed é carregado somente na área `#blog` e permite filtrar artigos e notícias; links reais para o arquivo público continuam disponíveis. Não confundir o hash de navegação com uma nova URL indexável.

## Homologação e publicação

1. Validar suíte Node e PostgreSQL descartável: `node --test tests/*.test.js tests/*.test.mjs` e `bash scripts/test-portal-editorial-db.sh`. O segundo exige servidor PostgreSQL local.
2. Validar Netlify Deploy Preview: HTML por GET sem JS, sitemap XML, robots, 404 inexistente, X-Robots-Tag nas rotas limpas/HTML, vínculo entre feed e artigo, e domínio antigo 301 sem alterações. Preview não deve ser indexado.
3. Antes de qualquer migração remota: confirmar permissões reais de profiles, revisar SQL e executar teste de RLS isolado. Obter autorização explícita do responsável. Não executar migration de produção automaticamente.
4. Após autorização e merge/deploy, homologar conta master e conta comum em dados de teste (publicar/retirar); conferir sitemap e feed, verificar no GSC/Bing, enviar sitemap e solicitar indexação das páginas públicas. Não prometer ranqueamento.
5. Rollback: reverter PR (mantém app e domínio). Se migração já tiver sido aplicada, manter tabela até exportar conteúdo e avaliar retirada controlada; não destruir dados automaticamente.

`lib/portal-public-config.json` replica apenas a configuração publicável existente; atualizar ambos em caso de rotação. Fontes originais de seed são públicas; retirar uma publicação do banco remove do portal, não do histórico Git. Não indexar os leitores Bíblia/Harpa até análise de licenças. Não alterar as permissões e módulos existentes.

## Aparência editorial pública
O blog usa a identidade azul escura da Amenfy por meio de `portal-public.css`, independente da área administrativa e do aplicativo. A primeira publicação retornada é destacada, as restantes são organizadas por categoria, sem duplicação. A página de notícias lista só notícias. Cada publicação contém índice por título (quando houver), tempo de leitura estimado a 200 palavras/minuto e até três sugestões de outras publicações reais. A renderização continua no servidor, sem JavaScript ou fontes externas; a capa principal tem prioridade e as demais imagens são carregadas sob demanda. Nenhum conteúdo editorial é criado ou republicado por esta alteração; metadados, sitemap e feed mantêm seu contrato. O smoke de navegador cobre 320, 390, 768 e 1280px com rede simulada e JS desabilitado.

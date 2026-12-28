# Amenfy 2.0 — independência institucional

## Entrega inicial

- Área pública independente `explorar.html`, com Bíblia, Harpa (opcional) e blog, sem exigir cadastro ou declarar participação em uma congregação. Sem nova dependência, sem API própria e sem cadastro simulado.
- Identificação explícita da ADPEL Santo André nos fluxos atuais de agenda, ofertas/cofres, cadastro e gestão. O nome Amenfy continua sendo a marca do produto. O PIX usa os dados já vigentes da ADPEL; não é cobrança do SaaS.
- Catálogo piloto para metadados de cursos e biblioteca: registros globais publicados visíveis a visitantes e contas independentes; privados por matriz ou unidade apenas para vínculos autorizados; rascunhos administrativos. Admin plataforma não recebe autorização sobre registros das igrejas. A tabela e API são paralelas, sem cópia de dados, e não integram os catálogos produtivos antigos.
- A suíte SQL descartável inclui `supabase/drafts/church_content_catalog_pilot.sql` e `tests/multi-church/content-catalog.sql`. Não promover o candidato nem executar em produção antes de homologar as dependências.

## Sequência recomendada

| Etapa | Trabalho | Gate de liberação |
|---|---|---|
| 1 | Área pública + indicação do ambiente atual + piloto de catálogo | CI de JS, SQL e navegador; não executar SQL remoto |
| 2 | Backup restaurável e homologação completa das quatro migrations existentes | Regras de `multi-church-release.md`, sem dados reais no CI |
| 3 | Catálogo completo, aulas/pagamentos/certificados, biblioteca e Storage segregados | Revisar direitos, dependências, RLS e migração idempotente |
| 4 | Cadastro de conta independente, onboarding de igreja e personalização efetiva | Registro sem vínculo automático; nenhuma leitura indevida pelos RPCs e tabelas legados |
| 5 | Comunidade, ranking, notificações, finanças e integrações por escopo | Testes de troca/revogação de escopo e isolamento ponta a ponta |
| 6 | Ativação controlada de segunda igreja, módulos e planos | Aprovação humana, restauração testada, piloto sem dados de produção de outra igreja |

Não liberar segunda igreja removendo os guardas de fase 1, nem usar `db push` de todas as migrations históricas. A interface não é uma fronteira de autorização. Identificadores legados permanecem intocados por compatibilidade. O piloto de catálogo não libera aulas, PDFs, direitos de uso, certificados, cobrança nem visibilidade pública de conteúdo institucional.

## Testes

`node --test tests/church-content-api.test.js tests/platform-independence.test.js tests/auth-premium.test.js tests/registration-details.test.js tests/offerings-premium.test.js`

`bash scripts/test-multi-church-db.sh` em PostgreSQL descartável local. `node tests/platform-independence-browser-smoke.cjs` com Playwright e Chromium instalados. O CI existente inclui as duas suítes.

O site continua usando a sessão atual e os serviços existentes. Nenhuma configuração de produção é alterada nesta etapa.

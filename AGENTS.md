# Amenfy (anteriormente ADPEL Digital)

## Objetivo

A Amenfy e um Progressive Web App (PWA) para igrejas. O projeto centraliza Biblia, Harpa Crista, cursos, biblioteca, certificados, eventos, ofertas, gamificacao, perfil de membro, notificacoes e painel administrativo em uma experiencia unica, responsiva e instalavel.

Este arquivo e a documentacao oficial para qualquer IA ou desenvolvedor que assumir o projeto. Antes de modificar qualquer arquivo, leia este documento inteiro e confira os arquivos criticos citados aqui.

## Visao do Produto

Evoluir a Amenfy para uma plataforma SaaS multi-igrejas, onde uma unica instalacao e um unico codigo-base possam atender varias igrejas, congregacoes e denominacoes. A experiencia deve lembrar aplicativos modernos como Duolingo, YouVersion e Notion: rapida, elegante, simples de navegar, com progresso visivel e sensacao de aplicativo nativo.

## Missao

Ajudar igrejas a discipular, informar, engajar e servir seus membros por meio de uma plataforma digital acessivel, bonita e facil de manter.

## Publico-alvo

- Membros de igrejas que desejam estudar, acompanhar eventos, ler conteudos e registrar sua caminhada espiritual.
- Liderancas e administradores que precisam publicar cursos, eventos, avisos, certificados, cofres de ofertas e notificacoes.
- Futuras igrejas clientes em um modelo SaaS multi-tenant.

## Tecnologias utilizadas

- HTML estatico.
- CSS customizado em `style.css`.
- JavaScript vanilla, com funcoes globais.
- Tailwind CSS via CDN.
- Font Awesome via CDN.
- Lucide via CDN.
- Google Fonts: Inter e Playfair Display.
- Supabase JavaScript SDK v2 via CDN.
- Supabase Auth.
- Supabase Database/PostgREST.
- Supabase Storage.
- Supabase Edge Functions.
- Service Worker e Web App Manifest para PWA.
- Push Notifications com VAPID.
- Central de notificacoes em `app_notifications`, sincronizada por Supabase Realtime e entregue por push segmentado via Database Webhook.
- YouTube IFrame API para aulas em video.
- QR Code externo via `api.qrserver.com`.
- LocalStorage para cache e estados locais.

## Estrutura de pastas

```text
.
|-- index.html                         # Aplicacao principal
|-- script.js                          # Inicializacao e helpers compartilhados
|-- auth.js                            # Login, cadastro, sessao e UI de autenticacao
|-- supabase.js                        # Cliente Supabase e facade global ADPEL
|-- fundraising.js                     # Cofres e contribuicoes publicas
|-- spiritual-progress.js              # Central de missoes, XP, sequencia, niveis e ranking
|-- notifications.js                   # Inscricao push do usuario
|-- admin.html                         # Painel administrativo
|-- admin.js                           # Core do admin
|-- admin-notifications.js             # Envio de push pelo admin
|-- admin/
|   |-- member-data-core.js            # Parser, normalizacao, validacao e deduplicacao de membros
|   |-- member-import.js               # Fluxo CSV/XLSX com previa e lotes
|   |-- member-export.js               # Exportacao filtrada CSV/XLSX
|   |-- member-reports.js              # Indicadores e PDFs de membros
|   |-- crud-agenda.js
|   |-- google-calendar.js             # Painel da integracao Google Calendar
|   |-- crud-app-updates.js
|   |-- crud-avisos.js
|   |-- crud-certificates.js
|   |-- crud-cofres.js
|   |-- crud-courses.js
|   |-- crud-library.js
|   `-- crud-verses.js
|-- js/
|   |-- agenda.js                    # Agenda/eventos publicos
|   |-- app-updates.js               # Novidades e atualizacoes do app
|   |-- bible.js                     # Biblia 2.0 compartilhada: leitura, busca e anotacoes pessoais
|   |-- tutor.js                     # Tutor Teologico: perguntas autenticadas, fontes e contexto biblico
|   |-- bootstrap.js                 # Helpers globais iniciais
|   |-- certificates.js              # Certificados publicos
|   |-- config.js                    # Configuracao base ADPEL
|   |-- courses.js                   # Cursos e aulas publicos
|   |-- home.js                      # Home publica
|   |-- library.js                   # Biblioteca publica
|   |-- app-shell.js                 # Navegacao compartilhada entre paginas
|   |-- navigation.js                # Navegacao publica e modais globais
|   |-- offerings.js                 # Modal de ofertas e PIX
|   `-- profile.js                   # Perfil e relatorio de ofertas
|-- bible.html                         # Pagina separada da Biblia
|-- bible.css                          # Experiencia visual compartilhada da Biblia 2.0
|-- tutor.css                          # Interface responsiva do Tutor Teologico
|-- harpa.html                         # Pagina separada da Harpa Crista
|-- app-shell.css                      # Hubs e bottom navigation responsiva
|-- app-premium.css                    # Identidade premium escura, navegação e hubs públicos
|-- style.css                          # Tema visual global
|-- sw.js                              # Service Worker e Push
|-- manifest.json                      # Manifest PWA
|-- utils/
|   `-- date-utils.js                  # Validade de conteudos por datas
|-- images/
|   `-- adpel.logo.png
|-- supabase/
|   |-- migrations/                    # Migrations versionadas
|   |-- functions/google-calendar-*/   # OAuth, sync, webhook e renovacao Google
|   `-- functions/send-notification/   # Edge Function de push
|-- schema.sql                         # Schema base manual
|-- fundraising-schema.sql             # Schema de cofres
|-- spiritual-progress-schema.sql      # Schema de gamificacao
|-- schema-push-notifications.sql      # Schema de push
|-- fix-*.sql                          # Ajustes manuais de banco/cache
|-- future-payment-api.sql             # Preparacao futura para pagamentos
|-- data-layer.js                      # Camada antiga/localStorage
|-- app.js                             # Camada publica alternativa/legada
|-- text-fix.js                        # Correcao visual de textos com encoding corrompido
`-- README.md
```

## Arquitetura do sistema

O projeto e um app estatico com backend Supabase. Nao ha framework frontend, bundler, TypeScript no frontend ou roteador formal. A arquitetura atual e baseada em:

- HTML com secoes escondidas/exibidas por JavaScript.
- Scripts globais carregados por `<script>`.
- Estado em variaveis globais (`currentSection`, `currentUser`, `coursesData`, `cofresData`, etc.).
- Comunicacao direta com Supabase pelo SDK no navegador.
- Renderizacao imperativa usando `innerHTML` e eventos inline (`onclick`).
- Modulos separados por arquivo, mas sem import/export.

O core publico foi dividido entre `script.js` e os modulos em `js/`. O core admin esta em `admin.js`, com CRUDs em arquivos separados dentro de `admin/`.

## Como o frontend funciona

`index.html` carrega, em ordem aproximada:

1. Supabase SDK.
2. `supabase.js`.
3. `utils-notifications.js`.
4. `auth.js`.
5. `utils/date-utils.js`.
6. `spiritual-progress.js`.
7. modulos publicos em `js/` (`navigation.js`, `bible.js`, `app-updates.js`, `library.js`, `agenda.js`, `courses.js`, `home.js`).
8. `fundraising.js`.
9. modulos publicos dependentes (`offerings.js`, `profile.js`, `certificates.js`).
10. `notifications.js`.
11. `text-fix.js`.
12. `script.js`.

`script.js` inicializa o app apos o carregamento do DOM e mantem helpers compartilhados. Modulos em `js/` cuidam de Navegacao, Home, Agenda, Cursos, Biblioteca, Biblia embutida, Atualizacoes, Ofertas, Perfil e Certificados.

A navegacao principal usa `navigateTo(section)` e preserva o destino no hash da URL. Home e Agenda compartilham um carregador em memoria por sessao: consultas simultaneas sao reaproveitadas, cursos e agenda renderizam de forma independente, respostas de sessoes antigas sao descartadas e o versiculo editorial e reutilizado durante o dia. A continuidade usa `lesson_count` do catalogo, sem buscar aulas protegidas. A Home e o catalogo compartilham somente metadados publicados de cursos em memoria por 30 segundos, com escopo por usuario, copia dos registros, descarte de respostas antigas e refresh forcado pela Home. A continuidade de cursos pagos consulta o acesso atual quando ha progresso, omitindo cursos revogados ou sem acesso. Progresso, permissoes e resumos de presenca nao entram nesse cache. Cursos, biblioteca e agenda distinguem falhas de leitura de listas vazias nos caminhos que usam strict. A inicializacao aguarda auth e respeita a secao solicitada pelo hash, sem consulta adicional da Home quando outra secao esta ativa. A navegacao usa debounce por usuario e secao. Cursos e Biblioteca filtram o catalogo publicado localmente, sem novas consultas por tecla, e descartam respostas de sessoes anteriores. A Biblioteca deriva categorias dos registros publicados. O Perfil preserva o cabecalho ao trocar abas e usa um painel novo para isolar respostas assincronas. As regras de acesso pago e os fluxos de contribuicoes permanecem inalterados. A emissao automatica de certificados por usuarios comuns exige curso publicado, acesso autorizado, lesson_count consistente e todos os indices de aula validos com completed=true. O trigger privado canoniza os dados e bloqueia repeticao por usuario/curso. Emissao manual master e preservada. A interface imprime somente registros salvos, com identificador e logo local. Uploads administrativos de livros usam library-files; avatars e community-media possuem guardas RLS restritivas de extensao. Dependencias opcionais usam js/optional-resources.js: YouTube somente ao abrir aula, SheetJS ao operar XLSX e jsPDF ao gerar relatorio. URLs fixas, uma promessa por dependencia, timeout de 20s e nova tentativa apos falha. O player invalida respostas antigas ao trocar/fechar curso, e o modal ignora consultas antigas de acesso/aulas. CSV continua independente de SheetJS. A CI JavaScript roda em PRs e na main, sem credenciais de producao; os testes SQL continuam separados e devem ser executados com rollback. A Home solicita apenas eventos publicados, ativos e com data final (ou inicial na ausencia de final) nao expirada; o historico administrativo nao usa esse filtro. A Caminhada usa a data de missao retornada pelo servidor em America/Sao_Paulo, uma fila por sessao, reaproveita o perfil autenticado e o snapshot por 60 segundos, e descarta respostas de sessoes antigas. O RPC de visita ja prepara missoes; nao repetir get_daily_missions na inicializacao do dia. Removidos somente quatro indices biblicos comprovadamente identicos aos mantidos (migration remove_verified_duplicate_bible_indexes). Login por teclado e botao usa uma unica funcao protegida contra envio simultaneo em js/bootstrap.js, com senha literal e recarregamento apos sessao valida. O cadastro mantem as validacoes e metadados existentes. Leituras assincronas do perfil usam identificador e geracao da sessao, limpando cache de perfil ao trocar/sair da conta; a interface usa somente o perfil correspondente ao usuario atual. Na conclusao automatica de video, o progresso e idempotente (reassistir nao desmarca aula concluida), com uma gravacao simultanea por usuario/curso/aula nesta pagina. A busca biblica descarta respostas antigas ao pesquisar novamente, trocar traducao ou navegar para leitura. Minha Caminhada exibe medalhas em detalhes expansiveis e progresso acessivel, sem alterar RPCs, XP ou regras de missao. A arquitetura publica possui cinco areas: `home`, `word`, `learn`, `community-hub` e `more`. As secoes internas `courses`, `library`, `certificate`, `profile` e `community` exigem login.

## Como o backend funciona

O backend e Supabase:

- Auth controla usuarios e sessoes.
- Database guarda conteudos, progresso, eventos, certificados e ofertas.
- Storage guarda arquivos de cursos, livros e JSON da Harpa.
- Edge Function `send-notification` envia push notifications.
- Edge Functions `google-calendar-*` executam OAuth, sincronizacao incremental, webhook e renovacao dos canais Google Calendar.

Nao existe servidor proprio neste repositorio. Toda operacao administrativa atual acontece pelo cliente Supabase no navegador, por isso as policies/RLS sao parte critica da seguranca real.

Na Minha Caminhada, o navegador apenas informa uma acao permitida. As funcoes `get_daily_missions()` e `record_journey_action(action_type, source_key)` criam as missoes do dia, validam evidencias existentes, deduplicam eventos e calculam XP/sequencia no Postgres. Usuarios autenticados nao possuem `INSERT`/`UPDATE`/`DELETE` direto em `spiritual_progress` nem em `user_daily_challenges`.

## Como o Supabase esta organizado

### Authentication

`auth.js` usa:

- `ADPEL.auth.getSession()`
- `ADPEL.auth.signIn()`
- `ADPEL.auth.signUp()`
- `ADPEL.auth.signOut()`
- `ADPEL.auth.onAuthStateChange()`

O perfil complementar fica em `profiles`, vinculado ao `auth.users` pelo mesmo `id`. O admin/master e identificado por `profiles.role = 'master'` ou pelo email hardcoded `master@adpel.com`.

Leituras publicas de perfil usam a view `public_profiles`. A tabela `profiles` fica restrita ao proprio usuario e ao master; a projecao publica e alimentada por uma funcao limitada no schema nao exposto `adpel_private`.

Novos usuarios recebem automaticamente um registro em `profiles` pelo trigger `on_auth_user_created`, reconciliado pela migration `20260924130216_reconcile_auth_profile_registration.sql`. O trigger copia `raw_user_meta_data.full_name`, aplica explicitamente a role segura `user` e nunca confia em role enviada nos metadados do cadastro. A mesma migration protege a coluna `role` contra promocao pelo proprio membro, preservando alteracoes feitas por master ou pelo backend administrativo.

### Database

Tabelas e views identificadas:

- `profiles`
- `courses`
- `studies` (tabela legada preservada somente para auditoria e futura migracao de conteudo; nao e mais exposta na aplicacao)
- `library_books`
- `announcements`
- `events`
- `event_attendances`
- `calendar_integrations`
- `calendar_oauth_states`
- `certificates`
- `home_sections`
- `bible_verses`
- `bible_books`
- `bible_study_sources`
- `bible_original_verses`
- `bible_original_tokens`
- `bible_lexicon_entries`
- `bible_morphology_codes`
- `bible_cross_references`
- `bible_commentaries`
- `bible_translations`
- `bible_highlights`
- `bible_notes`
- `bible_bookmarks`
- `bible_reading_progress`
- `bible_completed_books`
- `user_bible_preferences`
- `verse_of_day`
- `user_lesson_progress`
- `fundraising_goals`
- `fundraising_contributions`
- `fundraising_stats`
- `user_offering_summary`
- `spiritual_progress`
- `daily_challenges`
- `user_daily_challenges`
- `journey_activity_events`
- `journey_daily_completions`
- `app_updates`
- `app_update_reads`
- `push_subscriptions`
- `member_imports`
- `member_import_errors`
- `public_profiles` (view publica segura; filtra perfis privados e mascara `phone` quando `show_phone` nao e verdadeiro)

### Storage

Uso encontrado:

- Bucket `uploads` para arquivos de biblioteca e cursos.
- Bucket/URL publico `harpa/harpa.json` para a Harpa Crista.
- Imagens podem vir por URL externa ou Storage.

### Policies

Ha RLS habilitado nos schemas SQL, mas varias policies permitem insert/update/delete para qualquer usuario autenticado. Isso e uma divida tecnica importante. O gate visual do admin nao substitui RLS.

Antes de evoluir o projeto para SaaS ou producao robusta, revise policies para:

- permitir leitura publica apenas onde fizer sentido;
- restringir escrita administrativa a `role = master`;
- restringir dados pessoais ao proprio usuario;
- preparar isolamento multi-igrejas por `church_id` ou `tenant_id`.

### Fluxo de dados

O fluxo atual e:

1. Usuario acessa `index.html`.
2. Supabase inicializa em `supabase.js`.
3. `auth.js` resolve sessao e perfil.
4. `js/navigation.js` carrega dados da secao ativa.
5. Cada modulo consulta tabelas diretamente.
6. Renderizacao acontece no DOM por `innerHTML`.
7. Acoes do usuario gravam diretamente no Supabase.
8. Admin usa CRUDs diretos em tabelas.

## Funcionalidades existentes

- Login por email e senha.
- Cadastro de usuario.
- Logout.
- Reset de senha.
- Menu de usuario.
- Exibicao condicional do link administrativo.
- Home com saudacao personalizada.
- Versiculo do dia.
- Agenda unificada de eventos e avisos.
- Agenda V2 com periodo inicial/final, imagem, destaque e separacao entre ativo e publicado.
- Importacao somente leitura do Google Calendar para a Agenda, com OAuth server-side, sync incremental e webhook.
- Confirmacao/cancelamento de presenca em eventos.
- Lista de participantes em eventos.
- Cursos publicados.
- Separacao de cursos por nao iniciados, em andamento e concluidos.
- Aulas em video via YouTube.
- Marcacao de aula concluida.
- Progresso por usuario em `user_lesson_progress`.
- Emissao de certificado ao concluir curso.
- Visualizacao/impressao de certificados.
- Biblioteca digital com arquivos.
- Leitura de livro em nova aba.
- Biblia embutida no app principal.
- Pagina separada `bible.html`.
- Busca biblica por referencia ou texto.
- Arquitetura biblica multiversao com livros canonicos, seletor e metadados de direitos.
- Selecao de versiculo/intervalo, destaques, notas privadas, favoritos e compartilhamento.
- Progresso explicito de leitura, continuacao e preferencia de tamanho de fonte por usuario.
- Harpa Crista em `harpa.html`.
- Busca de hinos por numero, titulo ou trecho.
- Cache local da Harpa.
- Cofres de objetivos.
- Oferta destinada a cofre.
- Oferta livre.
- Geracao de payload PIX copia-e-cola.
- Geracao de QR Code PIX.
- Registro de oferta confirmada.
- Historico e resumo de ofertas no perfil.
- Minha Caminhada como central de missoes diarias, com XP, niveis, streak e medalhas subordinados a acoes reais.
- Ranking geral.
- Quatro missoes diarias configuradas no banco: retorno, versiculo do dia, leitura biblica e continuidade de curso.
- Conclusao automatica de missoes por eventos reais do app, sem botao generico de marcar como concluida.
- XP e sequencia concedidos pela funcao segura `record_journey_action`, sem aceitar valores enviados pelo navegador.
- Registro deduplicado de atividades espirituais em `journey_activity_events`.
- Novidades/atualizacoes do app.
- Controle de atualizacoes lidas por usuario ou visitante.
- Push notifications.
- Sino de notificacoes internas atualizado em tempo real, com fallback periodico.
- Push automatico por destinatario para novas `app_notifications`, sem interferir no envio global do master.
- Convite contextual de permissao push, sempre iniciado por acao explicita do usuario.
- Tutor Teologico autenticado, com fontes identificadas, contexto vindo da Biblia e historico apenas em memoria.
- PWA instalavel.
- Service Worker com HTML network-first, fallback offline local, bypass de Supabase/APIs e cache limitado a recursos publicos locais.
- Correcao visual de textos com encoding corrompido via `text-fix.js`.

## Painel Administrativo

O painel fica em `admin.html`. Ele possui:

- Gate de protecao client-side.
- Sidebar com navegacao interna.
- Dashboard com estatisticas.
- CRUD de cursos.
- CRUD de biblioteca.
- CRUD de certificados.
- CRUD de agenda/eventos.
- Busca e filtros cronologicos da agenda, duplicacao de evento, contagem/lista de confirmados e relatorio CSV de participantes.
- Conexao, selecao, sincronizacao e desconexao do Google Calendar dentro da Agenda.
- CRUD de versiculos do dia.
- CRUD de cofres.
- CRUD de atualizacoes do app.
- Tela de notificacoes push.
- Importacao de membros por CSV/XLSX com mapeamento, validacao, previa, duplicidades e historico.
- Exportacao filtrada de membros em CSV/XLSX.
- Relatorios consolidados de membros e PDFs administrativos sem observacoes internas.
- View antiga/retirada de avisos.

`admin.js` carrega somente a view atual apos o gate master: a Home consulta cursos, eventos, membros, solicitacoes de acesso e contexto do dashboard; demais views consultam seus dados ao entrar. Navegacao reaproveita snapshots em memoria por 30 segundos, exceto Home e Igreja, que consultam novamente. Refreshes concorrentes sao serializados em fila por view; gravacoes invalidam os snapshots e os CRUDs nao financeiros solicitam refresh explicito da view de origem. `loadAllData()` sem argumento conserva o refresh completo legado, inclusive nos fluxos financeiros inalterados. Falhas detectadas oferecem retry e bloqueiam interacao com a gestao da igreja quando sua carga fica incompleta. A importacao/exportacao/relatorios continuam usando o snapshot completo de membros; paginacao no servidor ainda nao foi implementada. O snapshot de certificados e reaproveitado na gestao da igreja. A lista de pessoas tem paginacao de renderizacao de 24 fichas, sem limitar os dados usados em importacao, exportacao e relatorios. A navegacao indica a view ativa. O loader preenche arrays globais:

- `coursesData`
- `libraryData`
- `certificatesData`
- `agendaData`
- `versesData`
- `cofresData`
- `cofresStatsData`
- `appUpdatesData`

Cada arquivo `admin/crud-*.js` segue o padrao:

- `showXForm(item)`
- `hideXForm()`
- `handleXSubmit(e)`
- `deleteX(id)`
- `renderAdminX()`
- `editX(encodedItem)`

Importante: `admin/crud-avisos.js` existe, mas nao esta carregado/ativo no `admin.html`. O admin redireciona `avisos` para `agenda` em alguns pontos.

## Navegacao

### `index.html`

App principal. Secoes:

- `home`: saudacao contextual, versiculo, proximo evento, continuidade e acessos rapidos.
- `word`: entrada para Biblia, Tutor Teologico e Harpa.
- `learn`: entrada para cursos, progresso e certificados.
- `community-hub`: agenda publica e entrada para a comunidade autenticada.
- `more`: biblioteca, ofertas, perfil, caminhada, instalacao e acesso administrativo autorizado.
- `courses`: cursos e aulas.
- `tutor`: Tutor Teologico autenticado, acessivel pela area Palavra sem novo item na navegacao inferior.
- `library`: biblioteca.
- `cofres`: objetivos e ofertas destinadas.
- `certificate`: certificados do usuario.
- `ranking`: ranking da caminhada espiritual.
- `bible`: Biblia embutida.
- `profile`: perfil, caminhada e historico de ofertas.

### `admin.html`

Painel administrativo protegido por sessao/master. Views:

- `admin-view-home`
- `admin-view-courses`
- `admin-view-library`
- `admin-view-certificates`
- `admin-view-agenda`
- `admin-view-cofres`
- `admin-view-app-updates`
- `admin-view-notifications`
- `admin-view-avisos` legado/retirado

### `bible.html`

Experiencia separada para Biblia, com leitura por livro/capitulo, busca e tela cheia.

### `harpa.html`

Experiencia separada para Harpa Crista, carregada de JSON publico no Supabase Storage, com busca, lista, detalhe e ajuste de fonte.

### `index-updated.html`

Arquivo pequeno/legado gerado anteriormente. Nao parece ser a entrada principal atual.

## Componentes reutilizados

Nao ha componentes formais, mas ha padroes reutilizados:

- Cards de conteudo.
- Carrosseis horizontais com `overflow-x-auto`.
- Estados vazios.
- Modais.
- Toasts (`showToast`).
- Formularios administrativos.
- Botoes iconados com Font Awesome.
- Badges de status: publicado, rascunho, destaque, ativo.
- Barras de progresso.
- Navegacao mobile inferior.
- Sidebar desktop.
- Helpers de escape/formatacao.

Ao criar algo novo, procure antes por um padrao visual ou funcional equivalente em `script.js`, `admin.html`, `admin.js`, `admin/crud-*.js` e `style.css`.

## Sistema de Design

### Identidade visual

A identidade mistura:

- azul institucional;
- fundo escuro premium;
- detalhes dourados/fogo;
- elementos de fe, discipulado e progresso;
- cards com sombra e bordas suaves.

A experiencia deve parecer um app moderno, nao uma pagina institucional simples.

### Cores

Principais variaveis em `style.css`:

- `--bg-primary: #050816`
- `--bg-secondary: #08111f`
- `--card-bg: #0f172a`
- `--primary: #2563eb`
- `--primary-dark: #1d4ed8`
- `--gold: #facc15`
- `--amber: #f59e0b`
- `--fire: #f97316`
- `--success: #22c55e`
- `--danger: #ef4444`

Tailwind tambem define paleta `adpel` no `index.html`.

### Tipografia

- Inter para interface.
- Playfair Display para elementos cerimoniais/certificados e alguns titulos especiais.
- Evitar escalas exageradas dentro de cards compactos.

### Icones

- Font Awesome e usado extensivamente.
- Lucide esta carregado, mas o uso predominante no projeto e Font Awesome.
- Mantenha icones consistentes com o modulo: cursos, Biblia, ofertas, eventos, ranking etc.

### Espacamentos

- Cards usam padding entre `p-4` e `p-8`.
- Gaps comuns: `gap-3`, `gap-4`, `gap-6`.
- Mobile prioriza botoes com pelo menos `44px` de altura.

### Animacoes

- `animate-fade-in` usa `fadeInUp`.
- Cards e botoes usam transicoes curtas.
- A Biblia tem animacao visual de livro.
- Evite animacoes pesadas ou que prejudiquem performance em mobile.

### Responsividade

O app e mobile-first:

- Navegacao inferior em mobile.
- Sidebar/header em desktop.
- Carrosseis horizontais para cards em telas pequenas.
- Modais com `max-height` e `overflow-y-auto`.
- Area segura inferior com `env(safe-area-inset-bottom)`.

## Fluxo do usuario

1. Entra no app pela Home.
2. Pode navegar por atalhos e menu inferior.
3. Ao tentar acessar areas restritas, abre modal de login.
4. Apos login, a UI troca para menu de usuario.
5. Pode assistir cursos, marcar aulas e emitir certificados.
6. Pode ler Biblia/Harpa e ganhar progresso.
7. Pode contribuir por PIX livre ou destinado.
8. Pode ver perfil, historico de ofertas, medalhas e ranking.
9. Pode ativar notificacoes push.
10. Recebe modais de novidades do app enquanto houver atualizacoes nao lidas.

## Fluxo do administrador

1. Acessa `admin.html`.
2. O gate verifica sessao e perfil master.
3. Se nao estiver logado ou nao for master, permanece no gate.
4. Se for master, o painel aparece.
5. `loadAllData()` busca dados das tabelas.
6. O admin navega por views internas.
7. Formularios criam/atualizam registros no Supabase.
8. Listas sao re-renderizadas apos cada operacao.
9. Admin pode enviar push pela Edge Function `send-notification`.

## Padroes de codigo

- JavaScript vanilla.
- Funcoes globais no escopo da janela.
- Modulos por arquivo, sem import/export.
- Renderizacao por strings HTML.
- Objetos codificados com `encodeURIComponent(JSON.stringify(item))` em handlers inline.
- Uso frequente de `escapeHtml()` para saida textual.
- Uso defensivo de `try/catch` em consultas Supabase.
- Fallback silencioso quando tabelas opcionais nao existem.
- Debounce manual para carregamento de secoes.
- Compatibilidade com schema antigo em alguns fluxos.

## Convencoes

- IDs HTML sao a principal conexao entre UI e JS.
- Funcoes de renderizacao geralmente seguem `renderX`.
- Funcoes de carregamento geralmente seguem `loadXData`.
- Admin CRUD usa `showXForm`, `hideXForm`, `handleXSubmit`, `deleteX`, `renderAdminX`, `editX`.
- Tabelas Supabase usam snake_case.
- Campos booleanos comuns: `is_published`, `is_featured`, `is_active`.
- Datas de validade usam campos como `start_date`, `end_date`, `expiry`.
- Toasts devem usar `showToast(message, type)`.
- Preserve `escapeHtml` ou sanitizacao equivalente ao inserir texto no DOM.

## Como adicionar uma nova pagina

1. Confirme se precisa ser pagina separada ou apenas nova secao em `index.html`.
2. Para secao interna, crie um bloco com `id` unico em `index.html`.
3. Inclua o id na lista de secoes em `navigateTo()` dentro de `js/navigation.js`.
4. Adicione o caso correspondente em `loadSectionData(section)`.
5. Adicione item no menu desktop e/ou mobile.
6. Reutilize padroes de cards, headings, estados vazios e modais.
7. Teste mobile primeiro.
8. Atualize este `AGENTS.md` se a arquitetura ou navegacao mudar.

## Como adicionar um novo modulo

1. Defina o dominio: publico, admin ou compartilhado.
2. Reaproveite `window.ADPEL` ou crie funcoes perto do modulo existente mais similar.
3. Evite aumentar ainda mais `script.js` se o modulo for grande; prefira arquivo separado carregado apos dependencias.
4. Use IDs previsiveis no HTML.
5. Centralize consultas Supabase em funcoes claras.
6. Crie renderizacao com estados: loading, vazio, erro e sucesso.
7. Garanta comportamento quando o usuario nao estiver logado.
8. Garanta comportamento quando a tabela ainda nao existir, se for modulo opcional.

## Como adicionar um novo CRUD

1. Crie a tabela e policies no Supabase.
2. Adicione a view/form no `admin.html`.
3. Crie `admin/crud-nome.js` seguindo o padrao existente.
4. Adicione array global em `admin.js` se necessario.
5. Atualize `loadAllData()` para buscar a tabela.
6. Chame `renderAdminNome()` apos carregar dados.
7. Registre listener do formulario no `DOMContentLoaded` de `admin.js`.
8. Inclua o script no final do `admin.html`.
9. Restrinja a escrita por RLS, nao apenas pelo painel.
10. Documente o novo CRUD neste arquivo.

## Como integrar novas tabelas do Supabase

1. Crie migration em `supabase/migrations/` quando possivel.
2. Se tambem criar SQL manual, mantenha consistente com as migrations.
3. Habilite RLS.
4. Escreva policies minimas e seguras.
5. Use `NOTIFY pgrst, 'reload schema';` apos DDL quando aplicavel.
6. Atualize `supabase.js` se a tabela entrar na facade `ADPEL.fetch`.
7. Atualize admin/public conforme necessario.
8. Evite depender de policies amplas como `with check (true)` para escrita administrativa.

## Como criar novos componentes

1. Procure um componente visual parecido.
2. Copie o padrao de classes e comportamento, mas extraia helper se houver duplicacao real.
3. Use `escapeHtml` para texto vindo do banco/usuario.
4. Use botoes com icones e estados claros.
5. Inclua estado vazio.
6. Inclua estado deslogado se a funcionalidade exigir login.
7. Mantenha dimensoes estaveis para evitar layout shift.

## Como manter compatibilidade mobile

- Teste em largura pequena antes de considerar pronto.
- Mantenha botoes com area tocavel minima.
- Evite texto longo sem quebra.
- Use `overflow-x-auto` para listas horizontais.
- Em modais, mantenha `max-height` e rolagem interna.
- Nao esconda a navegacao inferior por acidente.
- Preserve `pb-safe` e areas seguras.
- Evite dependencias pesadas ou renderizacoes muito grandes.

## Como manter o padrao visual

- Use o tema escuro premium do `style.css`.
- Prefira cards escuros com bordas sutis e sombras.
- Use azul institucional para acoes principais.
- Use dourado/fogo como destaque, nao como cor dominante unica.
- Preserve Inter e Playfair Display.
- Use Font Awesome para manter coerencia com o restante do app.
- Evite layouts de landing page quando a necessidade e ferramenta/app.

## Arquivos criticos

Nao altere sem necessidade e sem entender impacto:

- `index.html`
- `script.js`
- `auth.js`
- `supabase.js`
- `spiritual-progress.js`
- `fundraising.js`
- `admin.html`
- `admin.js`
- `admin/crud-*.js`
- `style.css`
- `sw.js`
- `manifest.json`
- `schema.sql`
- `supabase/migrations/*`
- `supabase/functions/send-notification/index.ts`
- `text-fix.js`

## Dependencias importantes

- Supabase project URL e anon key em `supabase.js`.
- Supabase SDK CDN.
- Tailwind CDN.
- Font Awesome CDN.
- Lucide CDN.
- Google Fonts.
- YouTube IFrame API.
- VAPID public key em `notifications.js`.
- VAPID private/public secrets na Edge Function.
- OAuth Google Calendar usa `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI`, `GOOGLE_CALENDAR_WEBHOOK_URL` e `ADPEL_ADMIN_URL`; refresh tokens ficam no Supabase Vault.
- SheetJS 0.20.3 no `admin.html` para importacao/exportacao XLSX de membros.
- jsPDF 4.2.1 no `admin.html` para relatorios locais de membros.
- QR Code API externa.
- Storage publico da Harpa.

## Dividas tecnicas encontradas

- RLS permissivo demais para escrita administrativa.
- Admin protegido principalmente no cliente.
- Email `master@adpel.com` hardcoded.
- `script.js` ja foi reduzido, mas ainda ha dependencias globais herdadas entre modulos.
- Duplicacao de helpers (`escapeHtml`, `formatDate`, `openModal`, `closeModal`, `formatBRL`).
- Inconsistencias entre schemas antigos e codigo atual, como `file_data` vs `file_url`.
- `fundraising_stats` aparece como view em um SQL e como tabela em migration.
- Modelo de `lessons` inconsistente: admin salva objetos `{ title, url }`, mas partes do app tratam aula como string URL.
- Arquivos legados/alternativos (`app.js`, `data-layer.js`, `index-updated.html`) podem confundir manutencao.
- Textos com encoding corrompido mitigados por `text-fix.js`.
- Pouca separacao entre dados, estado e apresentacao.
- Falta suite de testes automatizados.
- PIX ainda depende de confirmacao manual do usuario, sem webhook real de pagamento.
- Multi-tenant ainda nao esta implementado de ponta a ponta.
- O preset de importacao "Membros Web" permanece desabilitado ate existir um arquivo real de exemplo; nao inferir seu layout.

## Migracao de dados de membros

- O fluxo vive em `admin/member-data-core.js`, `admin/member-import.js`, `admin/member-export.js` e `admin/member-reports.js`.
- A importacao aceita `.csv` e `.xlsx`, le o arquivo no navegador, exige mapeamento de nome completo e mostra previa paginada antes de salvar.
- Datas aceitam `DD/MM/AAAA`, `AAAA-MM-DD`, celulas de data do Excel e numeros seriais do Excel.
- Duplicidades sao detectadas por email, telefone e nome mais data de nascimento. O administrador pode ignorar, atualizar sem apagar campos vazios ou revisar linha a linha.
- Gravacoes usam lotes de 100 e registram um evento consolidado em `audit_logs`; nunca criar contas em `auth.users` ou registros em `profiles` por esse fluxo.
- `member_imports` guarda o resumo e `member_import_errors` guarda apenas linha, codigo e mensagem, sem copiar os dados pessoais do arquivo.
- Exportacoes CSV neutralizam celulas iniciadas por `=`, `+`, `-` ou `@`; a protecao equivalente tambem e usada no XLSX.
- PDFs de membros nao incluem `notes`.
- O preset `Membros Web` so pode ser implementado depois de receber e testar um arquivo real de exemplo.

## Melhorias sugeridas

- Reforcar RLS com regra de master real.
- Substituir o email hardcoded por permissao baseada em perfil.
- Padronizar migrations e remover SQLs conflitantes apos consolidacao.
- Modularizar `script.js` por dominio.
- Criar uma camada unica de acesso ao Supabase.
- Padronizar `lessons` como array de objetos.
- Sanitizar conteudos ricos antes de renderizar.
- Criar logs/auditoria para operacoes admin.
- Integrar webhook/API real de pagamentos PIX.
- Preparar `church_id`/`tenant_id` em tabelas principais.
- Criar testes manuais documentados e depois automatizados.

## Roadmap tecnico

1. Consolidar schema real do Supabase.
2. Corrigir policies RLS administrativas.
3. Definir modelo multi-tenant (`tenant_id`, `church_id`, roles por igreja).
4. Modularizar frontend gradualmente.
5. Criar camada `services/` ou equivalente para Supabase.
6. Padronizar componentes reutilizaveis.
7. Criar ambiente de desenvolvimento local mais previsivel.
8. Adicionar testes para auth, admin, cursos, ofertas e progresso.
9. Melhorar cache/PWA sem prejudicar atualizacoes.
10. Criar observabilidade basica de erros.

## Roadmap funcional

1. Multi-igrejas com configuracao de identidade visual por igreja.
2. Perfis de permissao: master, pastor, lider, professor, membro.
3. Trilhas de discipulado.
4. Certificados verificaveis por codigo/QR.
5. Pagamentos PIX com confirmacao automatica.
6. Relatorios administrativos.
7. Calendario avancado com inscricoes.
8. Conteudos segmentados por igreja, congregacao ou grupo.
9. Notificacoes segmentadas.
10. Dashboard de engajamento.

## Checklist antes de modificar qualquer codigo

- Leia este `AGENTS.md` antes de modificar qualquer arquivo.
- Entenda qual fluxo sera impactado.
- Localize os arquivos envolvidos antes de editar.
- Nunca altere funcionalidades existentes sem autorizacao.
- Nunca remova funcionalidades existentes sem autorizacao.
- Preserve compatibilidade mobile.
- Preserve a identidade visual.
- Reutilize componentes e padroes existentes.
- Evite duplicacao de codigo.
- Priorize performance.
- Faca alteracoes pequenas e localizadas.
- Explique o plano antes de implementar mudancas grandes.
- Mantenha o projeto organizado.
- Documente qualquer funcionalidade nova criada.
- Atualize este `AGENTS.md` sempre que a arquitetura mudar.
- Verifique Supabase/RLS ao tocar em dados sensiveis ou admin.
- Use `escapeHtml` ou sanitizacao equivalente para dados renderizados.
- Teste os fluxos afetados em desktop e mobile.

## Regras obrigatorias para futuras IAs

- Sempre ler este `AGENTS.md` antes de modificar qualquer arquivo.
- Nunca alterar funcionalidades existentes sem autorizacao.
- Nunca remover funcionalidades.
- Sempre preservar compatibilidade mobile.
- Sempre preservar a identidade visual.
- Sempre reutilizar componentes existentes.
- Evitar duplicacao de codigo.
- Priorizar performance.
- Fazer alteracoes pequenas e localizadas.
- Explicar o plano antes de implementar mudancas grandes.
- Manter o projeto organizado.
- Documentar qualquer funcionalidade nova criada.
- Atualizar este `AGENTS.md` sempre que a arquitetura mudar.

## Leitura biblica

`js/bible-references.js` fornece o catalogo canonico dos 66 livros derivado da migration 20260924140312 (sem nova consulta), nomes em portugues, validacao de referencias e URLs de leitura `bible.html?book=JHN&chapter=3&verse=16` (intervalo opcional `end`, traducao opcional `translation`). O devocional e os cartoes de retomada usam a mesma camada. A referencia explicita tem prioridade sobre preferencias salvas; referencia invalida nao gera link ativo. O leitor destaca temporariamente e posiciona o versiculo/intervalo solicitado sem criar nota ou destaque persistente. Falhas de sincronizacao privada nao devem impedir leitura publica. Atualize o catalogo e os testes se os metadados canonicos mudarem.

As acoes da selecao ficam no fluxo do texto apos o ultimo versiculo do intervalo; nunca usar position fixed. Ao limpar a selecao, o elemento reutilizavel volta oculto ao body antes de substituir o texto. A selecao oferece destaque, nota, favorito, compartilhamento e atalho para o Tutor Teologico independente (ate 10 versiculos, com contexto da passagem). O Tutor permanece na aba Palavra; o atalho nao depende do Modo Estudo.

Em 27/11/2026, por decisao do responsavel, o Modo Estudo foi retirado das duas telas, incluindo originais, Strong, concordancia, comentarios, referencias cruzadas, HelloAO, traducao e editor/geracao em lote. Nao reativar sem solicitacao explicita. Migrations historicas, dados e licencas no Supabase foram preservados; nao executar limpeza destrutiva nem importacoes do acervo. O relatorio e manifesto historicos documentam a procedencia. A leitura, traducoes biblicas e dados pessoais continuam ativos.

## Banco de inspirações (Púlpito v1.8)

Área privada dentro do Púlpito, com cadastro, edição, exclusão, favoritos, sete categorias, filtro no servidor e busca textual na página de até 24 registros. Tabela `sermon_inspirations` com RLS de autor, grants por coluna e revisão otimista; migration 20261130122028 aplicada no projeto ADPEL. Ações Criar esboço e Inserir no esboço copiam a inspiração para um bloco conforme categoria; não vinculam nem alteram a inspiração original. Respeitam 60 blocos e campos do formato PULPITO/1. Respostas assíncronas descartadas na troca de sessão e dialog fechado. Online apenas; o conteúdo copiado para o esboço pode ser salvo offline pelo fluxo existente. Sem IA. Testar CRUD, favoritos, filtros, inserção, criação e troca de conta em mobile.

## Púlpito (v1)

Módulo privado na aba Palavra (`#pulpito`), com `js/pulpito.js`, `pulpito.css` e `pulpito-schema.sql` (SQL manual isolado, a aplicar antes de publicar). Editor de blocos em texto simples, seis modelos, rascunho/pronto, busca por página, duplicação, exclusão, autosave em 900 ms e revisão otimista. A sessão limpa a UI e invalida respostas antigas; RLS restringe ao autor. Não usa localStorage nem IA; modo púlpito, exportação e offline ficam para etapas futuras. Não reativa Modo Estudo. Antes de publicar, testar duas contas, CRUD, erro de rede, conflito de revisão e mobile. Esboços ainda não salvos não sobrevivem a fechar a página; o navegador alerta quando possível.

### Importação e exportação (v1.1)

TXT estruturado PULPITO/1 e CSV UTF-8 com BOM, delimitador ponto e vírgula, uma linha por bloco. Ambos preservam tema, texto base, modelo, situação, ordem, títulos e conteúdo; não exportam IDs/conta. CSV é compatível com planilhas, não XLSX nativo. Células com fórmulas potenciais são prefixadas por apóstrofo reversível no importador. Até 4 MB, 60 blocos e limites do editor. Prévia local e confirmação antes de criar um novo esboço privado; não sobrescreve nenhum existente. Exporta também o rascunho atual não salvo. Sem nova migration. Testar download/importação em Android e desktop.

### Modo pregação (v1.2)

Visualização somente leitura em dialog nativo de tela inteira, aberta por Ministrar na lista ou editor. Agrupa blocos introdutórios e de apoio ao tópico anterior sem alterar conteúdo, ordem ou banco; conclusão inclui apelo subsequente. Letras ajustáveis, navegação anterior/próximo, índice de tópicos, leitura contínua opcional, cronômetro e Screen Wake Lock quando disponível. Estado da leitura em memória, encerrado na troca de sessão; não implementa armazenamento offline. Testar Android/PWA, iOS e desktop.

### Tela cheia imersiva (v1.3)

Botão Tela cheia no leitor ministerial: leitura contínua em largura integral, sem cabeçalho de tema, índice, rodapé ou botões; cronômetro discreto permanece e alterna os controles. Toque no texto ou Escape recupera controles. Preserva o parágrafo visível ao mudar layout, não modifica o esboço e usa Fullscreen API no contêiner interno quando suportada; fallback CSS ocupa todo o viewport do app. Validar gestos, rolagem, orientação e saída no Android/PWA e desktop.

### Níveis de leitura e Bíblia (v1.4/v1.5)

Completo (default), Esboço (primeira linha e listas/citações, com aplicações, apelo, conclusão e impacto integrais) e Palavras-chave (títulos, itens curtos e frases de impacto; não é resumo semântico). Não alteram PULPITO/1 nem dados. Referências explícitas do catálogo existente e v./vv. relativos ao texto base são botões; a Bíblia abre em painel no próprio leitor, consulta ACF ativa e versículos canônicos com avisos de direitos, sem mudar rota nem progresso bíblico. Falha de consulta não fecha o esboço. Sem nova migration, sem IA. Testar mobile, fullscreen e retorno da Bíblia; offline e demais recursos continuam pendentes.

### Púlpito offline (v1.6)

Cópia explícita somente leitura de esboços já salvos, em cofre local cifrado AES-GCM com PBKDF2 SHA-256 (600 mil iterações, salt/IV aleatórios, senha exclusiva de 12+ caracteres). Até 12 esboços e 1,5 MB de conteúdo. O identificador do autor está dentro do cofre; nova conta não pode acrescentar ao cofre de outra. O desbloqueio offline é independente da autenticação online e exige a senha; sair da conta não revoga uma cópia já autorizada, que pode ser excluída na página offline. Nunca salvar conteúdo privado em texto claro, tokens ou respostas Supabase no cache. SW precacheia somente os arquivos públicos necessários; a página independente reaproveita o leitor, sem CDN, Auth ou requests de Bíblia. Acesso pelo fallback offline ou link do Púlpito. Sem sincronização/edição offline, sem recuperação da senha e sem garantia contra limpeza do armazenamento pelo navegador. Testar modo avião após fechar e reabrir o app, bloqueio, senha errada, troca de conta e exclusão local.

### Marcações e controle da ministração (v1.7)

Seleção de um trecho de uma linha no editor: **negrito**, __sublinhado__ ou ==destaque==; repetir a mesma ação/remove marcação ao selecionar o trecho completo. Marcadores simples sem aninhamento, renderizados como nós textuais seguros, mantidos no conteúdo PULPITO/1 e nas cópias offline, sem alterar schema. Linhas marcadas são preservadas nos níveis simplificados; referências são reconhecidas sem delimitadores. Acompanhamento opcional por partes (introdução, tópicos, conclusão/apelo), marcação manual e reversível, contador e índice; somente em memória durante a ministração, não registra histórico nem sincroniza. Controles de acompanhamento ocultos em tela cheia; check discreto junto aos títulos ministrados se ativado. Testar seleção Android/iOS, exportação/importação, modo imersivo, troca de níveis e offline.

### Histórico ministerial e séries (v1.9)

Histórico privado com registro explícito (inclusive após Encerrar e registrar no leitor online), tema/referência como snapshot, data local, local, ocasião, duração opcional e observações; editar/excluir registros sem afetar esboços. Nenhuma gravação automática pelo cronômetro. Séries privadas com nome/descrição, vínculos a esboços existentes, posição 1–9999 (empates ordenados por ID), inclusão pelo editor, abertura/ordenação/remoção na série. Excluir série remove apenas vínculos; excluir esboço remove vínculos sem apagar histórico. Listas paginadas 24+1. Online apenas; sem alteração no formato PULPITO/1. Migration 20261130130513 aplicada, RLS e grants de coluna em três tabelas, vínculo exige propriedade de ambos os registros. Testes transacionais com rollback validaram duas contas e preservação do esboço. Testar fluxo completo e interface em dispositivo real.

### Ranking ADPEL por períodos (Jornada 2.0)

A seção pública `#ranking` usa `js/journey-ranking.js`, `journey-ranking.css` e a RPC `get_journey_ranking`. O servidor calcula semana e mês em America/Sao_Paulo e continua lendo o acumulado de `spiritual_progress.total_points` para Geral. XP e nível continuam na carreira. A posição pessoal considera todos os participantes públicos com pontos, inclusive fora das 50 linhas exibidas. O histórico por períodos usa os pontos registrados no próprio evento da jornada a partir da migration 20261209162000 e respeita a visibilidade atual do perfil. A identidade de visita, versículo, abertura da Bíblia, hino e oferta mantém a origem histórica por dia. O registro da atividade e o limite de XP da missão continuam independentes. Veja `docs/journey-ranking.md` para validação e implantação.

## Aniversários da ADPEL Santo André

O agendamento `adpel-birthday-greetings-v1` passa pelo mesmo controle de pausa em **Admin → Notificações → Central de Automações**. O painel usa `opted_in` para mostrar quantas contas podem receber os avisos de aniversário. A autorização para exibir o nome é independente. A primeira liberação fica registrada em uma migration da instalação. As pausas e reativações pelo painel mantêm a auditoria de master.

- Às 8h de Brasília, uma mensagem no sino por conta confirmada vinculada a membro ativo e por master. O push depende da inscrição do dispositivo. Nenhum aviso coletivo em dias vazios. A preferência pessoal de dia e mês continua privada. Se houver parabéns particulares e um aviso coletivo para a mesma conta, eles são reunidos em uma mensagem.
- Segunda às 9h, só os masters recebem o resumo de segunda a domingo quando há aniversários. O link abre o painel após verificação de acesso. O push contém apenas dias e quantidades. A lista protegida usa as fichas atuais da semana indicada no link.
- Somente fichas ativas de Santo André, exceto visitantes, alimentam o calendário. Fichas sem congregação entram enquanto Santo André for a única congregação ativa. Em anos comuns, 29/02 é celebrado em 28/02.
- Use **Gestão da igreja → Membros → Conta do app** após confirmar a identidade. O vínculo é manual. A autorização começa desativada em **Sino → Ajustes → Aniversário na igreja** e fica no vínculo. Desvincular apaga essa escolha. Somente a própria conta pode autorizar ou revogar o primeiro nome para avisos futuros. Nunca inferir autorização do cadastro, de uma importação ou da data de parabéns particulares.
- O agendador usa UTC e tenta novamente a cada dez minutos durante as janelas da manhã. O planejador valida as horas em `America/Sao_Paulo`. Índices únicos protegem por destinatário e período, inclusive após limpar o sino. O webhook de `app_notifications` reutiliza a entrega segmentada. Não usar o push global para aniversários.

Verifique a interface com `node --test tests/*.test.js tests/*.test.mjs`. Em Postgres, `tests/birthday-notifications.database.sql` compila as definições com tabelas temporárias e desfaz os dados de teste. Para conferir a previsão sem disparos, conte os resultados de `adpel_private.plan_birthday_notifications` com um instante explícito. O planejador e o envio são restritos ao servidor.


## Interface premium (v1)

A referência aprovada usa azul-marinho profundo, superfícies azul-petróleo, azul institucional nas ações e dourado discreto. A camada `app-premium.css` é carregada após os estilos existentes, incluindo `release-polish.css` no index. Compartilha a navegação inferior flutuante com Bíblia e Harpa e limita os novos componentes ao app público. Mantém os cinco destinos, os controles administrativos autorizados e os fluxos de autenticação.

Na Home, o versículo mantém a referência e o registro de leitura existentes. O fundo decorativo local `images/premium/daily-verse-sunrise.webp` e a imagem `bible-reading.webp` foram gerados para o projeto e otimizados em WebP. O cartão de retomada exibe a contagem de aulas já calculada no carregador e abre o mesmo modal de curso; continua omitindo cursos pagos sem acesso. Palavra abre a Bíblia ou retoma a última referência válida sem alterar as preferências. Agenda utiliza somente a imagem publicada no registro do evento, quando há URL válida, e mantém meses, avisos, paginação, detalhes e confirmação de presença existentes. Não usar fotos ilustrativas de templos como se fossem a congregação real. Ao ampliar o visual, preserve os dados reais, os estados vazios e os IDs usados pelos scripts.

Nenhuma migration ou mudança de permissões é necessária. Testes em `tests/premium-interface.test.js` cobrem a retomada, referências válidas/inválidas, escape de conteúdo, imagem segura e navegação existente. Verificar em mobile e desktop, inclusive 320px, navegação por teclado, ações de ofertas, curso e presença em ambiente de homologação.

## Interface premium (v2 — leitores)

`bible.html` e `harpa.html` usam `reader-premium.css` após `app-premium.css`, com componentes compartilhados para topo, busca, botões, área de leitura e navegação. A camada é restrita a `body.adpel-reader`; a Bíblia embutida antiga em `index.html` permanece compatível com o mesmo `js/bible.js`. A paleta escura e tipografia de leitura em uma coluna são padrão, com tema papel opcional somente no conteúdo. `js/reader-presentation.js` salva somente a preferência visual, separada por leitor, e o modo foco é temporário, com saída sempre acessível. Sem novas dependências, queries ou migrations.

Na Bíblia standalone, o seletor de capítulos abre por botão com estado acessível, preserva a indicação de capítulo lido e selecionado e devolve o foco ao fechar. Traduções, fonte, notas, favoritos e direitos ficam em opções expansíveis; os controles de seleção seguem no fluxo do texto. O progresso explícito e a retomada ficam após o texto. Os modais mantêm teclado, Escape e retorno de foco. Os links profundos, anotação privada, Tutor, registro de leitura, licenças e consultas existentes não mudam.

Na Harpa, a busca filtra o catálogo já carregado durante digitação; Enter ou Buscar mantém o atalho numérico e não realiza novas requisições. Favoritos, setas, histórico, cache e registro de abertura permanecem. A preferência local `adpelHarpaReader_v1` contém apenas escala da fonte (0,8–1,5) e ID do último hino público, exibido para retomada quando válido. Não sincroniza em conta. A imagem decorativa local `images/premium/harpa-louvor.webp` é uma fotografia ilustrativa gerada para o catálogo, não representa um local real. Coro e estrofes vêm exclusivamente do catálogo existente. Em caso de falha sem cache, mostrar possibilidade de recarregar.

Testar `tests/reader-premium.test.js` e a suíte JS completa, além de leitura/busca/seleção em 320px, 390px, tablet e desktop, modo foco, tema, favoritos, navegação e retorno. Não foi reativado o Modo Estudo nem alterados dados do Supabase.

## Interface premium (v3 — cursos e certificados)

A seção Aprender possui Cursos como foco (sem recriar Estudos), mantendo Biblioteca, Certificados e Progresso. A camada `course-premium.css` usa a paleta premium escura; catálogo e modal preservam IDs e acesso existentes. O catálogo agrupa andamento, disponíveis/exclusivos e concluídos, com busca local e capas dos registros (a fotografia ilustrativa local `images/premium/course-learning.webp` é somente o fundo padrão). Contagens de aulas válidas e distintas orientam o progresso; curso sem aula nunca é considerado concluído.

`js/course-learning.js` oferece validação das contagens e retomada. A preferência `adpel_course_resume_v1` contém até 32 registros de ID da conta, ID do curso e índice da última aula aberta voluntariamente, sem URLs, conteúdo protegido ou dados de reprodução; não sincroniza entre dispositivos e não registra conclusão. A vista geral recomenda a última aula pendente ou a primeira não concluída. O player só abre após uma ação explícita e mantém a API YouTube e a conclusão automática já existente. A área de aulas de curso pago só aparece após a consulta do acesso e a obtenção do conteúdo via `course_content`; o estado local não autoriza acesso ou emissão de certificados. Respostas tardias de outra aula, conta ou modal não devem repovoar a interface. A listagem de certificados mantém emissão e impressão existentes, sem alterações no banco, RLS ou RPCs.

Validar `tests/course-premium.test.js` e suíte JS completa; conferir busca/filtros, avanço, retomada, cursos sem aulas, acesso pago pendente/ativo, certificado e navegação por teclado em mobile e desktop. Testes simulados não substituem a homologação com os serviços reais.

Os diálogos de certificado, contribuição e login são independentes de `#oferta-modal`. A etapa de valor da oferta deve encerrar antes da área PIX e da confirmação, para que cada etapa possa ser exibida separadamente; há teste de regressão da estrutura HTML.

## Interface premium (v4 — Biblioteca)

Biblioteca permanece acessível em Aprender e Mais (a aba Aprender fica ativa durante a consulta). O catálogo, em `#library`, usa `library-premium.css` e preserva `library-search`, `library-category`, `library-count`, `books-grid` e funções globais. Busca e categorias são locais, destaques vêm exclusivamente de `is_featured`, capas usam a imagem cadastrada (fallback tipográfico não editorial). A fotografia decorativa `images/premium/library-reading.webp` foi gerada para o projeto (livros empilhados sob luz dourada, fundo azul-marinho com espaço escuro à esquerda, sem títulos/logos) e otimizada em WebP.

`js/library-reading.js` guarda em `adpel_library_reading_v1` até 200 registros locais (IDs da conta/livro, favorito, instante de abertura e marcador manual de página). Não armazena URL, texto, PDF, credenciais nem autorização. O catálogo publicado da sessão é a fonte dos itens; não sincroniza entre dispositivos. Na troca/saída de conta, limpar catálogo, URLs em memória, modal, filtros e invalidar respostas antigas; não exibir itens de outra conta. Não registrar conclusão de leitura nem XP.

O diálogo apresenta detalhes e acesso ao original em nova aba (`noopener noreferrer`), inclusive DOC/DOCX e URLs sem extensão PDF. Para URL .pdf, o leitor solicita explicitamente bytes sem credenciais e sem cache, com timeout de 18s e limite de 20 MiB, verifica assinatura %PDF- e cria um Blob tipado PDF (nunca carrega HTML arbitrário no iframe). Cancela consulta e revoga URL local ao sair/trocar sessão. Usa o leitor nativo quando reportado como disponível; CORS, tamanho, suporte e visualizador do navegador podem impedir a prévia. A opção Abrir original fica sempre disponível. O marcador é informado pelo usuário e reabre com fragmento #page quando aceito pelo leitor; não detecta automaticamente a página, nem afirma progresso ou número total de páginas. DOC/DOCX continuam no arquivo original. Sem alterações no Supabase, admin, RLS ou dependências externas.

Validar `tests/library-premium.test.js` e suíte JS completa (isolamento por conta, filtros, limites, URLs e PDF inválido, arquivos não-PDF e respostas atrasadas). Homologar navegador real Android/iOS e desktop, inclusive arquivos do Storage com/sem CORS, leitura original e marcador.

## Interface premium (v5 — Comunidade)

O hub Comunidade mantém a agenda e dá destaque ao mural, com fotografia ilustrativa original `images/premium/community-fellowship.webp` (grupo reunido em torno de Bíblias e café, sem rostos identificáveis; não é uma fotografia da ADPEL). `community-premium.css` aplica a identidade escura sem modificar as áreas administrativas.

O mural usa os cinco tipos já previstos no banco (comunhão, testemunho, oração, gratidão e reflexão). A seleção de categoria filtra a consulta de publicações publicadas (até 50, fixadas primeiro e depois as mais recentes). As contagens refletem os registros carregados, não a totalidade do banco. O formulário conserva o texto durante a troca de filtros e falhas de envio, sem armazenar rascunhos em disco; cancelar ou trocar de conta limpa o rascunho e a imagem local. Oração é uma publicação visível à comunidade, não um pedido privado. Limites de 800 caracteres por publicação, 300 por comentário, imagem de até 5 MiB e redimensionamento existentes permanecem. O único tipo de reação é Amém. Não simular publicações, comentários, reações ou contagens.

As mutações dependem da confirmação do Supabase, com proteção contra envio repetido e invalidação de respostas de outra sessão. Perfis dos demais membros usam somente `public_profiles`, sem e-mail ou fallback a perfil privado. Preservar regras de proprietário/master, RLS, IDs, notificações e imagens existentes. O visualizador aceita URLs de imagem validadas e fecha com Escape, retorno de foco e navegação. Sem mudança de schema, storage, RLS, dependências ou serviço de notificações. Validar testes JS e fluxos simulados em celular, tablet e desktop; homologar com usuários reais antes de qualquer ampliação do escopo.

## Interface premium (v6 — perfil, caminhada e ranking)

A jornada pessoal é acessada por **Minha caminhada** em Mais e **Progresso** em Aprender, ambos abrindo a aba Caminhada do Perfil; o Ranking continua como seção independente (`#ranking`) e destino alternativo. `journey-premium.css` aplica superfícies azul-marinho, botões arredondados de pelo menos 44px, abas e filtros visíveis, além da fotografia ilustrativa `images/premium/journey-path.webp` (trilha de pedra em montanhas ao amanhecer, paleta azul e dourada, sem pessoas, texto ou logos), gerada para o projeto. A foto não representa um local da igreja.

A aba Caminhada usa o mesmo snapshot confirmado de `get_daily_missions` / `record_journey_action` da sessão em `spiritual-progress.js` (sem RPC adicional por mera renderização, sem alterações ao motor de XP, idempotência, regras de missões, níveis, medalhas, RLS e períodos). Não mostrar progresso zero fictício quando a consulta falha. Mostra missões pendentes antes das concluídas, sequência, XP, pontos, capítulos registrados, progresso e medalhas reais. A contagem da medalha de sequência considera o maior valor entre sequência atual e recorde, conforme a condição de conquista existente. Se o perfil estiver privado, mostrar ranking e telefone como efetivamente ocultos (conforme as projeções públicas existentes), mantendo as preferências individuais editáveis.

O ranking apresenta a posição pessoal primeiro, pódio e detalhes comparativos expansíveis, períodos e empates determinados pelo servidor. Pontos medem participação no app, não espiritualidade ou função eclesiástica; não alterar pontuação, histórico ou títulos nesta etapa. A edição de perfil, contribuições (histórico existente limitado a 100 registros, não apresentar soma como total vitalício), impressão de relatório, certificados e perfil público continuam acessíveis. Mudança de sessão invalida consultas e edições antigas, fecha diálogos, libera o Blob de avatar e limpa dados pessoais/relatório em memória; nenhuma atualização de outro usuário deve repovoar a UI. Validar `tests/journey-premium.test.js`, `tests/journey-ranking.test.js` e suíte JS, e homologar com o Supabase real antes de expandir funcionalidades.

## Interface premium (v7 — ofertas e cofres)

`offerings-premium.css` estiliza Cofres e o diálogo de oferta voluntária, com controles grandes, etapas claras e identidade azul-marinho/dourada. A fotografia decorativa `images/premium/offering-church.webp` é uma imagem ilustrativa original de um interior de igreja com bancos de madeira e luz dourada, não uma fotografia da ADPEL. Os objetivos exibem dados efetivamente consultados (somente ativos); ausência de estatísticas não significa zero, e o percentual não pode indicar meta atingida antes do valor registrado alcançar a meta. Histórico pessoal por objetivo abrange até 200 registros disponíveis e não é o total vitalício; o Perfil continua limitado a 100 registros.

A oferta livre mantém acesso a visitantes, sem registro no histórico; oferta destinada e registro exigem conta autenticada. Escolha de destino e valor explícitos, valores positivos com até duas casas decimais, limite do numeric(12,2) existente, sem valor pré-selecionado. Preservar chave/destinatário/cidade PIX, algoritmo EMV/CRC, provedor de QR e comportamento atual de associação ao objetivo no aplicativo. Não há novas contas bancárias, conciliação ou validação do pagamento pelo banco. O registro e a movimentação de caixa existentes continuam baseados na declaração do usuário, não são comprovante bancário; o status legado do banco permanece sem alterações.

`js/offerings.js` exige declaração explícita após o PIX e resposta compatível do Supabase com ID, conta, valor e objetivo, impede envios simultâneos na interface e separa rejeição conhecida de resposta incerta. Se a resposta for incerta, não repetir pagamento ou registro; consultar histórico/administração. Essa proteção do diálogo não é garantia de idempotência durável entre sessões/dispositivos nem substitui a conciliação financeira. Mudança de sessão invalida consultas e fecha o modal, limpando dados em memória. Não alterar migrações, RLS ou regras de XP. O formulário legado delega ao fluxo unificado. Validar `tests/offerings-premium.test.js`, suíte JS completa e fluxos em 320px, 390px, tablet e desktop com dados simulados; homologar os serviços reais separadamente sem enviar transferências de teste.

## Interface premium (v8 — autenticação e acolhimento)

`auth-premium.css` e `js/auth-presentation.js` refinam os modais existentes de login e cadastro. As fotografias ilustrativas WebP locais `daily-verse-sunrise.webp` e `journey-path.webp` são reaproveitadas, sem nova dependência de imagens. Login preserva a senha literal, a função única bloqueada contra chamadas simultâneas e o reload somente após sessão retornada pelo SDK. Continuar como visitante fecha o modal sem conceder acesso às áreas restritas.

O cadastro mantém os mesmos campos, metadados, validações, congregação, confirmação de e-mail, RPCs e gatilhos. A UI apresenta três etapas (conta, congregação, privacidade), permite voltar sem perder valores enquanto o diálogo está aberto, valida cada etapa e todas as etapas antes de chamar o signUp no último passo. A autorização opcional de WhatsApp reflete a regra de nascimento informado e maioridade já exigida pelo servidor; não substitui validação SQL nem concede vínculo de membro. Dados ficam nos campos do formulário somente enquanto aberto, sem armazenamento adicional. Fechamento ou troca de conta fora de uma solicitação em andamento limpa os campos; envio em andamento bloqueia fechar/alternar diálogos e cliques simultâneos. Formulários possuem estados inline, foco, teclado e recuperação de foco.

Cadastro com sessão retornada/verificada mostra as opções Palavra, Aprender, Comunidade e início. Cadastro sem sessão mostra a necessidade de confirmação por e-mail. Se a criação retornar sucesso mas a sessão não puder ser verificada, orientar a entrar e não repetir o cadastro. Não simular conta conectada, não habilitar recursos privados nem alterar permissões. Recuperação tem formulário independente para **solicitar** link via endpoint existente do Supabase, com mensagens genéricas e proteção contra envios simultâneos; não altera configuração do serviço, nem implementa uma nova etapa de definição de senha após receber o link. A entrega e conclusão de recuperação precisam de homologação própria com o ambiente real. Nenhuma migration, alteração Supabase ou envio real em testes.

Validar `tests/auth-premium.test.js`, `tests/final-interface.test.js`, `tests/registration-details.test.js` e suíte completa, mais testes de navegador com serviços simulados em 320px, 390px, tablet e desktop. Homologar login, cadastro e ciclo completo de recuperação com contas de teste antes de expandir o escopo.

## Interface premium (v9 — classificação, níveis e foto)

`ranking-polish.css` diferencia o pódio, cartões e lista, com pódio aberto por padrão, posição pessoal, busca por nome na lista já retornada pelo RPC (até 50, sem consulta adicional), e posições e empates exatamente conforme o servidor. Há indicação de empates que excedam os três primeiros cartões. Pontuação reflete participação no app, não fé ou valor pessoal.

Os dez níveis mantêm os limites históricos de XP: Discípulo (0), Aprendiz da Palavra (100), Semeador (250), Caminhante (500), Perseverante (850), Edificador (1.300), Guardião da Palavra (1.850), Inspirador (2.500), Farol da Jornada (3.300), Embaixador da Jornada (4.300). São títulos próprios da jornada, distintos de cargos eclesiásticos e permissões. `ADPELJourney.levelBadge` compartilha a identidade visual entre caminhada, perfil e ranking. A lista expansível de níveis distingue atual, conquistado e a alcançar. Nenhuma alteração ao histórico, XP, cargos oficiais, medalhas, RLS, RPC ou banco.

A edição de foto permite prévia circular com ajuste de zoom (1–3) e posição horizontal/vertical; recorte quadrado compartilhado entre prévia e arquivo salvo de 512×512 WebP. Valida formatos JPG/PNG/WebP, até 2 MB e até 40 megapixels decodificados. O arquivo fica local até o usuário salvar; respostas de outra seleção ou sessão são descartadas. Fotos antigas não são modificadas automaticamente: para reenquadrar, selecionar novamente o arquivo original. Mantém o bucket, caminho e permissões existentes. Validar `tests/profile-avatar-crop.test.js`, `tests/journey-ranking.test.js`, suíte JS e navegação em 320px, 390px, tablet e desktop com dados e armazenamento simulados; homologar o envio de fotos com conta de teste no serviço real.


## Fundação multi-igrejas (fase 1, em homologação)

O candidato SQL original da fase 1 (promovido à migration versionada na fase 2) e a matriz em `docs/multi-church.md` definem a hierarquia `churches` → `congregations`, vínculos de contas por igreja e congregação, RLS de leitura própria e FKs compostas. Na fase 1 ainda não era migration de produção nem autorização para os módulos legados. A ADPEL Santo André fica como única congregação ativa; novas igrejas em rascunho não aparecem no cadastro. Não ativar segunda igreja antes de isolar todos os módulos e integrações, nem inferir vínculo ou cargo a partir de `profiles`, cadastro ou fichas antigas. Nenhuma alteração do ambiente remoto nesta fase. Teste isolado: `bash scripts/test-multi-church-db.sh`; conferir o schema real e executar advisors antes de promover o SQL a migration versionada.


## Autorização multi-igrejas (fase 2, em homologação)

A migration `supabase/migrations/20261221153032_multi_church_foundation_and_scope.sql` combina a fundação original e autorização por escopo. Não executada no Supabase de produção. `platform_admins` é independente do master legado e inicialmente vazia; não conceder papéis a partir de metadados, perfis ou fichas. RPCs autenticados `is_platform_admin()`, `get_my_church_scopes()` e `resolve_my_church_scope(church_id, congregation_id)` leem o vínculo confirmado e ativo de uma conta elegível no Auth. Escopo matriz é congregation_id NULL, não curinga. Igreja draft e congregação inativa não entram. Admin da igreja administra matriz e todas as unidades ativas da sua organização; admin local somente sua unidade; cargos pastor/líder não significam administração. Predicados SECURITY INVOKER `adpel_private.has_church_scope` e `adpel_private.can_manage_church_scope` são destinados a políticas de domínio, não às tabelas de identidade que os RPCs consultam. Só a verificação privada da própria conta usa SECURITY DEFINER. Não existe bootstrap automático; não habilitar nova igreja nem trocar o gate legado até completar isolamento, conciliação e provisionamento auditado. Teste `bash scripts/test-multi-church-db.sh` executa a migration real em banco isolado com dados sintéticos, testes da fase 1 e novos testes de autorização/RLS. A UI e os módulos atuais não chamam os novos RPCs nesta fase. Ver `docs/multi-church.md`.


## Piloto agenda multi-igrejas (fase 3, em homologação)

A migration `supabase/migrations/20261221153850_multi_church_agenda_pilot.sql` cria `church_agenda_events`, `church_agenda_announcements` e `church_agenda_attendances`, isoladas das tabelas legadas e sem copiar dados. FKs compostas e RLS por igreja/unidade; o cliente não move escopo e as permissões de matriz e unidade são distintas. Conteúdo começa como rascunho e restrito a membros; somente público + publicado + ativo pode ser listado pelos RPCs de visitante, por slug explícito da igreja/unidade (null = matriz, nunca curinga). Avisos respeitam a validade em America/Sao_Paulo. O membro confirma/cancela sua própria presença e admins do evento podem ler a lista apenas do escopo autorizado; não expor publicamente IDs de usuários, nomes ou autoria. Não mexer no Google Calendar, notificações, XP/ranking, agenda ou presenças legados até planejar e homologar a migração dos eventos, IDs e integrações. `js/church-agenda-api.js` é cliente scoped ainda não carregado pelo legado. A migração mantém todos os guardas de ativação anteriores; somente `tests/multi-church/agenda.sql`, em transação revertida do banco descartável, simula a futura ativação de duas igrejas sintéticas. Testes: `bash scripts/test-multi-church-db.sh` e `node --test tests/church-agenda-api.test.js`; falta homologação REST, schema completo e integração/corte da UI. Não executar a migration na produção sem backup e aprovação. Ver `docs/multi-church.md`.


## Interface agenda multi-igrejas (fase 4, homologação local)

`homologacao/agenda.html`, `homologacao/agenda.js`, `homologacao/agenda.css` e `js/church-agenda-pilot.js` integram o piloto com seleção explícita de matriz/unidade, leitura visitante, membro, admin, criação/edição de eventos e avisos e presença pessoal. Nenhuma alteração na agenda, admin, sessão ou banco legados. Apenas localhost HTTP com config.local.js ignorado no Git, projeto de teste não produtivo e chave pública; sessão em memória. RPCs retornam os vínculos e revalidam o exato escopo antes de consultas/escritas; RLS continua a autoridade. Limpar dados ao trocar conta/escopo, descartar respostas de geração anterior, não fazer fallback. Renderizar texto com textContent. Erros de carga não são listas vazias, resultado de gravação incerto requer consulta antes de nova tentativa. Sem corte, exclusão, notificações, Google Calendar, XP, contagem/lista administrativa ou paginação nesta etapa. Testes Node em `tests/church-agenda-pilot.test.js` e navegador simulado opcional `tests/church-agenda-browser-smoke.cjs`. Ver `docs/multi-church.md` para configuração e homologação real. Não publicar config nem conectar à produção, não ativar nova igreja.


## Homologação HTTP agenda multi-igrejas (fase 5)

`bash scripts/test-multi-church-http.sh` executa `tests/multi-church/http.mjs` em contêineres oficiais descartáveis, Docker socket local, Postgres 17.6, GoTrue v2.199.0, PostgREST v14.18. Rede própria, banco sem porta publicada, HTTP em loopback, segredos aleatórios e contas sintéticas. O bootstrap usa Auth real nesta variante e mantém o fixture SQL original. Aplica as migrations reais das fases 2/3; o teste prova o bloqueio de igrejas rascunho antes de simular duas igrejas em operação somente no banco dos contêineres removidos ao final. Testa JWT/Auth, filtros REST, leituras públicas, CRUD/colunas/escopo, presença, concorrência e revogação. Job `agenda-http` da CI. Não é homologação de schema completo, gateway, integrações nem navegador com serviço; não alterar produção, não remover guardas reais ou executar db push. Ver `docs/multi-church.md`.


## Gestão de membros multi-igrejas (fase 6, piloto)

A migration `supabase/migrations/20261221160820_multi_church_members_pilot.sql` cria `church_member_roles`, `church_member_records`, `church_member_transfers` paralelas ao legado, sem dados copiados. Cargos eclesiásticos configuráveis por igreja não autorizam Auth ou administração. Ficha de unidade não nula, FK composta de unidade/cargo, matrícula opcional única por igreja atribuída/alterada somente pelo admin da igreja (evita sondagem de unicidade por admin local). Dados privados e acesso exclusivo a admin de igreja/unidade autorizada; sem vínculo de conta, acesso público/próprio, exclusão, autoria exposta ou alteração direta de escopo. Admin da igreja gerencia cargos; admin local somente lê catálogo e gerencia fichas locais. Transferência interna exclusivamente por admin da igreja via RPC privado definer com escopo verificado, trava de linha, origem esperada, destino ativo, situação ativa/afastada e request UUID idempotente; histórico append-only, sem PII textual, visível apenas ao admin da igreja. Não move nenhum vínculo Auth, permissão ou histórico de outros módulos. `js/church-members-api.js` é cliente scoped não carregado pelo legado. Testes SQL/HTTP/Node incluem duas igrejas sintéticas e concorrência de transferências. Pendentes UI, conciliação de dados reais e vínculos, histórico de alterações além de transferência, privacidade/retenção, importação e integrações; nenhuma ação em produção. Ver `docs/multi-church.md`.


## Interface administrativa de membros multi-igrejas (fase 7, piloto)

`homologacao/members.html`, `homologacao/members.js`, `homologacao/members.css` e `js/church-members-pilot.js` expõem somente o piloto local, com a configuração pública de homologação da agenda e sessão em memória. Unidade explícita, filtros REST e paginação, fichas locais, catálogo e histórico. Apenas admin da igreja gerencia catálogo, matrícula e transferência. Revalidar RPC de unidade, matriz e destino, manter RLS como autoridade, descartar resposta antiga, renderizar texto seguro. Transferência com resposta incerta bloqueia nova operação; consultar histórico exato e só repetir explicitamente com o mesmo UUID após confirmação de ausência; UUID em memória, perda da sessão requer conferência manual. Nenhuma migration nova, integração legada ou produção. Node API/controlador, smoke de navegador simulado opcional e regressão HTTP real. Ver `docs/multi-church.md`.


## Administração central multi-igrejas (fase 8A, candidato de onboarding)

`supabase/drafts/platform_admin_pilot.sql` **não é migration** e roda só nas suítes SQL/HTTP descartáveis. Admin plataforma elegível e ativo (não master legado) pode listar organizações/unidades e preparar novas igrejas em draft, unidades inativas, nome/cores/módulos pretendidos, indicações de administradores por UUID Auth conhecido e auditoria. Não conceder qualquer vínculo/permissão a uma indicação, não enviar e-mail, não modificar igreja legada, não ativar módulos ou igrejas, manter guardas. RPCs wrappers invoker + definer privado checam ator; tabelas privadas RLS sem grants. Comando em allowlist, request UUID idempotente e auditoria atômica, replay só mesmo ator/payload; revisão otimista de configuração. Listagens paginadas, sem acesso a domínios ou dados de membros. Testes em `tests/multi-church/platform-admin.sql` e `tests/multi-church/http.mjs`. Antes de promover à migration verificar schema íntegro, CLI/advisors, revisão e homologação; não aplicar remotamente nesta fase. Próxima etapa: UI local e provisionamento separado.

Cliente independente `js/platform-onboarding-api.js` (sem integração legada), testes `tests/platform-onboarding-api.test.js`; preservar o request UUID ao recuperar gravação incerta.


## Central da plataforma (fase 8B, interface local)

`homologacao/platform.html`, `homologacao/platform.js`, `homologacao/platform.css` e `js/platform-onboarding-pilot.js` integram somente o piloto 8A, com gate de configuração localhost da agenda, chave pública não produtiva e sessão em memória. Autorizar estritamente via `is_platform_admin`, revalidar antes de operações e após leituras, limpar dados e invalidar respostas antigas; servidor é autoridade. Catálogo e detalhes paginados: legado somente consulta, somente rascunhos recebem configuração de nome/cores/módulos planejados, congregações inativas e indicação/cancelamento de contas sem vínculos ou convites; auditoria privada. Escrever com request UUID e mesmos argumentos na recuperação explícita; bloquear novas escritas enquanto pendente, permitir conferência de auditoria, alertar perda de UUID ao sair/recarregar. Descartar requer confirmação e não desfaz operação. Não ativar igreja, módulo ou papel, não publicar config, não conectar à produção, não integrar ao app atual. Node/controller e navegador simulado opcional; CI SQL/HTTP mantém candidato da fase 8A. Ver `docs/multi-church.md`.


## Central Multi-Igrejas — visão geral de preparação

A aba Visão geral usa somente os dados validados retornados pelos RPCs existentes; não solicita dados adicionais, não persiste status nem libera acesso. Em rascunhos, mostra quatro itens consultivos: identidade (revisão salva), módulos pretendidos, congregação inativa e indicação pendente. A presença é evidência da página consultada; ausência só é confirmada quando a primeira página tem menos de 100 linhas. Páginas parciais são marcadas A conferir, e nenhuma contagem é total global. Operação incerta, consulta em curso, erro, troca de conta ou revogação não produzem avanço fictício. Organização legada permanece somente leitura e sem checklist. Mesmo quatro itens registrados não significam autorização de ativação; nenhuma mudança de banco, papel, módulo, domínio ou rollout. Testes Node e navegador local/HTTP descartável cobrem alterações, indicação cancelada, paginação e revogação. A identidade exibida deriva exclusivamente de nome/cores salvos.


## Central Multi-Igrejas — integração de acesso (fase 9)

O novo item `Central Multi-Igrejas` em Administração de `admin.html` fica oculto e desabilitado até `admin/platform-access.js` confirmar via Auth getUser, RPC `is_platform_admin()` estritamente true e nova confirmação da mesma conta. Não usa perfil master como permissão de plataforma; falhas de rede/RPC ausente, troca de conta e revogação fecham o acesso. Revalidar ao clicar, retornar à página e mudar sessão. `platform-admin.html` reutiliza o cliente/sessão de `supabase.js` e a interface da fase 8B, sem credenciais ou cadastro alternativos, sem dados demonstrativos. A rota direta também exige autorização real e o controlador invalida catálogos e operações na troca de sessão. A homologação localhost antiga mantém configuração separada. O app legado continua inalterado nos domínios e no gate de master. A Central só prepara rascunhos, unidades inativas, configuração planejada e indicações sem privilégios. Não promove o SQL candidato nem concede papéis; no ambiente produtivo anterior à migração o item permanece oculto. Antes da liberação: revisar schema integral, homologar migrations, verificar backup/restauração e obter aprovação e identidade do primeiro admin. Testes Node, navegador simulado e teste de navegador com SDK fixado em CI e Auth/PostgREST descartáveis; não conectar testes à produção, não ativar segunda igreja.


## Central Multi-Igrejas — preparação de release (fase 10)

O SQL candidato foi promovido para `supabase/migrations/20261222111728_platform_admin_onboarding.sql` (arquivo gerado com Supabase CLI). CI SQL/HTTP aplica a migration, não o antigo draft. Inclui `adpel_private.bootstrap_first_platform_admin(uuid)` SECURITY INVOKER, sem EXECUTE para PUBLIC/anon/authenticated/service_role, e tabela de auditoria privada RLS sem grants. Somente operador proprietário do banco, após aprovação e verificação de identidade, concede primeira autorização; checa conta elegível, trava platform_admins e recusa qualquer novo bootstrap após a primeira concessão, inclusive revogada. Migration não cria nenhum admin/membership, não ativa igreja ou unidade e não mexe nos domínios existentes. `docs/multi-church-release.md` é o checklist obrigatório de backup restaurável, homologação do schema completo, aplicação ordenada, pós-verificação e provisionamento separado. Nunca armazenar backups/PII/segredos no repo público ou na pasta hospedada. Não executar db push genérico nem migrations na produção sem cumprir gates. O préflight remoto somente leitura não substitui backup/restore nem homologação.


## Multi-Igrejas — visão institucional somente leitura (fase 12)

A entrada **Administração → Multi-Igrejas / Visão institucional** abre `institutional-admin.html`, página distinta da Central Multi-Igrejas completa. Reutiliza a sessão de `supabase.js` e verifica a identidade via Auth getUser mais o perfil próprio com role estritamente master antes e depois da consulta. Não aceita fallback por e-mail/metadados, não concede papel de plataforma e não altera o gate existente da Central. A consulta usa somente a congregação ativa do cadastro legado com slug exato `adpel-santo-andre`; não lista a tabela global (que, futuramente, poderá conter outras igrejas). O nome apresentado vem do registro retornado; ADPEL identifica o aplicativo e o vínculo matricial é explicitamente ainda a validar, não um relacionamento persistido. Ausência, erro e revogação têm estados distintos; resultados tardios de outras sessões não repovoam a tela. Não consulta fichas, ofertas, indicadores agregados ou dados pessoais. A seção de recursos distingue homologação/piloto de planejamento, sem controles de escrita, métricas fictícias, permissões ou ativação. A mensagem de liberação pendente é uma condição do plano de implantação, não detecção automática do schema remoto. Remover/revisar esta visão quando a Central real for liberada. Nenhuma migration, alteração do Supabase remoto ou compartilhamento de dados. Testes Node `tests/institutional-view.test.js` e navegador simulado `tests/institutional-view-browser-smoke.cjs`; gates de release continuam em `docs/multi-church-release.md`.


## Púlpito 2.0 — caderno ministerial

A UI de `js/pulpito.js` e `pulpito.css` apresenta retomada do rascunho mais recente da primeira página, ações Novo esboço, Colar mensagem e Anotar ideia (formulário de inspiração direto). Modelos, importação estruturada, histórico, séries, exportação, duplicação, exclusão e cofre offline permanecem em opções secundárias. A lista continua paginada, com busca local à página. O editor mantém blocos no schema original e autosave/revisão já existentes; apresenta um caderno com áreas de escrita expansíveis, títulos opcionais, formato seguro sob demanda e reordenação desktop por arrastar ou por botões Subir/Descer (inclusive mobile). Não usa HTML editável nem grava rascunhos em texto claro no dispositivo.

O importador separado de texto comum reconhece apenas metadados explícitos, cabeçalhos conhecidos, títulos Markdown e numeração em começo de seção por heurística; pode interpretar títulos de maneira imperfeita. Exige prévia e confirmação, sem sobrescrever esboços, e rejeita conteúdo além dos limites em vez de truncar. O TXT PULPITO/1 e CSV continuam estritos e portáveis. A inserção bíblica usa a mesma ACF ativa do leitor, valida o intervalo (até 50 versículos por inserção) e permite guardar somente a referência ou confirmar inclusão do texto e atribuição no final da mensagem. Respostas antigas são invalidadas por conta, esboço, painel e consulta; falhas não alteram o conteúdo. Nenhuma nova migration, dependência, permissão ou integração de IA.

O leitor inicia por tópico com relógio, progresso por parte selecionada, próximo título e botões de navegação. Fonte, índice, níveis, acompanhamento, leitura contínua, tela cheia e registro de ministração ficam em Ajustes; Sair permanece visível fora da tela cheia. O modo imersivo mantém o comportamento e a âncora anteriores, assim como o cofre cifrado, Screen Wake Lock e consulta bíblica online. O SW é atualizado para renovar os recursos públicos de leitura offline.

Validar `node --test tests/pulpito*.test.js` e `node tests/pulpito-browser-smoke.cjs` (Playwright, dados simulados e rede bloqueada, 320/390/1024px) além da suíte completa. Homologar com conta de teste real, Android/iOS, falhas de rede/revisão, download e modo avião antes de liberar produção.


## Púlpito 2.1 — foco na escrita e ajustes isolados

A página inicial mantém apenas criação livre, colagem de mensagem e um menu de ferramentas; a retomada não repete o mesmo esboço na lista quando não há busca. Paginação continua disponível quando necessária. Abrir e sair de um esboço novo sem escrever não cria um registro vazio. A ação Ministrar da lista abre somente a leitura e volta à lista, sem instanciar um rascunho de edição.

O editor oferece dois modos locais em memória: Escrever (tema, texto base, partes, formatação contextual mediante foco na parte) e Organizar (lista compacta de partes, tipo, reordenação por arrastar e botões, duplicação e remoção confirmada). Alternar modos não modifica dados; tocar no título em Organizar retorna à escrita daquela parte. Inserções bíblicas, inspirações e outros tipos de parte ficam em Inserir, e ações ministeriais, exportação e situação no menu de opções. Nenhuma mudança ao schema, permissões, formato de esboços ou cofre.

Ajustes de pregação usa tela opaca independente dentro do frame do leitor, com papel dialog e aria-modal, conteúdo de leitura oculto por visibility e inert (mantém geometria para preservar posição), retorno explícito e Escape, sem sobrepor texto ao painel. Ao retornar a pregação os controles e o foco são restaurados; escolher tópico ou entrar em tela cheia fecha primeiro o painel. O tamanho da fonte preserva a âncora quando possível. O teclado de navegação é bloqueado enquanto Ajustes ou Bíblia estão abertos. O texto base aparece uma vez no modo comum, e permanece acessível quando imersivo. Atualizar o SW para renovar o offline.

Regressões no smoke Playwright para 320/390/1024px: verificar ausência de controles de gestão na escrita, organização sem textareas, isolamento visual/inert/foco dos Ajustes, navegação após retorno, saída de pregação direta e novo rascunho não salvo. Validar navegação, seleção, salvamento, conta real e modo avião antes da liberação.


## Identidade Amenfy

Marca pública Amenfy (amenfy.com.br) com símbolo A integrado à Bíblia aberta, sem cruz, extraído da identidade azul aprovada. Paleta, CSS, layout e recursos existentes preservados. `images/amenfy-mark.png` é o logotipo compacto; favicon, Apple Touch e ícones PWA 192/512 e maskable foram atualizados; `images/amenfy-social.jpg` é a imagem de compartilhamento. Manifest mantém id, scope e start_url relativos. SW mantém o prefixo legado e usa caches amenfy-1 para substituir recursos visuais anteriores sem apagar LocalStorage, IndexedDB ou credenciais.

Preservar `window.ADPEL`, nomes de módulos, classes CSS, chaves de armazenamento e configurações do Supabase. ADPEL é a instituição real vinculada ao ambiente legado: manter nome/brasão nos certificados existentes, destinatário PIX, congregação e fontes doutrinárias oficiais. Não alterar RLS, dados, gate administrativo, cadastro, integrações ou liberar multi-igrejas nesta etapa. O novo domínio tem armazenamento e sessão separados pelo navegador: antes do corte, homologar redirecionamentos Auth, confirmação, recuperação, OAuth e push, orientar login e exportação/reinstalação de dados locais quando necessário. Não copiar dados pessoais entre origens sem ação e autorização adequadas.


### Transição ADPEL → Amenfy

O splash web inicial usa o símbolo local e desaparece em DOMContentLoaded ou em no máximo 2,4 segundos (sem promessa de substituir o splash nativo do SO). O diálogo de transição é consultivo e aparece automaticamente na Home para indícios de cache pré-rebranding ou instalação standalone da versão anterior; não sobrepõe interações já iniciadas nem callbacks/deep links. No menu Mais, Atualização do aplicativo abre o mesmo aviso sob demanda. A ciência usa somente a chave `amenfy-transition-v1-seen` no armazenamento local/sessão. O novo módulo `js/pwa-transition.js` registra/consulta o SW passivamente; somente a ação explícita de atualizar solicita SKIP_WAITING, aguarda controllerchange e recarrega. Falhas/timeout não confirmam atualização; outros clientes não são forçados a recarregar. Ícones com caminhos próprios Amenfy, cache público amenfy-2, precache via reload, refresh prioritário de marca, manifesto com ID/escopo/start_url antigos e cabeçalhos Netlify de revalidação. Não remover arquivos de compatibilidade, não limpar credenciais, dados, IndexedDB, cofre ou caches de diagnóstico. Instalações e dados locais são por origem; não redirecionar automaticamente, e orientar salvar/exportar antes de remover a instalação anterior. Android/iOS podem exigir reinstalação para atualizar nome/ícone/splash do sistema. Validar `tests/pwa-transition.test.js`, `tests/pwa.test.js`, suíte Node e smoke de browser 320/390/1024px com serviços simulados, além de instalação em dispositivos reais. Nenhuma mudança Supabase.

### Domínio canônico Amenfy — Netlify

A primeira regra de `_redirects` força HTTP 301 apenas de `https://adpelsantoandre.netlify.app/*` para `https://amenfy.com.br/:splat`, inclusive para arquivos existentes. O Netlify preserva os parâmetros de consulta quando a regra não tem parâmetros explícitos; não adicionar uma regra genérica antes dela nem redirecionar o próprio domínio canônico. Manter o nome do projeto Netlify, o ID/escopo/start_url relativos do manifesto e os links públicos canônicos. A regra não altera Supabase, contas ou dados. Não remover a detecção do hostname legado em `js/pwa-transition.js`: serve para clientes antigos, não como destino de navegação.

Antes da publicação: conferir Auth > URL Configuration (Site URL e Redirect URLs), confirmação/cadastro, recuperação de senha, integração Google Calendar (retorno administrativo) e push. O cadastro depende da Site URL do Supabase; a recuperação usa a URL da página atual. Não mudar configuração de autenticação ou segredos sem autorização. Orientar usuários do PWA antigo a exportar/sincronizar esboços exclusivamente locais antes do corte, reinstalar pelo domínio novo e autenticar-se novamente; um 301 não migra armazenamento ou inscrições push e o cache antigo pode impedir que a navegação chegue ao servidor. Depois do deploy, validar HTTP 301 e Location para raiz, páginas, arquivos e parâmetros artificiais por GET e HEAD; validar HTTP 200 sem loop no domínio novo (home, leitores, manifest, SW e ícones). O 301 é cacheável pelos clientes; reverter a regra não desfaz imediatamente redirecionamentos já armazenados.

## Portal de Conteúdo e SEO 1.0

O portal público usa HTML renderizado por função Netlify, artigos originais, sitemap dinâmico, e CMS global restrito a `profiles.role = 'master'` com RLS. Não misturar publicação pública com notícias privadas da igreja, usuários ou congregações. Não usar service role no portal, não armazenar rascunhos no cache do PWA e não aplicar a migration editorial sem aprovação. Preservar a primeira regra 301 e a autenticação existente. Ver `docs/portal-seo.md` para homologação, limites e rollback.

## Portal Editorial e Automação SEO 1.1 (candidato)
O candidato em `supabase/drafts/portal_editorial_v11.sql` depende da 1.0, não é migration aplicada. Integração de propostas do Dot com token específico, RLS e aprovação humana; proteção de revisão e separação da fila IndexNow. As funções ficam desativadas até provisionamento exclusivo de produção; nunca colocar segredos no Git ou conceder master/service-role ao Dot. HTML público suporta títulos, listas e links HTTPS restritos, com escape; manter noindex e 301. Consulte `docs/portal-seo-v11.md` para testes, revisão de artigos, backup, ativação e rollback.

## Central de Infraestrutura Amenfy 1.0 (candidato)
`infrastructure-admin.html` e `js/infrastructure-admin.js`: gate de Auth e perfil master estrito, RPC servidor, nenhum dado em preview, noindex/no-store. Candidato `supabase/drafts/infrastructure_center.sql`: fila privada RLS, token específico do agente, lease, deduplicação, sem comandos arbitrários/restauração ou acesso do Dot. Agent Python e launcher Windows em `scripts/backup/`: exportação local independente da fila, staging cifrado, restic/rclone privado, verificação e relatório agregado. Nunca ativar backup/agenda ou migration sem autorização; primeira cópia e restauração isolada são pré-requisitos da fila e do portal. Ver `docs/disaster-recovery.md`. Não versionar dados reais, arquivos de configuração/segredos ou dumps. Testes com fixtures exclusivamente.

## Blog no PWA — navegação dedicada
O feed editorial não é carregado na Home. A entrada Blog em Mais e na sidebar leva a `#blog` (contexto Mais na navegação inferior, sem criar sexta aba); o href original `/blog/` é preservado como link público e fallback. `js/portal-feed.js` só consulta feed público no momento da ativação, usa cartões com imagens locais permitidas, filtros Todos/Artigos/Notícias e estado de falha/retentativa; cancela pedidos ao sair, ignora respostas antigas, não injeta HTML e não usa sessão. O feed mostra até 12 itens recentes e mantém links de arquivo completo. A página pública, slugs, canonical, sitemap, robots, CMS e IndexNow permanecem separados e inalterados. Nenhuma migration.

## Portal público Amenfy — identidade editorial
`netlify/functions/portal.js` renderiza o portal público em HTML completo, com destaque da primeira publicação retornada, agrupamento dos demais artigos/notícias e uma página de leitura com índice de headings, tempo aproximado e sugestões de conteúdos efetivamente publicados. Não repetir entradas no arquivo; não inventar notícias/estatísticas. Os IDs do índice são gerados e o texto permanece escapado. Reutilizar capas locais permitidas. `portal-public.css` é específico para blog/notícias/artigos, sem impacto no CMS ou no PWA. Preservar slugs, canonical, OG, metadados, RLS, sitemap, feed, 301, estados de erro e noindex; nenhuma migration. Testes Node e `tests/portal-public-browser-smoke.cjs` com HTML real, JavaScript desabilitado, fixtures e bloqueio de rede, em 320/390/768/1280px.


## Amenfy independente — primeira etapa (separação de experiência e piloto de catálogo)

A página pública `explorar.html` separa recursos acessíveis sem cadastro (leitores Bíblia/Harpa e portal editorial) da gestão institucional. Não cria contas, vínculos, sessões, dados ou permissões; Harpa é opcional para a experiência pública. A Home, Mais e formulários de autenticação oferecem a entrada pública. Agenda, cofres, cadastro e admin identificam o ambiente legado da ADPEL Santo André. Toda oferta mantém chave, algoritmo, destino e regras existentes; comunicar a instituição também em ofertas destinadas. Não substituir por nome genérico do produto nem inferir destinatário de metadados de cliente. Preservar os identificadores técnicos ADPEL, credenciais, chaves de armazenamento, histórico, PWA e notificações.

`supabase/drafts/church_content_catalog_pilot.sql` é candidato **não aplicado e não versionado como migration de produção**. Catálogo de metadados para cursos/biblioteca separa registros de plataforma, matriz e congregação, com RLS, escopo imutável para clientes, rascunho privado por padrão, e sem grants de exclusão. Não armazena/entrega aulas, URLs, arquivos, pagamentos ou certificados. Admin de plataforma só gerencia entradas globais; admin local/igreja respeita o escopo autorizado. `js/church-content-api.js` lista o catálogo por escopo e tipo explícitos, sem fallback legado e sem integração à UI produtiva. O SQL de teste usa apenas dados sintéticos e rollback, incluindo simulação da segunda igreja exclusivamente no fixture. A ativação real continua bloqueada até os gates de `docs/multi-church-release.md` e o corte dos demais domínios. A conta pessoal independente, personalização ativa, cobrança e onboarding operacional não foram liberados; nunca inventar organizações ativas ou dados. Ver `docs/amenfy-independencia.md`.

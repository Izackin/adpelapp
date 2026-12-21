# Multi-igrejas — fases 1 a 3 (fundação, autorização e piloto de agenda em homologação)

## Decisão de arquitetura

Uma instalação Supabase e um código PWA, com dois níveis de escopo:
- `churches`: organização/igreja contratante (ex.: ADPEL), com identidade e estado próprios.
- `congregations`: unidades dessa organização (ex.: Santo André), vinculadas por `church_id`.
- `church_memberships`: vínculo de uma conta a uma igreja; papel de participante ou administrador dessa igreja.
- `congregation_memberships`: vínculo e papel por congregação (visitante, membro, líder, pastor ou administrador local). As chaves compostas impedem relacionar uma conta/igreja com congregação de outra igreja.

O master legado permanece global **apenas na instalação atual**. Nenhum papel novo é interpretado como `profiles.role = 'master'`. Cargo registrado em uma ficha e título da jornada não são permissões. A autenticação por si só, o cadastro declarado e metadados editáveis não estabelecem um vínculo aprovado. O usuário pode pertencer a mais de uma igreja no modelo futuro, com escopo escolhido e autorizado a cada sessão.

## Entrega e bloqueio explícito

O candidato da fase 1 foi promovido para `supabase/migrations/20261221153032_multi_church_foundation_and_scope.sql`, com o nome gerado pelo Supabase CLI em CI isolada. Esse arquivo combina fundação e autorização em uma transação. Não executar contra a produção antes de homologação com o schema real, aprovação da migração, backup e plano de reversão.

O SQL:
1. verifica que há exatamente a congregação ADPEL Santo André ativa, como na instalação conhecida;
2. cria a organização ADPEL com UUID de bootstrap estável, associa a congregação existente sem mudar seu ID, slug ou nome;
3. cria vínculos por igreja e congregação sem preencher vínculos de usuários automaticamente;
4. habilita RLS e concede somente leitura aos clientes: igreja legada, congregação ativa e vínculos da própria conta. Não há escrita para anon/authenticated/service_role;
5. contém restrições temporárias: demais igrejas apenas em rascunho e nenhuma outra congregação ativa. Isso protege também o gatilho legado de cadastro confirmado e a regra de aniversários da única congregação ativa. Um rascunho não é um ambiente utilizável nem aparece no cadastro.

As fichas, perfis, histórico, dados financeiros, cursos, notificações, storage, cache, regras de XP e demais módulos continuam intactos; os vínculos novos ainda NÃO autorizam operações nesses módulos. Antes de preencher os vínculos, conciliar as fichas sem congregação e as contas sem vínculo confirmado. Não associar fichas ou pessoas sem conciliação e aprovação. `spiritual_progress.church_id` já existe e não será modificado nesta fase; reconciliar sua semântica com o histórico da jornada.

## Autorização de plataforma e escopo (fase 2)

- `platform_admins` é uma autoridade independente, inicialmente vazia. Nenhuma conta é promovida a partir de `profiles.role`, títulos, identificação visual ou metadados. A tabela não concede escrita a clientes; a criação de administradores exige um procedimento de provisionamento separado, aprovado e auditado. O master legado continua funcionando como antes e não é implicitamente master da plataforma.
- `is_platform_admin()` informa somente o estado da própria conta elegível, confirmado no banco. Não concede por si só acesso a dados de igrejas.
- `get_my_church_scopes()` lista apenas os escopos operacionais daquela conta com vínculo ativo e elegibilidade Auth. `resolve_my_church_scope(church_id, congregation_id)` retorna somente uma combinação autorizada; resposta vazia significa **sem escopo**, nunca fallback para outra igreja.
- `congregation_id = NULL` representa o escopo da organização (matriz), não um curinga. Participantes com vínculo ativo podem resolver o escopo matriz e as congregações com vínculo local ativo; só administradores de igreja podem administrar a matriz ou todas as congregações ativas de sua organização. Administradores de congregação podem administrar apenas a própria unidade ativa. Líder e pastor não recebem implicitamente permissões administrativas. O papel de administrador da igreja é hierarquicamente independente de um vínculo local suspenso.
- Rascunhos, congregações inativas, vínculos pendentes/suspensos, conta não confirmada, conta anônima, excluída ou banida não fornecem escopo operativo. Revogação de vínculos e master é consultada diretamente no banco mesmo com o mesmo JWT.
- `adpel_private.has_church_scope(church_id, congregation_id)` e `adpel_private.can_manage_church_scope(church_id, congregation_id)` são predicados de RLS disponíveis para tabelas de domínio futuras; não usá-los em políticas das próprias tabelas de identidade consultadas por essas funções (evitar recursão).
- Uma única função privada SECURITY DEFINER verifica a própria conta na tabela Auth; os RPCs públicos e predicados são SECURITY INVOKER com grants explícitos. Nenhum código é confiado ao navegador para conceder escopo. Não armazenar resultado de autorização como permissão persistente nem usar metadados editáveis como papel.

Nesta fase os RPCs e predicados não são chamados pelos módulos atuais nem pela interface. NÃO disponibilizar outra igreja real, pois as tabelas de domínio/RPCs legados ainda não estão segmentadas. A matriz mínima serve para implementar o primeiro domínio isolado (agenda/avisos) antes de incorporar resolução de contexto na UI.

## Piloto da Agenda, Avisos e Presenças (fase 3)

A migration `supabase/migrations/20261221153850_multi_church_agenda_pilot.sql` depende da fase 2 e cria **tabelas de piloto separadas**: `church_agenda_events`, `church_agenda_announcements`, `church_agenda_attendances`. Não copia dados, não substitui as tabelas existentes e não altera a produção. A opção foi deliberada: o cliente legado, a projeção de presenças, o ranking, o agendador e as Edge Functions Google Calendar usam diretamente os identificadores e tabelas globais `events`, `announcements` e `event_attendances` (o sync do Google utiliza service_role e resolve eventos pelo calendário externo). Colocar novas igrejas nessas tabelas antes da transição de todas as dependências abriria caminhos de mistura e bypass de RLS.

- Cada evento/aviso exige `church_id` e `congregation_id` (NULL apenas para matriz); chaves estrangeiras compostas impedem cruzar unidades e igrejas. O cliente não pode editar os identificadores de escopo, autoria ou timestamps, e RLS limita o CRUD ao administrador autorizado. A leitura de membros exige vínculo ativo, conteúdo publicado e ativo, e janela de validade de avisos; administradores veem seus rascunhos. O autor é armazenado no banco e não retornado a leitores.
- A visibilidade padrão é `members` e a publicação começa desativada. Visitantes consultam somente itens com `visibility='public'`, publicados e ativos, por `list_public_church_events(churchSlug, congregationSlug, from, through)` e `list_public_church_announcements(churchSlug, congregationSlug)`. A unidade é explícita (NULL significa matriz); slug inexistente, cruzado ou inativo retorna vazio. Projeções SECURITY DEFINER privadas e estreitas são chamadas por wrappers invoker; sem acesso anônimo direto às tabelas. Consultas estão limitadas a 100 registros; o intervalo de eventos não excede 366 dias. A agenda não inclui automaticamente a matriz quando consultada outra unidade.
- A confirmação de presença herda a igreja/congregação do evento (FK composto church/event), aceita somente conta dona com vínculo válido e evento ativo/publicado que ainda não terminou por data. PK impede duplicidade; membro lê e cancela a própria confirmação (inclusive após revogação), administrador do evento vê somente as confirmações do próprio escopo. Não se expõem nomes, e-mail, lista pública ou dados de outras igrejas. Não há integração com XP, notificações, Google Calendar ou contagem pública neste piloto.
- `js/church-agenda-api.js` é um cliente reutilizável, ainda não carregado pelo app legado. Exige igreja/unidade explícitas, usa apenas colunas e campos permitidos, rejeita tentativas de mudar escopo, filtra identificadores e não usa fallback/cache. Consultas, criação, edição e exclusão para eventos/avisos estão prontas para integração posterior. Nenhuma troca de interface ainda.
- As restrições de fase 1/2 permanecem intactas na migration. Apenas o teste SQL em banco descartável, dentro de transação revertida, prova a futura ativação de duas igrejas sintéticas suspendendo os guardas temporariamente. Primeiro verifica que o rascunho nem mesmo está acessível ao próprio admin; depois testa RLS real após simular a futura liberação. A aplicação real jamais deve remover esses guardas antes dos demais domínios.

**Corte legado ainda pendente:** reconciliar eventos e avisos (incluindo os avisos integrados à agenda via categoria), manter IDs históricos de confirmações, preservar datas, visibilidade, URLs e conteúdos, migrar integração Google Calendar por igreja e chave externa (inclusive eventos removidos), projetar presença sem expor usuários, tratar lembretes/deduplicação, notificações, ranking/XP e cache. Homologar REST/PostgREST, paginação, sessão e troca de escopo, UI pública/admin e rollback em ambiente isolado com o schema real. Somente então migrar dados existentes uma única vez, trocar leitores/escritores com compatibilidade auditada e descontinuar a estrutura antiga. Não usar `supabase db push` indiscriminadamente enquanto o histórico remoto não estiver reconciliado.


## Interface de homologação da agenda (fase 4)

A tela `homologacao/agenda.html` conecta o cliente scoped da fase 3 aos RPCs de resolução da fase 2. É **local e separada** da aplicação/administrador antigos: não há link no menu, registro de service worker, chamada à agenda legada, integração com XP, Google Calendar ou notificações, mudança de schema nem cópia de dados. A configuração ausente, o host não local, a URL da produção ou uma chave não pública bloqueiam a inicialização. Não disponibilizar o arquivo de configuração em hospedagem ou Git.

Para homologar:
1. Preparar um ambiente Supabase descartável, separado da produção, com schema compatível e migrations das fases 2 e 3. Provisionar somente contas, igrejas e vínculos sintéticos por operação controlada do banco; não remover os guardas de ativação em produção. O teste SQL simula duas igrejas em transação; a segunda igreja real continua bloqueada.
2. Copiar `homologacao/config.example.js` para `homologacao/config.local.js` (ignorado pelo Git), informar URL local do CLI (`http://127.0.0.1:54321`) ou projeto Supabase de homologação com domínio padrão, e sua chave **anon/publishable**. Nunca informar service_role, senha de banco ou chave secreta. Não apontar proxy local para a produção.
3. Executar `python -m http.server 8000 --bind 127.0.0.1` na raiz, abrir `http://127.0.0.1:8000/homologacao/agenda.html`. Testar visitante com slugs exatos, e conta sintética com login separado e sessão em memória (sem persistência). Campo matriz explícito; não há seleção automática ou agregação entre unidades.
4. Validar listas reais REST, edição/criação de eventos e avisos (rascunho e membros por padrão), publicação/validade, confirmação/cancelamento pessoal, troca de conta/escopo e revogação. Sem exclusão de conteúdo, upload, lista administrativa de participantes, contagem, URLs/imagens, destaque ou paginação nesta etapa; nenhum envio de push. As listas são limitadas a 100 por consulta. Admin pode gerenciar status ativo/publicado em vez de excluir.
5. Revalidar filtros de escopo/RLS, erros de PostgREST e rollback no ambiente real de teste antes de ativar a tela principal. Não usar `db push` na produção enquanto houver divergência no histórico.

`js/church-agenda-pilot.js` resolve os escopos retornados pelo servidor, revalida o escopo antes de leitura/alteração, exige o papel administrativo correto no escopo exato, limpa resultados na troca e descarta respostas obsoletas. Não usa metadados, perfil master, localStorage nem fallback para inferir acesso. A UI não é fronteira de autorização: RLS e grants continuam decisivos. Erro não vira lista vazia, e gravação incerta exige nova consulta (não repetir automaticamente). Presenças usam apenas IDs dos eventos carregados na lista e filtro da sessão; a associação à unidade é definida pelo evento pai e RLS. O campo de edição apresenta um subconjunto dos atributos do piloto; os demais campos existentes permanecem intactos ao editar.

Testes: `node --test tests/church-agenda-api.test.js tests/church-agenda-pilot.test.js` (Node); smoke de navegador opcional `node tests/church-agenda-browser-smoke.cjs` com Playwright/Chromium disponíveis (SDK e configuração interceptados, nenhum serviço real; `CHROMIUM_PATH` opcional). Abrange visitante, renderização de texto não confiável, criação de rascunho, troca de escopo, confirmação/cancelamento e logout em 320/390/768/1280px. Homologação real de REST/Auth e dependências legadas ainda pendentes.

## Matriz de escopo a implementar (ainda pendente de corte e homologação)

| Domínio | Escopo alvo | Controles necessários |
|---|---|---|
| Catálogo canônico Bíblia/Harpa | Plataforma | Direitos de distribuição; leitura pública quando licenciada |
| Agenda, avisos, cursos, biblioteca, home, versículo editorial | Igreja/congregação ou plataforma explicitamente autorizada | Tenant obrigatório, visibilidade e RLS em leitura/escrita; auditoria; FKs de filhos |
| Membros, fichas, vínculos, importações e movimentações | Congregação | Permissão local, vínculo aprovado; deduplicação no escopo, reconciliação de fichas antigas |
| Comunidade, perfis expostos, ranking e XP | Igreja/congregação conforme política | Projeções e RPCs segmentadas, consentimento atual, preservar histórico e idempotência |
| Notificações, agendadores e integrações Google Calendar | Igreja/congregação + destinatário | Revisão de todos os RPCs, webhooks, cron, destinatários, opt-ins e tokens |
| Financeiro, PIX, cofres, contribuições, caixa, cursos pagos | Igreja/congregação | Contas/destinatários próprios, isolamento de dados/pagamento, dupla homologação sem cobranças reais |
| Certificados, progresso de curso | Usuário + igreja/cursos | Checar relacionamento do curso, acesso e escopo da emissão |
| Anotações Bíblia, Púlpito privado, preferências | Conta proprietária | Permanecer privados; não transferir automaticamente ao administrador da igreja |
| Storage e caches | Recurso/tenant ou conta | Paths, buckets, RLS, URLs, respostas assíncronas e invalidação de cache por conta e escopo |

Não confiar em filtros no navegador para isolamento; revisar grants, RLS permissivas, views, RPCs SECURITY DEFINER, funções Edge, realtime e tarefas agendadas, inclusive os fluxos globais de master.

## Sequência de entrega

1. Fundação promovida para migration versionada; execução em produção ainda bloqueada.
2. Autorização server-side e resolução de escopo implementadas; conciliação dos registros da ADPEL (congregações/fichas/contas) e bootstrap seguro de administradores ainda dependem de revisão e aprovação explícitas.
3. Piloto isolado de agenda/avisos/presenças implementado com RLS, vínculo pai/filho, consulta pública explícita e cliente de escopo. A fase 4 adiciona UI local de homologação sem ativar o legado. Permanecem pendentes teste REST/PostgREST real, integração na UI principal, Google Calendar, lembretes/automação, cache, ranking e corte dos dados legados.
4. Segmentação dos demais módulos por domínio, incluindo privacidade, cadastro, financeiro, automações de aniversário, ranking, storage. Não ativar segundo tenant até todos os caminhos globais relevantes estarem isolados e o fluxo de onboarding validado.
5. Painel master da plataforma (separado de admin da matriz), criação/onboarding, personalização, módulos ativáveis e seleção/troca segura de igreja/congregação.
6. Verificar atualização do PWA, sessão, backup/restauração, direitos de conteúdo e teste de isolamento ponta a ponta; migrar com rollout progressivo e preservar o ambiente da ADPEL.

## Teste

`bash scripts/test-multi-church-db.sh` cria e remove um banco PostgreSQL local descartável. O bootstrap usa a migration real de congregações com dependências mínimas sintéticas; não é uma réplica completa do Supabase. A suíte verifica preservação da congregação e ficha antiga, restrições de ativação, cadastro legado confirmado, ausência de auto-vínculos, integridade cruzada, leitura própria de duas contas e impossibilidade de escrita pelo cliente. A suíte de autorização usa contas sintéticas e uma tabela de domínio descartável para verificar de fato SELECT/UPDATE com RLS, papéis da matriz/igreja e congregação, vínculos suspensos/pendentes, ausência de promoção automática, bloqueio de rascunhos, elegibilidade Auth, revogação no mesmo JWT e tentativa de mover recursos para outro escopo. A fase 3 acrescenta teste transacional da agenda com duas igrejas sintéticas, escopos matriz/unidade, visibilidade pública/membros, rascunho, validade, CRUD e permissões negativas, confirmação de presença, revogação e FK cruzada; testes Node validam os filtros e o contrato do cliente. Sem uso de credenciais, dados de membros, notificações ou pagamentos reais.

Antes da implantação: testar novamente com schema real em homologação, conferir dependências, executar advisors, backup e plano de reversão, confirmar isolamento por REST/storage e preservar 100% dos fluxos atuais antes de liberar qualquer outra igreja.

## Homologação HTTP isolada (fase 5)

`bash scripts/test-multi-church-http.sh` cria contêineres oficiais de PostgreSQL 17.6, Supabase Auth (GoTrue v2.199.0) e PostgREST v14.18 em uma rede Docker por execução. Usa exclusivamente o socket Docker local, senha e segredo JWT aleatórios, sem credenciais ou cópias de produção, sem porta de banco publicada e com portas HTTP em loopback. O script limpa contêineres, volumes anônimos e rede ao final, inclusive se houver falha. O pipeline `agenda-http` executa o teste em PRs e na main.

A suíte utiliza o schema real de Auth criado pelo serviço e o bootstrap mínimo dos módulos legados, aplica as migrations reais das fases 2/3 e cria contas sintéticas via signup/login. O teste não fabrica JWTs nem usa service_role para requisições de clientes. Prova o bloqueio da igreja rascunho antes de simular a ativação de outra igreja **somente no banco descartável**; não modifica as migrations, guardas ou dados em produção. A autenticação de teste auto-confirma e-mails fictícios sem enviar mensagens.
 
Cenários: ausência de vínculo automático, resolução do escopo com JWT emitido por Auth, visitantes (somente RPCs públicos), matriz/unidade exatas, RLS para membros/admins, rascunhos e validade, filtros equivalentes ao cliente PostgREST, projeção sem autoria, CRUD administrativo e tentativas diretas de adulteração do escopo, duplicidade concorrente de presença, revogação durante a validade do mesmo JWT e cancelamento pelo titular. A suíte SQL transacional anterior continua rodando; a UI foi testada com serviços simulados na fase 4.

Essa homologação não representa o schema integral real nem o gateway/Storage/Realtime/Edge Functions ou integração de navegador com o serviço. Antes do corte: validar todos os módulos e integrações, o schema e histórico do projeto, revisar os advisors, testar fluxo completo em staging compatível, obter aprovação e backup. Não aplicar as migrations nem ativar outra igreja na produção apenas porque esse pipeline passou.

# Ranking ADPEL · Jornada 2.0

## Diagnóstico

O ranking anterior consultava `public_spiritual_ranking`, ordenava por `total_points` e trazia até 50 perfis. A posição era calculada pelo índice da lista. A carreira tem 10 níveis calculados por XP e 7 medalhas derivadas do progresso. Os limites, nomes e recompensas existentes foram preservados.

`record_journey_action` usava `get_daily_missions`, evidências do próprio usuário, a trava da linha de progresso e a chave única `(user_id, event_key)`. As missões diárias tinham quatro atividades ativas no catálogo versionado. O mesmo valor era adicionado a `xp` e `total_points` nas missões, mas os campos representam conceitos distintos e podem divergir em dados anteriores. `journey_activity_events` tinha data, usuário, atividade e referência. `journey_daily_completions.xp_earned` é um agregado das missões de um dia concluído. Nenhuma dessas estruturas permite atribuir com segurança os prêmios exatos a cada evento antigo.

Na consulta de metadados em modo somente leitura, o Supabase ADPEL apresentou PostgreSQL 17.6, a RPC de ação com corpo igual ao versionado, a chave única dos eventos, as dependências de curso e privacidade e o RLS de leitura dos próprios eventos. O papel autenticado não tinha permissão de atualizar pontuação nem eventos diretamente.

## Implementação

| Item | Comportamento |
| --- | --- |
| Geral | Participantes públicos com pontuação positiva, classificados pelo `total_points` acumulado. A projeção legada continua servindo os perfis públicos. |
| Semana | Eventos com pontuação registrada, em intervalo de segunda às 00h até a próxima segunda às 00h, no horário de São Paulo. A data final da interface é o domingo. |
| Mês | Eventos com pontuação registrada, do primeiro dia do mês até o primeiro dia do mês seguinte, no horário de São Paulo. |
| Empates | A mesma pontuação recebe a mesma posição, como 1, 1, 3. O ID público estabiliza a ordem visual. O pódio mostra até três participantes, com a posição efetiva de cada um. |
| Posição pessoal | O servidor calcula a posição antes do Top 50. Para subir, mostra quanto falta para superar a menor pontuação superior. Perfis ocultos veem os próprios pontos e nível. Participantes sem pontos ficam sem posição. |
| Evolução | Compara com a semana ou o mês anterior quando houve cobertura integral e participação nos dois períodos. A melhor posição considera períodos completos já encerrados e é recalculada com a visibilidade atual. |
| Histórico | A cobertura começa na aplicação da migração. O primeiro período incompleto mostra data e hora de início. Eventos antigos têm recompensa desconhecida e ficam fora das somas temporais. O Geral usa o acumulado existente. |

O registro usa `xp_awarded` e `ranking_points` no evento já existente. Gravação do evento, incremento das duas carteiras e conclusão das missões pertencem à mesma transação. O servidor usa identidade autenticada e horário do banco. Identificadores de capítulo, aula e curso são normalizados, com verificação de chaves antigas. Visita, versículo do dia, abertura da Bíblia, hinos e ofertas preservam a chave histórica por membro, dia e origem. Origem vazia usa a chave diária padrão. O reenvio da mesma chave é idempotente antes e depois da migração. Uma origem distinta pode registrar a atividade e alimentar seu contador mesmo após o limite de XP da missão. Chamadas que identificam a atividade por origem devem reenviar a mesma origem para serem deduplicadas. A recompensa por aula exige posição válida, curso publicado e acesso ativo quando pago. A conclusão do curso exige evidência de todas as aulas válidas.

A RPC pública entrega nome, avatar, nível, pontos, posição e evolução dos participantes elegíveis. O objeto pessoal é identificado por `auth.uid()`. A tabela de cobertura fica no schema privado com RLS. A atualização preserva as permissões das tabelas existentes. A UI invalida respostas na troca de conta e usa o relógio do servidor para a contagem regressiva. Dados da RPC seguem fora do cache da PWA.

| Arquivo | Mudança |
| --- | --- |
| `index.html`, `journey-ranking.css`, `js/journey-ranking.js` | UI, estados, navegação por período e integração com a RPC. |
| `spiritual-progress.js`, `auth.js` | Integração com a rota existente, legado compatível e limpeza da sessão na UI. |
| `supabase/migrations/20261209162000_add_journey_period_ranking.sql` | Migração transacional completa, índice parcial, captura de recompensas e consulta do ranking. |
| `tests/journey-ranking.database.sql`, `tests/journey-ranking/`, `tests/journey-ranking.test.js` | Regressões SQL, transição pela RPC antiga e nova, integração HTTP e comportamento da interface. |
| `scripts/test-journey-ranking-db.sh`, `scripts/test-journey-ranking-http.sh`, `.github/workflows/adpel-checks.yml` | Rotinas locais reproduzíveis e execução do SQL no pipeline. |
| `AGENTS.md`, `docs/journey-ranking.md` | Arquitetura e operação. |

## Verificação

| Caso | Resultado observado |
| --- | --- |
| Semanal, Mensal e Geral | Passou no PostgreSQL isolado. Pontos temporais saíram dos eventos e o Geral usou o saldo total já existente. |
| Viradas e fuso | Passou em segunda às 00h e virada de mês no limite UTC, com sessão em outro fuso e um caso histórico de horário de verão. |
| Posição fora do Top 50, empates, sem pontuação e ranking vazio | Passou no SQL. Participante na posição 52, empate 1, 1, 3 e posição nula para quem estava sem pontos. |
| Histórico completo e cobertura parcial | Passou no SQL. Melhor posição e variação foram calculadas apenas para o histórico coberto. |
| Um ou dois participantes, avatar padrão, visitante e perfil | Passou no Chromium. O perfil foi acionado com teclado. A projeção de perfis e a exclusão de perfis privados passaram no PostgreSQL. |
| Falha de conexão e falha de consulta | Passou no Chromium. A interface diferenciou as falhas da lista vazia e permitiu nova tentativa. |
| Dupla concessão, concorrência e atomicidade | Passou em duas conexões reais de PostgreSQL. A segunda requisição aguardou a primeira e recebeu XP zero. A reversão da transação desfez recompensa e evento. |
| Manipulação de XP, acesso aos eventos e autorização | Passou no PostgreSQL com papéis autenticado e anônimo. Escrita direta, chamada de atividade por visitante e leitura de outros membros foram bloqueadas. Curso pago sem acesso foi recusado. |
| Preservação de XP e missões | Passou no SQL. XP e pontos anteriores permaneceram como saldos independentes, as quatro missões fecharam o dia, e a sequência foi atualizada. |
| Desktop, mobile e troca de conta | Passou no Chromium. Larguras de 320, 390 e 1.360 px, sem rolagem horizontal na seção. Mudança de aba e troca de conta descartaram respostas anteriores. |
| PWA | Passou na suíte existente e no Chromium com registro de service worker, atualização de um script em cache e fallback de navegação sem conexão. |
| Regressão JavaScript | 78 testes aprovados. Os seis novos cobrem seleção e corrida entre períodos, posição pessoal, empates, privacidade, erros, troca de conta, níveis e medalhas. |
| Transição no mesmo dia | Banco descartável executou a RPC anterior, completou parte das missões, aplicou a migração e reenviou as cinco ações com origens antigas. Os reenvios preservaram o histórico, os contadores, a carreira e as missões. Origens novas registraram eventos, e somente a conclusão de uma missão ainda aberta concedeu XP. |
| Auth e PostgREST | GoTrue 2.199.0, PostgREST 13.0.4 e PostgreSQL 17.6 locais. Passou cadastro, login real, JWT, três períodos, visitante, perfil privado, bloqueio de escrita de XP, leitura dos próprios eventos e quatro requisições concorrentes para a mesma origem. |

O PostgreSQL 17.6 isolado usou as migrações relevantes e uma estrutura mínima de dependências da Jornada. O teste HTTP usou o schema criado pelo próprio GoTrue, a migração de cadastro de perfis e JWTs emitidos pelo login real. O serviço gerenciado está disponível apenas para produção. A homologação HTTP desta revisão rodou integralmente em loopback. Restam medições com volume operacional e instalação em aparelhos Android/iOS. As ações de abrir a tela e ler o versículo continuam sendo sinais de interação. O sistema limita as recompensas conforme as regras vigentes, mas a confirmação de interação não mede leitura efetiva.

## Reproduzir a homologação

Use um servidor PostgreSQL 17 local e descartável com os clientes `psql`, `createdb` e `dropdb`. As rotinas criam seus próprios bancos e executam as migrações da Jornada. O usuário de testes precisa poder criar bancos e papéis. Configure `PGPORT`, `PGUSER` e `PGPASSWORD` para a instância local, quando aplicável.

```bash
node --test tests/*.test.js tests/*.test.mjs
bash scripts/test-journey-ranking-db.sh
```

Para reproduzir a integração HTTP, use Node.js 22+, `curl`, os binários GoTrue 2.199.0 e PostgREST 13.0.4 e o diretório de migrações que acompanha o GoTrue. Execute a mesma rotina usada na revisão.

```bash
JOURNEY_GOTRUE=/caminho/gotrue \
JOURNEY_GOTRUE_MIGRATIONS=/caminho/migrations \
JOURNEY_POSTGREST=/caminho/postgrest \
bash scripts/test-journey-ranking-http.sh
```

A integração usa as portas locais 55434 e 55435. Em caso de conflito, ajuste `JOURNEY_AUTH_PORT` e `JOURNEY_REST_PORT`. A rotina encerra os serviços e remove o banco de teste ao final.

## Implantação

1. Use um ambiente Supabase de homologação e confira a versão implantada de `record_journey_action` com `pg_get_functiondef`. Confirme a existência de `journey_activity_events`, sua chave única, os campos de privacidade do perfil e as estruturas de acesso a cursos. Registre o commit atual da aplicação e tenha uma cópia da definição antiga da RPC antes de qualquer implantação autorizada.
2. Execute o arquivo SQL completo `supabase/migrations/20261209162000_add_journey_period_ranking.sql` como uma única migração. Em implantação manual, abra esse mesmo arquivo no SQL Editor e execute seu conteúdo integral. Se um pré-requisito faltar ou a transação falhar por bloqueio, pare antes de disponibilizar o frontend.
3. Execute `tests/journey-ranking.database.sql` somente em homologação vazia. Valide também o endpoint com visitante e duas contas, os perfis públicos, a conclusão de uma aula e as missões. Confirme o instante de início com `select starts_at from adpel_private.journey_ranking_coverage`. Compare o Geral com a projeção anterior para perfis públicos com pontos. Pare se houver divergência de saldos, exposição de perfil ou falha de missão.
4. Disponibilize a versão do frontend em homologação depois da aprovação do SQL. Valide acesso em uma instalação existente da PWA, uma nova instalação e uma troca de período. A aprovação de produção e o merge ficam a cargo do responsável.

## Rollback

1. Reverta a publicação do frontend para o commit anterior. O ranking e os perfis continuam atendidos pela projeção legada e a captura de eventos continua produzindo dados para o próximo lançamento.
2. Se o problema estiver na RPC de gravação, pare a exposição do ranking temporal restaurando primeiro o frontend anterior. Em uma migração corretiva revisada, retire a permissão pública de `get_journey_ranking(text)` e restaure apenas a definição anterior de `record_journey_action(text,text)`, com os grants originais. Preserve eventos, XP, pontos e as colunas novas.
3. Antes de reativar o ranking temporal, verifique se houve lacuna de registro. Se houver, trate a cobertura explicitamente em uma nova migração antes de voltar a publicar posições históricas.

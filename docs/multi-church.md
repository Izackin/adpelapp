# Multi-igrejas — fase 1 (fundação em homologação)

## Decisão de arquitetura

Uma instalação Supabase e um código PWA, com dois níveis de escopo:
- `churches`: organização/igreja contratante (ex.: ADPEL), com identidade e estado próprios.
- `congregations`: unidades dessa organização (ex.: Santo André), vinculadas por `church_id`.
- `church_memberships`: vínculo de uma conta a uma igreja; papel de participante ou administrador dessa igreja.
- `congregation_memberships`: vínculo e papel por congregação (visitante, membro, líder, pastor ou administrador local). As chaves compostas impedem relacionar uma conta/igreja com congregação de outra igreja.

O master legado permanece global **apenas na instalação atual**. Nenhum papel novo é interpretado como `profiles.role = 'master'`. Cargo registrado em uma ficha e título da jornada não são permissões. A autenticação por si só, o cadastro declarado e metadados editáveis não estabelecem um vínculo aprovado. O usuário pode pertencer a mais de uma igreja no modelo futuro, com escopo escolhido e autorizado a cada sessão.

## Entrega e bloqueio explícito

`supabase/staging/multi-church-foundation.sql` é um candidato a migration, propositalmente fora de `supabase/migrations/`. Não executar contra a produção. Após revisão, gerar uma migration com o Supabase CLI e transferir o conteúdo validado, apontar o teste para o arquivo versionado e homologar em ambiente isolado com o schema real.

O SQL:
1. verifica que há exatamente a congregação ADPEL Santo André ativa, como na instalação conhecida;
2. cria a organização ADPEL com UUID de bootstrap estável, associa a congregação existente sem mudar seu ID, slug ou nome;
3. cria vínculos por igreja e congregação sem preencher vínculos de usuários automaticamente;
4. habilita RLS e concede somente leitura aos clientes: igreja legada, congregação ativa e vínculos da própria conta. Não há escrita para anon/authenticated/service_role;
5. contém restrições temporárias: demais igrejas apenas em rascunho e nenhuma outra congregação ativa. Isso protege também o gatilho legado de cadastro confirmado e a regra de aniversários da única congregação ativa. Um rascunho não é um ambiente utilizável nem aparece no cadastro.

As fichas, perfis, histórico, dados financeiros, cursos, notificações, storage, cache, regras de XP e demais módulos continuam intactos; os vínculos novos ainda NÃO autorizam operações nesses módulos. Antes de preencher os vínculos, conciliar as fichas sem congregação e as contas sem vínculo confirmado. Não associar fichas ou pessoas sem conciliação e aprovação. `spiritual_progress.church_id` já existe e não será modificado nesta fase; reconciliar sua semântica com o histórico da jornada.

## Matriz de escopo a implementar (não entregue nesta fase)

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

1. Homologar esta fundação e gerar migration real sem aplicar em produção.
2. Conciliar registros da ADPEL (congregações/fichas/contas) e definir bootstrap seguro de administradores. Preparar autorização server-side e resolução de escopo.
3. Fazer piloto de agenda/avisos em duas igrejas sintéticas: tenant no pai e nos relacionamentos, RLS em CRUD, consulta pública por caminho explícito, testes negativos diretos no PostgREST, integração e caches. Verificar compatibilidade do Google Calendar.
4. Segmentação dos demais módulos por domínio, incluindo privacidade, cadastro, financeiro, automações de aniversário, ranking, storage. Não ativar segundo tenant até todos os caminhos globais relevantes estarem isolados e o fluxo de onboarding validado.
5. Painel master da plataforma (separado de admin da matriz), criação/onboarding, personalização, módulos ativáveis e seleção/troca segura de igreja/congregação.
6. Verificar atualização do PWA, sessão, backup/restauração, direitos de conteúdo e teste de isolamento ponta a ponta; migrar com rollout progressivo e preservar o ambiente da ADPEL.

## Teste

`bash scripts/test-multi-church-db.sh` cria e remove um banco PostgreSQL local descartável. O bootstrap usa a migration real de congregações com dependências mínimas sintéticas; não é uma réplica completa do Supabase. A suíte verifica preservação da congregação e ficha antiga, restrições de ativação, cadastro legado confirmado, ausência de auto-vínculos, integridade cruzada, leitura própria de duas contas e impossibilidade de escrita pelo cliente. Sem uso de credenciais, dados de membros, notificações ou pagamentos reais.

Antes da implantação: testar novamente com schema real em homologação, conferir dependências, executar advisors, backup e plano de reversão, confirmar isolamento por REST/storage e preservar 100% dos fluxos atuais antes de liberar qualquer outra igreja.

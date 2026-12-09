#!/usr/bin/env bash
set -euo pipefail
unset PGHOSTADDR PGSERVICE PGSERVICEFILE

# Aponte para um servidor PostgreSQL local e descartável com um usuário de testes.
case "${PGHOST:-127.0.0.1}" in
  127.0.0.1|localhost|::1) ;;
  *) echo "Use um servidor PostgreSQL isolado acessível por loopback." >&2; exit 2 ;;
esac
export PGHOST="${PGHOST:-127.0.0.1}"
cd -- "$(dirname -- "$0")/.."

databases=()
cleanup() {
  for db in "${databases[@]}"; do
    dropdb "$db"
  done
}
trap cleanup EXIT

ranking_db="adpel_rank_${BASHPID}_${RANDOM}"
transition_db="adpel_transition_${BASHPID}_${RANDOM}"
for db in "$ranking_db" "$transition_db"; do
  createdb --template=template0 "$db"
  databases+=("$db")
done

psql -X -v ON_ERROR_STOP=1 -d "$ranking_db" \
  -f tests/journey-ranking/bootstrap.sql \
  -f supabase/migrations/20261209162000_add_journey_period_ranking.sql \
  -f tests/journey-ranking.database.sql
printf '%s\n' 'PASS ranking, períodos, RLS e missões'

psql -X -v ON_ERROR_STOP=1 -d "$transition_db" \
  -f tests/journey-ranking/bootstrap.sql \
  -f tests/journey-ranking/transition.sql
printf '%s\n' 'PASS migração entre versões, compatibilidade das chaves e progresso'

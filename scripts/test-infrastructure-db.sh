#!/usr/bin/env bash
set -euo pipefail
unset PGHOSTADDR PGSERVICE PGSERVICEFILE
case "${PGHOST:-127.0.0.1}" in 127.0.0.1|localhost|::1) ;; *) echo 'Use PostgreSQL isolado local.' >&2; exit 2;; esac
export PGHOST="${PGHOST:-127.0.0.1}"
cd -- "$(dirname -- "$0")/.."
db="amenfy_infra_${BASHPID}_${RANDOM}"
createdb --template=template0 "$db"
trap 'dropdb "$db"' EXIT
psql -X -v ON_ERROR_STOP=1 -d "$db" -f tests/infrastructure-center.database.sql

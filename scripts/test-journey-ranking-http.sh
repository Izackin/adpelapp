#!/usr/bin/env bash
set -euo pipefail
unset PGHOSTADDR PGSERVICE PGSERVICEFILE

# Binários oficiais locais. GoTrue precisa da pasta de migrações da mesma versão.
: "${JOURNEY_GOTRUE:?Informe o caminho para o binário GoTrue}"
: "${JOURNEY_GOTRUE_MIGRATIONS:?Informe o caminho para as migrações do GoTrue}"
: "${JOURNEY_POSTGREST:?Informe o caminho para o binário PostgREST}"
case "${PGHOST:-127.0.0.1}" in
  127.0.0.1|localhost) ;;
  *) echo "Use um servidor PostgreSQL isolado acessível por loopback." >&2; exit 2 ;;
esac
export PGHOST=127.0.0.1
export PGPORT="${PGPORT:-5432}" PGUSER="${PGUSER:-postgres}"
cd -- "$(dirname -- "$0")/.."

export PGDATABASE="adpel_http_${BASHPID}_${RANDOM}"
auth_port="${JOURNEY_AUTH_PORT:-55434}"
rest_port="${JOURNEY_REST_PORT:-55435}"
logs="$(mktemp -d)"
createdb --template=template0 "$PGDATABASE"
cleanup() {
  local status=$?
  trap - EXIT
  for pid in "${auth_pid:-}" "${rest_pid:-}"; do
    if [[ -n "$pid" ]]; then
      kill "$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null || true
    fi
  done
  dropdb "$PGDATABASE"
  if (( status != 0 )); then
    printf 'Logs de homologação: %s\n' "$logs" >&2
  fi
  exit "$status"
}
trap cleanup EXIT

db_uri() {
  node -e '
    const pg = new URL("postgresql://127.0.0.1");
    pg.port = process.env.PGPORT;
    pg.username = process.argv[1];
    pg.password = process.env.PGPASSWORD || "";
    pg.pathname = "/" + process.env.PGDATABASE;
    pg.searchParams.set("sslmode", "disable");
    if (process.argv[2]) pg.searchParams.set("options", "-c search_path=auth,public");
    process.stdout.write(pg.href);
  ' "$@"
}

# Chave aleatória por execução, compartilhada apenas com os serviços locais.
jwt_secret="$(node -p 'require("node:crypto").randomBytes(48).toString("hex")')"
export JOURNEY_AUTH_URL="http://127.0.0.1:$auth_port"
export JOURNEY_REST_URL="http://127.0.0.1:$rest_port"
export GOTRUE_DB_DATABASE_URL="$(db_uri "$PGUSER" auth)" GOTRUE_DB_DRIVER=postgres
export GOTRUE_DB_NAMESPACE=auth GOTRUE_DB_MIGRATIONS_PATH="$JOURNEY_GOTRUE_MIGRATIONS"
export GOTRUE_SITE_URL="$JOURNEY_AUTH_URL" API_EXTERNAL_URL="$JOURNEY_AUTH_URL"
export GOTRUE_API_HOST=127.0.0.1 GOTRUE_API_PORT="$auth_port"
export GOTRUE_JWT_SECRET="$jwt_secret" GOTRUE_JWT_AUD=authenticated GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated
export GOTRUE_EXTERNAL_EMAIL_ENABLED=true GOTRUE_MAILER_AUTOCONFIRM=true
psql -X -v ON_ERROR_STOP=1 -c 'create schema auth'
"$JOURNEY_GOTRUE" migrate > "$logs/auth-migrate.log" 2>&1
psql -X -v ON_ERROR_STOP=1 -v with_gotrue=1 \
  -f tests/journey-ranking/bootstrap.sql \
  -f supabase/migrations/20261209162000_add_journey_period_ranking.sql
psql -X -v ON_ERROR_STOP=1 -v test_password="${PGPASSWORD:-}" <<'SQL'
select format('alter role authenticator login%s',
  case when :'test_password' = '' then '' else format(' password %L', :'test_password') end)
\gexec
SQL

"$JOURNEY_GOTRUE" serve > "$logs/auth.log" 2>&1 &
auth_pid=$!
PGRST_DB_URI="$(db_uri authenticator)" PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon \
  PGRST_SERVER_HOST=127.0.0.1 PGRST_SERVER_PORT="$rest_port" PGRST_JWT_SECRET="$jwt_secret" \
  "$JOURNEY_POSTGREST" > "$logs/postgrest.log" 2>&1 &
rest_pid=$!

for endpoint in "$JOURNEY_AUTH_URL/health" "$JOURNEY_REST_URL/"; do
  curl --silent --show-error --fail --max-time 2 --retry 15 --retry-delay 1 \
    --retry-connrefused "$endpoint" > /dev/null
done

node tests/journey-ranking/http.mjs

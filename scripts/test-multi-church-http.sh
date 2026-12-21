#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
# Always the local Docker socket: no remote contexts, no DB credentials from env.
docker_local() { docker --host unix:///var/run/docker.sock "$@"; }
docker_local info >/dev/null
prefix="adpel-agenda-http-$BASHPID-$RANDOM"
db="$prefix-db"
auth="$prefix-auth"
rest="$prefix-rest"
network="$prefix-net"
db_name=adpel_agenda_http
password="$(node -p 'require("node:crypto").randomBytes(24).toString("hex")')"
jwt_secret="$(node -p 'require("node:crypto").randomBytes(48).toString("hex")')"
cleanup() {
  local status=$?
  trap - EXIT
  if (( status != 0 )); then
    # Debug only synthetic services; no external project or production credentials.
    for service in "$auth" "$rest" "$db"; do
      echo "--- $service ---" >&2
      docker_local logs --tail 60 "$service" >&2 || true
    done
  fi
  docker_local rm -f -v "$rest" "$auth" "$db" >/dev/null 2>&1 || true
  docker_local network rm "$network" >/dev/null 2>&1 || true
  exit "$status"
}
trap cleanup EXIT
wait_http() {
  local endpoint=$1 service=$2
  for ((attempt=0;attempt<60;attempt++)); do
    if curl -fsS --max-time 3 "$endpoint" >/dev/null 2>&1; then return 0; fi
    if [[ "$(docker_local inspect -f '{{.State.Running}}' "$service")" != true ]]; then
      echo "Serviço encerrou durante a inicialização: $service" >&2; return 1
    fi
    sleep 1
  done
  echo "Serviço não ficou pronto no prazo: $service" >&2
  return 1
}
# A private network per run; DB has no host port and HTTP ports bind loopback only.
docker_local network create "$network" >/dev/null
docker_local run -d --name "$db" --network "$network" --network-alias db \
  -e POSTGRES_DB="$db_name" -e POSTGRES_PASSWORD="$password" \
  postgres:17.6 >/dev/null
for ((i=0;i<60;i++)); do
  if docker_local exec "$db" pg_isready -U postgres -d "$db_name" >/dev/null 2>&1; then break; fi
  sleep 1
done
# TCP check waits for the final server rather than the temporary init server.
for ((i=0;i<60;i++)); do
  if docker_local exec "$db" pg_isready -h 127.0.0.1 -U postgres -d "$db_name" >/dev/null 2>&1; then break; fi
  sleep 1
done
psql_local() { docker_local exec -i "$db" psql -X -v ON_ERROR_STOP=1 -U postgres -d "$db_name" "$@"; }
psql_local -v test_password="$password" <<'SQL'
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE ROLE authenticator NOINHERIT LOGIN PASSWORD :'test_password';
GRANT anon, authenticated TO authenticator;
CREATE SCHEMA auth;
SQL

# Versions from the official Supabase self-hosted Compose manifest.
docker_local run -d --name "$auth" --network "$network" -p 127.0.0.1::9999 \
  -e GOTRUE_API_HOST=0.0.0.0 -e GOTRUE_API_PORT=9999 \
  -e API_EXTERNAL_URL=http://127.0.0.1:9999 -e GOTRUE_SITE_URL=http://127.0.0.1:9999 \
  -e GOTRUE_DB_DRIVER=postgres -e GOTRUE_DB_NAMESPACE=auth \
  -e "GOTRUE_DB_DATABASE_URL=postgres://postgres:$password@db:5432/$db_name?sslmode=disable&options=-c%20search_path%3Dauth%2Cpublic" \
  -e GOTRUE_JWT_SECRET="$jwt_secret" -e GOTRUE_JWT_AUD=authenticated \
  -e GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated -e GOTRUE_JWT_EXP=3600 \
  -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true -e GOTRUE_MAILER_AUTOCONFIRM=true \
  -e GOTRUE_DISABLE_SIGNUP=false -e GOTRUE_EXTERNAL_ANONYMOUS_USERS_ENABLED=false \
  supabase/gotrue:v2.199.0 >/dev/null

export ADPEL_AGENDA_AUTH_URL="http://$(docker_local port "$auth" 9999/tcp | head -1)"
wait_http "$ADPEL_AGENDA_AUTH_URL/health" "$auth"
# These are the live migrations under test. No application or production schema
# dump: only minimal legacy dependencies and real GoTrue auth.users/functions.
docker_local exec "$db" mkdir -p /tmp/adpel/tests/multi-church /tmp/adpel/supabase/migrations /tmp/adpel/supabase/drafts
docker_local cp tests/multi-church/bootstrap.sql "$db:/tmp/adpel/tests/multi-church/bootstrap.sql"
for migration in \
  20261126002839_prepare_congregation_and_confirmed_registration_intake.sql \
  20261221153032_multi_church_foundation_and_scope.sql \
  20261221153850_multi_church_agenda_pilot.sql \
  20261221160820_multi_church_members_pilot.sql; do
  docker_local cp "supabase/migrations/$migration" "$db:/tmp/adpel/supabase/migrations/$migration"
done
docker_local cp supabase/drafts/platform_admin_pilot.sql "$db:/tmp/adpel/supabase/drafts/platform_admin_pilot.sql"
psql_local -v with_gotrue=1 \
  -f /tmp/adpel/tests/multi-church/bootstrap.sql \
  -f /tmp/adpel/supabase/migrations/20261221153032_multi_church_foundation_and_scope.sql \
  -f /tmp/adpel/supabase/migrations/20261221153850_multi_church_agenda_pilot.sql \
  -f /tmp/adpel/supabase/migrations/20261221160820_multi_church_members_pilot.sql \
  -f /tmp/adpel/supabase/drafts/platform_admin_pilot.sql

docker_local run -d --name "$rest" --network "$network" -p 127.0.0.1::3000 \
  -e "PGRST_DB_URI=postgres://authenticator:$password@db:5432/$db_name?sslmode=disable" \
  -e PGRST_DB_SCHEMAS=public -e PGRST_DB_ANON_ROLE=anon \
  -e PGRST_SERVER_HOST=0.0.0.0 -e PGRST_SERVER_PORT=3000 \
  -e PGRST_JWT_SECRET="$jwt_secret" postgrest/postgrest:v14.18 >/dev/null
export ADPEL_AGENDA_REST_URL="http://$(docker_local port "$rest" 3000/tcp | head -1)"
export ADPEL_AGENDA_DB_CONTAINER="$db"
wait_http "$ADPEL_AGENDA_REST_URL/" "$rest"
node tests/multi-church/http.mjs

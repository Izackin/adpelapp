#!/usr/bin/env bash
set -euo pipefail
unset PGHOSTADDR PGSERVICE PGSERVICEFILE
case "${PGHOST:-127.0.0.1}" in
  127.0.0.1|localhost|::1) ;;
  *) echo "Use somente um servidor PostgreSQL descartável acessível por loopback." >&2; exit 2 ;;
esac
export PGHOST="${PGHOST:-127.0.0.1}"
cd -- "$(dirname -- "$0")/.."
db="adpel_church_${BASHPID}_${RANDOM}"
createdb --template=template0 "$db"
trap 'dropdb "$db"' EXIT
psql -X -v ON_ERROR_STOP=1 -d "$db" \
  -f tests/multi-church/bootstrap.sql \
  -f supabase/migrations/20261221153032_multi_church_foundation_and_scope.sql \
  -f tests/multi-church/foundation.sql \
  -f tests/multi-church/authorization.sql \
  -f supabase/migrations/20261221153850_multi_church_agenda_pilot.sql \
  -f tests/multi-church/agenda.sql \
  -f supabase/migrations/20261221160820_multi_church_members_pilot.sql \
  -f tests/multi-church/members.sql \
  -f supabase/migrations/20261222111728_platform_admin_onboarding.sql \
  -f tests/multi-church/platform-provisioning.sql \
  -f tests/multi-church/platform-admin.sql \
  -f supabase/drafts/church_content_catalog_pilot.sql \
  -f tests/multi-church/content-catalog.sql

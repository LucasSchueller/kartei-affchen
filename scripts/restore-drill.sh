#!/usr/bin/env bash
# Übung der Wiederherstellung mit erfundenen Daten: Server aufsetzen, sichern, zerstören, zurückspielen,
# danach Anmeldung und Abgleich mit zwei Geräten (e2e/restore.drill.ts, docs/wiederherstellung.md).
# Aufruf: scripts/restore-drill.sh [--image <ref>]   Ohne --image muss kartei-affchen:local gebaut sein.
set -euo pipefail
cd "$(dirname "$0")/.."

image="kartei-affchen:local"
case "${1:-}" in
  "") ;;
  --image) image="${2:?--image needs a value}" ;;
  *) echo "unknown argument: $1" >&2; exit 2 ;;
esac
docker image inspect "$image" >/dev/null 2>&1 || { echo "Image $image fehlt, erst bauen (scripts/smoke.sh)." >&2; exit 1; }

DRILL_DIR="$(mktemp -d)"
export DRILL_DIR APP_IMAGE="$image"
compose=(docker compose -f docker/compose.drill.yaml)
cleanup() {
  status=$?
  if [ "$status" -ne 0 ]; then "${compose[@]}" logs --no-color --tail 30 app >&2 || true; fi
  "${compose[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
  # Die Ablage gehört root, weil restic im Container schreibt.
  docker run --rm -v "$DRILL_DIR:/drill" postgres:18 rm -rf /drill/repo /drill/found >/dev/null 2>&1 || true
  rm -rf "$DRILL_DIR"
  exit "$status"
}
trap cleanup EXIT

# Wegwerf-Geheimnisse in der Form, wie sie auf dem Server liegen.
mkdir -p "$DRILL_DIR/server/secrets" "$DRILL_DIR/repo"
owner_pw="$(openssl rand -hex 16)"
s="$DRILL_DIR/server/secrets"
printf %s "$owner_pw" > "$s/postgres_password"
printf %s "postgres://kartei_owner:$owner_pw@db:5432/kartei" > "$s/database_migration_url"
printf %s "postgres://kartei_app:$(openssl rand -hex 16)@db:5432/kartei" > "$s/database_url"
openssl rand -hex 32 > "$s/auth_secret"
chmod 644 "$s"/*   # der App-Container liest sie als Nutzer node
openssl rand -base64 32 > "$DRILL_DIR/restic-password"
cat > "$DRILL_DIR/backup.env" <<EOF
APP_CONTAINER=kartei-drill-app
DB_CONTAINER=kartei-drill-db
RESTIC_REPOSITORY=/repo
RESTIC_LOCAL_DIR=$DRILL_DIR/repo
RESTIC_PASSWORD_FILE=$DRILL_DIR/restic-password
CONFIG_DIR=$DRILL_DIR/server
EOF

"${compose[@]}" up -d --wait --wait-timeout 120
pnpm exec playwright test -c playwright.drill.config.ts
echo "Übung bestanden: Sichern, Verlust, Zurückspielen, Anmeldung und Abgleich."

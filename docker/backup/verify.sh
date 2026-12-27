#!/usr/bin/env bash
# Probe einer Sicherung in Wegwerf-Containern, ohne Netz nach außen und ohne den laufenden Betrieb
# anzufassen. Gedacht als monatlicher Zeitplan auf dem Server. Aufruf wie restore.sh:
#   verify.sh --restic [<Snapshot>|latest]
#   verify.sh --files <Datenbank.dump> <Medien.tar>
# Gibt nur Zahlen aus, nie Inhalte. Ende mit Code 0 heißt: diese Sicherung lässt sich zurückspielen.
set -euo pipefail
# shellcheck source=docker/backup/lib.sh
. "$(dirname "$0")/lib.sh"

APP_IMAGE="${APP_IMAGE:-ghcr.io/lucasschueller/kartei-affchen:latest}"
MAX_AGE_HOURS="${MAX_AGE_HOURS:-48}"
probe="kartei-probe-$RUN_ID"
cleanup() {
  # -v: sonst bliebe bei jeder Probe ein Volume mit einer Kopie der echten Daten liegen
  docker rm -f -v "$probe-app" "$probe-db" >/dev/null 2>&1 || true
  docker network rm "$probe" >/dev/null 2>&1 || true
  remove_work
}
start_exclusive
trap cleanup EXIT

case "${1:-}" in
  --restic)
    snapshot="${2:-latest}"
    say "Prüfe die Ablage (Struktur und ein Zehntel der Daten)"
    restic_run -- unlock --quiet
    restic_run -- check --read-data-subset=10% --quiet
    if [ "$snapshot" = latest ]; then
      taken="$(restic_run -- snapshots --tag kartei --latest 1 --json | grep -o '"time":"[^"]*"' | tail -n 1 | cut -d'"' -f4)"
      [ -n "$taken" ] || die "In der Ablage liegt keine Sicherung."
      age=$((($(date +%s) - $(date -d "$taken" +%s)) / 3600))
      say "Letzte Sicherung ist $age Stunden alt"
      [ "$age" -le "$MAX_AGE_HOURS" ] || die "Die letzte Sicherung ist älter als $MAX_AGE_HOURS Stunden."
    fi
    fetch_backup restic "$snapshot"
    ;;
  --files)
    [ $# -eq 3 ] || die "Aufruf: verify.sh --files <Datenbank.dump> <Medien.tar>"
    fetch_backup files "$2" "$3"
    ;;
  *) die "Aufruf: verify.sh --restic [<Snapshot>] oder verify.sh --files <Datenbank.dump> <Medien.tar>" ;;
esac

say "Spiele in eine Wegwerf-Datenbank ein"
owner_pw="$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')"
app_pw="$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')"
docker network create --internal "$probe" >/dev/null
docker run -d --name "$probe-db" --network "$probe" --memory 512m \
  -e "POSTGRES_USER=$DB_OWNER" -e "POSTGRES_PASSWORD=$owner_pw" -e POSTGRES_DB=postgres "$POSTGRES_IMAGE" >/dev/null
# Über TCP warten: der vorläufige Server beim ersten Start lauscht nur auf dem Socket.
for _ in $(seq 60); do
  docker exec "$probe-db" pg_isready -q -h 127.0.0.1 -U "$DB_OWNER" && break
  sleep 1
done
load_dump "$probe-db"
check_database "$probe-db"
check_media "$probe-db" /work/media -v "$WORK_VOLUME:/work:ro"

say "Starte die App gegen die Wegwerf-Datenbank"
docker run -d --name "$probe-app" --network "$probe" --memory 512m \
  -e TRUSTED_PROXIES=127.0.0.1 \
  -e "DATABASE_URL=postgres://kartei_app:$app_pw@$probe-db:5432/$DB_NAME" \
  -e "DATABASE_MIGRATION_URL=postgres://$DB_OWNER:$owner_pw@$probe-db:5432/$DB_NAME" "$APP_IMAGE" >/dev/null
ok=0
for _ in $(seq 60); do
  if docker exec "$probe-app" node dist/healthcheck.js >/dev/null 2>&1; then ok=1; break; fi
  sleep 1
done
[ "$ok" -eq 1 ] || { docker logs --tail 20 "$probe-app" >&2; die "Die App startet nicht mit dieser Sicherung."; }
say "Probe bestanden, diese Sicherung lässt sich zurückspielen."

#!/usr/bin/env bash
# Verschlüsselte Sicherung außer Haus mit restic. Aufruf auf dem Server: backup.sh [--init]
#   --init  legt die Ablage beim ersten Mal an
# Gesichert werden Datenbank, Medien und, wenn CONFIG_DIR gesetzt ist, Compose-Datei und Geheimnisse.
# Die App läuft dabei weiter. Anleitung: docs/wiederherstellung.md
set -euo pipefail
# shellcheck source=docker/backup/lib.sh
. "$(dirname "$0")/lib.sh"

start_exclusive
trap remove_work EXIT
need_container "$APP_CONTAINER"
need_container "$DB_CONTAINER"
if [ -n "$CONFIG_DIR" ] && [ ! -d "$CONFIG_DIR" ]; then die "CONFIG_DIR $CONFIG_DIR gibt es nicht."; fi

if [ "${1:-}" = "--init" ]; then
  say "Lege die Ablage an"
  restic_run -- init
fi

# Erst die Datenbank, dann die Medien: Bilder ändern sich nie, überzählige schaden nicht.
say "Sichere die Datenbank"
docker volume create "$WORK_VOLUME" >/dev/null
docker exec "$DB_CONTAINER" pg_dump -U "$DB_OWNER" -d "$DB_NAME" --format=custom |
  in_work_stdin sh -c 'cat > /work/db.dump && pg_restore --list /work/db.dump >/dev/null'

say "Übertrage verschlüsselt"
# Entfernt nur verwaiste Sperren, etwa nach einem Absturz beim Aufräumen.
restic_run -- unlock --quiet
paths=(/work/db.dump "$MEDIA_PATH")
mounts=(-v "$WORK_VOLUME:/work:ro" --volumes-from "$APP_CONTAINER:ro")
if [ -n "$CONFIG_DIR" ]; then
  mounts+=(-v "$CONFIG_DIR:/config:ro")
  paths+=(/config)
fi
restic_run "${mounts[@]}" -- backup --host kartei --tag kartei --exclude "$MEDIA_PATH/*/.partial" --quiet "${paths[@]}"

say "Räume alte Stände auf"
restic_run -- forget --host kartei --tag kartei --group-by host,tags \
  --keep-daily "${KEEP_DAILY:-14}" --keep-weekly "${KEEP_WEEKLY:-8}" --keep-monthly "${KEEP_MONTHLY:-3}" --prune --quiet
say "Sicherung fertig"

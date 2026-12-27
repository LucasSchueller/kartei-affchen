#!/usr/bin/env bash
# Spielt eine Sicherung auf dem Server zurück. Anleitung: docs/wiederherstellung.md
#   restore.sh --restic [<Snapshot>|latest]           aus der Ablage außer Haus
#   restore.sh --files <Datenbank.dump> <Medien.tar>  aus der täglichen Sicherung in der App-VM
#   restore.sh --config <Zielordner>                  holt nur Compose-Datei und Geheimnisse (neuer Server)
# Voraussetzung: der Datenbank-Container läuft, der App-Container ist angelegt und gestoppt.
# Eine vorhandene Datenbank wird nicht gelöscht, sondern umbenannt. Mit --yes entfällt die Rückfrage.
set -euo pipefail
# shellcheck source=docker/backup/lib.sh
. "$(dirname "$0")/lib.sh"

usage() { sed -n '2,7s/^# \{0,1\}//p' "$0" >&2; exit 2; }
yes=0
source_args=()
config_target=""
while [ $# -gt 0 ]; do
  case "$1" in
    --yes) yes=1; shift ;;
    --restic) source_args=(restic "${2:-latest}"); shift "$(($# > 1 ? 2 : 1))" ;;
    --config) [ $# -eq 2 ] || usage; config_target="$2"; shift 2 ;;
    --files) [ $# -ge 3 ] || usage; source_args=(files "$2" "$3"); shift 3 ;;
    *) usage ;;
  esac
done
if [ -n "$config_target" ]; then
  mkdir -p "$config_target"
  restic_run -v "$(realpath "$config_target"):/out" -- restore latest --tag kartei --include /config --target /out --no-lock --quiet
  # restic meldet auch dann Erfolg, wenn der Stand gar kein /config enthält.
  [ -n "$(ls -A "$config_target/config" 2>/dev/null)" ] ||
    die "Die Sicherung enthält keine Compose-Datei und Geheimnisse (CONFIG_DIR war nicht gesetzt)."
  say "Compose-Datei und Geheimnisse liegen in $config_target/config"
  exit 0
fi
[ "${#source_args[@]}" -gt 0 ] || usage
[ "${source_args[1]}" != --yes ] || { yes=1; source_args[1]=latest; }

need_container "$APP_CONTAINER"
need_container "$DB_CONTAINER"
[ "$(docker container inspect -f '{{.State.Running}}' "$DB_CONTAINER")" = true ] ||
  die "$DB_CONTAINER läuft nicht. Erst starten: docker compose up -d db"
[ "$(docker container inspect -f '{{.State.Running}}' "$APP_CONTAINER")" = false ] ||
  die "$APP_CONTAINER läuft noch. Erst stoppen: docker compose stop app"

start_exclusive
trap remove_work EXIT
# Alles, was schiefgehen kann, bevor etwas verändert wird: holen, entpacken, Dump lesen.
fetch_backup "${source_args[@]}"

if [ "$yes" -ne 1 ]; then
  printf 'Datenbank %s in %s jetzt durch diese Sicherung ersetzen? Zum Bestätigen "ja" eingeben: ' "$DB_NAME" "$DB_CONTAINER"
  read -r answer
  [ "$answer" = ja ] || die "Abgebrochen, nichts verändert."
fi

say "Kopiere Medien"
docker run --rm --network none --user 0 --volumes-from "$APP_CONTAINER" -v "$WORK_VOLUME:/work:ro" "$POSTGRES_IMAGE" \
  bash -euo pipefail -c '
    cp -r --remove-destination /work/media/. "$1/"
    chown -R 1000:1000 "$1"
    # Der Dateiname ist die SHA-256. Beschädigtes muss weg, sonst hält der Server es für vorhanden
    # und die Geräte laden es nicht neu hoch.
    find "$1" -mindepth 2 -maxdepth 2 -type f | while read -r file; do
      sum="$(sha256sum < "$file")"
      if [ "${sum%% *}" != "$(basename "$file")" ]; then rm -- "$file"; echo "Beschädigtes Bild entfernt"; fi
    done' _ "$MEDIA_PATH"

old=""
if [ "$(db_sql "$DB_CONTAINER" postgres "SELECT count(*) FROM pg_database WHERE datname = '$DB_NAME'")" = 1 ]; then
  if [ "$(db_sql "$DB_CONTAINER" "$DB_NAME" "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")" = 0 ]; then
    # Frisch angelegter Server: die leere Datenbank hat keinen Wert.
    db_sql "$DB_CONTAINER" postgres "DROP DATABASE $DB_NAME"
  else
    old="${DB_NAME}_vor_$(date +%Y%m%d_%H%M%S)"
    say "Benenne die vorhandene Datenbank um in $old"
    db_sql "$DB_CONTAINER" postgres "ALTER DATABASE $DB_NAME RENAME TO $old"
  fi
fi

say "Spiele die Datenbank ein"
# check_database in einer Subshell, damit ein Fehler hier zurückgenommen werden kann.
if ! load_dump "$DB_CONTAINER" || ! (check_database "$DB_CONTAINER"); then
  if [ -n "$old" ]; then
    db_sql "$DB_CONTAINER" postgres "DROP DATABASE IF EXISTS $DB_NAME"
    db_sql "$DB_CONTAINER" postgres "ALTER DATABASE $old RENAME TO $DB_NAME"
    die "Einspielen gescheitert. Die vorherige Datenbank ist wieder aktiv."
  fi
  die "Einspielen gescheitert. Die App nicht starten, eine andere Sicherung nehmen."
fi

media_ok=1
check_media "$DB_CONTAINER" "$MEDIA_PATH" --volumes-from "$APP_CONTAINER:ro" --user 0 || media_ok=0
say "Zurückgespielt. Jetzt die App starten: docker compose up -d app"
[ -z "$old" ] || say "Die alte Datenbank liegt noch als $old daneben. Löschen erst, wenn alles geprüft ist."
[ "$media_ok" -eq 1 ] || say "ACHTUNG: Fehlende Bilder laden die Geräte beim nächsten Abgleich selbst wieder hoch."

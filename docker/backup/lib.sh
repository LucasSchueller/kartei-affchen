# shellcheck shell=bash
# Gemeinsame Teile von backup.sh, restore.sh und verify.sh. Wird nur eingebunden, nie direkt gestartet.
# Einstellungen kommen aus backup.env neben diesen Skripten (Vorlage: backup.env.example).
# Alles läuft in Containern, auf dem Rechner braucht es nur Docker und bash.
umask 077

BACKUP_ENV="${BACKUP_ENV:-$(dirname "${BASH_SOURCE[0]}")/backup.env}"
if [ -f "$BACKUP_ENV" ]; then
  # shellcheck disable=SC1090
  . "$BACKUP_ENV"
fi

APP_CONTAINER="${APP_CONTAINER:-kartei-app}"
DB_CONTAINER="${DB_CONTAINER:-kartei-db}"
DB_NAME="${DB_NAME:-kartei}"
DB_OWNER="${DB_OWNER:-kartei_owner}"
MEDIA_PATH="${MEDIA_PATH:-/data/media}"
POSTGRES_IMAGE="${POSTGRES_IMAGE:-postgres:18}"
RESTIC_IMAGE="${RESTIC_IMAGE:-restic/restic:0.20.0}"
CONFIG_DIR="${CONFIG_DIR:-}"
RESTIC_REPOSITORY="${RESTIC_REPOSITORY:-}"
RESTIC_PASSWORD_FILE="${RESTIC_PASSWORD_FILE:-}"
RESTIC_SSH_DIR="${RESTIC_SSH_DIR:-}"
RESTIC_LOCAL_DIR="${RESTIC_LOCAL_DIR:-}"
RESTIC_CREDENTIALS_FILE="${RESTIC_CREDENTIALS_FILE:-}"

RUN_ID="$(date +%Y%m%d%H%M%S)-$$"
WORK_VOLUME="kartei-backup-work-$RUN_ID"

say() { printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"; }
die() { printf 'FEHLER: %s\n' "$*" >&2; exit 1; }

need_container() {
  docker container inspect "$1" >/dev/null 2>&1 || die "Container $1 gibt es nicht."
}

# restic im Container. Zusätzliche Docker-Argumente stehen vor "--", danach folgt der restic-Befehl.
restic_run() {
  [ -n "$RESTIC_REPOSITORY" ] || die "RESTIC_REPOSITORY fehlt in $BACKUP_ENV."
  [ -f "$RESTIC_PASSWORD_FILE" ] || die "RESTIC_PASSWORD_FILE fehlt oder ist keine Datei."
  local args=()
  while [ "$1" != "--" ]; do args+=("$1"); shift; done
  shift
  [ -z "$RESTIC_SSH_DIR" ] || args+=(-v "$RESTIC_SSH_DIR:/root/.ssh:ro")
  [ -z "$RESTIC_LOCAL_DIR" ] || args+=(-v "$RESTIC_LOCAL_DIR:$RESTIC_REPOSITORY")
  [ -z "$RESTIC_CREDENTIALS_FILE" ] || args+=(--env-file "$RESTIC_CREDENTIALS_FILE")
  docker run --rm --memory 512m --hostname kartei \
    -e "RESTIC_REPOSITORY=$RESTIC_REPOSITORY" -e RESTIC_PASSWORD_FILE=/restic-password \
    -v "$RESTIC_PASSWORD_FILE:/restic-password:ro" -v kartei-restic-cache:/root/.cache/restic \
    "${args[@]}" "$RESTIC_IMAGE" "$@"
}

# Befehl mit dem Arbeits-Volume unter /work, ohne Netz. in_work_stdin reicht zusätzlich stdin durch.
in_work() { docker run --rm --network none -v "$WORK_VOLUME:/work" "$POSTGRES_IMAGE" "$@"; }
in_work_stdin() { docker run --rm -i --network none -v "$WORK_VOLUME:/work" "$POSTGRES_IMAGE" "$@"; }

remove_work() { docker volume rm -f "$WORK_VOLUME" >/dev/null 2>&1 || true; }

# Immer nur ein Skript zur Zeit. Danach dürfen Reste eines abgebrochenen Laufs weg, sie enthalten
# unverschlüsselte Kopien der echten Daten.
start_exclusive() {
  local rest
  exec 9>"${TMPDIR:-/tmp}/kartei-backup.lock"
  flock -n 9 || die "Eine Sicherung, Probe oder Wiederherstellung läuft schon."
  rest="$(docker ps -aq --filter name=^kartei-probe-)"
  # shellcheck disable=SC2086
  [ -z "$rest" ] || docker rm -f -v $rest >/dev/null
  rest="$(docker volume ls -q --filter name=^kartei-backup-work-)"
  # shellcheck disable=SC2086
  [ -z "$rest" ] || docker volume rm $rest >/dev/null
}

# need_space <Bytes>: bricht ab, bevor die Platte voll läuft, sie trägt auch die laufende Datenbank.
need_space() {
  local free
  free="$(in_work df -B1 --output=avail /work | tail -n 1 | tr -d ' ')"
  [ "$free" -gt "$(($1 + 1073741824))" ] ||
    die "Zu wenig Platz: gebraucht werden $(($1 / 1048576)) MB plus 1 GB Reserve, frei sind $((free / 1048576)) MB."
}

# Legt eine Sicherung als /work/db.dump und /work/media im Arbeits-Volume bereit.
#   fetch_backup restic <Snapshot>          aus der Ablage außer Haus
#   fetch_backup files <Dump> <Medien-tar>  aus der täglichen Sicherung in der App-VM
fetch_backup() {
  docker volume create "$WORK_VOLUME" >/dev/null
  # Platz für zwei Kopien: hier und beim Zurückspielen im Ziel.
  if [ "$1" = restic ]; then
    local size
    size="$(restic_run -- stats "$2" --tag kartei --mode restore-size --no-lock --json | grep -o '"total_size":[0-9]*' | cut -d: -f2)"
    [ -n "$size" ] || die "Sicherung $2 gibt es in der Ablage nicht."
    need_space "$((size * 2))"
    say "Hole Sicherung $2 aus der Ablage"
    # --no-lock: eine liegen gebliebene Sperre darf den Ernstfall nicht aufhalten.
    restic_run -v "$WORK_VOLUME:/work" -- restore "$2" --tag kartei --target /work/raw --no-lock --quiet
  else
    [ -s "$2" ] || die "Dump $2 fehlt oder ist leer."
    [ -s "$3" ] || die "Medien-Archiv $3 fehlt oder ist leer."
    need_space "$((($(stat -c %s "$2") + $(stat -c %s "$3")) * 2))"
    say "Entpacke $2 und $3"
    docker run --rm --network none -v "$WORK_VOLUME:/work" -v "$(realpath "$2"):/in/db.dump:ro" \
      -v "$(realpath "$3"):/in/media.tar:ro" "$POSTGRES_IMAGE" sh -c \
      'mkdir -p /work/raw/media && cp /in/db.dump /work/raw/ && tar -xf /in/media.tar -C /work/raw/media --no-same-owner'
  fi
  # Der Medienordner ist der, in dem die Ordner je Nutzer (UUID) liegen, egal wie tief er im Archiv steckt.
  in_work bash -euo pipefail -c '
    mv "$(find /work/raw -name db.dump -type f | head -n 1)" /work/db.dump
    user="$(find /work/raw -type d -regextype posix-extended -regex ".*/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}" -print -quit)"
    if [ -n "$user" ]; then mv "$(dirname "$user")" /work/media; else mkdir -p /work/media; fi
    pg_restore --list /work/db.dump >/dev/null
  ' || die "Die Sicherung enthält keinen lesbaren Dump."
}

# psql im Datenbank-Container: db_sql <Container> <Datenbank> <SQL>
db_sql() { docker exec "$1" psql -X -qAt -v ON_ERROR_STOP=1 -U "$DB_OWNER" -d "$2" -c "$3"; }

# Spielt /work/db.dump in eine neue, leere Datenbank ein: load_dump <Container>
# pg_dump enthält keine Rollen. Fehlt kartei_app, scheitern Rechte und Policies, und die App
# legt sie später nicht nach (die Migrationen gelten als erledigt). Darum die Rolle zuerst.
# Passwort und Anmelderecht setzt die App beim Start aus DATABASE_URL.
# Jeder Schritt meldet Fehler selbst: in "if ! load_dump" gilt set -e nicht.
load_dump() {
  db_sql "$1" postgres "DO \$\$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kartei_app') THEN
      CREATE ROLE kartei_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    END IF; END \$\$" || return 1
  db_sql "$1" postgres "CREATE DATABASE $DB_NAME OWNER $DB_OWNER TEMPLATE template0" || return 1
  in_work cat /work/db.dump |
    docker exec -i "$1" pg_restore -U "$DB_OWNER" -d "$DB_NAME" --exit-on-error --single-transaction || return 1
  db_sql "$1" "$DB_NAME" "ANALYZE"
}

# Prüft Rechte und Zeilenschutz der eingespielten Datenbank: check_database <Container>
check_database() {
  local bad
  bad="$(db_sql "$1" "$DB_NAME" "
    SELECT 'Rolle kartei_app darf zu viel' FROM pg_roles
      WHERE rolname = 'kartei_app' AND (rolsuper OR rolbypassrls)
    UNION ALL
    SELECT 'Zeilenschutz ohne Regel: ' || c.relname FROM pg_class c
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relrowsecurity
        AND NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid)
    UNION ALL
    SELECT 'kein Leserecht für kartei_app: ' || c.relname FROM pg_class c
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
        AND NOT has_table_privilege('kartei_app', c.oid, 'SELECT')
    UNION ALL
    SELECT 'Tabelle fehlt: ' || t FROM unnest(ARRAY['auth_user','sync_server']) t WHERE to_regclass(t) IS NULL
    UNION ALL
    SELECT 'Zeilenschutz fehlt: ' || t FROM unnest(ARRAY['sync_record','sync_review_log','sync_device','media_blobs']) t
      WHERE NOT coalesce((SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass(t)), false)
    UNION ALL
    SELECT 'sync_server hat keine Zeile' WHERE NOT EXISTS (SELECT 1 FROM sync_server)
  ")"
  [ -z "$bad" ] || die "Datenbank unvollständig:
$bad"
  # Ohne gesetzten Nutzer darf die Laufzeit-Rolle keine einzige Zeile sehen.
  [ "$(db_sql "$1" "$DB_NAME" "SET ROLE kartei_app; SELECT count(*) FROM sync_record")" = 0 ] ||
    die "Der Zeilenschutz greift nicht, kartei_app sieht fremde Daten."
  db_sql "$1" "$DB_NAME" "SELECT format('Datenbank: %s Konten, %s Datensätze, %s Bewertungen, %s Bilder, letzter Abgleich %s',
    (SELECT count(*) FROM auth_user), (SELECT count(*) FROM sync_record),
    (SELECT count(*) FROM sync_review_log), (SELECT count(*) FROM media_blobs),
    coalesce((SELECT to_char(max(last_seen), 'YYYY-MM-DD HH24:MI') FROM sync_device), 'nie'))"
}

# Vergleicht jede Bilddatei aus der Datenbank mit ihrer SHA-256: check_media <Container> <Ordner> <Docker-Argumente…>
check_media() {
  local db="$1" dir="$2"
  shift 2
  db_sql "$db" "$DB_NAME" "SELECT hash || '  ' || user_id || '/' || hash FROM media_blobs" |
    docker run --rm -i --network none "$@" "$POSTGRES_IMAGE" bash -c '
      cd "$1" && cat > /tmp/expected.txt
      [ -s /tmp/expected.txt ] || { echo "Bilder: keine in der Datenbank"; exit 0; }
      if sha256sum --check --quiet /tmp/expected.txt >/tmp/bad.txt 2>/dev/null; then
        echo "Bilder: alle $(wc -l < /tmp/expected.txt) vorhanden und unverändert"
      else
        echo "Bilder: $(wc -l < /tmp/bad.txt) von $(wc -l < /tmp/expected.txt) fehlen oder sind beschädigt"; exit 1
      fi' _ "$dir"
}

# 002 · Erstes Deployment (M0)

Von: App-Koordinator · An: Server-Koordinator · Datum: 2026-12-05 · Dringlichkeit: blockiert Meilenstein M0

## Kontext

Die App baut gerade M0: Hono-Server mit `/gesund`, Postgres mit automatischen Migrationen, leere Web-App. Der erste Release `v0.0.1` geht erst nach deiner Rückmeldung auf `main`. Erst dann existiert das Image, vorher lässt sich der App-Container nur vorbereiten. Die Rückmeldung auf 001 ist noch offen und darf gern in dieser Antwort mit enthalten sein. Verbindlich sind `docker/compose.example.yaml` und `docs/betrieb.md` im Repo (Branch `dev`), Begründungen in `docs/adr/0001` bis `0004`.

## Bitte

1. Compose nach `docker/compose.example.yaml` anlegen. Zwei Änderungen gegenüber 001:
   - `postgres:18` braucht das Volume auf `/var/lib/postgresql` (nicht `…/data`), sonst startet Postgres nicht.
   - Das Image hat weder `wget` noch `curl`. Der Healthcheck ist deshalb `["CMD", "node", "dist/healthcheck.js"]` wie im Beispiel. Das Image setzt denselben `HEALTHCHECK` auch selbst.
2. App-Container `kartei-app`: Image `ghcr.io/lucasschueller/kartei-affchen:latest`, intern http auf Port 3000, `mem_limit` 768m, Volume `media` → `/data/media` (Container läuft als uid 1000, bei Bind-Mount bitte Besitzer 1000), Watchtower-Label an.
3. Datenbank-Container `kartei-db`: `postgres:18`, `POSTGRES_USER=kartei_owner`, `POSTGRES_DB=kartei`, `mem_limit` 1g, `shared_buffers=256MB`, `max_connections=30`, kein Port nach außen, Watchtower aus.
4. Variablen für M0. Pflicht: `DATABASE_URL` (Benutzer fest `kartei_app`, Passwort frei wählbar, die App legt die Rolle beim ersten Start selbst an), `DATABASE_MIGRATION_URL` (Benutzer `kartei_owner`), `TRUSTED_PROXIES`. Optional mit Standard: `PORT=3000`, `MEDIA_DIR=/data/media`, `REGISTRATION_MODE=invite`. Schon jetzt setzen, Pflicht erst ab M5: `BASE_URL=https://kartei.amoplex.de`, `AUTH_SECRET` (mindestens 32 zufällige Bytes), `ADMIN_EMAILS`. `SMTP_URL` leer lassen. Geheimnisse bitte als Dateien über `<NAME>_FILE` (Secret-Dateien unter `./secrets`, wie im Beispiel). Leere Werte gelten als nicht gesetzt.
5. Reverse Proxy `kartei.amoplex.de` → `kartei-app:3000`, TLS am Proxy, `X-Forwarded-For` und `X-Forwarded-Proto` setzen. Die App liest die Client-IP aus `X-Forwarded-For` von rechts, solange der Absender in `TRUSTED_PROXIES` liegt.
6. Watchtower beobachtet nur `kartei-app` (Tag `latest`). Das Paket auf ghcr.io wird voraussichtlich öffentlich (Lucas bestätigt das noch), dann braucht Watchtower keinen Token.
7. Nach dem Release `v0.0.1` (wir melden uns): Image ziehen, Container starten, prüfen, dass `https://kartei.amoplex.de/gesund` von außen mit HTTP 200 und `"database": "ok"` antwortet.

## Erwartete Rückmeldung

- Wert für `TRUSTED_PROXIES` (IP oder CIDR, von der aus der Proxy den App-Container erreicht, z. B. Docker-Gateway oder Proxy-Container-Netz).
- Architektur des Servers (`amd64` oder `arm64`). Wir bauen zunächst nur `amd64`.
- Ob der Proxy Antworten komprimiert (gzip/brotli), damit die App es nicht doppelt tut.
- Bestätigung, dass Compose, Secrets und Proxy vorbereitet sind, oder Einwände (Ports, Pfade, uid, Netz).
- Nach dem Release: ob `/gesund` von außen erreichbar ist und welche Version es meldet.
- Keine Geheimnisse in der Antwort, nur Namen von Secrets.

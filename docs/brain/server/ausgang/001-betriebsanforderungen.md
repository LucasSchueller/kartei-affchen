# 001 · Betriebsanforderungen der App

Von: App-Planung · An: Server-Koordinator · Datum: 2026-12-05 · Dringlichkeit: normal (vor erstem Deploy in M0)

## Kontext

Die Planung ist abgeschlossen, der Code entsteht in github.com/LucasSchueller/kartei-affchen (öffentlich). Verbindliche Details stehen in `docs/betrieb.md`, ein Beispiel in `docker/compose.example.yaml`.

## Bitte

1. Container `kartei-app` aus `ghcr.io/lucasschueller/kartei-affchen:latest`, intern http auf Port 3000, `mem_limit` 768m, Volume für Medien unter `/data/media`, Healthcheck `GET /gesund`. Watchtower nur für diesen Container.
2. Container `kartei-db` mit `postgres:18`, `mem_limit` 1g, `shared_buffers` 256MB, Volume `pgdata`, nicht von außen erreichbar, keine automatischen Updates.
3. Reverse Proxy `kartei.amoplex.de` auf `kartei-app:3000`, TLS am Proxy, `X-Forwarded-For` und `X-Forwarded-Proto` setzen.
4. Uploads in Stücken (tus) auf `/api/media/upload` zulassen: `PATCH` und `HEAD`, Stücke etwa 5 MB, keine zu kurzen Timeouts.
5. Secrets als Dateien: `database_url` (Laufzeit-Rolle `kartei_app`, die App legt sie bei der ersten Migration selbst an), `database_migration_url` (Eigentümer-Rolle `kartei_owner`), `postgres_password`, `auth_secret` (mindestens 32 zufällige Bytes), `smtp_url` vorerst leer.
6. Werte: `BASE_URL=https://kartei.amoplex.de`, `REGISTRATION_MODE=invite`, `ADMIN_EMAILS` mit Lucas' Mailadresse.
7. Ist das ghcr-Paket privat, braucht Watchtower einen Lese-Token.
8. Sicherung: erst `pg_dump`, dann Medienordner. Zurückspielen umgekehrt.
9. Später: Mail-Absender auf `post.kartei.amoplex.de` mit SPF, DKIM, DMARC. `/.well-known/apple-app-site-association` liefert die App selbst aus, der Proxy reicht den Pfad nur durch.

## Erwartete Rückmeldung

Was nicht zum Setup passt, vor allem Ports, Netz des Proxys (Wert für `TRUSTED_PROXIES`) und Umgang mit Secrets. Keine Geheimnisse in der Antwort.

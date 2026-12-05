# Betrieb

Was der Server braucht, um Kartei-Äffchen zu betreiben. Ausführliche Begründungen stehen in `docs/konzept.md` Abschnitt 9. Diese Datei wird bei jeder neuen Umgebungsvariable oder Betriebsänderung mitgepflegt.

## Container

| Dienst       | Image                                          | Intern                         | Speichergrenze | Volume                           |
| ------------ | ---------------------------------------------- | ------------------------------ | -------------- | -------------------------------- |
| `kartei-app` | `ghcr.io/lucasschueller/kartei-affchen:latest` | http auf Port 3000             | 768 MB         | `media` → `/data/media`          |
| `kartei-db`  | `postgres:18`                                  | Port 5432, nur im Compose-Netz | 1 GB           | `pgdata` → `/var/lib/postgresql` |

Nur `kartei-app` wird vom Reverse Proxy angesprochen (`kartei.amoplex.de` → Port 3000, TLS am Proxy). Watchtower aktualisiert nur `kartei-app`.

## Image-Tags, Deployment und Rollback

Der Workflow `.github/workflows/release.yml` läuft bei Push auf `main` und manuell. Er pusht nach grünem Smoke-Test genau das getestete Image mit drei Tags, `latest` zuletzt: `sha-<7 Zeichen>`, `<version>` (aus `package.json`) und `latest`. Watchtower beobachtet `latest`. Ein manueller Lauf pusht nie. Die Version in `/gesund` lautet `<version>+<sha7>`.

Rollback: im Compose-File auf dem Server das Image von `:latest` auf ein älteres `:sha-<kurz>` (oder `:<version>`) setzen und `docker compose up -d kartei-app` ausführen. Das ist wegen „erweitern, dann aufräumen“ (ADR 0002) mit der migrierten Datenbank verträglich. Watchtower dabei für `kartei-app` pausieren, sonst holt es wieder `latest`. Danach den Fehler auf einem Feature-Branch beheben und über `dev` neu releasen.

## Pfade

| Pfad                                      | Zweck                                                                           |
| ----------------------------------------- | ------------------------------------------------------------------------------- |
| `/`                                       | Web-App (PWA)                                                                   |
| `/api/*`                                  | Schnittstellen (Auth, Sync, Medien, Export)                                     |
| `/gesund`                                 | Gesundheitsprüfung, liefert Status, Datenbank erreichbar, freien Platz, Version |
| `/.well-known/apple-app-site-association` | für Passkeys in der späteren iOS-App                                            |

Der Proxy muss große Uploads in Stücken zulassen (tus, Stücke von etwa 5 MB, Methode `PATCH` und `HEAD` auf `/api/media/upload`) und `X-Forwarded-For` sowie `X-Forwarded-Proto` setzen.

## Umgebungsvariablen

Jede Variable mit Geheimnis kann auch als `<NAME>_FILE` mit Pfad zu einer Datei gesetzt werden.

| Variable                                   | Pflicht        | Standard      | Bedeutung                                                                    |
| ------------------------------------------ | -------------- | ------------- | ---------------------------------------------------------------------------- |
| `PORT`                                     | nein           | `3000`        | interner HTTP-Port                                                           |
| `BASE_URL`                                 | ab M5          |               | öffentliche Adresse, z. B. `https://kartei.amoplex.de`                       |
| `DATABASE_URL`                             | ja             |               | Laufzeit-Rolle `kartei_app` (Name fest), ohne Superuser und ohne `BYPASSRLS` |
| `DATABASE_MIGRATION_URL`                   | ja             |               | Eigentümer-Rolle, nur für Migrationen beim Start                             |
| `AUTH_SECRET`                              | ab M5          |               | mindestens 32 zufällige Bytes                                                |
| `TRUSTED_PROXIES`                          | ja             |               | IPs oder CIDR-Netze, kommagetrennt, deren `X-Forwarded-For` vertraut wird    |
| `REGISTRATION_MODE`                        | nein           | `invite`      | `invite` oder `open`                                                         |
| `ADMIN_EMAILS`                             | ab M5          |               | kommagetrennte Mailadressen mit Admin-Rechten                                |
| `MEDIA_DIR`                                | nein           | `/data/media` | Ablage der Mediendateien, `/gesund` meldet den freien Platz dort             |
| `SMTP_URL`                                 | nein           | leer          | ohne Wert zeigt der Admin-Bereich Einladungs- und Reset-Links zum Kopieren   |
| `MAIL_FROM`                                | wenn SMTP      |               | Absender, z. B. `Kartei-Äffchen <noreply@post.kartei.amoplex.de>`            |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | nein (ab v0.2) |               | Login mit Google                                                             |

Leere Werte (auch leere Secret-Dateien) gelten als nicht gesetzt. Optionale Variablen werden geprüft, sobald sie gesetzt sind. `APP_VERSION` setzt das Image selbst. Einzelheiten in `docs/adr/0003-server-konfiguration-gesundheit.md`.

## Lokale Entwicklung und Prüfung

- `docker/compose.dev.yaml`: Postgres 18 auf `127.0.0.1:54329` (Datenbank `kartei_dev`, Benutzer und Passwort `postgres`, nur lokal) und Mailpit (Weboberfläche `127.0.0.1:8025`, SMTP `1025`). Kein App-Container.
- `pnpm verify` ([ADR 0004](adr/0004-ci-release-dateien.md)): Format, Lint, Typen, Unit-Tests, Integrationstests (inklusive Migrationstest), Build, danach Image bauen und Smoke-Test. Ist `TEST_DATABASE_URL` nicht gesetzt, startet das Skript Postgres aus `compose.dev.yaml`. `pnpm verify --no-docker` lässt Image und Smoke-Test aus.
- `pnpm smoke` (`scripts/smoke.sh [--image <ref>]`): baut `kartei-affchen:local`, startet `docker/compose.ci.yaml` (App plus Postgres, Geheimnisse zufällig pro Lauf und als `_FILE`-Secrets), führt `pnpm test:e2e` mit `E2E_BASE_URL=http://127.0.0.1:3000` aus, startet die App ein zweites Mal (Migrationen erneut) und räumt auf.
- Playwright braucht Chromium. Lokal vorhandener Browser: `PLAYWRIGHT_CHROMIUM_PATH=<Pfad zu chrome>`, sonst `pnpm exec playwright install chromium`.
- Hinter einem TLS-abfangenden Proxy: `DOCKER_BUILD_ARGS="--network host --secret id=ca,src=<ca-bundle.crt>"` setzen (das Dockerfile liest das optionale Secret `ca`, es landet nicht im Image).
- Einstieg des Images ist `node dist/main.js`. Beim Start laufen zuerst die Migrationen (`DATABASE_MIGRATION_URL`), erst danach lauscht der Server. Schlägt das fehl, endet der Prozess mit Code 1 und ohne Zugangsdaten im Log.

## Datenbank-Rollen

- `kartei_owner` besitzt Schema und Tabellen und führt Migrationen aus.
- `kartei_app` ist die Laufzeit-Rolle mit Lese- und Schreibrechten, ohne `BYPASSRLS`. Row Level Security trennt die Nutzer.
- Die App legt `kartei_app` bei der ersten Migration an, falls sie fehlt, und übernimmt Name und Passwort aus `DATABASE_URL`. Auf dem Server muss also nur `kartei_owner` über die Postgres-Umgebung angelegt werden.

## Sicherung und Wiederherstellung

- **Sichern:** zuerst `pg_dump` der Datenbank, danach den Medienordner kopieren. Mediendateien sind unveränderlich und nach ihrem SHA-256 benannt, deshalb ist diese Reihenfolge immer konsistent. Überzählige Dateien schaden nicht.
- **Zurückspielen:** zuerst Medien, dann Datenbank. Danach erkennen die Geräte über `instance_id` und Server-Nummer einen älteren Stand und bieten die Wiederherstellung vom Gerät an (Konzept 9.5).

## Ausfälle

Der Server darf Stunden bis Tage ausfallen. Die Geräte arbeiten ohne Server weiter und gleichen danach automatisch ab.

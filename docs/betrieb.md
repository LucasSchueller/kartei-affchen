# Betrieb

Was der Server braucht, um Kartei-Äffchen zu betreiben. Ausführliche Begründungen stehen in `docs/konzept.md` Abschnitt 9. Diese Datei wird bei jeder neuen Umgebungsvariable oder Betriebsänderung mitgepflegt.

## Container

| Dienst | Image | Intern | Speichergrenze | Volume |
|---|---|---|---|---|
| `kartei-app` | `ghcr.io/lucasschueller/kartei-affchen:latest` | http auf Port 3000 | 768 MB | `media` → `/data/media` |
| `kartei-db` | `postgres:18` | Port 5432, nur im Compose-Netz | 1 GB | `pgdata` → `/var/lib/postgresql` |

Nur `kartei-app` wird vom Reverse Proxy angesprochen (`kartei.amoplex.de` → Port 3000, TLS am Proxy). Watchtower aktualisiert nur `kartei-app`.

## Server-Setup (Stand 2026-12-05)

* **Host:** Strato, Deutschland. Eigene VM mit Debian 13 und Docker Compose, Architektur `amd64`. Die App läuft in einer eigenen VM im internen Netz.
* **Reverse Proxy:** NPMplus auf einem eigenen Rechner, nicht auf der App-VM. Das Compose-Netz reicht dafür nicht, der Proxy erreicht die App über das interne Netz.
* **Port:** Der App-Port wird auf der internen IP der App-VM veröffentlicht (`<interne IP der App-VM>:3000:3000`, nicht `127.0.0.1`). In der VM ist er per Firewall nur für die IP des Proxys offen. Proxy-Ziel: `http://<interne IP der App-VM>:3000`.
* **Vor dem Proxy** liegt nichts weiter (Cloudflare nur als DNS). `X-Forwarded-For` hat also genau eine vertraute Stufe, die IP des Proxys.
* **Proxy-Host** für `kartei.amoplex.de`: Force HTTPS, HSTS (2 Jahre), Let's-Encrypt-Zertifikat, `client_max_body_size 16m`, `proxy_request_buffering off` (tus-Stücke von ca. 5 MB), `proxy_read_timeout 300s`.
* **Kompression:** macht der Proxy (brotli, gzip). Die App komprimiert nicht.
* **Watchtower:** `ghcr.io/nicholas-fedor/watchtower:1.23.0` (Fork, Label `com.centurylinklabs.watchtower.enable` bleibt gültig). Prüft alle 5 Minuten, aktualisiert nur Container mit diesem Label. `kartei-db` ist ausgenommen.
* **Geheimnisse:** Dateien unter `./secrets`, übergeben als `<NAME>_FILE`. `smtp_url` ist eine leere Datei.

## Image-Tags, Deployment und Rollback

Der Workflow `.github/workflows/release.yml` läuft bei Push auf `main` und manuell. Er pusht nach grünem Smoke-Test genau das getestete Image mit drei Tags, `latest` zuletzt: `sha-<7 Zeichen>`, `<version>` (aus `package.json`) und `latest`. Watchtower beobachtet `latest`. Ein manueller Lauf pusht nie. Die Version in `/gesund` lautet `<version>+<sha7>`.

Rollback: im Compose-File auf dem Server das Image von `:latest` auf ein älteres `:sha-<kurz>` (oder `:<version>`) setzen und `docker compose up -d kartei-app` ausführen. Das ist wegen „erweitern, dann aufräumen“ (ADR 0002) mit der migrierten Datenbank verträglich. Watchtower dabei für `kartei-app` pausieren, sonst holt es wieder `latest`. Danach den Fehler auf einem Feature-Branch beheben und über `dev` neu releasen.

Fehlstart: Watchtower aktualisiert ohne Freigabe, und ein Start, der fehlschlägt (etwa wegen einer neuen Pflichtvariable oder einer fehlerhaften Migration), lässt die App stehen. Der alte Container bleibt dabei nicht erhalten. Der Rückweg ist dann das Setzen von `:sha-<kurz>` des letzten guten Stands, und das braucht einen Eingriff auf dem Server.

## Pfade

| Pfad | Zweck |
|---|---|
| `/` | Web-App (PWA) |
| `/api/*` | Schnittstellen (Auth, Sync, Medien, Export) |
| `/gesund` | Gesundheitsprüfung, liefert Status, Datenbank erreichbar, freien Platz, Version |
| `/.well-known/apple-app-site-association` | für Passkeys in der späteren iOS-App |

Der Proxy muss große Uploads in Stücken zulassen (tus, Stücke von etwa 5 MB, Methode `PATCH` und `HEAD` auf `/api/media/upload`) und `X-Forwarded-For` sowie `X-Forwarded-Proto` setzen.

## Umgebungsvariablen

Jede Variable mit Geheimnis kann auch als `<NAME>_FILE` mit Pfad zu einer Datei gesetzt werden.

| Variable | Pflicht | Standard | Bedeutung |
|---|---|---|---|
| `PORT` | nein | `3000` | interner HTTP-Port |
| `BASE_URL` | Stufe 2 (siehe unten) | | öffentliche Adresse, z. B. `https://kartei.amoplex.de`. Der Server setzt sie auch vor das Bild der Linkvorschau |
| `DATABASE_URL` | ja | | Laufzeit-Rolle `kartei_app` (Name fest), ohne Superuser und ohne `BYPASSRLS` |
| `DATABASE_MIGRATION_URL` | ja | | Eigentümer-Rolle, nur für Migrationen beim Start |
| `AUTH_SECRET` | Stufe 2 | | Geheimnis (auch `AUTH_SECRET_FILE`), mindestens 32 zufällige Zeichen. Signiert die Sitzungs-Cookies und liefert den Schlüssel für Zähler und Sperren, siehe Abschnitt „Konten“ |
| `TRUSTED_PROXIES` | ja | | IPs oder CIDR-Netze, kommagetrennt, deren `X-Forwarded-For` vertraut wird. Auf dem Server nur die IP des Proxys |
| `LOG_LEVEL` | nein | `info` | `debug`, `info`, `warn` oder `error`; ungültige Werte verhindern den Start. Mit `warn` entfallen die Zugriffszeilen |
| `ACCOUNTS_ENABLED` | nein | `false` | `true` schaltet Konten ein, aber nur zusammen mit `BASE_URL`, `AUTH_SECRET` und `ADMIN_EMAILS`. Sonst antworten `/api/auth/*` und `/api/admin/*` mit 503 `auth_unconfigured`, und `/gesund` meldet `accounts: false`. Kein Geheimnis. Siehe [Konten](konten.md) |
| `CONNECTOR_ENABLED` | nein | `true` | `false` schaltet den [Konnektor für Claude](konnektor.md) ab: `/mcp`, `/oauth/*` und die Metadaten unter `/.well-known/` antworten mit 404. Wirkt nur bei aktiven Konten. Kein Geheimnis |
| `REGISTRATION_MODE` | nein | `invite` | `invite` oder `open` |
| `ADMIN_EMAILS` | Stufe 2 | | kommagetrennte Mailadressen mit Admin-Rechten |
| `MEDIA_DIR` | nein | `/data/media` | Ablage der Mediendateien, `/gesund` meldet den freien Platz dort |
| `MEDIA_MAX_FILE_MB` | nein | `32` | größte einzelne Mediendatei in MB (ganze Zahl ab 1), wird als `Tus-Max-Size` gemeldet; ungültige Werte verhindern den Start ([ADR 0018](adr/0018-medien-sync.md)) |
| `MEDIA_QUOTA_MB` | nein | `2048` | Speicher je Nutzer für Medien in MB (fertige Dateien plus offene Uploads), `0` = ohne Grenze; ungültige Werte verhindern den Start |
| `EXAMPLES_DIR` | nein | leer | Ordner mit Beispielstapeln (`*.lernpaket`), absoluter Pfad, nur lesend nötig. Angemeldete Nutzer können sie auf der Import-Seite importieren, der Dateiname ohne Endung ist der angezeigte Name. Dateien lassen sich ohne Neustart tauschen. Leer oder Ordner fehlt: kein Angebot ([ADR 0025](adr/0025-beispielstapel.md)) |
| `SMTP_URL` | nein | leer | Geheimnis (auch `SMTP_URL_FILE`). Ohne Wert zeigt der Admin-Bereich Einladungs- und Reset-Links zum Kopieren |
| `MAIL_FROM` | wenn SMTP | | Absender, z. B. `Kartei-Äffchen <noreply@post.kartei.amoplex.de>` |
| `LEGAL_IMPRINT`, `LEGAL_PRIVACY` | nein | leer | Markdown-Texte für Impressum und Datenschutz, höchstens 64 KB je Text; auf dem Server als `LEGAL_IMPRINT_FILE` und `LEGAL_PRIVACY_FILE` (in `compose.example.yaml` auskommentiert: erst aktivieren, wenn die Dateien existieren, sonst startet der Stack nicht). Fehlen sie bei `https://`-`BASE_URL`, warnt der Start mit `legal.missing` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | nein | | Anmeldung mit Google ([ADR 0020](adr/0020-passkeys-und-google.md)); beide auch als `_FILE` (das Secret ist ein Geheimnis). Nur wenn beide gesetzt sind, ist Google an (`/api/auth/meta`: `google: true`); fehlt eins, startet der Server ohne Google und loggt es. Redirect-URI für die Google Cloud Console: `<BASE_URL>/api/auth/ba/callback/google`. Passkeys brauchen keine Einstellung, hängen aber am Host aus `BASE_URL` |

Leere Werte (auch leere Secret-Dateien) gelten als nicht gesetzt. Optionale Variablen werden geprüft, sobald sie gesetzt sind. `APP_VERSION` setzt das Image selbst. Einzelheiten in `docs/adr/0003-server-konfiguration-gesundheit.md`.

**Pflicht in zwei Stufen:** „Stufe 1“ gilt ab dem ersten Release mit Konten: die Variablen sind optional, ohne sie (oder ohne `ACCOUNTS_ENABLED=true`) bleiben Konten aus. „Stufe 2“ ist ein eigenes, vorher angekündigtes Release (K9b), das `BASE_URL`, `AUTH_SECRET` und `ADMIN_EMAILS` zur Startbedingung macht.

**Konten in zwei Stufen** ([ADR 0012](adr/0012-konten-und-anmeldung.md)): Fehlt eine der drei Variablen `BASE_URL`, `AUTH_SECRET`, `ADMIN_EMAILS`, startet die App trotzdem und schreibt `warn auth.disabled` mit den fehlenden Namen (nie Werten). Konten sind dann aus. Auch bei vollständigen Variablen bleiben sie aus, solange `ACCOUNTS_ENABLED=true` fehlt (`warn accounts.off`): ein Release schaltet Konten erst nach ausdrücklicher Freigabe ein. Erst ein späteres, vorher angekündigtes Release macht die drei zur Startbedingung. Weitere Hinweise beim Start (`warn`, nur Namen): `legal.missing`, `registration.open_without_mail` (`REGISTRATION_MODE=open` ohne `SMTP_URL`).

**Erster Admin und Notfälle per Kommandozeile** (siehe [Konten](konten.md)): Mit gesetzten `BASE_URL`, `AUTH_SECRET` und `ADMIN_EMAILS` und einmal gestartetem Server (Datenbank migriert) legt `docker exec <container> node dist/cli.js invite <email>` eine Einladung an und druckt nur den Link; das geht auch, solange `ACCOUNTS_ENABLED` noch fehlt. Ebenso `reset-link <email>` (Link zum Zurücksetzen ohne Mail) und `unlock <email>` (Sperre aufheben). Der Wartungslauf (abgelaufene Sitzungen, Zähler, Medienreste) startet automatisch bei aktiven Konten.

## Konten

Ausführlich in [Konten](konten.md), Entscheidungen in [ADR 0012](adr/0012-konten-und-anmeldung.md). Hier nur, was der Betreiber tun muss.

* **Konten live schalten.** `BASE_URL`, `AUTH_SECRET` und `ADMIN_EMAILS` setzen und `ACCOUNTS_ENABLED=true`, dann den Container neu erstellen (`docker compose up -d kartei-app`). Zurück geht es mit `ACCOUNTS_ENABLED=false`: die Routen antworten wieder mit 503, die Daten bleiben erhalten. Prüfen: `/gesund` zeigt `"accounts":true`.
* **Erster Admin.** Nach dem ersten Start (Datenbank migriert) und mit `ADMIN_EMAILS` gesetzt: `docker exec kartei-app node dist/cli.js invite <adresse>`. Die Adresse muss in `ADMIN_EMAILS` stehen. Der Befehl druckt nur den Einladungslink (7 Tage gültig), den der Betreiber weitergibt. Das geht schon, bevor `ACCOUNTS_ENABLED=true` gesetzt ist. Weitere Personen lädt der Admin in der Web-App unter Einstellungen, Verwaltung ein.
* **Entsperren.** Nach 10 Fehlversuchen sperrt der Server das Konto (höchstens 60 Minuten, hebt sich selbst auf). Sofort aufheben: Admin-Bereich („Entsperren“) oder `docker exec kartei-app node dist/cli.js unlock <adresse>`.
* **Passwort zurücksetzen ohne Mail.** Ohne `SMTP_URL` verschickt der Server nichts. Der Admin erzeugt im Admin-Bereich einen Reset-Link („Reset-Link“) und gibt ihn weiter, für Admin-Konten (sie lassen sich nicht über die Web-App zurücksetzen) per `docker exec kartei-app node dist/cli.js reset-link <adresse>`. Der Link gilt 30 Minuten und beendet beim Einlösen alle Sitzungen.
* **`AUTH_SECRET` wechseln.** Alle Personen sind danach abgemeldet (die Cookies sind mit dem Geheimnis signiert), und alle Zähler und Sperren fangen neu an (ihre Schlüssel stammen aus dem Geheimnis). Passwörter, Konten, offene Einladungen und lokale Daten auf den Geräten bleiben unberührt. Ein zu kurzes oder fehlendes Geheimnis schaltet Konten ab (`warn auth.disabled`).
* **Sicherungen enthalten jetzt Passwort-Hashes (Argon2id) und Sitzungen.** Sie sind wie die Datenbank selbst zu schützen: unverschlüsselt nur im selben Rechenzentrum (siehe Sicherung). Wer eine Sicherung zurückspielt, stellt auch den damaligen Stand der Konten und Sitzungen wieder her: nach dem Löschen eines Kontos würde eine ältere Sicherung es zurückbringen.
* **Rechtstexte.** Impressum und Datenschutzerklärung liegen als Dateien nur auf dem Server (`LEGAL_IMPRINT_FILE`, `LEGAL_PRIVACY_FILE`). Vorlagen unter `docs/vorlagen/`.
* **Prüfung vor jedem Release.** Der Smoke-Test (`pnpm smoke`, in CI im Workflow) startet das Image mit `ACCOUNTS_ENABLED=true`, legt den ersten Admin per `docker exec … cli.js invite` an und spielt im Browser den ganzen Ablauf durch (Einladung, Registrierung, Abmelden, Sitzungsliste, Konto löschen), ohne Konsolenfehler und ohne Verletzung der Content-Security-Policy. Danach startet er das vorige Release gegen dieselbe Datenbank (Rollback-Prüfung, ADR 0004 Nachtrag).

## Konnektor für Claude

* **Proxy.** `/mcp`, `/oauth/*` und `/.well-known/oauth-*` gehören ohne Zusatzanmeldung und ohne Zwischenspeichern zur App. `Authorization` und `WWW-Authenticate` bleiben unverändert, der Body auf `/mcp` darf 1 MB groß sein. Die Anfragen kommen von Anthropic aus `160.79.104.0/21`, nicht vom Gerät der Person.
* **Abschalten.** `CONNECTOR_ENABLED=false` und Container neu erstellen. Verbindungen und offene Vorschläge bleiben gespeichert.
* **Protokoll.** Gescheiterte Werkzeugaufrufe stehen als `connector.tool_failed` im Log, ohne Inhalte und Tokens.

## Sicherheit der Schnittstelle

* Schreibende Anfragen (`POST`, `PUT`, `PATCH`, `DELETE`) unter `/api/*` brauchen einen `Origin`, der dem Origin von `BASE_URL` entspricht, oder ohne `Origin` den Header `Sec-Fetch-Site: same-origin`; sonst 403 `csrf`. Mit Body muss der `Content-Type` auf der Positivliste des Pfads stehen (Standard `application/json`, später `/api/media/upload` nur `application/offset+octet-stream` für tus), sonst 415. `Authorization` gilt nie als Sitzung. Bearer-Anfragen ohne Cookie sind ausgenommen. Ohne `BASE_URL` gilt nur der `Sec-Fetch-Site`-Weg.
* `/api/auth/*` und `/api/admin/*` nehmen höchstens 16 KB Body an (413).
* HTML-Antworten tragen `Content-Security-Policy` (nur eigene Quellen, keine Einbettung; `blob:` und `data:` für Bilder, `blob:` für Worker, `'wasm-unsafe-eval'` für sql.js) und `X-Frame-Options: DENY`, `/api/*` trägt `Cache-Control: no-store`.
* Kommt ein `X-Forwarded-For` von einem Absender außerhalb von `TRUSTED_PROXIES`, schreibt der Server einmal pro Prozess `warn proxy.untrusted_forwarded_for` ohne Adresse. Das deutet auf eine falsche `TRUSTED_PROXIES`-Einstellung.
* Datenbankfehler (`Failed query: …`) werden ohne SQL und Parameter geloggt.

Neue Pflichtvariablen werden dem Server-Koordinator mindestens einen Release vorher angekündigt. Watchtower aktualisiert ohne Freigabe, ein Image ohne die neue Variable würde die App sonst sofort lahmlegen.

## Logs

Der Server schreibt JSON-Zeilen nach stdout (`docker logs kartei-app`), eine pro Ereignis:

```json
{"t":"2026-12-05T12:00:00.000Z","level":"info","scope":"server","msg":"request","fields":{"reqId":"0194f0c2-7a3b-7c1d-8e2f-5a6b7c8d9e0f","method":"GET","route":"/api/*","status":404,"ms":3}}
```

* `fields.reqId` entspricht dem Antwort-Header `X-Request-Id`; Fehlerantworten (500) enthalten sie als `requestId`. Ein eingehender `X-Request-Id` (8 bis 128 Zeichen aus `A-Za-z0-9._-`) wird nur von Absendern aus `TRUSTED_PROXIES` übernommen, sonst vergibt der Server eine UUIDv7.
* Protokolliert werden nie Query-Strings, Header, Cookies, Bodies oder Zugangsdaten (auch nicht in `DATABASE_URL`). `/gesund` erzeugt keine Zugriffszeilen.
* Unerwartete Fehler erscheinen mit `"level":"error"`, `"msg":"unhandled request error"` und dem Objekt `err` (`name`, gekürzte `message`, `stack`) auf oberster Ebene neben `fields`. `route` ist das Routenmuster (z. B. `/boom/:id`), bei unbekannten Pfaden der Pfad ohne Query.
* Ist die Datenbank weg, antwortet die App mit 503 `unavailable`, bei voller Platte mit 507 `storage_full`. Bricht Postgres eine Verbindung ab (etwa beim Neustart), steht `database.connection_lost` im Log, und die App läuft weiter. Bei einem nicht abgefangenen Fehler schreibt sie eine Zeile und endet mit Code 1, der Container startet dann neu.
* Die Client-IP steht bewusst nicht im Zugriffslog.
* Auf dem Server werden die Container-Logs auf 3 × 10 MB rotiert. `LOG_LEVEL=debug` nur vorübergehend setzen.

## Lokale Entwicklung und Prüfung

* `docker/compose.dev.yaml`: Postgres 18 auf `127.0.0.1:54329` (Datenbank `kartei_dev`, Benutzer und Passwort `postgres`, nur lokal) und Mailpit (Weboberfläche `127.0.0.1:8025`, SMTP `1025`). Kein App-Container.
* `pnpm verify` ([ADR 0004](adr/0004-ci-release-dateien.md)): Format, Lint, Typen, Unit-Tests, Integrationstests (inklusive Migrationstest), Build, danach Image bauen und Smoke-Test. Ist `TEST_DATABASE_URL` nicht gesetzt, startet das Skript Postgres aus `compose.dev.yaml`. `pnpm verify --no-docker` lässt Image und Smoke-Test aus.
* `pnpm smoke` (`scripts/smoke.sh [--image <ref>]`): baut `kartei-affchen:local`, startet `docker/compose.ci.yaml` (App plus Postgres, Geheimnisse zufällig pro Lauf und als `_FILE`-Secrets), führt `pnpm test:e2e` mit `E2E_BASE_URL=http://127.0.0.1:3000` aus, startet die App ein zweites Mal (Migrationen erneut) und räumt auf.
* Playwright braucht Chromium. Lokal vorhandener Browser: `PLAYWRIGHT_CHROMIUM_PATH=<Pfad zu chrome>`, sonst `pnpm exec playwright install chromium`.
* Hinter einem TLS-abfangenden Proxy: `DOCKER_BUILD_ARGS="--network host --secret id=ca,src=<ca-bundle.crt>"` setzen (das Dockerfile liest das optionale Secret `ca`, es landet nicht im Image).
* Einstieg des Images ist `node dist/main.js`. Beim Start laufen zuerst die Migrationen (`DATABASE_MIGRATION_URL`), erst danach lauscht der Server. Schlägt das fehl, endet der Prozess mit Code 1 und ohne Zugangsdaten im Log.

## Datenbank-Rollen

* `kartei_owner` besitzt Schema und Tabellen und führt Migrationen aus.
* `kartei_app` ist die Laufzeit-Rolle mit Lese- und Schreibrechten, ohne `BYPASSRLS`. Row Level Security trennt die Nutzer.
* Die App legt `kartei_app` bei der ersten Migration an, falls sie fehlt, und übernimmt Name und Passwort aus `DATABASE_URL`. Auf dem Server muss also nur `kartei_owner` über die Postgres-Umgebung angelegt werden.

## Sicherung und Wiederherstellung

* **Sichern:** zuerst `pg_dump` der Datenbank, danach den Medienordner kopieren. Mediendateien sind unveränderlich und nach ihrem SHA-256 benannt, deshalb ist diese Reihenfolge immer konsistent. Überzählige Dateien schaden nicht.
* **Auf dem Server:** täglich um 03:40 erst `pg_dump` der Datenbank `kartei` im Custom-Format, dann ein tar des Volumes `media`. Aufbewahrung 14 Tage in der App-VM. Zusätzlich das nächtliche VM-Backup des Hosts (3 Stände).
* **Zurückspielen, im Ernstfall:** [Wiederherstellung](wiederherstellung.md), Schritt für Schritt. Nie nur `pg_restore` in einen leeren Server laufen lassen: Ohne die Rolle `kartei_app` fehlen danach alle Rechte und Regeln, und `/gesund` meldet trotzdem `ok`.
* **Skripte** in `docker/backup/` ([ADR 0035](adr/0035-sicherung-ausser-haus.md)): `backup.sh` sichert verschlüsselt außer Haus, `restore.sh` spielt zurück, `verify.sh` probiert eine Sicherung in Wegwerf-Containern aus. Einstellungen in `backup.env` (Vorlage `backup.env.example`).
* **Außer Haus:** vorbereitet und getestet, es fehlen Speicherort und Zugang. Bis dahin liegen alle Sicherungen unverschlüsselt im selben Rechenzentrum.
* **Übung:** `pnpm drill` baut einen Server auf, sichert, zerstört ihn, spielt zurück und prüft Anmeldung und Abgleich mit zwei Browsern. Läuft in `pnpm verify` mit, in GitHub Actions nicht. Mit echten Sicherungen vom Server ist noch nichts geprobt (Nachricht 020).

## Ausfälle

Der Server darf Stunden bis Tage ausfallen. Die Geräte arbeiten ohne Server weiter und gleichen danach automatisch ab.

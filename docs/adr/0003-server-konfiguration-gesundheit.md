# 0003 · Server-Konfiguration, Client-IP, `/gesund` und Auslieferung der Web-App

Status: angenommen
Datum: 2026-12-05
Betrifft: `apps/server`, `docs/betrieb.md`, `docker/compose.example.yaml`, Konzept 9.2, 9.9

## Kontext

M0 braucht nur Datenbank, Proxy-Vertrauen und Auslieferung. Die übrigen Variablen aus `docs/betrieb.md` sollen vorbereitet sein, ohne den ersten Deploy zu blockieren. Der Server setzt ein leeres `smtp_url`-Secret.

## Entscheidung

**Laden.** `loadConfig(env = process.env): Config` in `apps/server/src/config.ts`, rein und unit-getestet, ein Zod-Schema. Für jede bekannte Variable gilt: `<NAME>_FILE` gesetzt → Datei lesen, abschließende `\r`/`\n` entfernen. `<NAME>` und `<NAME>_FILE` gleichzeitig → Fehler. Datei fehlt oder ist nicht lesbar → Fehler. Leerer Wert (Variable oder Datei) gilt als nicht gesetzt. Fehlermeldungen nennen nur Variablennamen und Regel, nie Werte. Bei Fehler Abbruch mit Code 1 vor jedem Datenbankzugriff.

**Variablen ab M0.**

| Variable                                   | M0                       | Standard      | Regel                                                                          |
| ------------------------------------------ | ------------------------ | ------------- | ------------------------------------------------------------------------------ |
| `DATABASE_URL`                             | Pflicht                  |               | `postgres://` oder `postgresql://`, Benutzer `kartei_app`, Passwort nicht leer |
| `DATABASE_MIGRATION_URL`                   | Pflicht                  |               | wie oben, Benutzer ungleich `kartei_app`                                       |
| `TRUSTED_PROXIES`                          | Pflicht                  |               | Kommaliste aus IPv4/IPv6-Adressen oder CIDR, mindestens ein Eintrag            |
| `PORT`                                     | optional                 | `3000`        | 1 bis 65535                                                                    |
| `MEDIA_DIR`                                | optional                 | `/data/media` | absoluter Pfad, wird beim Start angelegt, muss beschreibbar sein               |
| `BASE_URL`                                 | optional (Pflicht ab M5) |               | `https://…` oder `http://localhost…`, ohne Pfad                                |
| `AUTH_SECRET`                              | optional (Pflicht ab M5) |               | mindestens 32 Zeichen                                                          |
| `REGISTRATION_MODE`                        | optional                 | `invite`      | `invite` oder `open`                                                           |
| `ADMIN_EMAILS`                             | optional (Pflicht ab M5) |               | Kommaliste gültiger Adressen                                                   |
| `SMTP_URL`                                 | optional                 |               | `smtp://` oder `smtps://`                                                      |
| `MAIL_FROM`                                | Pflicht, wenn `SMTP_URL` |               |                                                                                |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | optional (ab v0.2)       |               | nur beide oder keine                                                           |
| `APP_VERSION`                              | vom Image gesetzt        | `0.0.0-dev`   | nicht von Hand setzen                                                          |

Optionale Variablen werden schon in M0 auf Format geprüft, wenn sie gesetzt sind. `docs/betrieb.md` bekommt eine Spalte „Pflicht ab“.

**Client-IP.** `TRUSTED_PROXIES` wird beim Start in einen `net.BlockList` übersetzt (IPv4-gemappte IPv6-Adressen `::ffff:a.b.c.d` vorher auf IPv4 normalisieren). Eine Middleware setzt `c.var.clientIp` und `c.var.forwardedProto`:

1. `remote` = Socket-Adresse (`getConnInfo` aus `@hono/node-server/conninfo`).
2. Ist `remote` nicht vertraut: `clientIp = remote`, `X-Forwarded-*` wird ignoriert.
3. Sonst `X-Forwarded-For` (alle Header-Zeilen, Kommaliste) von rechts nach links durchgehen, vertraute Einträge überspringen. Der erste nicht vertraute Eintrag ist die Client-IP. Ein ungültiger Eintrag beendet die Suche, dann gilt der zuletzt übersprungene vertraute Eintrag (oder `remote`). Sind alle vertraut, gilt der linke.
4. `forwardedProto` aus `X-Forwarded-Proto` nur bei vertrautem `remote`, sonst `http`.

Unit-Tests decken die Fälle ab: nicht vertraut mit gefälschtem Header, eine und mehrere Proxy-Stufen, IPv6, gemappte Adressen, Müll im Header.

**`/gesund`** (`GET` und `HEAD`, ohne Anmeldung, `Cache-Control: no-store`, nicht im Zugriffslog):

```json
{ "status": "ok", "database": "ok", "diskFreeBytes": 52613349376, "version": "0.0.1+3f2a9c1" }
```

- `database`: `SELECT 1` über den Laufzeit-Pool mit 2 s Zeitlimit, `"ok"` oder `"error"`.
- `diskFreeBytes`: `fs.statfs(MEDIA_DIR)`, `bavail * bsize`, `null` wenn nicht lesbar (ändert den Status nicht).
- HTTP 200 mit `status: "ok"`, wenn die Datenbank antwortet, sonst HTTP 503 mit `status: "error"`.
- Keine weiteren Felder, keine Fehlertexte.

Healthcheck im Container: `dist/healthcheck.js` ruft `http://127.0.0.1:${PORT}/gesund` mit 3 s Zeitlimit auf und endet mit 0 nur bei 200. Das Dockerfile setzt `HEALTHCHECK` damit, `compose.example.yaml` nutzt denselben Befehl (das Image hat kein `wget`).

**Auslieferung der Web-App.** Wurzel ist `<server-paket>/public` (im Image `/app/public`), sonst `../web/dist` (lokaler Test nach `pnpm build`). Reihenfolge der Routen:

1. `/gesund`, `/api/*` (unbekannt → 404 JSON `{ "error": "not_found" }`, nie die SPA).
2. Vorhandene Datei aus der Wurzel. Pfade mit `..` oder Steuerzeichen → 404.
3. `GET`/`HEAD` ohne Dateiendung im letzten Segment, außerhalb von `/api/`, `/assets/` und `/.well-known/` → `index.html`.
4. Alles andere → 404 (eine fehlende `.js`-Datei darf nie HTML liefern).

Nachtrag 2026-12-27: In `index.html` setzt der Server `BASE_URL` vor die Adresse des Vorschaubilds (`og:image`). Sonst wird die Datei unverändert ausgeliefert, für jede Adresse gleich.

Cache-Header:

| Pfad                                                                                         | `Cache-Control`                       |
| -------------------------------------------------------------------------------------------- | ------------------------------------- |
| `/assets/*` (Vite, Hash im Namen)                                                            | `public, max-age=31536000, immutable` |
| `index.html`, SPA-Fallback, `sw.js`, `registerSW.js`, `workbox-*.js`, `manifest.webmanifest` | `no-cache`                            |
| übrige Dateien (Icons, Favicon)                                                              | `public, max-age=86400`               |

Für `no-cache`-Antworten setzt der Server ein ETag (Hono `etag()`), damit der Browser mit 304 auskommt. Dazu kommen `X-Content-Type-Options: nosniff` und `Referrer-Policy: strict-origin-when-cross-origin` für alle Antworten. CSP folgt mit M5.

**Herunterfahren.** Bei `SIGTERM`/`SIGINT` keine neuen Verbindungen annehmen, laufende Anfragen bis 10 s abschließen, Pool schließen, Code 0.

## Alternativen

- Alle Variablen aus `docs/betrieb.md` schon in M0 als Pflicht: blockiert den ersten Deploy, falls der Server einen Wert noch nicht hat, ohne dass M0 ihn nutzt.
- `TRUSTED_PROXIES` optional mit „keinem Proxy vertrauen“: führt ab M5 unbemerkt dazu, dass alle Nutzer eine Rate-Limit-IP teilen.
- Linkester Eintrag aus `X-Forwarded-For`: vom Client fälschbar.
- `wget` oder `curl` ins Image: zusätzliches Paket nur für den Healthcheck.

## Folgen

- Beim Wechsel einer Variable auf Pflicht (M5) bekommt der Server-Koordinator vorher eine Nachricht, sonst startet das neue Image nicht.
- Eine Kompression gibt es in M0 nicht. Ob der Proxy komprimiert, klärt die Server-Rückmeldung, sonst später vorkomprimierte Dateien.

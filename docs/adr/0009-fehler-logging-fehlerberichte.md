# 0009 · Fehlerbehandlung, Logging und Fehlerberichte

Status: vorgeschlagen
Datum: 2026-12-05
Betrifft: neues Paket `packages/log`, `packages/core` (Fehlermodell), `packages/storage-dexie`, `packages/session`, `apps/web`, `apps/server`, `eslint.config.js`, Konzept 9.1, 9.9, Regeln 2, 5, 6

## Kontext

Bisher gibt es kein einheitliches Fehlermodell: Repositorys werfen beliebige Fehler (M1-Review: `reviews.record` wirft bei gelöschter Karte, die Lernansicht bleibt hängen), der Server schreibt Textzeilen per `console.*` (`apps/server/src/app.ts`, `start.ts`), der Client protokolliert nichts. Für den Pilot (M6) brauchen wir nachvollziehbare Fehler, ohne Lerninhalte oder personenbezogene Daten preiszugeben, ohne Drittanbieter und innerhalb des RAM-Budgets. Oberste Regel bleibt: keine Bewertung geht verloren.

## Entscheidung

### 1 · Fehlermodell

- **Erwartbare Fehler** sind Teil der Schnittstelle: als Ergebnis (`'ok' | 'stale' | 'gone'` bei `reviews.record`, `RestoreResult` beim Wiederherstellen) oder als `KarteiError` aus `@kartei/core`:
  ```ts
  type ErrorCode =
    | 'not_found'
    | 'gone'
    | 'stale'
    | 'validation'
    | 'storage_quota'
    | 'storage_unavailable'
    | 'version_change'
    | 'blocked'
    | 'conflict'
    | 'network'
    | 'unknown';
  class KarteiError extends Error {
    readonly code: ErrorCode;
    readonly retryable: boolean;
    readonly cause?: unknown;
    readonly details?: Readonly<Record<string, string | number | boolean>>;
  } // details nie mit Inhalten
  function isKarteiError(e: unknown): e is KarteiError;
  function toKarteiError(e: unknown): KarteiError; // unbekannt → 'unknown', retryable false
  ```
- **Unerwartete Fehler** (Programmierfehler) bleiben Ausnahmen und laufen bis zur nächsten Grenze (Error Boundary, globaler Handler, `app.onError`), wo sie protokolliert werden.
- `storage-dexie` übersetzt Dexie-Fehler an der Repository-Grenze: `QuotaExceededError` → `storage_quota`; `VersionError` und `DatabaseClosedError` nach `versionchange` → `version_change` (Seite neu laden); `blocked`-Ereignis beim Öffnen → `blocked` (anderen Tab schließen); `OpenFailedError`/`MissingAPIError` (privater Modus, IndexedDB fehlt) → `storage_unavailable`; Zod-Fehler beim Lesen → `validation` mit Tabellenname und ID, nie mit Feldinhalt. Bei `versionchange` schließt der Store die Verbindung selbst (0006) und meldet das über `store.onFatal(listener)`.

### 2 · Sitzungs-Engine bei Fehlern

- Der Controller erzeugt Protokoll-ID und Protokoll **vor** dem Schreiben und hält es als `pending`, bis `reviews.record` erfolgreich war. Schlägt das Schreiben fehl, bleibt die Karte stehen, die Ansicht zeigt `saveFailed` mit Code und „Erneut versuchen“; der Versuch schickt **dasselbe** Protokoll (idempotent über `log.id`, 0008), nie ein zweites.
- `stale` → neu rechnen und `cards.setSchedule`; `gone` → Ereignis `remove`, weiter mit der nächsten Karte, Hinweis per Meldung.
- Schlägt nur der Snapshot fehl, ist das kein Fehler der Bewertung: Protokoll ist gespeichert, die Wiederherstellung holt fehlende Bewertungen über `sessionId` (0008). Es wird `warn` protokolliert, die Oberfläche zeigt einen unaufdringlichen Hinweis.
- `storage_quota` und `storage_unavailable` sind blockierend: Lernansicht zeigt Meldung mit „Daten exportieren“ (Lokales Backup aus M4; bis dahin Export des Fehlerberichts und Hinweis) und „Erneut versuchen“; ausstehende Bewertungen bleiben im Speicher der Sitzung, solange der Tab offen ist.
- Die Engine selbst wirft nur bei Programmierfehlern (unbekannte Karten-ID im Ereignis → `KarteiError('validation')`); ein ungültiger Snapshot führt zu `discard`, nie zu einer Ausnahme.

### 3 · Oberfläche

- React Error Boundaries pro Bereich (Shell, Stapelbaum, Editor, Lernansicht, Einstellungen); eine fehlerhafte Ansicht reißt die Navigation nicht mit. Die Fallback-Komponente zeigt eine Meldung über i18n-Schlüssel `errors.<code>` mit Handlungsoptionen „Erneut versuchen“ (Boundary zurücksetzen), „Seite neu laden“ (bei `version_change`), „Fehlerbericht ansehen“.
- Keine stillen `catch`-Blöcke. ESLint: `no-empty` mit `allowEmptyCatch: false`, dazu `no-restricted-syntax` für `CatchClause > BlockStatement[body.length=0]` (fängt auch Blöcke, die nur einen Kommentar enthalten) und für `.catch(() => {})`/`.catch(() => undefined)`. Ein `catch` muss weiterwerfen, ein Ergebnis zurückgeben oder protokollieren.

### 4 · Logging

Eigenes Paket **`@kartei/log`** ohne Abhängigkeiten (etwa 150 Zeilen), gleich für Client und Server:

```ts
type Level = 'debug' | 'info' | 'warn' | 'error';
type Fields = Record<string, string | number | boolean | null>;   // nur flache Werte
interface Logger { debug(msg: string, f?: Fields): void; info(…); warn(…); error(msg: string, f?: Fields & { err?: unknown }): void;
  child(bound: Fields): Logger }
interface LogEntry { t: IsoDateTime; level: Level; msg: string; scope: string; fields: Fields; err?: { name: string; code?: string; message: string; stack?: string } }
function createLogger(o: { scope: string; level: Level; sinks: LogSink[]; redact?: (key: string) => boolean }): Logger;
function ringBufferSink(capacity: number): LogSink & { entries(): LogEntry[] };   // Client: 200 Einträge
function jsonLineSink(write: (line: string) => void): LogSink;                       // Server: stdout
function consoleSink(): LogSink;                                                     // Client-Entwicklung
```

- **Datenschutz per Regel, nicht per Disziplin:** `msg` ist ein fester Text aus dem Code (Englisch, keine Interpolation), Werte nur in `fields`. Standard-Redaktion verwirft Felder (auch verschachtelt), deren Schlüssel nach Wörtern (camelCase, snake_case, Bindestrich) auf eines von `text|front|back|content|note|answer|email|password|token|secret|url|query` endet (`answer`, `cardAnswer`, `front_text` werden ausgeblendet, `answerCount` bleibt sichtbar), oder in dem ein Geheimnis-Teilstring vorkommt (`apikey|bearer|credential|passwd|password|sessionkey|cookie|authorization|secret|token`, Trennzeichen ignoriert; `sessionId` bleibt sichtbar, `sessionToken`, `session_key` und `sid` nicht). Ersetzung durch `"[redacted]"`. In Zeichenketten werden URL-Zugangsdaten (bis zum letzten `@` der Authority) und Werte sensibler Query-Parameter ersetzt; Größen sind begrenzt (Strings 1000 Zeichen, 50 Array-Elemente, 50 Schlüssel, Tiefe 6). Der Logger wirft nie. IDs (UUIDs), Codes, Zahlen und Dauer sind erlaubt. Fehlermeldungen fremder Bibliotheken können Inhalte enthalten: `err.message` wird auf 300 Zeichen gekürzt, Stacks behalten nur die `at …`-Zeilen (ohne Kopfzeile mit der Meldung), höchstens 2000 Zeichen.
- **Client:** Ebene `info` im Build, `debug` in der Entwicklung; Ringpuffer nur im Speicher plus Spiegel der letzten 200 Einträge in Dexie-Tabelle `logs` (Version 3, `'++seq'`, beim Start auf 200 gekürzt), damit ein Bericht nach Neuladen den Verlauf vor einem Absturz enthält. `window.onerror` und `unhandledrejection` werden in `apps/web/src/main.tsx` registriert und als `error` protokolliert; Dexie-Fehler über `toKarteiError` mit Code.
- **Server:** JSON-Zeilen nach stdout (Docker sammelt sie), Felder `t`, `level`, `msg`, `scope`, `reqId`, `method`, `route` (Pfad ohne Query), `status`, `ms`. `LOG_LEVEL` (Standard `info`). Request-ID: eingehender `X-Request-Id` nur von `TRUSTED_PROXIES` übernommen (sonst neu, UUIDv7), Antwort-Header `X-Request-Id`, an Fehlerantworten als `{ error, requestId }`. Nie protokolliert: Header, Cookies, Bodies, Query-Strings, `DATABASE_URL` (Konfigurationsfehler nennen nur den Variablennamen). Die bestehenden `accessLog`/`errorLog`/Migrations-Logger werden auf `@kartei/log` umgestellt.

* **Anmerkung (M2-B12):** Die Client-IP steht bewusst nicht im Zugriffslog (Datensparsamkeit). Ab M5 wird sie gezielt bei Auth-Fehlern (Passwort-Raten) protokolliert, gegebenenfalls gehasht. `clientIpMiddleware` bleibt dafür bestehen. `route` ist das Routenmuster (`c.req.routePath`), nur beim Catch-all der Pfad; Routen mit Token im Pfad müssen ab M5 als Muster registriert sein.

### 5 · Fehlerberichte

- **Lokal erzeugt, offline:** `buildErrorReport({ error?, entries, env })` in `@kartei/log` ergibt JSON mit App-Version, Build-Zeit, User-Agent, Sprache, Bildschirmgröße, Speicherschätzung (`navigator.storage.estimate`), Dexie-Version der Datenbank, Fehlercode, Stack und Ringpuffer. Keine Lerninhalte, keine Stapelnamen, keine Mailadresse. Die Oberfläche zeigt den Bericht vollständig an; „Kopieren“ und „Herunterladen“ (`fehlerbericht-<datum>.json`).
- **Versand an den eigenen Server erst ab M5**, nur angemeldet: `POST /api/fehlerbericht`, Größenlimit 64 KB, Rate-Limit 10 pro Konto und Tag, Ablage in Postgres-Tabelle `error_reports` (Konto, Zeit, Bericht als `jsonb`) mit Löschung nach 90 Tagen, Ansicht im Admin-Bereich. Kein anonymer Endpunkt: offen erreichbar wäre er ein Angriffspunkt für Speicher und Plattenplatz eines öffentlich bekannten Repos, und vor M5 gibt es ohnehin nur Mellis Gerät, von dem Berichte per Kopieren ankommen.
- **Kein Drittanbieter** (Sentry-SaaS o. ä.), keine zusätzlichen Dienste.

## Alternativen

- **pino auf dem Server:** passt ins RAM-Budget (wenige MB, ohne Transport-Worker synchron nach stdout) und ist schnell. Verworfen, weil wir im Browser denselben Logger mit Ringpuffer und derselben Redaktionsregel brauchen und pinos Browser-Modus nur auf `console` schreibt; bei unseren Anfragezahlen spielt die Geschwindigkeit keine Rolle. Kann später hinter `LogSink` eingesetzt werden, ohne Aufrufer zu ändern.
- **Sentry selbst betreiben:** eigener Dienst mit mehreren GB RAM, sprengt Regel 6.
- **Anonymer Endpunkt sofort:** siehe oben; Missbrauch und Datenschutzfragen ohne Gegenwert vor dem Pilot.
- **Fehler nur als Ausnahmen:** die Aufrufer müssten Codes aus Fehlermeldungen raten; erwartbare Fälle wie `stale` sind Kontrollfluss, keine Ausnahme.

## Folgen

- Neue Umgebungsvariable `LOG_LEVEL` (`debug|info|warn|error`, Standard `info`): Eintrag in `docker/compose.example.yaml` und `docs/betrieb.md`, Server-Nachricht an den Server-Koordinator. Das Log-Format ändert sich von Textzeilen zu JSON; wer auf dem Server Logs filtert, muss das wissen (gleiche Nachricht).
- Dexie Version 3 bekommt zusätzlich die Tabelle `logs` (gleiche Version wie `sessions` aus 0008).
- Der Ringpuffer kostet im Client einige zehn KB, auf dem Server nichts (kein Puffer).
- `docs/fehler.md` beschreibt Codes, Meldungen und das Berichtsformat; Codes sind öffentliche Schnittstelle (Admin-Ansicht ab M5).

### Nachtrag (Review M2-B1)

Die Übersetzung der Dexie-Fehler gilt für alle Repository-Methoden (auch Lesezugriffe und `sessions`) und für Fehler in `live`. `AbortError` mit verschachteltem `QuotaExceededError` (`inner`/`cause`) wird zu `storage_quota`, Zod-Fehler werden zu `validation` ohne Feldinhalte. `reviews.record` wirft `conflict`, wenn eine bekannte `log.id` mit anderem Inhalt kommt (0008).

### Nachtrag (Prüfung der Fehlerbehandlung, 2026-12-25)

- Neuer Code `storage_interrupted` für abgebrochene Speichervorgänge. Vorher landeten sie in `unknown`.
- Server antwortet bei Ausfall der Datenbank mit 503 `unavailable` und bei voller Platte mit 507 `storage_full` statt mit 500. Clients können so zwischen „später erneut“ und „Fehler“ unterscheiden, und niemand wird wegen eines Ausfalls abgemeldet.
- Nach `uncaughtException` und `unhandledRejection` endet der Server mit Code 1. Ein Weiterlaufen in unbekanntem Zustand ist riskanter als ein kurzer Neustart.
- Speichernde Aktionen in der Oberfläche laufen über `useAction`, Formulare bleiben bei einem Fehler offen.
- Ein Datensatz, den der Server ablehnt, blockiert den übrigen Sync nicht mehr. Er bleibt auf dem Gerät und wird angezeigt.
- Stacks aus Safari und Firefox (`name@url:zeile:spalte`) bleiben im Bericht erhalten, vorher wurden sie ganz verworfen.

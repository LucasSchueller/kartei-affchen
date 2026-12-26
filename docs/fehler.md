# Fehler, Meldungen und Fehlerbericht

Grundlage: ADR 0009. Dieser Stand beschreibt die Oberfläche (M2-B11).

## Codes

`not_found`, `gone`, `stale`, `validation`, `storage_quota`, `storage_unavailable`, `storage_interrupted`, `version_change`, `blocked`, `conflict`, `network`, `unknown`. Die Codes sind öffentliche Schnittstelle. Jeder Code hat in `apps/web/src/i18n/de.json` die Schlüssel `errors.<code>.title`, `.body` und `.action`. `action` ist die Beschriftung der Hauptschaltfläche: „Erneut versuchen“ setzt den Bereich zurück, „Seite neu laden“ (`version_change`, `blocked`) lädt die Seite.

`storage_interrupted` steht für einen abgebrochenen Speichervorgang (`AbortError`, `InvalidStateError`, `UnknownError` und ähnliche). Safari meldet das zum Beispiel, wenn die App im Hintergrund war. Es wurde nichts gespeichert, ein neuer Versuch hilft meist.

## Oberfläche

* `ErrorBoundary` (`apps/web/src/errors`) pro Bereich: `shell`, `decks`, `editor`, `study`, `report`. Ein Fehler in einem Bereich lässt die Navigation stehen.
* `ErrorPanel` zeigt Meldung, Hauptschaltfläche und „Fehlerbericht ansehen“ (Bericht eingebettet, funktioniert auch ohne Router und ohne Speicher). Route `/fehlerbericht` zeigt denselben Bericht.
* `store.onFatal` (`version_change`, `blocked`) zeigt in der Shell einen Hinweis mit „Neu laden“.
* `storage_quota` beim Speichern einer Bewertung: die Karte bleibt stehen, nichts wird geschrieben, „Erneut versuchen“ wiederholt die Bewertung.
* `window.onerror` und `unhandledrejection` werden protokolliert (`uncaught error`, `unhandled rejection`).

* Fehler im Hintergrund, die keinem Bereich gehören, zeigt `App` als schließbaren Hinweis (`errors/backgroundError.ts`).
* Scheitert schon der Start, zeigt `errors/startupError.ts` eine Seite ohne React mit „Neu laden“.

## Helfer für neuen Code

| Helfer | Wofür |
|---|---|
| `useAction(area)` | Jede Aktion, die speichert. `run(fn)` protokolliert einen Fehler, hält ihn in `error` und antwortet mit `true` oder `false`. Formulare schließen nur bei `true`, damit Eingaben nicht verloren gehen. `runOnce(fn)` und `busy` verhindern, dass ein doppelter Tipp zweimal anlegt. |
| `<ActionErrorNotice error lead />` | Zeigt diesen Fehler mit Ursache und nächstem Schritt, bei Bedarf mit „Neu laden“. |
| `useLive(…)` | Lesezugriffe. Versucht es nach 250, 1000 und 4000 ms erneut, danach alle 30 Sekunden und bei Rückkehr in die App. Behält den letzten Stand und meldet über `backgroundError`, dass er veraltet sein kann. Reine Auslöser wie die Minute gehören in `refresh`, nicht in die Abhängigkeiten. Mit `{ critical: true }` geht ein endgültiger Fehler an die `ErrorBoundary`. |
| `limitedFetch({ headersMs, totalMs, idleMs })` | Jede Netzabfrage. Kein Aufruf darf unbegrenzt warten. |
| `isOutage(err)` | Unterscheidet „Server gerade nicht da“ von „abgemeldet“ oder „abgelehnt“. |
| `describeWorkerError`, `logWorkerError` | Fehler aus Import und Export im Web Worker ins Protokoll bringen, ohne Inhalte. |

Eine leere Liste ist keine Fehlermeldung. Kann eine Seite nicht lesen, muss sie das sagen.

## Server

`httpFailure` (`apps/server/src/errors.ts`) übersetzt unerwartete Fehler. Alle Antworten enthalten `requestId`.

| Status | `error` | Bedeutung |
|---|---|---|
| 503 | `unavailable` | Datenbank nicht erreichbar, mit `Retry-After: 10` |
| 507 | `storage_full` | Platte voll |
| 500 | `internal_error` | alles andere |

Postgres-Fehler erkennt man über `dbErrorCode(err)` und `isDbUnavailable(err)` aus `@kartei/db`. Ins Protokoll kommen über `errorFields(err)` nur Name und Code, weil Drizzle SQL und Parameter in die Meldung schreibt.

## Protokoll im Client

`logger` in `apps/web/src/errors/logger.ts`: Ringpuffer (200 Einträge) und Spiegel in der Dexie-Tabelle `logs` (reines IndexedDB, öffnet die Datenbank nie neu anlegend, kürzt beim Start auf 200). `msg` ist ein fester Text, Werte stehen in `fields`. Keine Karteninhalte.

## Fehlerbericht

Lokal erzeugt, kein Versand. JSON mit `format: "kartei-fehlerbericht"`, `version`, `createdAt`, `env` (App-Version, Build-Zeit, User-Agent, Sprache, Bildschirm, Speicherschätzung, Datenbankversion), `error` (letzter Fehler) und `log` (Einträge, zusammengeführt aus Ringpuffer und Spiegel). Datei „Herunterladen“: `fehlerbericht-<Datum>.json`.

## Lint

`no-empty` ohne erlaubten leeren `catch`, dazu `no-restricted-syntax` gegen leere `catch`-Blöcke (auch nur mit Kommentar) und `.catch(() => {})`, `.catch(() => undefined)`, `.catch(() => void 0)`. Test: `apps/web/src/errors/lint-rules.test.ts`.

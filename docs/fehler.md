# Fehler, Meldungen und Fehlerbericht

Grundlage: ADR 0009. Dieser Stand beschreibt die Oberfläche (M2-B11).

## Codes

`not_found`, `gone`, `stale`, `validation`, `storage_quota`, `storage_unavailable`, `version_change`, `blocked`, `conflict`, `network`, `unknown`. Die Codes sind öffentliche Schnittstelle. Jeder Code hat in `apps/web/src/i18n/de.json` die Schlüssel `errors.<code>.title`, `.body` und `.action`. `action` ist die Beschriftung der Hauptschaltfläche: „Erneut versuchen“ setzt den Bereich zurück, „Seite neu laden“ (`version_change`, `blocked`) lädt die Seite.

## Oberfläche

* `ErrorBoundary` (`apps/web/src/errors`) pro Bereich: `shell`, `decks`, `editor`, `study`, `report`. Ein Fehler in einem Bereich lässt die Navigation stehen.
* `ErrorPanel` zeigt Meldung, Hauptschaltfläche und „Fehlerbericht ansehen“ (Bericht eingebettet, funktioniert auch ohne Router und ohne Speicher). Route `/fehlerbericht` zeigt denselben Bericht.
* `store.onFatal` (`version_change`, `blocked`) zeigt in der Shell einen Hinweis mit „Neu laden“.
* `storage_quota` beim Speichern einer Bewertung: die Karte bleibt stehen, nichts wird geschrieben, „Erneut versuchen“ wiederholt die Bewertung.
* `window.onerror` und `unhandledrejection` werden protokolliert (`uncaught error`, `unhandled rejection`).

## Protokoll im Client

`logger` in `apps/web/src/errors/logger.ts`: Ringpuffer (200 Einträge) und Spiegel in der Dexie-Tabelle `logs` (reines IndexedDB, öffnet die Datenbank nie neu anlegend, kürzt beim Start auf 200). `msg` ist ein fester Text, Werte stehen in `fields`. Keine Karteninhalte.

## Fehlerbericht

Lokal erzeugt, kein Versand. JSON mit `format: "kartei-fehlerbericht"`, `version`, `createdAt`, `env` (App-Version, Build-Zeit, User-Agent, Sprache, Bildschirm, Speicherschätzung, Datenbankversion), `error` (letzter Fehler) und `log` (Einträge, zusammengeführt aus Ringpuffer und Spiegel). Datei „Herunterladen“: `fehlerbericht-<Datum>.json`.

## Lint

`no-empty` ohne erlaubten leeren `catch`, dazu `no-restricted-syntax` gegen leere `catch`-Blöcke (auch nur mit Kommentar) und `.catch(() => {})`, `.catch(() => undefined)`, `.catch(() => void 0)`. Test: `apps/web/src/errors/lint-rules.test.ts`.

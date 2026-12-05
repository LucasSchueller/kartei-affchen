# Lokale Datenbank

Umsetzung von ADR 0006 in `packages/storage-dexie`. Die Schnittstelle (`KarteiStore`) steht in `packages/core/src/repository.ts` (ADR 0005). Dieser Abschnitt gehört inhaltlich in `docs/datenmodell.md` und kann dorthin verschoben werden, sobald die Datei existiert.

## Öffnen

```ts
const store = await openDexieStore({ name?, indexedDB?, IDBKeyRange?, now?, onVersionChange? });
```

* Standardname `kartei-affchen`. Beim ersten Öffnen entsteht die `deviceId` (UUIDv7, Tabelle `meta`).
* `onVersionChange` meldet, dass ein anderer Tab die Datenbank hochgestuft hat oder das eigene Hochstufen blockiert ist. Die Verbindung wird geschlossen, die App zeigt „Neue Version, bitte neu laden“.
* In Tests wird `new IDBFactory()` aus `fake-indexeddb` übergeben. Ohne Browser-`indexedDB` setzt Tests rufen `useIndexedDbGlobals(idb, IDBKeyRange)` in `beforeAll` auf und die zurückgegebene Funktion in `afterAll`, weil `liveQuery` nur Dexies globale Einstellung beachtet.

## Schema und Migrationen

`src/schema.ts` enthält die geordnete Liste `MIGRATIONS` (`{ version, stores, upgrade? }`). Version 1 legt alle Tabellen aus ADR 0006 an. Version 2 ergänzt den Index `position` auf Karten. Der Index auf Karten heißt `schedule.due` (das Feld heißt im Modell `schedule`, nicht `fsrs`). Freigegebene Einträge werden nie geändert; neue Versionen kommen hinten an. Ältere Programmstände öffnen eine neuere Datenbank weiter, deshalb nichts entfernen oder umbenennen, was das vorige Release liest.

## Schreibweg

`reviews.record` hängt das Protokoll immer an; bei `'stale'` bleibt nur der Kartenzustand unverändert.

Jede Fachoperation läuft in genau einer `rw`-Transaktion über alle Daten-Tabellen. Geprüft wird beim Schreiben mit den Zod-Schemas aus `@kartei/core`; ein Fehler mitten in einer Operation (zum Beispiel ungültige Kartenvorgabe bei `notes.create`) rollt alles zurück. Innerhalb einer Transaktion wird nur auf Dexie gewartet.

## Abfragen

Booleans und `null` sind keine IndexedDB-Schlüssel, `deletedAt` wird daher im Speicher gefiltert. `byIndex` nutzt `where(index).anyOf(keys)`. Neue Karten werden über den Index `position` (Schema-Version 2) hinter der letzten Karte eingefügt, ohne Tabellenscan. 1 000 Karten eines Teilbaums laden im Test unter einer Sekunde (fake-indexeddb ist bei `anyOf` mit vielen Treffern deutlich langsamer als ein Browser).

## Tests

`src/store.test.ts` bindet `describeKarteiStoreContract` aus `@kartei/core/testing` ein und ergänzt: Neustart mit gleicher Datenbank, unbekannte Felder, Migrationsgerüst (Version 1 mit Daten, Platzhalter-Versionen 2 und 3, älterer Code mit neuerer Datenbank, `versionchange`), Atomarität, `live` (auch über eine zweite Verbindung) und die Leistungsschranke.

# Lokale Datenbank

Umsetzung von ADR 0006 in `packages/storage-dexie`. Die Schnittstelle (`KarteiStore`) steht in `packages/core/src/repository.ts` (ADR 0005). Dieser Abschnitt gehört inhaltlich in `docs/datenmodell.md` und kann dorthin verschoben werden, sobald die Datei existiert.

## Öffnen

```ts
const store = await openDexieStore({ name?, indexedDB?, IDBKeyRange?, now?, onVersionChange? });
```

* Standardname `kartei-affchen`. Beim ersten Öffnen entsteht die `deviceId` (UUIDv7, Tabelle `meta`).
* `onVersionChange` meldet, dass ein anderer Tab die Datenbank hochgestuft hat oder das eigene Hochstufen blockiert ist. Die Verbindung wird geschlossen, die App zeigt „Neue Version, bitte neu laden“.
* In Tests wird `new IDBFactory()` aus `fake-indexeddb` übergeben. Ohne Browser-`indexedDB` setzt `openDexieStore` zusätzlich `Dexie.dependencies.indexedDB`, weil `liveQuery` nur diese globale Einstellung beachtet.

## Schema und Migrationen

`src/schema.ts` enthält die geordnete Liste `MIGRATIONS` (`{ version, stores, upgrade? }`). Version 1 legt alle Tabellen aus ADR 0006 an. Der Index auf Karten heißt `schedule.due` (das Feld heißt im Modell `schedule`, nicht `fsrs`). Freigegebene Einträge werden nie geändert; neue Versionen kommen hinten an. Ältere Programmstände öffnen eine neuere Datenbank weiter, deshalb nichts entfernen oder umbenennen, was das vorige Release liest.

## Schreibweg

Jede Fachoperation läuft in genau einer `rw`-Transaktion über alle Daten-Tabellen. Geprüft wird beim Schreiben mit den Zod-Schemas aus `@kartei/core`; ein Fehler mitten in einer Operation (zum Beispiel ungültige Kartenvorgabe bei `notes.create`) rollt alles zurück. Innerhalb einer Transaktion wird nur auf Dexie gewartet.

## Abfragen

Booleans und `null` sind keine IndexedDB-Schlüssel, `deletedAt` wird daher im Speicher gefiltert. `byIndex` liest bei bis zu 16 Schlüsseln je einen Indexzugriff, bei mehr Schlüsseln die Tabelle einmal (Dexie `anyOf` und tausende Einzelzugriffe sind in fake-indexeddb um Größenordnungen langsamer). 5 000 Karten eines Teilbaums laden in unter einer Sekunde (Test).

## Tests

`src/store.test.ts` bindet `describeKarteiStoreContract` aus `@kartei/core/testing` ein und ergänzt: Neustart mit gleicher Datenbank, unbekannte Felder, Migrationsgerüst (Version 1 mit Daten, Platzhalter-Versionen 2 und 3, älterer Code mit neuerer Datenbank, `versionchange`), Atomarität, `live` (auch über eine zweite Verbindung) und die Leistungsschranke.

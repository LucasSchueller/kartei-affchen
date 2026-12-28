# Lokale Datenbank

Umsetzung von ADR 0006 in `packages/storage-dexie`. Die Schnittstelle (`KarteiStore`) steht in `packages/core/src/repository.ts` (ADR 0005). Dieser Abschnitt gehört inhaltlich in `docs/datenmodell.md` und kann dorthin verschoben werden, sobald die Datei existiert.

## Öffnen

```ts
const store = await openDexieStore({ name?, indexedDB?, IDBKeyRange?, now?, onVersionChange? });
```

- Standardname `kartei-affchen`. Beim ersten Öffnen entsteht die `deviceId` (UUIDv7, Tabelle `meta`).
- `onVersionChange` meldet, dass ein anderer Tab die Datenbank hochgestuft hat oder das eigene Hochstufen blockiert ist. Die Verbindung wird geschlossen, die App zeigt „Neue Version, bitte neu laden“.
- In Tests wird `new IDBFactory()` aus `fake-indexeddb` übergeben. Tests rufen `useIndexedDbGlobals(idb, IDBKeyRange)` in `beforeAll` auf und die zurückgegebene Funktion in `afterAll`, weil `liveQuery` nur Dexies globale Einstellung beachtet.

## Schema und Migrationen

`src/schema.ts` enthält die geordnete Liste `MIGRATIONS` (`{ version, stores, upgrade? }`). Version 1 legt alle Tabellen aus ADR 0006 an. Version 2 ergänzt den Index `position` auf Karten. Der Index auf Karten heißt `schedule.due` (das Feld heißt im Modell `schedule`, nicht `fsrs`). Freigegebene Einträge werden nie geändert; neue Versionen kommen hinten an. Ältere Programmstände öffnen eine neuere Datenbank weiter, deshalb nichts entfernen oder umbenennen, was das vorige Release liest.

## Schreibweg

`reviews.record` hängt das Protokoll immer an; bei `'stale'` bleibt nur der Kartenzustand unverändert.

Jede Fachoperation läuft in genau einer `rw`-Transaktion über alle Daten-Tabellen. Geprüft wird beim Schreiben mit den Zod-Schemas aus `@kartei/core`; ein Fehler mitten in einer Operation (zum Beispiel ungültige Kartenvorgabe bei `notes.create`) rollt alles zurück. Innerhalb einer Transaktion wird nur auf Dexie gewartet.

## Abfragen

Booleans und `null` sind keine IndexedDB-Schlüssel, `deletedAt` wird daher im Speicher gefiltert. `byIndex` nutzt `where(index).anyOf(keys)`. Neue Karten werden über den Index `position` (Schema-Version 2) hinter der letzten Karte eingefügt, ohne Tabellenscan. 1 000 Karten eines Teilbaums laden im Test unter einer Sekunde (fake-indexeddb ist bei `anyOf` mit vielen Treffern deutlich langsamer als ein Browser).

## Tests

`src/store.test.ts` bindet `describeKarteiStoreContract` aus `@kartei/core/testing` ein und ergänzt: Neustart mit gleicher Datenbank, unbekannte Felder, Migrationsgerüst (Version 1 mit Daten, Platzhalter-Versionen 2 und 3, älterer Code mit neuerer Datenbank, `versionchange`), Atomarität, `live` (auch über eine zweite Verbindung) und die Leistungsschranke.

## Medien (Bilder)

Bilder liegen in den Tabellen `media` (Metadaten) und `mediaBlobs` (Bytes) und werden nie gelöscht (ADR 0010 Abschnitt 8). Beim Einfügen (`apps/web/src/media/ingest.ts`) wird die Datei geprüft (Rasterformate, kein SVG, höchstens 30 MB), ihre Original-Bytes ergeben über SHA-256 und UUIDv5 die Medien-ID (dieselbe Datei, dieselbe ID, keine zweite Kodierung), danach wird sie auf höchstens 2560 px verkleinert und als WebP (Qualität 0,85, sonst JPEG bzw. PNG) neu kodiert, was EXIF entfernt. Die Anzeige lädt Blobs über `useMediaUrls` in einen LRU-Cache von Objekt-URLs (100 Einträge, `revokeObjectURL` beim Verdrängen und bei `pagehide`). Fehlt ein Bild, steht „Bild fehlt“ statt eines Fehlers.

### Medien: Tabellen und ID-Regel

`media` (Index `id, hash`) hält Metadaten, `mediaBlobs` (Index `id`) die Bytes. Die ID ist `uuidv5(sha256(Originalbytes), MEDIA_NAMESPACE)` (`mediaIdFor` in `@kartei/core`): dieselbe Datei ergibt auf jedem Gerät dieselbe ID, der Namensraum ändert sich nie. Notizen verweisen im Text über `media:<ID>`, in der Bildverdeckung über `image.mediaId`.

Seit M4 speichert ein Bild zusätzlich `originalWidth` und `originalHeight`, die Pixelgröße des Originals vor dem Verkleinern (EXIF-Drehung angewandt). Der Anki-Import braucht sie, um Bildverdeckungen mit Pixelkoordinaten in Anteile umzurechnen (ADR 0015 Abschnitt 5). Die Felder sind optional, Bilder aus M3 haben sie nicht; der Import misst solche Bilder einmal nach, ohne sie neu zu kodieren. Es ist keine neue Dexie-Version nötig, `.lernpaket` reicht die Felder als zusätzliche Felder durch.

### Medien im Worker (Anki-Import)

`ingest.ts` läuft auch in einem Modul-Worker: kein `document`, sobald `OffscreenCanvas` vorhanden ist, und kein App-Logger im Modul (der Aufrufer reicht ihn als `{ log }` herein). Für den Anki-Import löst `createAnkiMediaResolver(media, store, deps?, { log })` in `apps/web/src/import/mediaResolver.ts` Mediennamen aus der Sammlung zu gespeicherten Medien auf (ADR 0015 Abschnitt 6):

* Name wie geschrieben, URL-dekodiert und in beiden Unicode-Normalformen (NFC/NFD) suchen; `originalName` ist nur der letzte Pfadteil.
* Typ aus den ersten Bytes (PNG, JPEG, GIF, WebP, AVIF, HEIC), sonst aus der Endung. SVG nach Name oder Inhalt wird abgelehnt, ebenso unbekannte Typen und Dateien über 30 MB.
* SHA-256 der Originalbytes ergibt die ID. Steht sie schon in der Datenbank oder wurde sie in diesem Lauf unter einem anderen Namen gespeichert, wird nichts kodiert, auch nicht bei gleichzeitigen Aufrufen.
* Bilder werden einzeln dekodiert, verkleinert und kodiert, das `ImageBitmap` sofort geschlossen. Audio und Video werden unverändert gespeichert (MIME aus der Endung), mit derselben Grenze von 30 MB; längere Aufnahmen zählen als abgelehnt.
* `resolve(name)` liefert `{ mediaId, mime, width?, height?, originalWidth?, originalHeight? }` oder `null`. `stats()` zählt je Name `added`, `existing`, `missing`, `svg`, `rejected` für den Importbericht. Speicherfehler brechen ab, Inhaltsfehler nicht.

Der Playwright-Test `e2e/medien-worker.spec.ts` bündelt dafür einen kleinen Test-Worker (`apps/web/src/import/testing/mediaWorkerHarness.ts`) mit Vite und prüft im echten Worker mit eigener Dexie-Verbindung: WebP höchstens 2560 px, ein Kodieraufruf je Inhalt, ein zweiter Lauf kodiert nichts. WebKit läuft nur auf Wunsch (`E2E_WEBKIT=1` nach `playwright install webkit`), nicht in CI.

## Quellen

Tabelle `sources` (Index `id`). Eine Quelle hat Kürzel, Titel, Auflage, Jahr, Seitenversatz, Version, Lizenz und optional einen Link (`url`) und wird weich gelöscht. Notizen halten Belege als `sources: [{ sourceId, page?, section? }]`. Die Lernansicht löst sie über die Quellenliste auf („LB S. 529“), eine gelöschte Quelle zeigt „Quelle entfernt“. Inline-Belege `[KÜRZEL 12]` im Text werden nur für bekannte Kürzel zum Beleg. Hat die Quelle einen Link, öffnen beide Arten von Belegen ihn in einem neuen Tab (ADR 0010, Nachtrag „Links an Quellen“).

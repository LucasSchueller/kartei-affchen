# 0016 · Austauschformat `.lernpaket`, Import-Kern und lokale Sicherung

Status: vorgeschlagen
Datum: 2026-12-06
Betrifft: `packages/format`, `packages/core` (Schreib- und Lesewege für Import und Export), `packages/storage-dexie`, `apps/web` (Worker, Daten-Seite), ADR 0005, 0006, 0007, 0010, 0015, Konzept 4.12, 6, 9.9, 12 (Szenario 7)

## Kontext

Konzept 6 skizziert `.lernpaket` als ZIP mit `manifest.json`, `content.json` und `media/`, mit Zod als Quelle für ein veröffentlichtes JSON Schema, idempotentem Import über `id` oder `externalId`, Erhalt unbekannter Felder und einer Migration je Formatversion. Szenario 7 verlangt: Re-Import eines korrigierten Pakets mit gleicher `externalId` ändert den Text, der Lernstand bleibt. Konzept 4.12 und 9.9 verlangen ein automatisches lokales Backup und einen vollständigen Export als Datei.

Randbedingungen:

- Das Beispiel im Konzept nutzt lesbare IDs (`d-pharma`, `n-ass-dosis-iv`) und Dateipfade für Bilder (`media/herz.webp`). Unsere IDs sind UUIDs, Medien werden über `media:<id>` referenziert.
- Bis zum Sync (M7, v0.2) liegen Mellis Daten im Pilot (M6) **nur auf dem iPad**. Safari kann Daten löschen, Melli kann den Browserverlauf leeren. Eine Sicherung außerhalb des Browserspeichers ist der einzige Schutz.
- Die Datenbank kann 100.000 Protokolle und einige hundert MB Bilder enthalten. Export und Import müssen auf dem iPad im Speicher bleiben.
- Die Einzel-Methoden der Repositories (`notes.create`, `reviews.record`) schreiben je Aufruf eine Transaktion und prüfen Compare-and-Set. Für Importe sind sie zu langsam.

## Entscheidung

### 1 · Aufbau der Datei

ZIP (fflate, wie ADR 0011), Dateiendung `.lernpaket`, MIME `application/vnd.kartei-affchen.lernpaket+zip`.

```
manifest.json            Pflicht, klein, wird zuerst gelesen
content.json             Quellen, Presets, Stapel, Notizen, Medienverzeichnis (+ settings bei Sicherung)
progress/cards.jsonl     nur mit Lernstand: eine Karte je Zeile
progress/logs-0001.jsonl nur mit Lernstand: höchstens 5.000 Protokolle je Datei
media/<mediaId>.<ext>    gespeicherte Bytes, unverändert
```

JSON Lines für den Lernstand, damit Export und Import nie die ganze Historie als einen String halten. JSON wird mit `deflate` gepackt, Medien unkomprimiert durchgereicht (schon komprimiert).

```ts
// manifest.json
{
  format: 'lernpaket';
  version: 1;                          // nur bei inkompatiblen Änderungen erhöht
  kind: 'share' | 'backup';            // backup = vollständige Sicherung (Abschnitt 6)
  createdAt: IsoDateTime;
  createdBy: string;                   // z. B. "Kartei-Äffchen 0.1.0" oder "projekt-pipeline melli"
  includesProgress: boolean;
  counts?: { decks: number; notes: number; cards: number; logs: number; media: number };
  cardTypes?: Record<string, number>;  // Typ → typeVersion der schreibenden App
}
```

`content.json` folgt dem Beispiel aus Konzept 6 (`sources`, `decks`, `notes`, `glossary`) und ergänzt `presets`, `media` sowie bei Sicherungen `settings`. Jede Notiz hat `type`, optional `typeVersion` (fehlt: aktuelle Version des Typs), `fields`, `tags`, `tier` (fehlt: `kern`), `sources`, `externalId`, `extra`, `annotation`, `license`. Stapel haben `parentId`, `name`, optional `color`, `icon`, `description`, `archived`, `presetId`, `settings` (= `overrides`) und `position`; fehlt `position`, gilt die Reihenfolge im Array. Mediendaten: `{ id, mime, hash, width?, height?, size?, originalName?, license?, file }`.

`glossary` und `links` sind im Schema enthalten, damit Pakete der Pipeline gültig sind. Solange es keine Repositories dafür gibt (M8), zählt der Import sie im Bericht und übernimmt sie nicht. Ein späterer Re-Import derselben Datei holt sie idempotent nach.

### 2 · Schema, Typen und JSON Schema

- Zod-Schemas in `packages/format/src/schema/` (`ManifestSchema`, `ContentSchema`, `ProgressCardSchema`, `ProgressLogSchema`), alle `looseObject`. Typen per `z.infer`.
- Format-Schemas sind **nicht** die Kern-Schemas: Zeitstempel sind optional, IDs beliebige nicht leere Zeichenketten bis 200 Zeichen, Standardwerte werden beim Einlesen gesetzt. Fortschritt nutzt `CardScheduleSchema`, `SchedulerSnapshotSchema` und die Protokollfelder aus `@kartei/core` direkt.
- `fields` einer Notiz prüft das Schema des Kartentyps aus `builtinCardTypes()`. Unbekannte Typen werden mit Feldern unverändert übernommen (Platzhalter in der Lernansicht wie bisher).
- `pnpm --filter @kartei/format schema` schreibt `docs/format/lernpaket-v1.schema.json` (`z.toJSONSchema`, Draft 2020-12). Die Feldschemas der Kartentypen kommen als `allOf`/`if`-`then` je `type` hinein. Ein Test vergleicht die eingecheckte Datei mit der erzeugten, damit sie nie veraltet.
- Doku für Menschen und Pipeline: `docs/format/lernpaket.md`.

### 3 · IDs, Medienverweise, Einlesen

- **IDs:** `localId(kind, raw)`: ist `raw` eine UUID, wird sie kleingeschrieben übernommen, sonst `uuidv5("<kind>:<raw>", LERNPAKET_NAMESPACE)` mit `kind` aus `deck`, `note`, `preset`, `source`, `media`. Verweise (`deckId`, `parentId`, `sourceId`, `presetId`) laufen durch dieselbe Funktion. Lesbare IDs aus Pipelines sind damit stabil über jeden Import hinweg.
- **Medien kanonisch:** Markdown `![](media:<id>)`, Bildverdeckung `image: { mediaId, width, height }`. Beim Einlesen sind zusätzlich Pfade erlaubt: `![](media/herz.webp)` und `image: "media/herz.webp"`. Solche Dateien werden wie ein Upload behandelt (`ingestImage`: Hash der Originalbytes, `mediaIdFor`, WebP, 2560 px) und die Verweise umgeschrieben.
- Medien mit `id` und `hash` werden **nicht** neu kodiert: Der Import prüft SHA-256 der Bytes gegen `hash`, prüft den Typ (Rasterbild oder Audio, nie SVG, `looksLikeSvg`) und speichert die Bytes unverändert unter der `id`. Abweichender Hash: Medium verworfen, Bericht.
- **Grenzen** wie ADR 0011: `maxEntryBytes` 256 MiB je Eintrag, Summe als Plausibilitätsgrenze, `content.json` höchstens 64 MiB. Fehlercodes `NOT_A_ZIP`, `NOT_A_LERNPAKET`, `UNSUPPORTED_VERSION`, `BAD_JSON`, `INVALID`, `TOO_LARGE` mit Pfad der ersten ungültigen Stelle.

### 4 · Versionierung und Migrationen des Formats

- `CURRENT_VERSION = 1`. Neue optionale Felder erhöhen die Version nicht, ältere Leser ignorieren sie beim Prüfen und bewahren sie in den Datensätzen (`looseObject`).
- Inkompatible Änderung: `version + 1` und eine reine Funktion `migrations[n]: (raw: RawPackage) => RawPackage` von n nach n+1, angewendet auf das rohe JSON (Manifest, Inhalt, Lernstand-Zeilen) **vor** der Zod-Prüfung. Jede Version behält eine selbst geschriebene Beispieldatei in `packages/format/fixtures/v<n>/`, die für immer importierbar bleiben muss (Test).
- Datei neuer als die App: Abbruch vor dem ersten Schreiben mit `UNSUPPORTED_VERSION` („Bitte die App aktualisieren“). Nie teilweise importieren.
- `typeVersion` einer Notiz über der Version des lokalen Kartentyps wird gespeichert wie beim Sync; `canEdit` sperrt dann das Bearbeiten (ADR 0010 Abschnitt 9).

### 5 · Import-Kern (gemeinsam für `.lernpaket` und Anki)

Beide Formate werden zuerst in dieselbe Zwischendarstellung übersetzt:

```ts
export interface ImportBundle {
  origin: 'lernpaket' | 'anki';
  kind: 'share' | 'backup';
  presets: BundlePreset[];
  sources: BundleSource[];
  decks: BundleDeck[];             // Eltern vor Kindern
  notes: BundleNote[];             // je Notiz: Felder, Karten-Schlüssel, optional Fortschritt
  settings?: Partial<UserSettings>;
  unsupported: Record<string, number>; // z. B. { glossary: 12, links: 3 }
}
export interface BundleNote {
  note: NoteInput;                 // id lokal, externalId, Felder, Metadaten, import-Herkunft
  update: 'always' | 'ifNewer' | 'ifSourceChanged';
  cards?: BundleCard[];            // nur mit Lernstand; sonst aus generateCards
  logs?: BundleLog[];              // Protokolle; fsrsBefore/fsrsAfter dürfen fehlen
  media: string[];                 // Medien-IDs, die vorher gespeichert sein müssen
}
```

`applyImport(bundle, writer, o: { signal, onProgress, dayFrame, batchSize = 100 }) → ImportReport` in `packages/format` ist rein bis auf den eingespeisten `ImportWriter` (Abschnitt 7) und bearbeitet die Notizen in Blöcken.

**Zuordnung einer Notiz:** zuerst lebende Notiz mit gleicher `externalId`, dann gleiche `id`. Gefunden über `externalId` mit anderer `id`: die lokale `id` bleibt, Karten der Datei werden über ihren `key` auf `cardIdFor(lokaleId, key)` umgeschrieben, Protokolle entsprechend. Karten ohne `key` (nicht ableitbar) fallen dann samt Protokollen weg, Bericht.

**Aktualisieren** je `update`:

| Regel | Einsatz | Inhalt wird überschrieben, wenn |
| --- | --- | --- |
| `always` | `.lernpaket` zum Teilen und aus der Pipeline (Konzept 4.12: korrigierte Fassung) | Inhalt abweicht |
| `ifNewer` | Wiederherstellen einer Sicherung | `updatedAt` der Datei neuer als lokal |
| `ifSourceChanged` | Anki (ADR 0015 Abschnitt 9) | Quelle geändert und lokal seit dem letzten Import unverändert |

Im Dialog lässt sich `always` auf „lokale Änderungen behalten“ (`ifNewer`) umstellen. Aktualisiert wird immer über die Schlüsselregel (ADR 0010): gleiche Schlüssel, gleiche Karten, gleicher Lernstand; entfallene Schlüssel werden weich gelöscht, zurückkehrende mit Lernstand wiederhergestellt. Die Notiz behält ihren Stapel. Lokal gelöschte Notizen bleiben gelöscht. Stapel: vorhandene behalten Elternstapel und Position, `always` übernimmt Name, Farbe, Symbol, Beschreibung und `settings`.

**Lernstand:**

- Protokolle sind unveränderlich. Vorhandene `id` wird übersprungen, nie überschrieben.
- Je betroffener Karte: vorhandene und neue Protokolle vereinigen, nach `(at, id)` sortiert über `effectiveLogs` nachrechnen, fehlendes `fsrsBefore`/`fsrsAfter` der neuen Protokolle aus diesem Lauf setzen, `recomputeSchedule` als Kartenzustand schreiben. Der Zustand in `progress/cards.jsonl` ist nur Information, maßgeblich sind die Protokolle (ADR 0007).
- `suspended`, `flags`, `buriedUntil`, `position` aus der Datei gelten für neu angelegte Karten und bei `ifNewer`, sonst bleibt der lokale Wert. Der Lernstand eines Empfängers wird von einem geteilten Paket nie verändert.
- Ohne Lernstand entstehen Karten aus `generateCards` mit Positionen in Notizreihenfolge hinter den vorhandenen.

**Szenario 7** ist damit der Fall `always` + gleiche `externalId` + gleiche Schlüssel: neuer Text, gleiche Karten-IDs, Protokolle und Zustand unberührt.

**Bericht** `ImportReport`: Zahlen je Art (angelegt, aktualisiert, unverändert, übersprungen, Konflikt), Protokolle (neu, vorhanden, verworfen), Medien (neu, vorhanden, verworfen), `unsupported`, Liste der Notiz-IDs „aktualisiert“ (für die Option „geänderte Karten markieren“, später). Keine Inhalte.

### 6 · Lokale Sicherung = `.lernpaket` mit `kind: 'backup'`

**Ja, die Sicherung ist ein `.lernpaket` mit Lernstand und Medien.** Begründung:

- Ein Format, ein Leser, eine Idempotenzregel, ein Satz Tests. Jede Verbesserung am Import schützt auch die Sicherung.
- Das Format ist versioniert und migrierbar. Eine Sicherung von heute bleibt mit jeder späteren App lesbar, unabhängig von Dexie-Versionen.
- Prüfung beim Einlesen: Eine beschädigte Datei wird erkannt, bevor etwas geschrieben wird.
- Offen lesbar (ZIP + JSON). Melli bleibt nicht an die App gebunden, und Konzept 9.9 („JSON+Medien-ZIP“) ist erfüllt.

**Inhalt der Sicherung** über das Teilen hinaus: alle Stapel (auch archivierte), alle Presets, alle Quellen, alle lebenden Medien, `settings` (`UserSettings` ohne `updatedAt`), alle Karten lebender Notizen **einschließlich weich gelöschter** (damit ein späterer Moduswechsel den Lernstand zurückholt) und alle Protokolle dieser Karten mit allen Arten (`undo` eingeschlossen) und unverändert mit Zeitstempeln. Nicht enthalten: laufende Sitzungen, Fehlerprotokoll, Geräte-ID, gelöschte Notizen und Stapel.

**Wiederherstellen** ist ein Import mit `update: 'ifNewer'`: Es wird nie etwas Lokales gelöscht, Neueres bleibt, Protokolle werden vereinigt, Zustände neu berechnet. In eine leere Datenbank ergibt das genau den gesicherten Stand (Test: Rundreise gleich bis auf nichts). `settings` werden nur übernommen, wenn die Datenbank leer ist oder Melli zustimmt.

**„Automatisch“ im Browser:** Eine Web-App darf ohne Nutzergeste keine Datei außerhalb ihres Speichers anlegen, und eine Kopie im selben Speicher (IndexedDB, OPFS) verschwindet bei einer Räumung durch Safari mit. Deshalb in M4:

1. **Ein Tipp:** „Jetzt sichern“ erzeugt die Datei im Worker und öffnet auf dem iPad das Teilen-Menü (`navigator.share({ files })`, Ziel „In Dateien sichern“/iCloud Drive), sonst einen Download. Dateiname `kartei-affchen-sicherung-JJJJ-MM-TT.lernpaket`.
2. **Erinnerung:** `meta.lastBackupAt`; gab es seit der letzten Sicherung Bewertungen oder Bearbeitungen und ist sie älter als `backupReminderDays` (Standard 3, einstellbar, 0 = aus), zeigt die Startseite einen dezenten Hinweis mit Knopf.
3. **Vor riskanten Schritten:** Anki-Import, Wiederherstellen und `.lernpaket`-Import mit `always` in eine nicht leere Datenbank bieten zuerst „Vorher sichern“ an.

Eine echte Hintergrund-Sicherung in einen Ordner (File System Access, nur Chromium am Rechner) und eine Sicherung auf den Server sind nicht Teil von M4 (siehe Folgen).

### 7 · Schreib- und Lesewege für Import und Export

Neue Schnittstelle in `@kartei/core`, umgesetzt in Memory-Store und Dexie, mit gemeinsamen Vertragstests:

```ts
export interface ImportWriter {
  /** Live and soft-deleted notes with these external ids or ids (one indexed query each). */
  findNotes(q: { externalIds: readonly string[]; ids: readonly Id[] }): Promise<Note[]>;
  findDecks(ids: readonly Id[]): Promise<Deck[]>;          // incl. soft-deleted
  listCardsByNotes(noteIds: readonly Id[]): Promise<Card[]>; // incl. soft-deleted
  listLogsByCards(cardIds: readonly Id[]): Promise<ReviewLog[]>;
  /** One transaction: upserts complete records by id, appends logs whose id is absent. */
  commit(batch: ImportBatch): Promise<{ logsAdded: number; logsSkipped: number }>;
}
export interface ImportBatch {
  presets?: Preset[]; sources?: Source[]; decks?: Deck[];
  notes?: Note[]; cards?: Card[]; logs?: ReviewLog[]; settings?: UserSettings;
}
export interface ExportReader {
  /** Pages in stable order, so export never holds everything at once. */
  pageNotes(after: Id | null, limit: number): Promise<Note[]>;
  pageLogs(after: { at: IsoDateTime; id: Id } | null, limit: number): Promise<ReviewLog[]>;
  // decks, presets, sources, media list complete (small), cards via listCardsByNotes
}
```

- `commit` schreibt **vollständige** Datensätze einschließlich `createdAt`/`updatedAt`/`deletedAt` aus dem Import-Kern. Die fachlichen Regeln (Schlüssel, Reconcile, Zuordnung) liegen nur im Import-Kern, nicht im Speicher. Datensätze werden vor dem Schreiben mit den Kern-Schemas geprüft.
- Keine neue Dexie-Version: Die Indizes `notes.externalId`, `cards.noteId`, `reviewLogs.cardId`, `reviewLogs.[cardId+at]` und `reviewLogs.at` gibt es seit Version 1 bzw. 3.
- `KarteiStore` bekommt `importWriter` und `exportReader` als zusätzliche Eigenschaften. Die bestehenden Repositories bleiben unverändert.

## Alternativen

- **Kern-Schemas direkt als Format:** Pipelines müssten UUIDs, Zeitstempel und Positionen erzeugen und jede interne Schemaänderung bräche das Format. Verworfen.
- **Eine große `content.json` auch für den Lernstand:** einfach, aber bei 100.000 Protokollen ein String von über 50 MB im Speicher. Verworfen zugunsten JSON Lines in Teilen.
- **Sicherung als Dexie-Export (`dexie-export-import`):** exakt und schnell, aber an die interne Datenbankversion gebunden, ohne Prüfung beim Einlesen und mit internen Tabellen (Sitzungen, Fehlerprotokoll). Eine alte Sicherung wäre nach einer Dexie-Migration nicht sicher einspielbar. Verworfen.
- **Automatische Kopie im Browserspeicher (OPFS):** schützt nur vor eigenen Programmfehlern, nicht vor Räumung durch Safari oder gelöschten Websitedaten, also nicht vor dem wahrscheinlichsten Verlust. Verworfen für M4.
- **Wiederherstellen als „alles ersetzen“:** löscht lokale Änderungen seit der Sicherung, ein falsch gewählter Dateiname wäre Datenverlust. Verworfen zugunsten „vereinigen, Neueres gewinnt“.
- **Schreiben über die bestehenden Repositories:** zu langsam (ADR 0015 Alternativen) und ohne Möglichkeit, Zeitstempel und weich gelöschte Karten aus einer Sicherung zu übernehmen.
- **Zustand aus `cards.jsonl` übernehmen:** widerspräche „Protokolle sind die Quelle der Wahrheit“ (ADR 0007).

## Ergänzung zu Abschnitt 5 (Umsetzung F5)

- **`ifSourceChanged`:** Der Import-Kern setzt bei Notizen mit dieser Regel `note.import.importedAt` auf den Zeitpunkt des Schreibens und setzt `updatedAt` gleich. Ist `updatedAt` später größer, wurde lokal bearbeitet; dann zählt eine Änderung der Quelle (`import.ankiModified`) als Konflikt, die lokale Fassung bleibt.
- **Stapel, Presets, Quellen** bestehender Datensätze regelt `ImportBundle.structureUpdate` (`never` = Standard, lokal bleibt; `always`; `ifNewer`). Weich gelöschte bleiben gelöscht. Dafür hat der `ImportWriter` `findPresets`, `findSources` und `lastCardPosition`.
- **Neue Karten** ohne Position aus der Datei kommen in Bundle-Reihenfolge hinter die größte vorhandene Kartenposition. Nur neue Karten verbrauchen eine Position, damit ein fortgesetzter Lauf dasselbe Ergebnis hat.
- **Teilen (`kind: 'share'`):** Protokolle und Zustand aus der Datei gelten nur für Karten, die in diesem Lauf neu entstehen, und berühren nie vorhandene Karten (gezählt als verworfen). Bei Sicherungen und Anki gilt die Vereinigung.
- **Protokoll-IDs** gelten global: Eine ID, die schon für eine andere Karte existiert, wird verworfen, bevor der Zustand berechnet wird (`ImportWriter.findLogIds`).
- **Gelöschter Stapel:** Neue Notizen für einen lokal gelöschten Stapel werden übersprungen (`skippedDeckDeleted`), der Stapel bleibt gelöscht. Eine Notiz-ID, die im Bundle doppelt vorkommt, wird nur einmal verarbeitet.
- **`annotation`** (eigene Anmerkung) wird nie überschrieben, auch nicht bei `always`.
- **Medien** sieht der Import-Kern nicht; die Zahlen im Bericht liefert der Ablauf (F11).

## Ergänzung zu Abschnitt 6 (Umsetzung F6)

- **Manifest zuletzt:** Die Zahlen in `counts` stehen erst am Ende fest. Ein Vorlauf zum Zählen hieße, alle Protokolle zweimal zu lesen. Die App schreibt `manifest.json` deshalb als letzten ZIP-Eintrag. „Zuerst gelesen“ gilt für Leser, die über das zentrale Verzeichnis zugreifen (`unzip`, fflate). Die Reihenfolge der Einträge ist nicht Teil des Formats.
- **Medien vor `content.json`:** Ein erster Durchlauf über die Notizen sammelt Medien- und Quellenverweise, dann werden die Medien geschrieben, dann `content.json` mit den Notizen und nur den Medien, deren Bytes vorhanden waren. Ein dritter Durchlauf liefert die Kartenschlüssel für `cards.jsonl`. Notizen werden also dreimal seitenweise gelesen, Protokolle einmal.
- **Auswahl beim Teilen:** Ein gewählter Stapel bringt seine Unterstapel mit. Ein gewählter Unterstapel wird im Paket zur Wurzel. Ohne `deckIds` gehen alle lebenden Stapel hinein.
- **Gelöschte Presets und Quellen** gehören nicht in die Sicherung, wie gelöschte Stapel und Notizen.
- **Teilen-Menü nur auf Touch-Geräten** (`pointer: coarse`), sonst Download. Desktop-Chrome unter Windows kann zwar Dateien teilen, ein Download ist dort aber das Erwartete. Safari verlangt für `navigator.share` eine frische Nutzergeste. Dauert die Sicherung zu lange, meldet der Browser `NotAllowedError`, und die Oberfläche zeigt „Datei sichern“ für einen zweiten Tipp. Schließt Melli das Teilen-Menü, bleibt die Datei für diesen Knopf bereit.
- **`meta.lastBackupAt`** steht in der Tabelle `meta` und ist über `SettingsRepository.getLastBackupAt`/`setLastBackupAt` erreichbar (Memory-Store und Dexie, Vertragstest). Es wird gesetzt, wenn die Datei geteilt oder heruntergeladen wurde, nicht beim Abbrechen. Gerätelokal, nicht Teil von Sicherung oder Sync.
- **Worker:** `apps/web/src/data/export.worker.ts` öffnet eine eigene Dexie-Verbindung und faltet die Stücke alle 8 MB in einen `Blob`, damit der Browser sie aus dem Heap auslagern kann. Abbrechen beendet den Worker.

## Ergänzung zu Abschnitt 3 (Umsetzung F10)

- **Prüfung vor dem Schreiben:** `readLernpaket` liest und prüft alles (Grenzen, Manifest, Version, JSON, Zod, Felder je Kartentyp, Hash und Typ der Medien) und schreibt nichts. Die Version wird gleich nach dem Manifest geprüft, damit eine neuere Datei immer `UNSUPPORTED_VERSION` meldet, auch wenn sonst etwas kaputt ist. Ungültige Notizfelder brechen die ganze Datei ab (`INVALID` mit Pfad), statt einzelne Notizen zu überspringen: Ein Fehler in einer Pipeline soll laut sein. Ausgenommen sind unbekannte Typen und Notizen mit neuerer `typeVersion`.
- **Grenzen:** Zusätzlich zu 256 MiB je Eintrag und 64 MiB für `content.json` gelten 4 GiB für die Summe der angegebenen Größen und 100.000 Einträge. Maßgeblich ist die Größe im ZIP-Verzeichnis. fflate schneidet bei einer zu kleinen Angabe ab (Speicher bleibt begrenzt), das scheitert dann an JSON oder Hash.
- **Medien:** Mit `id` und `hash` werden die Bytes geprüft und unverändert zurückgegeben. Der Typ wird an Magic Bytes erkannt und muss zur Familie (`image`/`audio`) des angegebenen `mime` passen; gespeichert wird der erkannte Typ. Die geprüften Medien kommen als Liste mit `bytes()` zurück (je Aufruf neu entpackt), sodass nie alle zugleich entpackt im Speicher liegen. Der Preis ist doppeltes Entpacken (bei unkomprimiert abgelegten Medien ohne Kosten).
- **Pfadverweise:** `ingestImage` liegt in `apps/web`, deshalb liefert der Leser die Bytes über den Rückruf `ingestPath(pfad, bytes)` und schreibt die Verweise um. Der Rückruf läuft als letzter Schritt und darf nur inhaltsadressierte Medien speichern. `null` verwirft den Pfad; eine Ausnahme beendet das Lesen. Ein verworfenes Markdown-Bild wird aus dem Text entfernt, eine Notiz mit verworfenem `image`-Feld entfällt und wird als `unsupported.notesWithoutImage` gezählt.
- **Nicht übernommen, nur gezählt (`unsupported`):** Notizen mit `deletedAt`, `links`, `glossary`, Karten und Protokolle ohne Notiz bzw. Karte.
- **Änderung am Import-Kern für Sicherungen:** `BundleCard` hat `createdAt` und `deletedAt`. Bei `origin: 'lernpaket'` und `kind: 'backup'` legt `applyImport` neue Karten mit den Zeitstempeln der Datei an, und weich gelöschte Karten, die die Notiz nicht mehr erzeugt (Schlüssel aus den Feldern verschwunden), werden samt Protokollen weich gelöscht wiederhergestellt. Ohne das ginge ihr Lernstand beim Wiederherstellen verloren. Teilen und Anki sind unverändert.
- **Regel für Stapel, Presets, Quellen:** folgt der Notizregel (`ifNewer` → `ifNewer`, `always` → `always`, `ifSourceChanged` → `never`). Fehlende Zeitstempel dieser Datensätze nehmen `manifest.createdAt`, sonst die Uhr.
- **Ohne Elternstapel in der Datei** ist ein Stapel ungültig (`INVALID`); ein `presetId` ohne Preset in der Datei wird `null`.

## Ergänzung zu Abschnitt 6 (Umsetzung F11, F12)

- **Teilen-Paket im Dialog:** „Lokale Änderungen behalten“ ist bei `.lernpaket` zum Teilen anfangs aus, die Datei gewinnt (`always`, Konzept 4.12, Szenario 7). Bei Anki ist es anfangs an (`ifSourceChanged`). Eine Sicherung bietet keine Option und gilt immer als `ifNewer`.
- **Teilen und Lernstand:** Auch mit „lokale Änderungen behalten“ (`ifNewer`) ändert ein geteiltes Paket `suspended`, `flags`, `buriedUntil` und `position` vorhandener Karten nie. Nur Sicherungen übernehmen diese Werte, wenn die Datei neuer ist.
- **Einstellungen einer Sicherung** gehen nur in eine Datenbank ohne lebende Stapel und ohne Notizen. Eine Zustimmung im Dialog für eine nicht leere Datenbank kommt später, bis dahin bleiben die lokalen Einstellungen.
- **Erinnerung:** zählt nur Bewertungen seit `lastBackupAt` (ein Indexzugriff über `reviews.firstAtAfter`). Bearbeitungen zählen nicht, weil Notizen keinen Index auf `updatedAt` haben. Wurde nie gesichert, zählt das Alter der ältesten Bewertung. `backupReminderDays` liegt in `UserSettings` (Standard 3, 0 = aus) und reist mit der Sicherung.
- **Daten-Seite `/daten`:** Import, Export, Sicherung und Wiederherstellen an einem Ort. Die Einstellungen verlinken dorthin. „Vorher sichern“ erscheint, sobald Stapel existieren, und lässt sich überspringen.
- **Analyse ohne Dekodierung:** Die Analyse einer Anki-Datei dekodiert keine Bilder. Für Bildverdeckungen nimmt sie einen Platzhalter von 1000 × 1000 Pixeln, damit die Zählung der Notizen stimmt.

## Folgen

- Kein neuer Dienst, keine Server-Änderung, keine Umgebungsvariable, keine Dexie-Version.
- `packages/format` hängt von `@kartei/core`, `@kartei/card-types` und `@kartei/scheduler` ab, dazu `fflate` (schon in `packages/anki`).
- Der Pilot (M6) hat vor M7 nur die Sicherung per Datei. Ob Lucas zusätzlich eine Sicherung auf den Server vor M7 will (eigener Endpunkt, verschlüsselt, ADR nötig), ist eine offene Frage.
- „Geänderte Karten markieren“ (Konzept 4.12) bekommt die Liste aus dem Bericht, die Markierung selbst kommt mit Statistik und Filtern (M8).
- Glossar und Verknüpfungen werden mit M8 im Import-Kern ergänzt. Das Format v1 enthält sie schon, die Version bleibt dabei 1.
- Weich gelöschte Karten in Sicherungen vergrößern die Datei geringfügig, halten aber das Versprechen aus ADR 0010, dass der Lernstand bei Rückkehr wiederkommt.
- Die Sync-Zusammenführung (M7) kann den Import-Kern nicht ersetzen und umgekehrt: Sync arbeitet pro Feld mit HLC, der Import pro Datensatz. Beide teilen aber die Regel „Protokolle vereinigen, Zustand neu berechnen“.

# 0017 · Sync-Protokoll, lokale Buchführung und Server-Schema

Status: angenommen (2026-12-19, mit Nachtrag zur Umsetzung)
Datum: 2026-12-19
Betrifft: `packages/sync-protocol`, `packages/sync-client`, `packages/core` (Repository, Speicher-Testsuite), `packages/storage-dexie` (Version 4), `packages/scheduler` (Neuberechnung), `packages/db` (Migration `0002_sync.sql`), `apps/server` (`/api/sync/*`), `apps/web` (Auslöser, Hinweise), ADR 0002, 0005, 0006, 0007, 0008, 0012, 0014, 0016, ADR 0018 (Medien-Sync), Konzept 9.5, 9.7, 12 (Szenarien 8 bis 11)

## Kontext

Konzept 9.5 legt die Grundsätze fest: Wiederholungsprotokolle sind Quelle der Wahrheit und werden als Vereinigungsmenge zusammengeführt, bearbeitbare Objekte pro Feld nach HLC („letzte Änderung gewinnt“), Löschen als eigenes Feld, Push in Paketen bis 500, Pull ab Cursor bis 1000 mit `hasMore`, `server_seq` aus einer Postgres-Sequenz, `instance_id` zur Erkennung von Datenverlust, `X-Sync-Protocol` mit 426. Offen sind das konkrete HLC-Format, wo die Feld-Zeitstempel lokal liegen, wie das Stempeln ohne Änderung der Aufrufer passiert, welche Felder wie fein zusammengeführt werden, das Server-Schema, die Erkennung eines zurückgespielten Backups, die Kontobindung des lokalen Bestands und die offene Aufgabe aus ADR 0014 (alte Clients lehnen Adapter-2-Protokolle ab).

Randbedingungen: offline zuerst (CLAUDE.md Regel 5), rückwärtsverträgliche Migrationen in Postgres und Dexie (Regel 4, ADR 0002, 0006), RLS mit `SET LOCAL app.user_id` über `withUser` (`packages/db/src/client.ts`), keine weiteren Dienste, RAM-Budget, Entitäten sind Zod-`looseObject` mit Erhalt unbekannter Felder (ADR 0005), `card.schedule` ist aus Protokollen abgeleitet (ADR 0007, `recomputeSchedule` in `packages/scheduler/src/fsrs.ts`, `effectiveLogs` in `undo.ts`), der Kern kennt keinen Kartentyp.

Medien (Dateiinhalt, `/api/media/missing`, tus-Upload, Abruf, Aufräumjob) regelt ADR 0018. Dieses ADR überträgt nur die Metadaten-Datensätze der Tabelle `media`.

## Entscheidung

### 1 · HLC

**Format** (ein String, als String sortierbar, Vergleich nach Code-Einheiten):

```
<ms:15 Dezimalstellen>-<zähler:5 Dezimalstellen>-<deviceId klein geschrieben>
001766150400000-00000-0193f2c4-7a1b-7c3e-9d2a-5b6c7d8e9f01
```

* `ms` = physische Zeit in Millisekunden seit Epoche, links mit Nullen auf 15 Stellen. `zähler` 0 bis 99999. `deviceId` aus `settings.getDeviceId()`, klein geschrieben.
* Zod: `HlcSchema = z.string().regex(/^\d{15}-\d{5}-[0-9a-f-]{36}$/)`.
* Funktionen in `packages/sync-protocol/src/hlc.ts`:

```ts
export interface HlcParts { ms: number; counter: number; node: string }
export function formatHlc(p: HlcParts): Hlc;
export function parseHlc(h: Hlc): HlcParts;          // wirft bei ungültigem Format
export function hlcFromIso(iso: IsoDateTime, node: string): Hlc; // Zähler 0, für Altbestand
export const MAX_DRIFT_MS = 24 * 60 * 60 * 1000;
export class HlcClock {
  constructor(node: string, now: () => number, last?: Hlc | null);
  tick(): Hlc;                  // lokales Ereignis
  receive(remote: Hlc): void;   // nach Pull und nach Push-Antwort
  get last(): Hlc | null;
}
```

* **Tick:** `p = now()`. Ist `p > last.ms`, dann `(p, 0)`, sonst `(last.ms, last.counter + 1)`. Läuft der Zähler über 99999, wird `ms + 1` mit Zähler 0 genommen.
* **Receive:** Liegt `remote.ms` mehr als `MAX_DRIFT_MS` vor `now()`, wird die Uhr nicht vorgestellt (Schutz vor einem Gerät mit Uhr im Jahr 2099), der Datensatz wird trotzdem zusammengeführt. Sonst `last = max(last, (remote.ms, remote.counter))` nach (ms, zähler), Knoten bleibt der eigene. Der nächste Tick liegt damit sicher hinter allem, was das Gerät gesehen hat.
* **Physische Zeit mit Korrektur:** `now = () => Date.now() + clockOffsetMs`. `hello` (Abschnitt 6) liefert `serverTime`, der Client setzt `clockOffsetMs = serverTime - (sentAt + receivedAt) / 2`, wenn der Betrag 2 s übersteigt, sonst 0, und speichert ihn in `meta`. Ein Gerät, dessen Uhr eine Stunde falsch geht, stempelt nach dem ersten Abgleich richtig. Rückwärts springende Korrektur ist unschädlich, weil Tick nie unter `last` fällt.
* **Persistenz:** Der letzte HLC liegt in `meta` (Schlüssel `sync.hlc`) und wird in derselben Transaktion wie jede gestempelte Änderung geschrieben. Nach Neustart ist die Uhr damit monoton.
* **Server:** stempelt nicht. Er lehnt Einträge ab, deren HLC mehr als `MAX_DRIFT_MS` vor seiner Zeit liegt (Grund `clockAhead`). Der Client stempelt diese Pfade dann lokal neu (`tick()` mit korrigierter Uhr, Wert unverändert) und schickt sie erneut. Dieser Weg ist selten und wird nur einmal je Push versucht.
* `ReviewLog.at` bleibt unkorrigierte Gerätezeit (die Sitzungs-Engine rechnet mit derselben Uhr). Für die Reihenfolge der Protokolle zählt weiter `(at, id)` (ADR 0007). Ob `at` später ebenfalls korrigiert wird, ist eine offene Frage.

### 2 · Lokale Buchführung (Dexie Version 4)

Neue Tabellen, keine Datenmigration (`upgrade` leer), ältere Versionen laufen weiter:

```ts
{ version: 4, stores: {
  fieldClocks: '[t+id]',          // { t: SyncedTable, id, clocks: Record<Path, Hlc> }
  outbox: '[t+id], seq',          // { t, id, paths: Path[], seq: number, rev: number }
  syncQuarantine: '++n, [t+id]',  // { n, t, id, raw: unknown, reason: string, appVersion: string }
} }
```

* **Feld-Uhren getrennt vom Datensatz,** nicht als verstecktes Feld `_hlc` im Objekt. Weil die Entitäten `looseObject` sind, würde ein `_hlc` an jeden Aufrufer, in den `.lernpaket`-Export und über den Import auf fremde Geräte durchsickern.
* **Altbestand ohne Uhren-Zeile:** Fehlt `fieldClocks[t, id]`, gilt für jeden vorhandenen Pfad `hlcFromIso(record.updatedAt ?? record.createdAt, deviceId)`. Beim ersten Stempeln des Datensatzes wird die Zeile vollständig angelegt (geänderte Pfade mit neuem HLC, übrige mit dem abgeleiteten). So kostet das Upgrade nichts, und Bestand von vor M7 verliert gegen jede spätere Änderung.
* **Ausgangswarteschlange:** eine Zeile je `(t, id)`, Pfade werden vereinigt, `rev` zählt bei jeder Änderung hoch, `seq` (aus `meta` `sync.outboxSeq`) ordnet die Abgabe. Protokolle stehen als `t: 'reviewLogs'` ohne Pfade darin.
* **Sync-Zustand** in `meta`, Schlüssel `sync.state`:

```ts
interface SyncState {
  accountId: string | null;     // Bindung, Abschnitt 10
  instanceId: string | null;    // zuletzt gesehene Server-Instanz
  cursor: number;               // höchste gezogene server_seq (0 = nie)
  lastPushSeq: number;          // höchste server_seq aus Push-Antworten
  clockOffsetMs: number;
  lastSuccessAt: IsoDateTime | null;
  status: 'idle' | 'dataLoss' | 'accountMismatch' | 'updateRequired';
}
```

* **Stempeln zentral im Speicher-Layer.** Jeder schreibende Weg (`decks`, `presets`, `notes`, `cards`, `sources`, `media.put`, `settings.updateUser`, `reviews.record` samt Undo-Protokoll, `importWriter.commit`, künftige Repositories für Glossar, Verknüpfungen, Prüfungen, Dienstplan) ruft in seiner bestehenden Transaktion eine gemeinsame Hilfsfunktion auf. Aufrufer ändern sich nicht. Die reine Logik liegt in `packages/sync-protocol/src/fields.ts`:

```ts
export function toPaths(t: SyncedTable, record: Record<string, unknown>): Record<Path, unknown>;
export function fromPaths(t: SyncedTable, paths: Record<Path, unknown>): Record<string, unknown>;
export function changedPaths(t: SyncedTable, before: Record<string, unknown> | undefined,
                             after: Record<string, unknown>): Path[]; // ohne LOCAL_ONLY, ohne updatedAt
```

  Die Speicher rufen sie über eine kleine Schnittstelle in `packages/core/src/sync-ledger.ts` auf, die Memory- und Dexie-Speicher gleich umsetzen:

```ts
export interface SyncLedgerTx {               // innerhalb der Schreibtransaktion
  stamp(t: SyncedTable, before: object | undefined, after: object): void; // Uhren + Outbox
  stampLog(log: ReviewLog): void;                                          // nur Outbox
}
```

  Liefert `changedPaths` nichts (zum Beispiel `cards.setSchedule`), entsteht weder Uhr noch Outbox-Eintrag. `packages/core` hängt dafür von `@kartei/sync-protocol` ab, `sync-protocol` hängt nur von `zod` ab (kein Zyklus).

* **Neue Repository-Schnittstelle** `KarteiStore.sync`:

```ts
export interface SyncRepository {
  getState(): Promise<SyncState | null>;
  setState(s: SyncState): Promise<void>;
  /** Älteste Outbox-Einträge, höchstens `limit`, als fertige Nachrichtenteile. */
  pending(limit: number): Promise<{ changes: ChangeRecord[]; logs: ReviewLog[]; marks: OutboxMark[] }>;
  /** Entfernt nur Zeilen, deren `rev` noch der Marke entspricht. */
  ack(marks: readonly OutboxMark[]): Promise<void>;
  /** Führt Fremdänderungen zusammen, ohne Outbox, mit HlcClock.receive. */
  applyRemote(changes: readonly ChangeRecord[], logs: readonly unknown[],
              purged: readonly RecordKey[]): Promise<{ cardsToRecompute: Id[]; quarantined: number }>;
  /** Alle Datensätze mit Uhren und alle Protokolle seitenweise, für Erst- und Wiederherstellungs-Upload. */
  scanAll(after: ScanCursor | null, limit: number): Promise<{ changes: ChangeRecord[]; logs: ReviewLog[]; next: ScanCursor | null }>;
  outboxSize(): Promise<number>;
  /** Löscht Uhren, Outbox, Quarantäne und sync.state (Abmelden mit Leeren, Kontowechsel). */
  reset(): Promise<void>;
  retryQuarantine(): Promise<number>;
}
```

* **Vertragstests** (`packages/core/src/testing/contract.ts`, laufen für Memory- und Dexie-Speicher): jede Schreibmethode erzeugt genau die erwarteten Pfade in `pending`; `setSchedule` erzeugt nichts; `applyRemote` erzeugt nichts in der Outbox und ist idempotent; `ack` mit veralteter `rev` lässt die Zeile stehen; Altbestand ohne Uhren-Zeile liefert HLCs aus `updatedAt`; `importWriter.commit` und `reviews.record` (inklusive Undo) landen in der Outbox; unbekannte Felder überstehen Hin- und Rückweg. Dazu ein Dexie-Test v3 → v4 mit Bestand.

### 3 · Was synchronisiert wird

`SyncedTable = 'decks' | 'presets' | 'notes' | 'cards' | 'sources' | 'links' | 'glossaries' | 'glossaryEntries' | 'exams' | 'dayPlans' | 'media' | 'settings'` plus Protokolle (`reviewLogs`) als eigener Kanal.

* `settings` ist ein Datensatz mit der festen ID `00000000-0000-0000-0000-000000000000`, pro Feld zusammengeführt (`dayStartHour`, `timezone`, `defaultPresetId`, `backupReminderDays`, unbekannte Felder).
* Nur lokal: `sessions` (Wiederaufnahme ist gerätebezogen), `meta` (Geräte-ID, letzte Sicherung, Importbericht, Sync-Zustand), `logs` (Fehlerprotokoll, eigener Weg nach ADR 0009), `mediaBlobs` (ADR 0018), die neuen Tabellen aus Abschnitt 2.
* `media` überträgt nur Metadaten. Fehlt lokal der Blob, lädt ihn der Medien-Sync nach ADR 0018.

### 4 · Granularität der Felder

* **Pfad = Feld der obersten Ebene.** Ausnahme sind die Abbildungen in `NESTED_MAP_FIELDS`, die eine Ebene tiefer pro Schlüssel zusammengeführt werden:

```ts
export const NESTED_MAP_FIELDS = {
  notes: ['fields'], decks: ['overrides'], presets: ['settings'], cards: ['subItems'],
} as const;
export const LOCAL_ONLY_FIELDS = { cards: ['schedule'] } as const;
```

  Pfadschreibweise `fields/Vorderseite`, Schlüssel mit JSON-Pointer-Escaping (`~` → `~0`, `/` → `~1`). Ist der Wert eines solchen Felds kein einfaches Objekt, gilt er als ein Wert unter dem Pfad des Felds. Damit kollidieren zwei Geräte, die Vorder- und Rückseite derselben Notiz ändern, nicht. Szenario 9 (Vorderseite gegen Tags) ist schon auf oberster Ebene getrennt.
  Liegen ein Gesamtwert (`fields`) und Unterpfade (`fields/x`) nebeneinander vor, gewinnt der jüngste HLC: Ein Gesamtwert, der nicht älter ist als ein Unterpfad, verdrängt diesen; Unterpfade mit jüngerem HLC werden auf den Gesamtwert aufgesetzt (`fieldMapValues`).
* **Entfernte Felder oder Schlüssel** werden als `{ h, del: true }` übertragen.
* **Löschen** ist das Feld `deletedAt` mit eigenem HLC (Konzept „Feld `deleted`“). Wiederherstellen setzt `deletedAt` mit neuerem HLC auf `null`. Eine Bearbeitung anderer Felder holt einen gelöschten Datensatz nicht zurück.
* **`updatedAt`** löst allein keinen Push aus und wird beim Zusammenführen als Maximum übernommen, nicht nach HLC. `createdAt` ist ein normales Feld.
* **`card.schedule` wird nie übertragen.** Er ist reine Ableitung. Trifft eine Karte neu ein, bekommt sie `initialSchedule()` und wird sofort neu berechnet (Abschnitt 5).
* `subItems` (Hervorhebung bei Bildverdeckung) bleibt vorerst ein gespeicherter Wert, pro Schlüssel zusammengeführt. Eine Ableitung aus `failedSubItems` der Protokolle ist möglich, aber nicht Teil von M7.

### 5 · Protokolle

* Vereinigungsmenge nach `id`, lokal über die bestehende Prüfung in `importWriter.findLogIds`, auf dem Server `INSERT … ON CONFLICT DO NOTHING`. Ein Protokoll wird nie verändert, auch nicht bei gleicher ID mit anderem Inhalt (das erste gewinnt, der Server meldet es nicht als Fehler).
* Undo ist ein eigenes Protokoll (`kind: 'undo'`, ADR 0008) und reist wie jedes andere.
* Nach `applyRemote` berechnet `sync-client` für jede Karte aus `cardsToRecompute` (Karten neuer Protokolle und neu eingetroffene Karten, sofern lokal vorhanden) `recomputeSchedule(cardId, await store.reviews.listByCard(cardId))` und schreibt mit `cards.setSchedule`. Die Neuberechnung nutzt `effectiveLogs`. Weil `setSchedule` nichts stempelt, entsteht kein Push. Eine laufende Sitzung sieht danach `stale` aus `reviews.record` und reagiert wie heute.
* Protokolle, die das lokale Schema nicht versteht (zum Beispiel ein künftiger `adapter: 3`), oder deren Neuberechnung wirft, kommen in `syncQuarantine`. Der Cursor läuft trotzdem weiter, die Daten liegen sicher auf dem Server und im Quarantäne-Speicher. Nach einem App-Update (anderes `appVersion`) versucht `retryQuarantine` sie erneut. So hängt der Abgleich nie an einem Datensatz fest. Dasselbe gilt für Datensätze, die nach dem Zusammenführen das Entitäts-Schema verletzen.

### 6 · Nachrichten und Endpunkte (`packages/sync-protocol/src/messages.ts`)

```ts
export const SYNC_PROTOCOL_VERSION = 1;
export const SYNC_PROTOCOL_HEADER = 'X-Sync-Protocol';
export const PUSH_MAX_ITEMS = 500;   // changes + logs
export const PULL_MAX_ITEMS = 1000;
export const MAX_RECORD_BYTES = 1_000_000;

export const FieldValueSchema = z.object({ h: HlcSchema, v: z.unknown().optional(), del: z.literal(true).optional() });
export const ChangeRecordSchema = z.object({
  t: SyncedTableSchema, id: z.uuid(), f: z.record(z.string().min(1), FieldValueSchema),
});
export const ReviewLogWireSchema = z.looseObject({ id: z.uuid(), cardId: z.uuid() }); // Server prüft nur das

export const HelloRequestSchema = z.object({
  deviceId: z.uuid(), cursor: z.number().int().nonnegative(),
  lastPushSeq: z.number().int().nonnegative(), instanceId: z.uuid().nullable(),
});
export const HelloResponseSchema = z.object({
  instanceId: z.uuid(), serverTime: z.number().int(),
  status: z.enum(['ok', 'dataLoss', 'newDevice']),
  accountEmpty: z.boolean(), maxSeq: z.number().int().nonnegative(),
});
export const PushRequestSchema = z.object({
  deviceId: z.uuid(), instanceId: z.uuid(),
  changes: z.array(ChangeRecordSchema), logs: z.array(ReviewLogWireSchema),
}); // refine: changes.length + logs.length <= PUSH_MAX_ITEMS
export const PushResponseSchema = z.object({
  serverTime: z.number().int(), maxSeq: z.number().int().nonnegative(),
  rejected: z.array(z.object({ t: z.string(), id: z.string(), reason: z.enum(['clockAhead', 'tooLarge', 'invalid']) })),
});
export const PullResponseSchema = z.object({
  instanceId: z.uuid(), serverTime: z.number().int(),
  cursor: z.number().int().nonnegative(), hasMore: z.boolean(),
  changes: z.array(ChangeRecordSchema),      // voller Serverstand des Datensatzes mit allen Uhren
  logs: z.array(ReviewLogWireSchema),
  purged: z.array(z.object({ t: SyncedTableSchema, id: z.uuid() })),
});
```

* IDs gehen klein geschrieben über die Leitung. Lokale IDs sind heute klein (`crypto.randomUUID`, UUIDv5/v7-Erzeugung), ein Vertragstest sichert das.
* `POST /api/sync/hello`, `POST /api/sync/push`, `GET /api/sync/pull?cursor=&limit=&deviceId=` (limit Standard und Höchstwert 1000), alle hinter `requireUser`, alle in `withUser`.
* **Kontobindung je Anfrage:** Jede Anfrage trägt `X-Sync-Account: <Nutzer-ID>` (`SYNC_ACCOUNT_HEADER`); weicht sie von der Sitzung ab, antwortet der Server vor jeder Datenbankarbeit mit 409 `accountMismatch`, fehlt sie, mit 400 `accountHeaderRequired`, und der Client hält den Abgleich an und liest das Konto neu (wie bei 401), damit ein veralteter Tab nie Daten in das falsche Konto schreibt.
* **Statuscodes:** 426 wenn `X-Sync-Protocol` fehlt oder nicht in `{aktuell, aktuell − 1}` liegt (Body `{ minVersion, maxVersion }`); 401 ohne Anmeldung; 413 über `PUSH_MAX_ITEMS` oder über 8 MB Body; 400 bei Schemafehler; 409 `instanceMismatch`, wenn `instanceId` im Push nicht die des Servers ist (der Client muss erst über `hello` und gegebenenfalls Wiederherstellung). Ablehnung einzelner Einträge steht in `rejected`, der Rest wird angenommen.
* **Ablauf eines Abgleichs** (`sync-client`): `hello` → bei `ok`/`newDevice` Push-Schleife bis Outbox leer (je Paket `pending(500)`, `push`, `ack`, `lastPushSeq = max(...)`) → Pull-Schleife bis `hasMore = false` (je Seite `applyRemote`, Neuberechnung, dann `cursor` speichern) → `lastSuccessAt`. Push vor Pull, damit eigene Änderungen nicht von älteren Serverständen überdeckt erscheinen (die Zusammenführung ist ohnehin reihenfolgeunabhängig).

### 7 · Server-Schema (Migration `packages/db/migrations/0002_sync.sql`, nur hinzufügend)

Eine generische Tabelle für alle bearbeitbaren Objekte statt einer Tabelle pro Entität: Der Server versteht die Inhalte nicht (kein FSRS, keine Kartentypen), die Zusammenführung ist für alle gleich, neue Entitäten brauchen keine Migration, und unbekannte Felder neuerer Clients bleiben ohne Schemaänderung erhalten.

```sql
CREATE SEQUENCE sync_seq;

CREATE TABLE sync_record (
  user_id      uuid   NOT NULL REFERENCES auth_user(id) ON DELETE CASCADE,
  tbl          text   NOT NULL,
  id           uuid   NOT NULL,
  data         jsonb  NOT NULL,           -- zusammengesetzter Datensatz (ohne schedule)
  field_hlc    jsonb  NOT NULL,           -- Pfad -> { h, v?, del? }, Quelle der Zusammenführung
  server_seq   bigint NOT NULL,
  deleted_since timestamptz,              -- Serverzeit, ab der deletedAt nicht null ist
  purged       boolean NOT NULL DEFAULT false,
  PRIMARY KEY (user_id, tbl, id)
);
CREATE INDEX sync_record_seq ON sync_record (user_id, server_seq);
CREATE INDEX sync_record_purge ON sync_record (deleted_since) WHERE deleted_since IS NOT NULL AND NOT purged;

CREATE TABLE sync_review_log (
  user_id    uuid   NOT NULL REFERENCES auth_user(id) ON DELETE CASCADE,
  id         uuid   NOT NULL,
  card_id    uuid   NOT NULL,
  data       jsonb  NOT NULL,
  server_seq bigint NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, id)
);
CREATE INDEX sync_review_log_seq ON sync_review_log (user_id, server_seq);

CREATE TABLE sync_device (
  user_id    uuid NOT NULL REFERENCES auth_user(id) ON DELETE CASCADE,
  device_id  uuid NOT NULL,
  high_water bigint NOT NULL DEFAULT 0,  -- max(ausgelieferter Cursor, vergebene Push-seq)
  last_seen  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, device_id)
);

CREATE TABLE sync_server (
  singleton  boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  instance_id uuid NOT NULL DEFAULT gen_random_uuid()
);
INSERT INTO sync_server DEFAULT VALUES;
```

* RLS mit `ownedByUser` auf `sync_record`, `sync_review_log`, `sync_device`; Grants für `kartei_app` (SELECT, INSERT, UPDATE; DELETE nur auf `sync_device`). `sync_server` kommt mit Begründung in `RLS_EXEMPT` (keine Nutzerdaten), nur SELECT. `USAGE` auf `sync_seq`.
* Beide Datentabellen ziehen aus **einer** Sequenz, damit ein Cursor genügt. Pull: `(SELECT … FROM sync_record WHERE user_id = $u AND server_seq > $c) UNION ALL (SELECT … FROM sync_review_log …) ORDER BY server_seq LIMIT $n + 1`, `hasMore` aus der Zeile `n + 1`.
* **Push im Server:** eine Transaktion je Paket in `withUser`. Betroffene Zeilen mit `SELECT … FOR UPDATE` laden, `mergeFields` (Abschnitt 8) anwenden, nur bei echter Änderung `server_seq = nextval('sync_seq')` setzen und `data` mit `fromPaths` neu bilden. Protokolle mit `ON CONFLICT DO NOTHING RETURNING`, nur eingefügte bekommen eine Nummer. Danach `sync_device.high_water = greatest(high_water, maxSeq)`.
* **Sichtbarkeit in Nummernfolge:** Bei parallelen Transaktionen könnte eine niedrigere Nummer erst nach einer höheren sichtbar werden, ein Pull dazwischen würde sie überspringen. Deshalb nimmt jeder schreibende Sync-Vorgang (Push, Grabstein-Funktion) vor dem ersten `nextval` `pg_advisory_xact_lock(hashtext('sync:' || user_id))`. Pro Nutzer gibt es damit keine parallelen Schreiber, Nummern werden pro Nutzer in Commit-Reihenfolge sichtbar. Das reicht, weil Cursor pro Nutzer gelten. Lücken durch abgebrochene Transaktionen sind harmlos.
* **Endgültiges Entfernen** nach 90 Tagen: Funktion `sync_purge_deleted(days int)` als `SECURITY DEFINER` der Eigentümer-Rolle, `EXECUTE` für `kartei_app`, Aufruf im bestehenden Wartungslauf. Sie ersetzt `data` durch `{id, deletedAt}`, `field_hlc` durch den `deletedAt`-Eintrag, setzt `purged = true` und vergibt eine neue `server_seq`. Die Zeile bleibt als Grabstein (rund 100 Byte), damit ein Gerät, das länger als 90 Tage offline war, den Datensatz nicht unvollständig wiederbelebt. Pushes auf Grabsteine werden ignoriert. Pull meldet sie unter `purged`, der Client löscht den Datensatz dann lokal hart. Protokolle bleiben (Lernverlauf, klein).
* Konto löschen (ADR 0012 Abschnitt 6) entfernt alles über `ON DELETE CASCADE`.
* Das vorige Image kennt die neuen Tabellen nicht und läuft unverändert weiter (Szenario 14).

### 8 · Zusammenführung (`packages/sync-protocol/src/merge.ts`)

```ts
export type FieldMap = Record<Path, FieldValue>;
export function compareHlc(a: Hlc, b: Hlc): -1 | 0 | 1;
export function mergeFieldValue(a: FieldValue, b: FieldValue): FieldValue;
export function mergeFields(local: FieldMap | undefined, remote: FieldMap): { merged: FieldMap; changed: Path[] };
```

* Pro Pfad gewinnt der größere HLC. Bei gleichem HLC (eigentlich nur derselbe Eintrag) entscheidet der Vergleich von `canonicalJson(value)` beziehungsweise `del` vor Wert, damit das Ergebnis auch bei Fehlern eindeutig ist. Pfade nur auf einer Seite werden übernommen.
* Eigenschaften (Vitest mit `fast-check`, im Repo vorhanden): kommutativ `merge(a,b) = merge(b,a)`, assoziativ, idempotent `merge(a,a) = a`, und `changed` ist leer genau dann, wenn `merged` gleich `local` ist. Ein weiterer Eigenschaftstest: Beliebige Reihenfolgen und Wiederholungen von Pushes zweier Geräte ergeben auf dem Testserver denselben Stand.
* Client und Server nutzen dieselbe Funktion. `updatedAt` nach Abschnitt 4 als Maximum.

### 9 · Wiederherstellung vom Gerät (Szenario 11)

* **Erkennung in `hello`:** `dataLoss`, wenn die `instanceId` des Geräts gesetzt ist und von der des Servers abweicht, oder wenn `max(cursor, lastPushSeq)` des Geräts größer ist als `sync_device.high_water` (fehlt die Zeile, gilt 0). Ein zurückgespieltes Backup enthält die alte `instance_id` und den alten `high_water`, deshalb greift die zweite Regel, auch wenn andere Geräte die Sequenz inzwischen wieder hochgezählt haben. `newDevice` heißt: Zeile fehlt und Gerät hat Cursor 0.
* **Verhalten:** `status = 'dataLoss'` in `sync.state`, Push und Pull pausieren, die Lernoberfläche bleibt uneingeschränkt nutzbar. Ein Hinweis bietet „Server aus diesem Gerät wiederherstellen“ und „Ignorieren“.
* **Wiederherstellen:** `scanAll` seitenweise in Pakete zu 500, jeder Datensatz mit allen Pfaden und Uhren, alle Protokolle, dann die Outbox wie gewohnt, dann `cursor = 0` und vollständiger Pull (holt, was andere Geräte inzwischen hochgeladen haben), `instanceId` übernehmen. Abbruch ist unschädlich, ein neuer Durchlauf beginnt vorn, weil alles idempotent ist. Mehrere Geräte dürfen nacheinander wiederherstellen.
* **Ignorieren:** `cursor = 0`, vollständiger Pull, keine Wiederherstellung. Nur auf ausdrückliche Wahl.
* Derselbe `fullUpload()` dient der Erstbindung (Abschnitt 10).

**Nachtrag: Vollupload fortsetzen und Rollback.** `SyncState.fullUploadPending` (`{ after: ScanCursor | null }`, additiv) wird vor dem Binden bzw. Zurücksetzen gesetzt (erste Anmeldung, Adopt, Restore), nach jeder Seite fortgeschrieben und erst nach dem Ende von `uploadAll` gelöscht. Jeder Zyklus setzt einen offenen Vollupload ab `after` fort; Daten vor Version 4 haben keine Outbox-Zeilen und würden sonst nie ankommen. Nach einer Fortsetzung bestätigt der Vollupload keine Outbox-Zeilen (der Outbox-Push wiederholt sie, idempotent). Lehnt der Server einen Datensatz des Vollupload mit `clockAhead` ab, legt `ensureQueued` eine Outbox-Zeile an, damit der Restamp-Pfad greift. Ein älteres Image (Rollback) schreibt ohne Stempel: `hasStaleClocks` erkennt Datensätze, deren `updatedAt` (plus Offset, Toleranz 2 s) neuer ist als jede Feldzeit; `repairStaleClocks` stempelt und queued sie einmal je Engine-Start (Scan über alle Datensätze), der Vollupload-Scan liest sie über `effectiveClocks` korrekt. Abgeleitete Uhren (`deriveClocks`) verschieben die Gerätezeit um den Server-Offset.

### 10 · Kontobindung

* Die lokale Datenbank gehört höchstens einem Konto (`sync.state.accountId`).
* **Erste Anmeldung, ungebunden:** binden, dann `fullUpload()` und Pull. Ist das Konto auf dem Server nicht leer, wird zusammengeführt (idempotent nach ID, nichts geht verloren). Vorher ein Hinweis, dass die Daten dieses Geräts ins Konto übernommen werden.
* **Abmelden:** Daten und Bindung bleiben (offline zuerst, letzte Kopie). Der Abgleich ruht bis zur nächsten Anmeldung.
* **Anmeldung mit anderem Konto:** `status = 'accountMismatch'`, kein Abgleich. Angebote: „Exportieren und lokale Daten löschen“ (Sicherung nach ADR 0016, dann `reset()` und Datenbank leeren, danach normaler Erstabgleich) und, nur wenn `hello.accountEmpty`, „Lokale Daten in dieses Konto übernehmen“ (neu binden, `fullUpload()`). Das ist auch der Weg aus Konzept 9.5, wenn das Konto selbst verloren ist.
* **Konto gelöscht** (ADR 0012 Abschnitt 6): Bindung und Buchführung werden mit `reset()` entfernt, lokale Daten bleiben, wenn der Nutzer sie nicht ausdrücklich löscht.

### 11 · Adapter 2 und alte Clients (offene Aufgabe aus ADR 0014)

* Protokolle erreichen ein Gerät nur über Sync oder `.lernpaket`. Alle Clients, die Sync sprechen, entstehen ab M7 und kennen `adapter: 1 | 2`. Der Server verlangt `X-Sync-Protocol ≥ 1`, Clients ohne Sync-Code bekommen nie Protokolle. Damit ist die Aufgabe für den Sync gelöst.
* **Regel für die Zukunft:** Jede Änderung, nach der ein älterer Client übertragene Daten nicht mehr lesen kann (neuer Adapter, neues Pflichtfeld, engeres Schema), erhöht `SYNC_PROTOCOL_VERSION`. Der Server nimmt nur aktuell und aktuell − 1 an. Ein abgewiesener Client zeigt „Update nötig“, aktualisiert über den Service Worker nach der laufenden Sitzung (Konzept 9.8) und arbeitet bis dahin offline weiter.
* **Toleranz im Client:** unbekannte Inhalte landen in `syncQuarantine` (Abschnitt 5) statt den Abgleich zu blockieren.

### 12 · Auslöser, Wiederholung, ein Abgleich gleichzeitig

* `packages/sync-client/src/engine.ts`:

```ts
export interface SyncTransport {   // fetch-basiert in apps/web, In-Prozess im Test
  hello(r: HelloRequest): Promise<HelloResponse>;
  push(r: PushRequest): Promise<PushResponse>;
  pull(cursor: number, limit: number, deviceId: string): Promise<PullResponse>;
}
export interface SyncEngineDeps {
  store: KarteiStore; transport: SyncTransport; now: () => number;
  recompute: (cardId: Id, logs: readonly ReviewLog[]) => Promise<CardSchedule>;
  lock: <T>(fn: () => Promise<T>) => Promise<T | 'busy'>;
  random?: () => number;
}
export class SyncEngine {
  constructor(deps: SyncEngineDeps);
  request(reason: 'start' | 'session' | 'interval' | 'visible' | 'online' | 'manual'): void;
  syncNow(): Promise<SyncOutcome>;
  restoreServerFromDevice(): Promise<SyncOutcome>;
  adoptIntoCurrentAccount(): Promise<SyncOutcome>;
  subscribe(listener: (s: SyncStatusView) => void): () => void;
  stop(): void;
}
```

* **Auslöser** (in `apps/web` verdrahtet): App-Start, Ende einer Lernsitzung, alle 5 Minuten bei `navigator.onLine` und sichtbarem Tab, `visibilitychange` nach sichtbar, `online`-Ereignis, manuell. Mehrere Anforderungen während eines Laufs werden zu einem Folgelauf zusammengefasst.
* **Wiederholung:** volle Streuung, `delay = random() * min(15 min, 5 s * 2^n)`, `n` steigt je Fehlschlag, Erfolg setzt zurück. Netzfehler, 5xx und 429 lösen Wiederholung aus. 401 pausiert bis zur Anmeldung, 426 setzt `updateRequired` und stoppt, `dataLoss` und `accountMismatch` warten auf die Wahl des Nutzers.
* **Ein Abgleich gleichzeitig über Tabs:** `navigator.locks.request('kartei-sync', { ifAvailable: true }, …)`. Ohne Web Locks ein Mietvertrag in `localStorage` (`kartei-sync-lease`, Tab-ID und Ablauf 60 s, Verlängerung alle 20 s). Belegt heißt überspringen, nicht warten.
* Der Abgleich läuft im Hauptthread mit Paketen zu höchstens 500/1000 Einträgen und gibt zwischen den Seiten die Kontrolle ab. Speicherbedarf bleibt damit begrenzt, auch auf dem Server (eine Seite im RAM).

### 13 · Abnahmetests

| Szenario | Test | Ort |
| --- | --- | --- |
| 8 Protokolle zweier Geräte | Zwei Memory-Speicher, `MemorySyncServer`, beide bewerten offline A, B und gemeinsam C, Abgleich in beiden Reihenfolgen. Alle Protokolle überall, `card.schedule` beider Geräte gleich und gleich `recomputeSchedule` | `packages/sync-client/src/scenarios.test.ts` |
| 9 Notiz pro Feld, falsche Uhr | Gerät A ändert `fields/Vorderseite`, B `tags`, beides bleibt. Danach ändern beide die Vorderseite, B mit `now` eine Stunde zurück, B hat A vorher gesehen: B gewinnt. Gegenprobe ohne Korrektur und mit `clockOffsetMs` | ebenda |
| 10 drei Tage offline | Transport wirft drei simulierte Tage lang, Lernen, Bearbeiten und `media.put` laufen, Outbox wächst, Backoff bleibt unter 15 min. Danach gleicht alles ohne Eingriff ab | ebenda |
| 11 Backup zurückgespielt | `MemorySyncServer.snapshot()`/`restore()` simuliert Rückspielen nach weiteren Pushes eines zweiten Geräts. `hello` meldet `dataLoss`, Wiederherstellung, danach ist der Serverstand die Vereinigung | ebenda und `apps/server/src/sync/sync.integration.test.ts` (Postgres: Zeilen über einer Nummer löschen, `high_water` zurücksetzen) |
| Zusammenführung | Eigenschaftstests aus Abschnitt 8, HLC-Tick/Receive, Pfade mit Escaping | `packages/sync-protocol/src/*.test.ts` |
| Server | RLS (Nutzer B sieht nichts von A), Push/Pull rund, doppelter Push, 426, 413, 409, `clockAhead`, Grabstein-Funktion, Konto löschen kaskadiert | `apps/server/src/sync/*.integration.test.ts` |
| Migration | 0002 auf Stand des letzten Releases, voriges Image läuft weiter (Szenario 14) | bestehender Migrationstest |

`MemorySyncServer` liegt in `packages/sync-protocol/src/testing/memory-server.ts` und nutzt dieselben Funktionen `mergeFields`, `fromPaths` und dieselbe Erkennungslogik (`detectDataLoss(req, server)`) wie der Hono-Server. Die Postgres-Umsetzung ist nur Speicher plus Transaktion.

### 14 · Umsetzungsreihenfolge

1. `sync-protocol`: HLC, Pfade, Zusammenführung, Nachrichten, `detectDataLoss`, `MemorySyncServer`, Eigenschaftstests.
2. `core`: `SyncLedgerTx`, `SyncRepository`, Memory-Speicher stempelt, Vertragstests.
3. `storage-dexie`: Version 4, Stempeln in allen Schreibwegen, Vertragstests, Upgrade-Test.
4. `db` + `apps/server`: Migration 0002, Drizzle-Schema, Endpunkte, Integrationstests.
5. `sync-client`: Engine, Transport-Schnittstelle, Szenarien 8 bis 11.
6. `apps/web`: Fetch-Transport, Auslöser, Web Lock, Hinweise für Datenverlust, Kontowechsel, Update (i18n).

## Alternativen

* **HLC als Objekt `{ms, counter, node}` oder als 64-Bit-Zahl:** Objekt braucht eigene Vergleiche in SQL und JSON, eine Zahl verliert die Geräte-ID als Gleichstandsbrecher. Der feste String ist überall direkt vergleichbar.
* **Versteckte Uhren im Datensatz (`_hlc`):** sickert in Export, Import und UI durch (Entitäten sind `looseObject`). Verworfen.
* **Uhren beim Upgrade für allen Bestand anlegen:** langsames Upgrade bei großen Sammlungen, kein Gewinn gegenüber der Ableitung aus `updatedAt`.
* **Ganze Datensätze statt Felder (LWW pro Datensatz):** verletzt Szenario 9.
* **`fields` als ein Wert:** Vorder- und Rückseite gleichzeitig zu ändern verlöre eine Änderung. Eine Ebene tiefer kostet wenig.
* **`schedule` per LWW übertragen:** zwei Geräte mit verschiedenen Bewertungen kämen nicht auf denselben Stand (Szenario 8). Neuberechnung aus Protokollen ist Konzept.
* **Eine Server-Tabelle pro Entität:** mehr Migrationen, Server müsste Felder kennen, unbekannte Felder bräuchten trotzdem `jsonb`. Kein Vorteil, solange der Server keine Abfragen über Inhalte stellt.
* **Erkennung nur über `instance_id` und höchste Server-Nummer:** versagt, wenn nach dem Rückspielen andere Geräte die Sequenz wieder über den Cursor schieben. Deshalb `high_water` pro Gerät.
* **Hartes Löschen nach 90 Tagen ohne Grabstein:** ein lange offline gewesenes Gerät würde Teil-Datensätze wiederbeleben.
* **Automatische Wiederherstellung ohne Rückfrage:** Konzept verlangt ein Angebot. Ein versehentlich falsch erkannter Verlust soll keinen Großupload auslösen.
* **Eigene Datenbank pro Konto im Browser:** sauberer bei Kontowechseln, aber Umbau von Export, Sicherung und Löschen. Bei Bedarf später, die Bindung in `sync.state` lässt das offen.

## Folgen

* Alle Schreibwege im Speicher bekommen einen zusätzlichen Schritt in der Transaktion. Neue Repositories (Glossar, Verknüpfungen, Prüfungen, Dienstplan in M8) müssen `stamp` aufrufen, die Vertragstests decken das ab.
* Ein älteres Image ohne Sync-Code, das in einem anderen Tab offen ist, schreibt ohne Stempel. Dexie meldet `versionchange`, der Speicher schließt sich bereits (ADR 0006). Bleibt ein Restrisiko nach einem Zurückrollen der Web-App unter M7: solche Änderungen erreichen den Server erst bei der nächsten Wiederherstellung oder Bearbeitung.
* Bei gleichzeitiger Änderung desselben Felds gewinnt das Gerät mit der vorgehenden Uhr, solange es noch nie abgeglichen hat. Die Korrektur über `serverTime` begrenzt das auf Geräte ohne bisherigen Kontakt.
* Grabsteine wachsen ohne Ende, aber sehr langsam (rund 100 Byte je gelöschtem Datensatz).
* Mediendateien und deren Aufräumen folgen ADR 0018. Die Metadaten hier und der Dateitransport dort laufen im selben Abgleich, aber getrennt.
* Neue Umgebungsvariablen entstehen nicht. Der Server-Koordinator bekommt mit dem Release eine Nachricht zur Migration 0002 und zum Test „Sicherung zurückspielen“ (M7).
* Der Abschnitt „Offene Aufgabe“ aus ADR 0014 ist mit Abschnitt 11 erledigt.

## Nachtrag 2026-12-19 · Umsetzung

Das Protokoll ist wie beschrieben umgesetzt. Dieser Nachtrag hält fest, was bei der Umsetzung festgelegt oder präzisiert wurde. Die Vollupload-Fortsetzung, `repairStaleClocks` und der Kontoheader stehen schon in den Abschnitten 6 und 9; hier folgen nur Ergänzungen.

* **Restamp und Monotonie.** Beim Neustempeln setzt der Client die HLC mit `resetLastIfAhead` zurück, wenn `last` mehr als `MAX_DRIFT_MS` vor der korrigierten Zeit liegt. Das ist eine bewusste Ausnahme von strenger Monotonie. Ohne sie würden alle späteren Änderungen des Geräts in die Zukunft gestempelt und vom Server mit `clockAhead` abgelehnt.
* **Quarantäne.** `retryQuarantine` läuft nach jedem Pull, nicht nur nach einem App-Update.
* **Outbox.** `uploadAll` bestätigt Outbox-Zeilen, die in denselben Datensätzen mitgeschickt wurden.
* **Fortsetzbarer Vollupload.** `fullUploadPending` trägt Erst-, Übernahme- und Wiederherstellungs-Upload gleichermaßen.
* **Alte Images.** `repairStaleClocks` erkennt Schreibvorgänge eines Images vor Dexie v4 am `updatedAt`, der in der Uhrenzeile gespeichert ist. Ein Zeitvergleich scheidet aus, weil `updatedAt` die rohe Gerätezeit ist. Der Lauf geht je Engine-Start über alle Datensätze.
* **Neuberechnung.** Die Warteschlange der Karten liegt in meta unter `sync.recompute` und übersteht einen Abbruch zwischen Pull und Neuberechnung.
* **Kontobindung.** Header `X-Sync-Account` an allen Sync- und Medienrouten: 409 `accountMismatch` bei Abweichung, 400 `accountHeaderRequired`, wenn er fehlt. `stop()` und ein Kontowechsel brechen laufende Zyklen ab. Eine Kontoabweichung verwendet im Client den Status `unauthorized`. Der Hinweis vor der Erstbindung erscheint derzeit nur passiv in den Einstellungen, ein eigener Dialog fehlt noch.
* **Server.** Das DELETE-Recht auf `sync_record` und `sync_review_log` ist entzogen, gelöscht wird nur über Purge. Der Purge wartet mindestens 30 Tage. Beim Push entfernt der Server `LOCAL_ONLY_FIELDS` aus den Feldern.
* **Beschreibung für Entwickler.** `docs/sync.md`.

## Nachtrag 2026-12-27 (Prüfung der ganzen App)

* **Grabsteine lassen sich aufheben.** Abschnitt 7 ließ jeden Push auf einen Grabstein ins Leere laufen. Wer einen vor über 90 Tagen gelöschten Stapel neu importierte, hatte ihn deshalb nur auf einem Gerät. Jetzt nimmt der Server einen vollständigen Datensatz an, dessen leeres `deletedAt` eine neuere Uhr trägt als die Löschung (`revivesPurged`). Teiländerungen und ältere Uhren bleiben ausgeschlossen. `purged` nennt dafür zusätzlich die Uhr der Löschung (`h`, optional, ältere Clients ignorieren sie). Hat ein Gerät den Datensatz nach dieser Löschung zurückgeholt, behält es ihn und schickt ihn vollständig (`keepsPurged`).
* **Nie gespeicherte Einstellungen sind keine Änderung.** `repairStaleClocks` und `scanAll` übergehen die Vorgaben eines neuen Geräts. Vorher bekamen sie eine frische Uhr und setzten beim Anmelden Tagesbeginn und Zeitzone des Kontos zurück.
* **Neuberechnung im selben Schritt vormerken.** `applyRemote` trägt betroffene Karten in derselben Transaktion in die Warteschlange ein. Karten, die durch die alte Lücke noch als neu galten, werden einmalig nachgeholt (`sync.missedRecompute`). Kommt während der Neuberechnung eine Bewertung dazu, rechnet die Engine noch einmal.
* **Ein Import ist nur so neu wie seine Datei.** Neue Datensätze eines Imports bekamen die Uhr des Imports und schlugen damit jede ältere Bearbeitung im Konto, wenn das Gerät noch nicht abgeglichen war. Jetzt trägt ihr Inhalt die Zeit aus der Datei (`ImportBatch.contentTimes`, ohne Angabe die kleinste Uhr), nur `deletedAt` die Zeit des Imports. Ein Import holt anderswo Gelöschtes also weiter zurück, überschreibt aber keine neueren Änderungen. Datensätze, die das Gerät schon kennt, zählen wie jede andere Änderung. Wer angemeldet ist, gleicht vor dem Import ab, höchstens 15 Sekunden lang (`syncFirst`).
* **Notizen in einem anderswo gelöschten Stapel holen ihn zurück.** Löscht ein Gerät einen Stapel, während ein anderes darin Karten anlegt, waren diese weder sichtbar noch in der Sicherung. Nach einem vollständigen Abruf belebt `reviveDecksInUse` solche Stapel unter ihrer alten Id wieder, nur mit den übrig gebliebenen Notizen. Alle Geräte kommen so zum selben Ergebnis. Fehlt der Datensatz des Stapels ganz, entsteht er neu als „Wiederhergestellt“. Beim Löschen gehen die Notizen vor dem Stapel in den Postausgang, damit ein Abruf zwischen zwei Paketen nichts zurückholt.
* **Bekannte Grenze.** War ein Gerät zwischen endgültiger Löschung und erneutem Import nie online, behält es in seiner alten Kopie Felder, die der neue Datensatz nicht hat, zum Beispiel eine Anmerkung.
* **Zu große Datensätze bleiben im Postausgang** wie andere, die der Server nicht annimmt. Vorher galten sie als gesendet, und nach dem Kürzen fehlten den anderen Geräten die übrigen Felder. Löscht eine zu große Änderung den Datensatz zugleich, übernimmt der Server nur die Löschung (`deletionOnly`). Die Einstellungen nennen betroffene Notizen (`oversizedNotes`). Fassung 0.4.0 hat sie aus dem Postausgang entfernt, deshalb geht ein Datensatz, der durch Kürzen wieder unter die Grenze kommt, immer vollständig hinaus (`stampRecord`). Nicht abgedeckt ist, dass ein anderes Gerät die Notiz kürzt: Dann bleiben Felder, die 0.4.0 nie gesendet hat, auf dem ersten Gerät, bis dort jemand sie ändert.
  Bekannte Grenze: Wird eine zu große Notiz gelöscht, abgeglichen und danach wieder importiert, fehlt ihr Inhalt auf den anderen Geräten, bis sie gekürzt ist.

# 0018 · Medien-Sync: fehlende Hashes, tus-Upload, Abruf, Aufräumen

Status: angenommen (2026-12-19, mit Nachtrag zur Umsetzung)
Datum: 2026-12-19
Betrifft: `apps/server` (neues Modul `src/media/`, Wartung, Konfiguration), `packages/db` (Migration, RLS), `packages/core` (`MediaRepository`), `packages/storage-dexie`, `packages/sync-client`, `apps/web` (Medienanzeige, Service Worker), ADR 0002, 0006, 0010, 0012, 0016, 0017, Konzept 9.1, 9.5, 9.6, 9.7, 9.9, 12 (Szenarien 10 und 12)

## Kontext

Konzept 9.6 legt fest: Ablage als `media/<user_id>/<sha256>`, keine Deduplizierung über Nutzer, `POST /api/media/missing`, Upload per tus in Stücken von etwa 5 MB mit Fortsetzen, Hash-Prüfung beim Abschluss, `GET /api/media/<hash>` mit Login und `immutable`, nächtliches Aufräumen nach 30 Tagen. Offen sind Protokolldetails, Bibliothek oder eigene Umsetzung, Zustand halbfertiger Uploads, Grenzen, die Warteschlange im Client, die Reihenfolge zu den Datensätzen, die Bestimmung „verwendet“ und der Test für Szenario 12.

Stand vor M7:

- Lokal: `Media` (id = UUIDv5 des Original-Hashes, `hash` = SHA-256 der gespeicherten Bytes, `mime`, `size?`, Maße) in Dexie `media`, Bytes in `mediaBlobs` (`id` → `blob`, ohne Hash). `MediaRepository.put` ist idempotent über `id`, es gibt kein Löschen (ADR 0010).
- Die `Media`-Datensätze laufen über den Daten-Sync aus ADR 0017 wie jeder andere Datensatz (Zusammenführung pro Feld). Dieses ADR behandelt nur die Bytes.
- Server: `MEDIA_DIR` (Standard `/data/media`) existiert und ist beschreibbar. Konto löschen entfernt bereits `MEDIA_DIR/<user_id>` samt Unterordnern über Grabsteine (`packages/auth/src/account-deletion.ts`). `/api/*` hat global `Cache-Control: no-store`, eine CSRF-Prüfung mit erlaubten `Content-Type`s und ein JSON-Größenlimit (`apps/server/src/security.ts`). Wartung läuft stündlich (`apps/server/src/maintenance.ts`).
- Proxy (NPMplus, `docs/brain/server/server-stand.md`): `client_max_body_size 16m`, `proxy_request_buffering off`, `proxy_read_timeout 300s`.
- Speicher: App-Container `mem_limit: 768m`. Kein Upload und kein Abruf darf eine Datei ganz in den Speicher laden.

## Entscheidung

### 1 · Eigene schlanke tus-Umsetzung statt `@tus/server`

Server und Client setzen eine kleine Teilmenge von tus 1.0.0 selbst um: **core, creation, termination, expiration**. Nicht dabei: `creation-with-upload`, `concatenation`, `checksum` (der Hash steckt schon im Namen und wird beim Abschluss geprüft).

Begründung:

- **Hash als Upload-ID.** Die Upload-Adresse ist deterministisch `/api/media/uploads/<sha256>` im Namensraum des angemeldeten Nutzers. Damit braucht der Client keine gespeicherten Upload-URLs, zwei Geräte mit derselben Datei landen im selben Upload, und „Fortsetzen“ heißt einfach `HEAD` auf diese Adresse. `@tus/server` vergibt eigene IDs, legt `.json`-Begleitdateien im Store-Ordner ab und müsste für Nutzer-Trennung, Quota, Hash-Prüfung und Umbenennen in `MEDIA_DIR/<user_id>/<hash>` ohnehin über Hooks umgebogen werden. Sein `MemoryLocker` hält Sperren nur im Prozess (Konzept 9.10 verlangt einen zustandslosen Server).
- **Speicher.** Die eigene Umsetzung streamt `c.req.raw.body` mit `stream/promises.pipeline` direkt in eine Datei (Gegendruck, Puffer etwa 64 KB je laufendem Upload). Keine weitere Abhängigkeit, keine Zwischenschicht.
- **Umfang.** Rund 300 Zeilen Server und 150 Zeilen Client, vollständig mit Vitest abdeckbar. Die Teilmenge bleibt standardkonform, sodass `tus-js-client` oder Uppy (etwa in der späteren Capacitor-App) ohne Serveränderung funktionieren.
- Der Client nutzt nicht `tus-js-client`, weil der Fortsetzungs-Fingerabdrücke in `localStorage` hält und XHR verwendet. `packages/sync-client` bleibt frameworkfrei, arbeitet mit `fetch` und der Dexie-Warteschlange (Abschnitt 6).

### 2 · Endpunkte

Alle unter `/api/media/`, alle mit `requireUser` (401 `unauthorized`), alle Antworten außer `GET /api/media/<hash>` mit `Cache-Control: no-store`. `<hash>` muss `^[0-9a-f]{64}$` erfüllen, sonst 400 `invalid_hash`; der Pfad wird nur aus `MEDIA_DIR`, der `user.id` aus der Sitzung und diesem geprüften Hash gebaut (kein Pfad aus Nutzereingaben). Jede Anfrage trägt außerdem `X-Sync-Account: <Nutzer-ID>` (Bedeutung und Fehlerantworten wie in ADR 0017 Abschnitt 6: 409 `accountMismatch`, 400 `accountHeaderRequired`, geprüft direkt nach `requireUser`). Die CSRF-Prüfung gilt unverändert; für `PATCH /api/media/uploads/*` wird `application/offset+octet-stream` als `Content-Type` erlaubt und das JSON-Größenlimit greift dort nicht.

**`POST /api/media/missing`**

```ts
// Anfrage
{ hashes: string[] }   // 1 bis 1000 Einträge, je 64 Hex-Zeichen klein, Duplikate erlaubt
// Antwort 200
{ missing: string[] }  // Teilmenge in Anfragereihenfolge, ohne Duplikate
```

Vorhanden heißt: Zeile in `media_blobs` **und** Datei `MEDIA_DIR/<user_id>/<hash>` existiert (ein `stat` je Hash, bei 1000 Hashes unkritisch). Mehr als 1000 Hashes: 400 `too_many_hashes`.

**`OPTIONS /api/media/uploads`** → 204 mit `Tus-Resumable: 1.0.0`, `Tus-Version: 1.0.0`, `Tus-Extension: creation,termination,expiration`, `Tus-Max-Size: <MEDIA_MAX_FILE_MB in Bytes>`.

**`POST /api/media/uploads`** (creation). Kopfzeilen `Tus-Resumable: 1.0.0`, `Upload-Length`, `Upload-Metadata: hash <base64>,type <base64>`.

1. Prüfen: `Upload-Length` ganzzahlig, `> 0`, `<= MEDIA_MAX_FILE_MB` (sonst 413 `file_too_large`); `hash` gültig; `type` in `ACCEPTED_IMAGE_TYPES` (`@kartei/core`, nie SVG; sonst 415 `unsupported_media_type`).
2. Datei schon vollständig da (Zeile und Datei): 201, `Location: /api/media/uploads/<hash>`, `Upload-Offset: <Upload-Length>`. Der Client erkennt daran „fertig“.
3. Datei da, Zeile fehlt (nach Rückspielen einer Sicherung, Konzept 9.9): Datei streamend hashen; passt der Hash, Zeile anlegen und wie Punkt 2 antworten; passt er nicht, Datei löschen und wie Punkt 5 weitermachen.
4. Offener Upload für denselben Hash: Stimmt `Upload-Length` überein, 201 mit derselben `Location` (der Client setzt per `HEAD` fort). Weicht sie ab, 409 `length_mismatch`.
5. Sonst Quota prüfen: `sum(media_blobs.size) + sum(media_uploads.length) + Upload-Length <= MEDIA_QUOTA_MB` (sonst 413 `quota_exceeded`). Die Prüfung ist weich: Parallele Anfragen können die Quota um höchstens eine Datei je Anfrage überschreiten, das ist hingenommen. Zeile in `media_uploads` anlegen, leere Datei `MEDIA_DIR/<user_id>/.partial/<hash>` anlegen, 201 mit `Location` und `Upload-Expires`.

**`HEAD /api/media/uploads/<hash>`** → 200 mit `Upload-Offset`, `Upload-Length`, `Upload-Expires` (falls offen), `Cache-Control: no-store`. Vollständig vorhanden: `Upload-Offset = Upload-Length`. Weder offen noch vorhanden: 404 (der Client legt neu an). Maßgeblich für den Offset ist die **Dateigröße auf der Platte** (`fs.stat`), nicht ein gespeicherter Zähler. So kann der Offset nach einem Absturz nie vor den geschriebenen Bytes stehen.

**`PATCH /api/media/uploads/<hash>`** (core). Kopfzeilen `Tus-Resumable`, `Upload-Offset`, `Content-Type: application/offset+octet-stream`.

1. Lease holen: `UPDATE media_uploads SET busy_until = now() + interval '10 minutes' WHERE user_id = … AND hash = … AND (busy_until IS NULL OR busy_until < now())`. Keine Zeile getroffen: 409 `upload_busy` (oder 404, wenn es den Upload nicht gibt). Die Lease liegt in Postgres, damit auch mehrere App-Instanzen sicher sind. Gleichzeitig höchstens 8 laufende PATCH im Prozess, sonst 503 mit `Retry-After: 5`.
2. `Upload-Offset` muss gleich der Dateigröße sein, sonst 409 `offset_mismatch` (der Client fragt per `HEAD` nach).
3. Body streamen: `Readable.fromWeb(c.req.raw.body)` → Zähl-Transform (bricht ab, sobald `offset + gelesen > Upload-Length`, dann 400 `length_exceeded`, die überzähligen Bytes werden nicht geschrieben) → `fs.createWriteStream(partial, { flags: 'a' })`. Bricht die Verbindung ab, bleiben die geschriebenen Bytes stehen (tus-Verhalten). Danach `fsync`, Lease freigeben (`busy_until = NULL`), `expires_at` auf jetzt + 24 h setzen.
4. Ist die Länge erreicht: Datei streamend SHA-256 hashen; weicht der Hash ab, Teildatei und Zeile löschen, Antwort 460 `hash_mismatch`. Magic Bytes gegen `mime` prüfen (PNG, JPEG, GIF, WebP, AVIF/HEIC über `ftyp`), sonst 415 und löschen. Dann `fsync`, `fs.rename` nach `MEDIA_DIR/<user_id>/<hash>` (gleiches Dateisystem, atomar), Verzeichnis `fsync`, in einer Transaktion `media_blobs` einfügen (`ON CONFLICT DO NOTHING`) und die `media_uploads`-Zeile löschen.
5. Antwort 204 mit `Upload-Offset` (neu) und `Tus-Resumable`.

Teildateien liegen bewusst unter `MEDIA_DIR/<user_id>/.partial/`: gleiches Dateisystem für das atomare Umbenennen, und Konto löschen entfernt sie automatisch mit. Endgültige Namen sind immer 64 Hex-Zeichen, es gibt keine Verwechslung mit `.partial`.

**`DELETE /api/media/uploads/<hash>`** (termination) löscht nur einen **offenen** Upload (Teildatei und Zeile), 204. Eine fertige Datei wird nie über diesen Weg gelöscht; dann 404.

**`GET /api/media/<hash>`** → 200, Datei per `fs.createReadStream` gestreamt. Kopfzeilen: `Content-Type` aus `media_blobs.mime`, `Content-Length`, `ETag: "<hash>"`, `Cache-Control: private, max-age=31536000, immutable` (überschreibt das globale `no-store`), `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, `Content-Disposition: inline`. `If-None-Match` mit dem Hash ergibt 304. Fehlt Zeile oder Datei: 404 `not_found` (mit `no-store`). Keine `Range`-Unterstützung in M7 (Dateien höchstens `MEDIA_MAX_FILE_MB`).

### 3 · Tabellen und Migration

Neue Migration mit der nächsten freien Nummer nach der aus ADR 0017, nur `CREATE TABLE`, Indizes, RLS-Policies und Rechte für `kartei_app` nach dem Muster aus ADR 0002. Rein erweiternd: Das vorige Image kennt die Tabellen nicht und läuft unverändert weiter.

```sql
CREATE TABLE media_blobs (
  user_id uuid NOT NULL REFERENCES auth_user(id) ON DELETE CASCADE,
  hash char(64) NOT NULL CHECK (hash ~ '^[0-9a-f]{64}$'),
  size bigint NOT NULL CHECK (size > 0),
  mime text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  unreferenced_since timestamptz,          -- gesetzt vom Aufräumjob, NULL = verwendet
  PRIMARY KEY (user_id, hash)
);
CREATE TABLE media_uploads (
  user_id uuid NOT NULL REFERENCES auth_user(id) ON DELETE CASCADE,
  hash char(64) NOT NULL CHECK (hash ~ '^[0-9a-f]{64}$'),
  length bigint NOT NULL CHECK (length > 0),
  mime text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  busy_until timestamptz,
  PRIMARY KEY (user_id, hash)
);
-- RLS an beiden Tabellen: user_id = current_setting('app.user_id')::uuid (wie ADR 0002)
```

Der Fremdschlüssel folgt dem Muster aus `0001_konten.sql`, so fallen die Zeilen beim Löschen eines Kontos mit. Der Offset steht absichtlich nicht in der Tabelle (Abschnitt 2, `HEAD`). Alle Zugriffe laufen in `withUser` (RLS), auch die Wartung (Abschnitt 5).

### 4 · Grenzen und Umgebungsvariablen

| Variable | Standard | Bedeutung |
|---|---|---|
| `MEDIA_MAX_FILE_MB` | `32` | größte einzelne Mediendatei (`Tus-Max-Size`). 32 liegt über der Eingabegrenze von 30 MB aus ADR 0010 |
| `MEDIA_QUOTA_MB` | `2048` | Speicher je Nutzer (fertige Dateien plus angemeldete offene Uploads), `0` = ohne Grenze |

Feste Werte ohne Variable: Stückgröße im Client 5 MiB (der Proxy erlaubt 16 MB), Ablauf offener Uploads 24 h nach dem letzten PATCH, Aufbewahrung unbenutzter Medien 30 Tage (Konzept), höchstens 1000 Hashes je `missing`, höchstens 8 parallele PATCH je Prozess. Beide Variablen gehören bei der Umsetzung in `docker/compose.example.yaml` und `docs/betrieb.md`, ungültige Werte verhindern den Start (wie ADR 0003).

### 5 · Aufräumen

Beide Jobs hängen an der vorhandenen stündlichen Wartung (`startMaintenance`). Sie arbeiten **pro Nutzer** in `withUser`, die Nutzerliste kommt aus den Ordnern unter `MEDIA_DIR` (nur Nutzer mit Medien haben einen). So braucht die Laufzeitrolle kein `BYPASSRLS`.

**Offene Uploads (stündlich).** Zeilen mit `expires_at < now()` und `busy_until` leer oder abgelaufen: Teildatei und Zeile löschen. Teildateien ohne Zeile, die älter als 24 h sind (`mtime`), ebenfalls.

**Unbenutzte Medien (höchstens einmal je 24 h, Zeitpunkt des letzten Laufs in einer Zeile `maintenance_runs(name, last_run_at)` derselben Migration, gesichert mit `pg_try_advisory_xact_lock`).** „Verwendet“ wird auf dem Server durch **Markieren und Fegen** über die synchronisierten Daten bestimmt, nicht durch Löschmarken an `Media`:

1. Verweisende Datensätze: alle synchronisierten Datensätze des Nutzers außer `Media` und Protokollen (Tabellen aus ADR 0017), die nicht weich gelöscht sind oder deren Löschung weniger als 30 Tage zurückliegt (Papierkorb und Rückgängig bleiben so sicher).
2. In Postgres, nicht in Node: alle UUID-förmigen Zeichenketten aus deren `jsonb`-Inhalt (`regexp_matches(content::text, '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'g')`) mit den IDs der nicht gelöschten `Media`-Datensätze schneiden. Das erfasst `media:<id>` in Markdown, `image.mediaId` der Bildverdeckung und jeden künftigen Kartentyp, ohne dass der Server Kartentypen kennt. Es zählt eher zu viel als zu wenig, also nie ein Verlust.
3. Verwendete Hashes = aktueller `hash` dieser `Media`-Datensätze. Der Hash, der bei einer Zusammenführung zweier Kodierungen verloren hat (ADR 0010), gilt damit als unbenutzt.
4. `media_blobs`: für verwendete `unreferenced_since = NULL`, für unbenutzte `unreferenced_since = coalesce(unreferenced_since, now())`. Zeilen mit `unreferenced_since < now() - 30 days`: erst Datei löschen, dann Zeile. Stirbt der Prozess dazwischen, meldet `missing` den Hash als fehlend (Zeile ohne Datei), ein Gerät lädt neu hoch.

Verworfen wurde „verwendet = `Media`-Datensatz nicht gelöscht“: Dann müsste jeder Client Verweise zählen und `Media` weich löschen; ein Fehler dort auf einem Gerät würde über den Sync auf allen Geräten Bilder verlieren. Der Server-Scan ist zentral, typunabhängig und zählt im Zweifel zu viel.

Ein Gerät, das länger als 30 Tage offline war und ein inzwischen gelöschtes Bild wieder verwendet, deckt der tägliche Abgleich im Client auf (Abschnitt 6): Er meldet alle lokalen Hashes per `missing` und lädt Fehlendes erneut hoch.

Konto löschen braucht nichts Neues: Der vorhandene Weg entfernt `MEDIA_DIR/<user_id>` samt `.partial`, die Zeilen fallen per `ON DELETE CASCADE`.

### 6 · Client (`packages/sync-client`, `packages/storage-dexie`, `packages/core`)

**Lokale Daten (neue Dexie-Version, nur erweiternd).**

- `mediaBlobs` bekommt `hash` (SHA-256 der Bytes). Rückfüllen im Upgrade synchron aus `media.hash` (vor M7 gab es nur ein Gerät, Blob und Datensatz passen also zusammen).
- Neue Tabelle `mediaUploads`, Schlüssel `hash`, Index `[state+nextAttemptAt]`: `{ hash, mediaId, state: 'pending' | 'done' | 'failed', attempts, nextAttemptAt, lastError? }`. Das Upgrade legt für alle vorhandenen Blobs `pending` an. Jedes neue Speichern eines Blobs (Editor, Import nach ADR 0016, Download) schreibt in derselben Transaktion eine Zeile; heruntergeladene Blobs gleich als `done`.

**Erweiterung `MediaRepository` (core, Dexie, Memory):**

```ts
/** Hash of the locally stored blob, undefined when there is no blob. */
getBlobHash(id: Id): Promise<string | undefined>;
/** Stores or replaces the blob of an existing record; only if `hash` equals the record's current hash. */
putBlob(id: Id, hash: string, blob: BlobLike): Promise<'stored' | 'unchanged' | 'stale'>;
/** Records whose blob is missing or has another hash than the record (after a merge). */
listMissingBlobs(limit: number): Promise<Array<{ id: Id; hash: string }>>;
```

**Schnittstellen in `packages/sync-client` (frameworkfrei, Ports statt Dexie):**

```ts
export interface SliceableBlob { size: number; type: string; slice(start: number, end: number): { arrayBuffer(): Promise<ArrayBuffer> } }

export interface MediaUploadQueue {
  due(now: number, limit: number): Promise<Array<{ hash: string; mediaId: Id }>>;
  open(hash: string): Promise<SliceableBlob | undefined>;
  markDone(hashes: string[]): Promise<void>;
  markRetry(hash: string, nextAttemptAt: number, error: string): Promise<void>;
  markFailed(hash: string, error: MediaUploadError): Promise<void>;
  enqueueAll(): Promise<void>;                       // daily reconciliation, restore from device
}
export type MediaUploadError = 'file_too_large' | 'quota_exceeded' | 'unsupported_media_type' | 'hash_mismatch';

export interface MediaClientOptions {
  baseUrl: string;
  fetch: typeof fetch;                                // injectable for tests
  chunkSize?: number;                                 // default 5 * 1024 * 1024
  now?: () => number;
}
export function createMediaUploader(o: MediaClientOptions & { queue: MediaUploadQueue }): {
  run(signal?: AbortSignal): Promise<{ uploaded: number; skipped: number; failed: number; retryLater: number }>;
};
export function createMediaDownloader(o: MediaClientOptions & { repo: Pick<MediaRepository, 'get' | 'putBlob' | 'listMissingBlobs'> }): {
  ensure(id: Id): Promise<'ok' | 'not_on_server' | 'offline'>;   // deduplicates concurrent calls per id
  prefetchAll(signal?: AbortSignal): Promise<{ loaded: number; pending: number }>;
};
```

**Ablauf Upload.** Läuft im Sync-Zyklus aus ADR 0017 **nach** dem Daten-Push (der `Media`-Datensatz ist dann schon auf dem Server). Fällige Hashes in Paketen zu 1000 an `missing`; nicht fehlende sofort `done`. Fehlende **nacheinander** (ein Upload zur Zeit, Speicher im Browser höchstens ein Stück von 5 MiB): `POST` (creation), dann `HEAD`, dann je Stück `PATCH` mit `blob.slice(offset, offset + chunkSize)`. Nach jedem Fehler (Netz, 409, 5xx, 503) erst wieder `HEAD` und am gemeldeten Offset weiter. Wartezeit exponentiell 2 s bis 5 min mit Zufallsanteil je Hash. Endgültige Fehler (`file_too_large`, `quota_exceeded`, `unsupported_media_type`, `hash_mismatch`) setzen `failed` und erscheinen im Sync-Status; `quota_exceeded` stoppt den ganzen Lauf. 401 stoppt den Lauf wie beim Daten-Sync. Einmal am Tag und nach „Server aus diesem Gerät wiederherstellen“ (Konzept 9.5) ruft der Sync `enqueueAll()`.

**Ablauf Download und Anzeige.** Ein Datensatz kann vor seinem Blob ankommen. `useMediaUrls` ruft bei fehlendem Blob `ensure(id)`: `GET /api/media/<hash>`, Bytes per `crypto.subtle.digest` prüfen, `putBlob`. Die Anzeige beobachtet `mediaBlobs` (Dexie `liveQuery`) und tauscht den Platzhalter aus, sobald der Blob da ist. Platzhalter mit eigenem i18n-Schlüssel: „Bild wird geladen“ (Anfrage läuft), „Bild noch nicht verfügbar“ (404 oder offline). Nie ein Fehlerzustand der Sitzung (ADR 0010). Ändert die Zusammenführung den `hash` eines `Media`-Datensatzes, meldet `listMissingBlobs` ihn; der alte Blob bleibt angezeigt, bis der neue geladen ist.

**Offline verfügbar (M7).** Weil die Lernoberfläche ohne Server funktionieren muss (Regel 5, Szenario 10), lädt jedes Gerät nach jedem Pull **alle** fehlenden Blobs im Hintergrund (`prefetchAll`, nacheinander, abbrechbar), nachdem es einmal `navigator.storage.persist()` angefragt hat. Reicht `navigator.storage.estimate()` nicht, fällt es auf Laden bei Bedarf zurück und zeigt einen Hinweis. Die Auswahl „offline verfügbar“ je Stapel kommt erst, wenn Speicher auf Geräten wirklich knapp wird.

**Service Worker.** `/api/media/*` ist „nur Netz“ und wird nicht im Cache Storage abgelegt. Der Speicher der Bytes ist Dexie (`mediaBlobs`), so liegt jede Datei nur einmal auf dem Gerät. `Cache-Control: immutable` hilft trotzdem dem HTTP-Cache des Browsers bei Abrufen außerhalb des Workers.

### 7 · Test für Szenario 12

Integrationstest `apps/server/src/media/scenario12.integration.test.ts` (Postgres wie die übrigen `*.integration.test.ts`): echter Server über `@hono/node-server` auf einem freien Port (nicht `app.request`, damit Streaming und Verbindungsabbruch echt sind), temporäres `MEDIA_DIR`, angemeldeter Testnutzer über die vorhandene Test-Hilfe. Client ist der echte `createMediaUploader` mit einer In-Memory-`MediaUploadQueue`.

- Daten: acht Dateien zu je 25 MiB = 200 MiB, als `SliceableBlob`, der seine Bytes bei `slice` aus einem Startwert und der Position erzeugt (deterministischer PRNG). Die Hashes werden vorab streamend berechnet. Im Test liegen nie 200 MiB im Speicher. Damit die Inhalte die Magic-Byte-Prüfung bestehen, beginnt jede Datei mit einer gültigen PNG-Signatur und einem `IHDR`-Block; der Rest ist Zufall (der Server dekodiert nicht).
- Abbruch: Ein `fetch`-Wrapper zählt gesendete Bytes und lässt den Body-Stream eines PATCH mitten im Stück mit einem Netzfehler enden, sobald 60 % der Gesamtmenge überschritten sind (liegt in der fünften Datei bei etwa 20 MiB). Danach ist das „Netz“ für den ersten Lauf weg, `run()` endet mit `retryLater > 0`.
- Erwartung nach dem Abbruch: `HEAD` meldet einen Offset > 0, gleich der Größe der Teildatei; die vier ersten Dateien sind fertig.
- Wiederverbindung: zweiter `run()`. Der erste PATCH der fünften Datei trägt genau diesen Offset (nicht 0); insgesamt gesendet höchstens 200 MiB plus ein Stück; am Ende liegen acht Dateien mit korrekten Namen in `MEDIA_DIR/<user_id>/`, `.partial` ist leer, `missing` meldet nichts.
- Speicher: Zuwachs von `process.memoryUsage().rss` über den ganzen Lauf unter 100 MB (grobe Prüfung gegen Puffern im Server).

Ergänzend schnelle Tests ohne Postgres-Abhängigkeit, wo möglich: Server-Routen (409 `offset_mismatch`, `length_exceeded`, 460, 413, zweimal dieselbe Erstellung, zwei PATCH zugleich → einmal 409 `upload_busy`), Client gegen einen Fake (Kilobyte-Dateien, Stückgröße 64 KiB, gleiche Logik). Szenario 10 bekommt einen Medienteil: Bild offline hinzufügen, später synchronisieren, auf zweitem Client erscheint es nach `prefetchAll`.

### 8 · Betrieb

- Proxy: Die vorhandenen Werte reichen (16 MB je Anfrage, kein Puffern der Anfrage, 300 s Lesezeit). Zu bestätigen sind die Methoden `PATCH`, `HEAD`, `DELETE`, `OPTIONS` und die Kopfzeilen `Tus-Resumable`, `Upload-*`, dass unter `/api/media/` nichts gecacht wird (die Antworten sind `private`) und dass `proxy_send_timeout` großzügig ist. Entwurf der Nachricht: `docs/brain/server/ausgang/012-entwurf-sync-medien.md`.
- Sicherung: Reihenfolge `pg_dump`, dann Medien, bleibt korrekt. `.partial/` kann ausgeschlossen werden. Weil Dateien unveränderlich sind, lohnt eine inkrementelle Sicherung der Medien statt täglichem vollen tar.
- `/gesund` meldet weiter den freien Platz in `MEDIA_DIR`.

### 9 · Umsetzungsschritte (je ein Durchgang)

1. **Prototyp Streaming:** PATCH mit 200 MiB über `@hono/node-server` in eine Datei, RSS-Zuwachs unter 100 MB (wird später Teil von Schritt 3).
2. **Migration und Konfiguration:** Tabellen aus Abschnitt 3 samt RLS-Test, `MEDIA_MAX_FILE_MB`, `MEDIA_QUOTA_MB` in `config.ts` mit Tests, Doku in `docs/betrieb.md` und `docker/compose.example.yaml`.
3. **Server-Upload:** `apps/server/src/media/` mit `missing`, `OPTIONS`, `POST`, `HEAD`, `PATCH`, `DELETE`, Ausnahmen in CSRF und JSON-Limit, Routentests.
4. **Server-Abruf und Ablauf:** `GET` mit `ETag` und 304, stündlicher Ablauf offener Uploads in der Wartung.
5. **Lokale Daten:** `MediaRepository`-Erweiterung in core, Memory und Dexie, neue Dexie-Version mit `mediaBlobs.hash` und `mediaUploads`, Einreihen beim Speichern und beim Import.
6. **Sync-Client:** `createMediaUploader`, `createMediaDownloader`, Einbindung in den Sync-Zyklus aus ADR 0017, Tests gegen einen Fake.
7. **Szenario 12:** Integrationstest aus Abschnitt 7, Medienteil von Szenario 10.
8. **Web:** `useMediaUrls` mit `ensure`, Platzhalter und i18n-Schlüssel, `prefetchAll` nach dem Pull, `storage.persist()`, Service Worker lässt `/api/media/*` aus, Fehler im Sync-Status.
9. **Aufräumen unbenutzter Medien** (nach den Tabellen aus ADR 0017): Markieren und Fegen aus Abschnitt 5 mit Integrationstest (Bild in Markdown, in Bildverdeckung, in weich gelöschter Notiz unter und über 30 Tagen, verlorener Hash nach Zusammenführung).

## Alternativen

- **`@tus/server` mit `@tus/file-store`** (MIT, vom tus-Projekt gepflegt): verworfen, siehe Abschnitt 1. Wiedervorlage, falls Erweiterungen wie `concatenation` (parallele Stücke) gebraucht werden.
- **Eigenes einfaches Stück-Protokoll ohne tus:** spart kaum Code, verliert die Verträglichkeit mit vorhandenen tus-Clients und weicht vom Konzept ab.
- **Offset in Postgres führen:** Nach einem Absturz kann der Zähler vor oder hinter den wirklich geschriebenen Bytes stehen. Die Dateigröße ist die einzige Quelle, die nicht auseinanderlaufen kann.
- **Medien im Cache Storage des Service Workers:** doppelte Ablage neben Dexie, und das Löschen des Browser-Caches würde unbemerkt Offline-Bilder entfernen.
- **Nur Laden bei Bedarf in M7:** verletzt Offline zuerst auf dem zweiten Gerät; Bilder sind nach ADR 0010 klein (WebP, höchstens 2560 px).
- **Referenzen über Löschmarken an `Media` oder eine Referenztabelle im Client:** Fehler würden Bilder auf allen Geräten löschen (Abschnitt 5).
- **Deduplizierung über Nutzer:** durch Konzept 9.6 ausgeschlossen.

## Folgen

- Kleine, eigene Protokollschicht, die gepflegt werden muss; dafür keine neue Abhängigkeit und voll kontrollierter Speicherbedarf.
- Der Aufräumjob hängt am Tabellenaufbau aus ADR 0017; er kann erst umgesetzt werden, wenn diese Tabellen stehen. Upload, Abruf und Ablauf offener Uploads hängen nicht davon ab.
- Jedes Gerät hält alle Medien. Bei großen Sammlungen (über etwa 1 GB) wird die Auswahl je Stapel nötig, dann eigenes ADR.
- Wiederherstellung des Servers von einem Gerät (Konzept 9.5) lädt automatisch auch alle Medien wieder hoch.
- Medien wachsen in der Sicherung; der Server-Koordinator sollte auf inkrementelle Sicherung umstellen.
- Zu prüfen bei der Umsetzung (erster Schritt, kleiner Prototyp): dass `@hono/node-server` den Request-Body wirklich als Stream durchreicht und nichts puffert (RSS-Messung mit 200 MiB).

## Nachtrag 2026-12-19 · Umsetzung

Umgesetzt wie beschrieben. Festlegungen und Abweichungen der Umsetzung:

* **Reihenfolge beim Aufräumen.** Erst wird die Zeile gelöscht (Commit), dann die Datei. Eine verwaiste Datei schadet nicht. Eine Zeile ohne Datei würde dagegen ein erneutes Hochladen verhindern, weil `missing` sie als vorhanden meldete.
* **Lease.** Jeder PATCH erhält eine `lease_id`. Nur der Halter darf sie verlängern oder freigeben. Verlängert wird alle 256 KB oder alle 15 s während des Streamens. Wurde die Lease übernommen, bricht der alte Request mit 409 `upload_busy` ab und rührt Zeile und Datei nicht mehr an.
* **Grenzen.** Höchstens 2 gleichzeitige PATCH je Nutzer (429 `too_many_uploads`), global 8 (503 `busy`), beide mit `Retry-After: 5`.
* **Quota.** Die Prüfung läuft unter dem Advisory-Lock `media:<user>` und zählt fertige Dateien plus Länge offener Uploads.
* **Upload-Warteschlange.** Sie liegt auf `MediaRepository`: `getBlobHash`, `putBlob`, `listMissingBlobs`, `listDueUploads`, `markUploaded`, `markUploadRetry`, `markUploadFailed`, `enqueueAllUploads`, `getUpload`.
* **HEAD.** Hono führt HEAD über die GET-Routen aus. Die Route ist deshalb mit `app.get` registriert und prüft die Methode selbst (andere Methoden: 405 mit `Allow`).
* **Abruf.** `GET /api/media/<hash>` hat im Client ein Timeout von 20 s.
* **Offline.** Jedes Gerät lädt alle Bilder (`prefetchAll` nach dem Pull), wie in Abschnitt 6 vorgesehen.
* **Beschreibung für Entwickler.** `docs/sync.md`.

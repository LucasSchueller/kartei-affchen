# Sync und Medien-Sync (Entwicklerdoku)

Kurzfassung des Protokolls und der Endpunkte. Begründungen und Details stehen in [ADR 0017](adr/0017-sync-protokoll.md) (Daten) und [ADR 0018](adr/0018-medien-sync.md) (Medien). Offline zuerst gilt weiter: Die Lernoberfläche braucht den Sync nie (Konzept 9.5).

Code: `packages/sync-protocol` (Nachrichten, Zusammenführung, HLC), `packages/sync-client` (Engine), `apps/server/src/sync/` und `apps/server/src/media/` (Routen).

## Gemeinsame Regeln

Alle Routen unter `/api/sync` und `/api/media` verlangen eine Sitzung (Cookie) und den Header `X-Sync-Account: <Nutzer-ID>`.

| Fall | Antwort |
|---|---|
| keine Sitzung | 401 `{ "error": "unauthorized" }` |
| `X-Sync-Account` fehlt | 400 `{ "error": "accountHeaderRequired" }` |
| `X-Sync-Account` weicht von der Sitzung ab | 409 `{ "error": "accountMismatch" }` |

Nur `/api/sync` verlangt zusätzlich `X-Sync-Protocol: <Zahl>`. Der Server akzeptiert die aktuelle (`SYNC_PROTOCOL_VERSION`, derzeit 1) und die vorige Version. Sonst antwortet er 426 mit `{ "minVersion", "maxVersion" }`, der Client setzt `updateRequired` und stoppt.

Die Reihenfolge der Prüfungen im Sync ist Protokollversion, Größenlimit, Sitzung, Konto. Der Body ist auf 8 MiB begrenzt (413 `payload_too_large`).

## Daten-Sync, `/api/sync`

| Endpunkt | Zweck |
|---|---|
| `POST /api/sync/hello` | Gerät anmelden, Zustand prüfen |
| `POST /api/sync/push` | Änderungen und Protokolle senden |
| `GET /api/sync/pull` | Änderungen und Protokolle ab Cursor holen |

**hello.** Body `{ deviceId, cursor, lastPushSeq, instanceId | null }`. Antwort `{ instanceId, serverTime, status, accountEmpty, maxSeq }`. `status` ist `ok`, `newDevice` oder `dataLoss` (der Server kennt weniger als das Gerät, Szenario 11). `serverTime` dient dem Client für den Uhrenversatz. Ungültiger Body: 400 `{ "error": "validation" }`.

**push.** Body `{ deviceId, instanceId, changes: [{ t, id, f }], logs: [...] }`, zusammen höchstens 500 Einträge (`PUSH_MAX_ITEMS`). `f` bildet Feldnamen auf Wert und HLC-Stempel ab. Antwort `{ serverTime, maxSeq, rejected: [{ t, id, reason }] }` mit `reason` aus `clockAhead`, `tooLarge` (Datensatz über 1 000 000 Bytes, er bleibt im Postausgang des Geräts, eine enthaltene Löschung wird übernommen), `invalid`. Der Server entfernt `LOCAL_ONLY_FIELDS` (zum Beispiel `cards.schedule`). Fehler: 413 `tooManyItems`, 400 `validation`, 409 `instanceMismatch` (die Server-Instanz hat gewechselt, der Client beginnt mit `hello` neu).

**pull.** Query `cursor` (ganze Zahl ab 0), `deviceId` (UUID), optional `limit` (Standard und Höchstwert 1000). Antwort `{ instanceId, serverTime, cursor, hasMore, changes, logs, purged }`. Der Client ruft so lange erneut ab, bis `hasMore` falsch ist. `purged` nennt endgültig entfernte Datensätze als `{ t, id, h? }`, `h` ist die Uhr der Löschung. Hat das Gerät den Datensatz danach zurückgeholt, behält es ihn und schickt ihn vollständig, sonst löscht es ihn. Ein Push belebt einen entfernten Datensatz nur wieder, wenn er vollständig ist (Pfad `id`) und sein leeres `deletedAt` neuer ist als die Löschung. Ungültige Query: 400 `validation`.

## Medien-Sync, `/api/media`

Dateien liegen unter `MEDIA_DIR/<user_id>/<sha256>`. Der Upload nutzt eine kleine tus-1.0.0-Teilmenge (core, creation, termination, expiration). Die Upload-Adresse ist deterministisch `/api/media/uploads/<sha256>`.

| Endpunkt | Zweck |
|---|---|
| `POST /api/media/missing` | welche Hashes fehlen |
| `OPTIONS /api/media/uploads` | tus-Fähigkeiten |
| `POST /api/media/uploads` | Upload anlegen |
| `HEAD /api/media/uploads/<hash>` | Offset abfragen |
| `PATCH /api/media/uploads/<hash>` | Stück senden |
| `DELETE /api/media/uploads/<hash>` | offenen Upload abbrechen |
| `GET /api/media/<hash>` | Datei laden |

**missing.** Body `{ hashes: [...] }`, 1 bis 1000 Hashes (je 64 Zeichen Kleinbuchstaben-Hex). Antwort `{ missing: [...] }`. Fehler: 422 `validation`, 400 `too_many_hashes` oder `invalid_hash`.

**tus-Header.** Alle tus-Routen außer `OPTIONS` verlangen `Tus-Resumable: 1.0.0` (sonst 412 `unsupported_tus_version` mit `Tus-Version`). Antworten tragen `Tus-Resumable`. Weitere Header: `Upload-Length`, `Upload-Offset`, `Upload-Metadata`, `Upload-Expires`, `Location`.

**OPTIONS.** 204 mit `Tus-Version`, `Tus-Extension: creation,termination,expiration` und `Tus-Max-Size` (`MEDIA_MAX_FILE_MB`).

**POST (creation).** Header `Upload-Length` (ab 1) und `Upload-Metadata` mit base64-Werten `hash` und `type` (erlaubter Bildtyp). Antwort 201 mit `Location` und `Upload-Expires`. Ist die Datei schon vollständig da, kommt 201 mit `Upload-Offset` gleich der Größe. Fehler: 400 `invalid_length` oder `invalid_hash`, 413 `file_too_large` oder `quota_exceeded` (`MEDIA_QUOTA_MB`), 415 `unsupported_media_type`, 409 `length_mismatch`.

**HEAD.** 200 mit `Upload-Offset` und `Upload-Length` (und `Upload-Expires` bei offenen Uploads). Maßgeblich ist die Dateigröße auf der Platte. 404 `not_found`, wenn es weder Upload noch Datei gibt.

**PATCH.** `Content-Type: application/offset+octet-stream` und `Upload-Offset`, der gleich der Größe der Teildatei sein muss. Der Client sendet Stücke zu 5 MiB. Erfolg 204 mit neuem `Upload-Offset`. Beim letzten Stück prüft der Server SHA-256 und Dateikopf und legt die Datei ab. Fehler:

| Status | Fehler | Bedeutung |
|---|---|---|
| 400 | `invalid_offset`, `length_exceeded`, `upload_interrupted` | Anfrage ungültig oder Verbindung abgebrochen (geschriebene Bytes bleiben) |
| 404 | `not_found` | kein offener Upload, neu anlegen |
| 409 | `offset_mismatch` (mit `Upload-Offset`), `upload_busy` | per HEAD neu abfragen, später wiederholen |
| 415 | `unsupported_media_type` | falscher `Content-Type` oder Dateikopf passt nicht, Upload verworfen |
| 429 | `too_many_uploads` | mehr als 2 PATCH gleichzeitig je Nutzer, `Retry-After: 5` |
| 460 | `hash_mismatch` | Inhalt passt nicht zum Hash, Upload verworfen |
| 503 | `busy` | mehr als 8 PATCH gleichzeitig im Prozess, `Retry-After: 5` |

Ein PATCH hält eine Lease (`lease_id`, 10 Minuten, verlängert alle 256 KB oder 15 s). Offene Uploads laufen 24 h nach dem letzten PATCH ab.

**DELETE.** 204, 404 `not_found` oder 409 `upload_busy`.

**GET.** 200 mit `Content-Type` aus der Ablage, `ETag: "<hash>"`, `Cache-Control: private, max-age=31536000, immutable`, `X-Content-Type-Options: nosniff` und restriktiver CSP. Mit passendem `If-None-Match` kommt 304. Fehler: 400 `invalid_hash`, 404 `not_found`.

Der CSRF-Schutz lässt für `/api/media/uploads` den Inhaltstyp `application/offset+octet-stream` zu.

## Zyklus im Client

Die Engine (`packages/sync-client/src/engine.ts`) führt je Durchlauf aus, immer nur einen gleichzeitig:

1. `hello`. Bei `dataLoss` oder fremdem Konto wartet sie auf die Wahl des Nutzers.
2. Offenen Vollupload fortsetzen (`fullUploadPending`), dann `push` der Outbox in Paketen.
3. `pull` bis `hasMore` falsch ist, Zusammenführen, `retryQuarantine`.
4. Neuberechnung von `card.schedule` für betroffene Karten (Warteschlange in meta `sync.recompute`).
5. Medien: fällige Hashes an `missing`, Uploads nacheinander, dann `prefetchAll` für fehlende Bilder.

Auslöser (`SyncReason`) sind App-Start (`start`), Anmeldung oder Ende einer Lernsitzung (`session`), ein Zeitgeber alle 5 Minuten (`interval`, nur bei Verbindung und sichtbarem Tab), Rückkehr in den Vordergrund (`visible`), das `online`-Ereignis und die manuelle Aktion (`manual`). Fehler lösen Wiederholung mit voller Streuung aus (Netz, 5xx, 429). 401 pausiert bis zur Anmeldung, 426 stoppt, `stop()` und Kontowechsel brechen laufende Zyklen ab.

## Fehler im Client

* **Pakete teilen.** Lehnt der Server ein Paket mit 413 oder 400 `validation` ab, halbiert die Engine es, bis der einzelne Datensatz gefunden ist. Der Rest wird übertragen. Ein einzelner Datensatz mit 413 gilt als `tooLarge`. Ein einzelner mit 400 zählt als `refused`, bleibt in der Outbox und wird in der Oberfläche genannt. Abgelehnte Datensätze sendet das Gerät erst nach einer Stunde, nach einer Änderung oder beim manuellen Sync erneut. Nach mehr als 20 Ablehnungen in einem Paket bleibt der Rest für den nächsten Durchlauf liegen, der Abruf läuft trotzdem. Wurde dabei gar nichts angenommen, endet der Durchlauf nach dem Abruf mit einem Fehler, dann liegt es eher am Server.
* **Nicht speicherbarer Text** (etwa ein Nullzeichen) führt beim Server zu 400 `validation` und nicht zu 500.
* **Zeitgrenzen.** Daten und Uploads höchstens 5 Minuten je Anfrage. Beim Laden von Bildern 20 Sekunden bis zu den Headern, danach bricht erst eine Pause von 30 Sekunden ohne neue Daten ab. Langsame Verbindungen kommen so ans Ziel.
* **Fehlerart.** `lastErrorKind` (`SyncErrorKind`) unterscheidet Netz, Server und weitere Ursachen für passende Texte. `onProblem` meldet Probleme an das Protokoll, mit `requestId` des Servers.
* **Bilder.** Ein fehlgeschlagenes Bild hält die übrigen nicht auf. Beim Laden endet der Durchlauf nach drei Fehlern in Folge, beim Hochladen beim ersten Netzfehler. Kann der Server eine einzelne Datei nicht lesen, meldet er sie als vorhanden und protokolliert `media file unreadable`. 401 pausiert den Sync. Ist das Gerät voll, sagt die Oberfläche das.

## Umgebungsvariablen

`MEDIA_MAX_FILE_MB` (32) und `MEDIA_QUOTA_MB` (2048) stehen in [betrieb.md](betrieb.md).

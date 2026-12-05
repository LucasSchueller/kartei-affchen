# 0006 · Lokale Speicherung mit Dexie

Status: angenommen (2026-12-05, mit Nachträgen aus M1)
Datum: 2026-12-05
Betrifft: `packages/storage-dexie`, `apps/web`, Konzept 8, 9.5, CLAUDE.md Regeln 4 und 5

## Kontext

Die Lernoberfläche arbeitet ohne Server (Regel 5). IndexedDB über Dexie ist gesetzt (Konzept 8), hinter den Repository-Schnittstellen aus 0005. Geprüft am 2026-12-05 mit Prototyp (Dexie 4.4.7, fake-indexeddb 6.2.9, Node 22): Versions-Upgrade mit `upgrade()`, Rollback bei Fehler in einer Transaktion, `null`/`undefined` landen nicht im Index, **älterer Code öffnet eine neuere Datenbank** (Dexie 4 nimmt dann die installierte Version), eine offene alte Verbindung bekommt beim Upgrade `versionchange` und wird geschlossen.

## Entscheidung

**Versionen.** `dexie` 4.4.x, `fake-indexeddb` 6.2.x (nur Tests). Kein `dexie-react-hooks`: die Reaktivität läuft über `store.live()` (Dexie `liveQuery`), die Web-App hat einen eigenen Hook darauf.

**Datenbank.** Name `kartei-affchen` (ab M5 pro Konto, Entscheidung dort). `openDexieStore(opts?: { name?: string; indexedDB?: IDBFactory; IDBKeyRange?: typeof IDBKeyRange; now?: () => Date }): Promise<KarteiStore>`.

**Schema Version 1** (alle Tabellen aus 0005, auch die nur vorbereiteten, damit M3/M4 keine Upgrades für leere Tabellen brauchen):

```ts
meta:            'key'                         // deviceId, userSettings, lokale UI-Werte
decks:           'id, parentId'
presets:         'id'
notes:           'id, deckId, externalId, *tags'
cards:           'id, noteId, fsrs.due'
reviewLogs:      'id, cardId, at, [cardId+at]'
sources:         'id'
links:           'id, fromNoteId'
glossaries:      'id'
glossaryEntries: 'id, glossaryId, term'
exams:           'id, date'
dayPlans:        'id, date'
media:           'id, hash'
mediaBlobs:      'id'                          // Blob getrennt von Metadaten
```

Booleans und `null` sind keine IndexedDB-Schlüssel, deshalb werden `deletedAt`, `suspended` und `fsrs.state` nicht indiziert, sondern im Speicher gefiltert. Fällige Karten eines Teilbaums: Notizen per `deckId anyOf`, Karten per `noteId anyOf`, Filter in JS. Für erwartete Größen (bis etwa 20 000 Karten) reicht das. Ein Vitest-Test mit 5 000 Karten in fake-indexeddb hält die Abfrage unter 1 s (grobe Schranke gegen Rückschritte).

**Migrationen.** In `src/schema.ts` eine geordnete Liste `{ version, stores, upgrade? }`. Ein freigegebener Eintrag wird nie geändert. Neue Felder sind optional oder bekommen im `upgrade` einen Wert. Weil älterer Code die neuere Datenbank öffnet, gilt „erweitern, dann aufräumen“ auch lokal: kein Entfernen oder Umbenennen von Feldern und Tabellen, die das vorige Release liest. Jede Migration hat einen Test: Datenbank mit der Vorversion anlegen, Beispieldaten schreiben, mit aktuellem Code öffnen, Daten prüfen. Der Test „alle Versionen nacheinander“ läuft immer mit.

**Mehrere Tabs und Updates.** `db.on('versionchange')` schließt die Verbindung und meldet über einen Callback `onVersionChange`, die App zeigt „Neue Version, bitte neu laden“. `blocked` beim Öffnen wird ebenso gemeldet, nicht still abgewartet.

**Transaktionen.** Jede Fachoperation aus 0005 läuft in genau einer `rw`-Transaktion über die beteiligten Tabellen. Innerhalb einer Transaktion wird nur auf Dexie-Aufrufe gewartet (kein `fetch`, kein `crypto.subtle`, kein `setTimeout`), sonst schließt IndexedDB die Transaktion. Hashes und Bildverarbeitung (ab M4) passieren vorher.

**Schreibweg.** `update(id, patch)`: in der Transaktion lesen, Patch anwenden, `updatedAt` setzen, mit Zod prüfen, `put`. Unbekannte Felder des gespeicherten Objekts bleiben erhalten. `reviews.record(log, after, expectedBefore)`: Log anhängen; stimmt `card.fsrs` mit `expectedBefore` überein, `card.fsrs = after` und Ergebnis `'ok'`, sonst bleibt nur der Kartenzustand unverändert (das Protokoll wird immer angehängt) und das Ergebnis ist `'stale'` (zweiter Tab hat dieselbe Karte bewertet). Der Aufrufer berechnet dann aus allen Protokollen neu (0007) und schreibt mit `cards.setSchedule`. Ein Protokoll geht so nie verloren.

**Nachtrag (A7).** Der Kartenindex heißt `schedule.due` (das Feld heißt `schedule`, nicht `fsrs`). Schema-Version 2 ergänzt den Index `position` auf `cards`, damit neue Karten ohne Tabellenscan hinten angehängt werden. Abfragen nach Notiz/Stapel nutzen `anyOf`; in fake-indexeddb ist das bei vielen Treffern langsam, im Browser nicht.

**Persistenz.** `navigator.storage.persist()` erst in M4 (mit Hinweis in der Oberfläche, iOS-Verhalten siehe `docs/brain/wissen/ios-plattform.md`). M1 verlässt sich auf den Standardspeicher; der Playwright-Test prüft Neustart des Browsers mit demselben Profil.

**Testbarkeit.** Unit-Tests mit `new IDBFactory()` aus `fake-indexeddb` pro Test (kein globales `fake-indexeddb/auto`, damit Tests isoliert sind). Web-Komponententests nutzen denselben Weg über den Store-Provider. Ein gemeinsamer Vertragstest `describeRepositoryContract(makeStore)` in `packages/storage-dexie/src/contract.ts` prüft die Schnittstelle so, dass eine spätere SQLite-Umsetzung denselben Test bestehen muss.

## Alternativen

* `deletedAt` als `''` oder Zahl speichern, um es indizieren zu können: verfälscht das Modell für einen Vorteil, den M1 nicht braucht.
* `dexie-react-hooks` (`useLiveQuery`): bindet die Oberfläche an Dexie; der eigene Hook über `store.live` ist zehn Zeilen.
* TanStack Query mit manueller Invalidierung für lokale Daten: doppelt zu `liveQuery`, keine Tab-übergreifenden Updates. TanStack Query bleibt für Server-Daten ab M5.
* SQLite-WASM mit OPFS jetzt: mehr Gewicht und Worker-Aufwand, die Schnittstelle hält den Wechsel offen.

## Folgen

* Wenn Abfragen nach Stapel messbar zu langsam werden: abgeleitetes, nur lokales `deckId` an der Karte mit Index `[deckId+fsrs.due]` (eigene Migration).
* M7 ergänzt Tabellen für Ausgangswarteschlange, Cursor und Feld-Uhren als Schema-Version 2 ff.

## Bekannte Grenze (Nachtrag M1)

`byIndex` liest ab 17 Schlüsseln einen sortierten Bereich `[min, max]` und filtert danach. Bei UUIDv7-Notiz-IDs umfasst der Bereich alle Karten aus der Zeitspanne, in der die Notizen des Teilbaums angelegt wurden. Bei gemischter Pflege mehrerer Stapel ist das praktisch ein Volltabellen-Scan (geschätzt 100 bis 300 ms bei 20 000 Karten), korrekt bleibt es durch das Filtern. `live`-Abos über diesen Bereich lösen bei fremden Kartenänderungen öfter neu aus. Ausweg, sobald es spürbar wird: lokales `deckId` an der Karte mit Index `[deckId+schedule.due]`.

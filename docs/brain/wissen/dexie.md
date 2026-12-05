# Dexie und fake-indexeddb

- `liveQuery` ignoriert die `indexedDB`-Option der Instanz und prüft `Dexie.dependencies.indexedDB`. Ohne Browser-Global liefert es in Tests nie einen Wert, auch keinen ersten. Abhilfe: `useIndexedDbGlobals` aus `@kartei/storage-dexie` pro Testdatei (`beforeAll`/`afterAll`).
- Tabellen in `class extends Dexie` als `declare foo: Table<...>` schreiben. Ein normales Feld (mit `useDefineForClassFields`) überschreibt die von Dexie gesetzte Tabelle mit `undefined`.
- Unter NodeNext `import { Dexie } from 'dexie'` (Named Import); der Default-Import ist dort der Modul-Namespace und nicht konstruierbar.
- fake-indexeddb ist bei `where(i).anyOf(...)` mit vielen Treffern sehr langsam (5 000 Zeilen über 9 s), 5 000 Einzel-`equals` brauchen etwa 1 s, ein Tabellenscan 8 ms. Im Browser ist `anyOf` schnell; deshalb Code für den Browser optimieren und Tests klein halten (1 000 Karten).
- Booleans und `null` sind keine Index-Schlüssel; `deletedAt` im Speicher filtern.
- Neue Karten hinten anfügen: Index `position` und `orderBy('position').last()`, kein Scan.
- Live-Abfragen über einen Index (`byIndex`/`listByNotes`) lesen zuerst nur die Primärschlüssel (`primaryKeys()`, beobachtet den Indexbereich) und dann die Zeilen per `bulkGet` (beobachtet genau diese Primärschlüssel). So melden auch Änderungen, die den indizierten Wert nicht ändern (`cards.update`, `setSchedule`, `reviews.record`), sicher. Dexie trägt bei `put` den Indexbereich nur ein, wenn sich der Indexwert ändert. Im Test mit fake-indexeddb ließ sich der Ausfall nicht nachstellen; die Vertragstests (`live`) sichern das Verhalten ab.
- **Dexie-Zone in `liveQuery`:** Eine native `async`-Funktion in der Lesekette beendet die Dexie-Zone. Wer sie in einer Live-Abfrage abwartet, dessen nachfolgende Lesezugriffe werden nicht beobachtet, die Abfrage läuft nach Schreibzugriffen nicht neu. Betroffen war `byIndex` (Notizen nach Stapel, danach Karten): die Kartenliste aktualisierte sich nach dem Umsortieren nicht. `byIndex` ist deshalb eine Dexie-Promise-Kette (`Dexie.Promise`, `.then`) und darf nicht wieder `async` werden. Ein einzelner Lesezugriff als letzter Schritt war unauffällig, daher blieb es lange unbemerkt. Absicherung: `apps/web/src/store/useLive.test.tsx` wird mit einem nativen `async` `byIndex` rot (nachgeprüft). Der Vertragstest „chained reads“ in `packages/core/src/testing/contract.ts` bleibt dagegen auch mit dem alten `byIndex` grün, der Fehler tritt nur über den React-Pfad (`useLive`) auf und ließ sich ohne React nicht nachstellen.

## Leistungstest unter Last

Der Test „5 000 Karten unter 1 s“ in `packages/storage-dexie` schlug einmal fehl, als vier Subagenten parallel bauten und testeten (CPU-Last). Einzeln lief er 4 von 4 Mal grün. Nicht abschwächen. Falls er in CI flackert: Ursache messen (Laufzeit-Verteilung) und erst dann mit Lucas über eine robustere Messung sprechen.
* **Fehlerübersetzung in `guarded` (`store.ts`):** Ein Wrapper um Repository-Methoden darf Ergebnisse nur über `Dexie.Promise.resolve(r).then(...)` weiterreichen. Ein `.then` direkt auf dem nativen Promise einer `async`-Methode ließ die Web-Tests `useLive`/`DecksCounts`/`NotesPage` rot werden (Live-Abfragen aktualisierten sich nicht mehr).

## deletedAt ist null
* `deletedAt` und `buriedUntil`-artige Zeitstempel: `deletedAt` ist im Schema `nullable`, lebende Objekte haben `null`, nicht `undefined`. `=== undefined` filtert dann alles weg (in `packages/session/src/plan.ts` zuerst aufgefallen, alle Karten fehlten). Mit Wahrheitswert prüfen: `if (!x.deletedAt)`.

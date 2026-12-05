# Dexie und fake-indexeddb

* `liveQuery` ignoriert die `indexedDB`-Option der Instanz und prüft `Dexie.dependencies.indexedDB`. Ohne Browser-Global liefert es in Tests nie einen Wert, auch keinen ersten. Abhilfe: `useIndexedDbGlobals` aus `@kartei/storage-dexie` pro Testdatei (`beforeAll`/`afterAll`).
* Tabellen in `class extends Dexie` als `declare foo: Table<...>` schreiben. Ein normales Feld (mit `useDefineForClassFields`) überschreibt die von Dexie gesetzte Tabelle mit `undefined`.
* Unter NodeNext `import { Dexie } from 'dexie'` (Named Import); der Default-Import ist dort der Modul-Namespace und nicht konstruierbar.
* fake-indexeddb ist bei `where(i).anyOf(...)` mit vielen Treffern sehr langsam (5 000 Zeilen über 9 s), 5 000 Einzel-`equals` brauchen etwa 1 s, ein Tabellenscan 8 ms. Im Browser ist `anyOf` schnell; deshalb Code für den Browser optimieren und Tests klein halten (1 000 Karten).
* Booleans und `null` sind keine Index-Schlüssel; `deletedAt` im Speicher filtern.
* Neue Karten hinten anfügen: Index `position` und `orderBy('position').last()`, kein Scan.
* Live-Abfragen über einen Index (`byIndex`/`listByNotes`) lesen zuerst nur die Primärschlüssel (`primaryKeys()`, beobachtet den Indexbereich) und dann die Zeilen per `bulkGet` (beobachtet genau diese Primärschlüssel). So melden auch Änderungen, die den indizierten Wert nicht ändern (`cards.update`, `setSchedule`, `reviews.record`), sicher. Dexie trägt bei `put` den Indexbereich nur ein, wenn sich der Indexwert ändert. Im Test mit fake-indexeddb ließ sich der Ausfall nicht nachstellen; die Vertragstests (`live`) sichern das Verhalten ab.

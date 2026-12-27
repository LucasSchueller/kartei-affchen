# 0021 · Anki-Export, CSV-Import und CrowdAnki

Status: vorgeschlagen
Datum: 2026-12-25
Betrifft: `packages/anki` (`export/`, `crowdanki/`), neues Paket `packages/csv`, `packages/format/src/apply.ts`, `apps/web`, Konzept 4.12, ADR 0015, 0016

## Kontext

Konzept 4.12 verlangt CSV-Import, einen Anki-Export (damit man jederzeit zurück kann) und nennt CrowdAnki als lohnend. Alles muss offline im Browser laufen.

## Entscheidung

### Gemeinsames Zwischenmodell

`buildExportModel` übersetzt unsere Daten in Anki-Begriffe (Notiztyp, Feld-HTML, GUID, Stapelname mit `::`, Karten, Verlauf). Daraus schreiben `writeApkg` und `writeCrowdAnki`. Der CrowdAnki-Leser liefert dieselbe `AnkiCollection` wie der `.apkg`-Leser. Damit gilt für CrowdAnki die vorhandene Abbildung samt Import-Kern.

### `.apkg` in Schema 11

`collection.anki2` (Schema 11) lesen alle Anki-Versionen. Das neuere `anki21b` bräuchte zstd-Kompression und Protobuf ohne Vorteil.

| Kartei-Äffchen | Anki |
| --- | --- |
| `basic` | eigener Typ „Basic“ bzw. „Basic (and reversed card)“ mit Vorderseite, Rückseite, Zusatz |
| `cloze` | Lückentext; Modus „alle auf einer Karte“ wird zu einer einzigen Nummer `c1` |
| `image-occlusion` | Ankis eingebaute Bildverdeckung (ab Anki 23.10); „Erkunden“ wird eine Karte mit allen Feldern unter `c1` |
| alle anderen Typen | „Basic“ mit den gerenderten Seiten (`faces()`), im Bericht gezählt |

- Zusatzinfo, Quellen und eigene Anmerkung stehen auf der Rückseite. Beschriftungen und Hinweise der Bildverdeckung stehen darunter, weil Anki-Formen keinen Text tragen.
- Die eigenen Basic-Typen tragen im CSS die Marke `/* kartei-affchen:basic */`. Nur daran erkennt der Import sie, weil ihre Antwortseite zwei Felder zeigt.
- **GUID:** `anki:<guid>` behält `<guid>`, alles andere bekommt `ka~<Notiz-ID>`. Der Import führt `ka~<uuid>` auf dieselbe Notiz-ID zurück.
- **Änderungszeit:** Eine seit dem Anki-Import unveränderte Notiz behält Ankis Zeit, sonst `updatedAt`.
- **Lernstand (optional):** Kartenzustand, `revlog` und `{"s","d"}` in `cards.data` (FSRS). Zurückgenommene Bewertungen fehlen. Ein Zurücksetzen wird als manueller Eintrag geschrieben.
- **Medien** heißen `ka-<Medien-ID>.<Endung>`.

### Ergänzung im Import-Kern

Eigene Kartentypen (Tabelle, Reihenfolge, Zuordnung, Auswahl) gehen als einfache Karten hinaus. Kommt so ein Paket zurück, bleibt die ursprüngliche Notiz unangetastet: Weicht der Kartentyp ab und stammt die Notiz nicht aus Anki, gilt das als Konflikt. Teile einer aufgeteilten Notiz tragen `partOf` und werden übersprungen, solange das Original vorhanden ist. Auf einem Gerät ohne Original kommen alle Teile an.

Eine aus Anki kommende Bewertung mit derselben Karte und derselben Millisekunde wie eine vorhandene gilt als vorhanden. Ohne diese Regel würde ein Verlauf, der die App als `.apkg` verlässt und zurückkommt, doppelt gezählt (die Protokoll-ID ist dann eine andere).

### CrowdAnki

ZIP eines Ordners `<Stapel>/deck.json` plus `<Stapel>/media/`. Gibt es mehrere oberste Stapel, umschließt sie der Stapel „Kartei-Äffchen“. CrowdAnki kennt keinen Lernstand, keine Karten und keine Änderungszeit: Karten werden beim Lesen aus Lücken und Vorlagen abgeleitet, als Änderungszeit dient eine Prüfsumme über Felder und Tags. Beim Entpacken gelten die Grenzen des `.apkg`-Lesers; Eintragsnamen werden nur verglichen, nie als Pfad benutzt.

### CSV

- Eigener kleiner Parser in `packages/csv` (keine Abhängigkeit). UTF-8, sonst Windows-1252. Trennzeichen `;`, Tab oder Komma. Höchstens 5 MB.
- Zellen sind Text: Markdown- und HTML-Zeichen werden maskiert.
- `externalId` ist `csv:<deckId>:id:<Wert der ID-Spalte>`, ohne ID-Spalte `csv:<deckId>:<UUIDv5 der Vorderseite>`. Der Stapel gehört dazu, weil viele Listen ihre Zeilen einfach durchzählen.
- Ein erneuter Import ersetzt nur zugeordnete Spalten. Stapel, Quellen, Umkehrkarte und nicht zugeordnete Werte bleiben. Eine Notiz eines anderen Kartentyps wird nie verändert.
- Alle Notizen werden in einer Transaktion geschrieben (ein neuer Stapel davor in einer eigenen).

### Lizenzhinweis

Enthält der Umfang Notizen, Quellen oder Medien mit gesetztem `license`, fragt der Export nach. Das Entfernen solcher Inhalte ist nicht Teil dieser Stufe.

## Alternativen

- Bildverdeckung als „Basic“ mit Bild: ginge auch in altem Anki, verlöre aber die Masken. Verworfen.
- CSV-Werte als Markdown übernehmen: mächtiger, aber überraschend für „einfache Listen“.

## Folgen

- Die native Bildverdeckung ist nur über unseren eigenen Leser getestet. Vor dem Release einmal in echtem Anki (ab 23.10) prüfen.
- Ändert jemand in Anki eine exportierte Notiz und importiert sie zurück, gewinnt bei in der App entstandenen Notizen die App-Fassung (Konflikt im Bericht), außer „Lokale Änderungen behalten“ ist aus.
- Der `.apkg`-Export hält Datenbank und Medien im Speicher des Workers.

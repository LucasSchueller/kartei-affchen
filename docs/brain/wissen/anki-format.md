# Anki-Paketformat

- `.apkg` und `.colpkg` sind ZIP-Archive.
- Aktuelle Pakete enthalten die echte Datenbank zstd-komprimiert als `collection.anki21b`. Daneben liegt eine Attrappe `collection.anki2` mit nur einer Hinweiskarte („Please update to the latest Anki version…“). Wer nur `collection.anki2` liest, importiert also fälschlich eine einzige Karte.
- Ältere Pakete haben `collection.anki21` oder `collection.anki2` (unkomprimiertes SQLite).
- Die Datei `media` ist alt eine JSON-Zuordnung von Nummern zu Dateinamen, neu eine zstd-komprimierte Protobuf-Nachricht. Mediendateien heißen `0`, `1`, `2` …
- Viele JavaScript-Bibliotheken unterstützen `anki21b` nicht. Eigener Importer mit sql.js, fzstd und fflate (ADR 0011), im Web Worker.
- Bildverdeckung in Anki speichert Masken als Lückentext-artige Angaben mit relativen Koordinaten im Feld „Occlusion“. Pro Lückennummer entsteht in Anki eine eigene Karte. Einzelheiten unten unter „Bildverdeckung“.
- `.colpkg` ist eine ganze Sammlung inklusive Lernhistorie (`revlog`).

## Stolperfallen beim Lesen (`packages/anki`)

- `anki21b` nutzt Schema 18: Notiztypen, Felder, Vorlagen und Stapel liegen in eigenen Tabellen (`notetypes`, `fields`, `templates`, `decks`) mit Protobuf-Blobs. `col.models` und `col.decks` sind leer. Ältere Schemas speichern alles als JSON in `col`.
- Stapelnamen trennen die Ebenen in Schema 18 mit `\x1f`, in älteren mit `::`.
- Im neuen Format sind auch die Mediendateien einzeln zstd-komprimiert, der ZIP-Name ist der Index in der Protobuf-Liste (oder das Feld 255, `legacy_zip_filename`).
- Protobuf-Medienliste: Feld 1 wiederholt `MediaEntry { name = 1, size = 2, sha1 = 3 }`.
- Notiztyp-Konfig: Feld 1 Art (1 = Lückentext), 2 Sortierfeld, 3 CSS, 9 `original_stock_kind` (6 = Bildverdeckung). Vorlagen-Konfig: Feld 1 Frage, Feld 2 Antwort.
- Revlog-IDs sind Millisekunden-Zeitstempel und müssen eindeutig sein. Beim Erzeugen von Testdaten daran denken.
- `unzipSync(data, { filter })` von fflate entpackt nur gefilterte Einträge. Mit einem Filter, der alles ablehnt, lässt sich das Inhaltsverzeichnis billig auslesen.

## Stolperfallen bei der Abbildung (`packages/anki/src/mapping`)

- `htmlToMarkdown` fragt `resolveMedia` erst mit dem dekodierten Namen (`mitose bild.png`), dann mit dem rohen (`mitose%20bild.png`), meldet in `missingMedia` aber den rohen. Wer Namen vorab auflösen will, muss die Aufrufe von `resolveMedia` mitschreiben, nicht `missingMedia` nehmen.
- Der Revlog-Eintrag von „Vergessen“ hat `ease = 0` und `interval = 0`. „Fälligkeit setzen“ ist ebenfalls `type 4, ease 0`, aber mit Intervall ungleich 0, und setzt nichts zurück.
- Ein Bündel mit `kind: 'share'` verwirft in `applyImport` neue Protokolle vorhandener Karten. Für Anki deshalb `backup`.
- `<br>` am Zeilenende wird in Markdown zu `\` plus Zeilenumbruch (harter Umbruch). Tests sollten das zulassen.
- Anki kennt seit 23.10 verschachtelte Lücken. Unser `clozeNumbers` findet darin nur die äußere, die innere Karte hätte kein Gegenstück.

## Bildverdeckung (geprüft am Anki-Quelltext und am Add-on, F7b)

- **Felder finden.** Die Felder der eingebauten Bildverdeckung tragen in der Feld-Konfig ein `tag` (Protobuf Feld 10, im alten JSON `"tag"`): 0 Verdeckung, 1 Bild, 2 Kopfzeile, 3 Rückseite Extra, 4 Kommentare. Die Feldnamen sind übersetzt („Verdeckung“, „Bild“ …). Ohne Tags nimmt Anki die Positionen 0 bis 3, wir auch.
- **Syntax.** `{{c1::image-occlusion:rect:left=.1:top=.2:width=.3:height=.4:oi=1}}`, mehrere Formen hintereinander, oft mit `<br>` dazwischen. Werte maskieren `\` und `:` mit Backslash. Eine Lücke kann mehrere Nummern haben (`{{c1,2::…}}`), Textbeschriftungen haben Nummer 0.
- **Koordinaten.** Anteile des Bildes. Ellipse: `left/top` ist die Ecke ihres Rahmens, `rx/ry` die Radien. Vieleck: `points="x,y x,y"`, Anki verschiebt die Punkte so, dass ihre linke obere Ecke auf `left/top` liegt.
- **Drehung** gibt es seit Anki 25.07: `angle` in Schritten von 1/10000 Umdrehung (833 ≈ 30°). Rechteck und Ellipse drehen sich um `left/top`, und zwar in Pixeln (nicht in Anteilen, sonst verzerrt es bei nicht quadratischen Bildern). Vielecke ignorieren `angle`.
- **`oi=1`** (occlude inactive) verdeckt auf der Frage auch die anderen Felder, entspricht `guessOneHideAll`.
- **Pixelwerte.** Ein Wert über 1 heißt, die Notiz ist in Pixeln gespeichert; wir teilen durch die Originalgröße des Bildes. Die Lesart stammt aus ADR 0015 und ist an Mellis Datei noch zu prüfen (Inventur).
- **Add-on „Image Occlusion Enhanced“** (`ngen.py`): je Feld eine Anki-Notiz, „ID (hidden)“ = `<uuid>-<ao|oa>-<n>`. Die Maskendatei „Original Mask“ hat die Größe des Bildes, ihre letzte Gruppe oberster Ebene ist die Maskenebene (svg-edit-Ebene mit `<title>`), jeder Maskenknoten dort trägt dieselbe ID wie seine Notiz. Nach Bearbeiten im Add-on stimmt die Reihenfolge nicht mehr mit `n` überein, deshalb zählt die ID. Gedrehte Formen schreibt svg-edit als `transform="rotate(…)"`.
- Fixture-Fallen: `makePng` erzeugt echte PNGs mit Größe im IHDR; die Basis-Fixtures (`fixtures.ts`) haben dagegen Platzhalter-Bytes ohne Bildgröße, dort landen Bildverdeckungen deshalb im Ersatzweg.

## Erkenntnisse aus F7a, F7b, F11 und F14

- **Analyse ohne Dekodierung.** Die Analyse vor dem Import bildet mit einem Trockenlauf-Resolver ab (kein Bild wird dekodiert oder gespeichert). Er muss trotzdem `image/*` und eine Größe liefern, sonst fällt jede Bildverdeckung in den Ersatzweg und die Zahlen der Analyse weichen vom echten Import ab (Commit `d00459d`).
- **Bildverdeckung braucht `image/*` und Größe.** Der `MediaResolver` entscheidet über Ersatzweg oder Bildverdeckung. Fehlt die Größe (GIF, WebP ohne Kopf-Auslese, Audio unter einem Bildnamen), gibt es keine Maske. Im Test ohne Browser liefert der private Test PNG und JPEG aus dem Dateikopf und sonst 1000 mal 1000.
- **Fehlende Medien sind nicht gleich fehlende Dateien.** `stats.media.missing` zählt nicht die Namen unlesbarer Add-on-Gruppen. Wer gegen die Datei prüft, darf nur `missing <= fehlende Namen in der Datei` fordern.
- **Auflöser ruft Namen mehrfach auf.** Die Add-on-Abbildung und die Feldumwandlung fragen denselben Namen mehr als einmal. Wer Aufrufe zählt, zählt eindeutige Namen.
- **Notizen zählen.** Eine Anki-Notiz ist entweder direkt (`anki:<guid>`), im Ersatzweg (`anki:<guid>:t<ord>`), in eine Add-on-Gruppe zusammengeführt (`stats.io.addonNotes`) oder übersprungen. Nur so ergibt die Summe die Gesamtzahl.
- **Revlog zählen.** `mapped + manual + unknown + ofEmptyCards + ofSkippedNotes + orphan == revlog.length`. Protokolle gehören über `import.revlogId` zur Anki-Karte zurück.
- **Privater Test.** `packages/anki/src/private.integration.test.ts`, Aufruf `pnpm --filter @kartei/anki test:integration` mit gesetztem `ANKI_PRIVATE_FIXTURE`. Vor dem ersten Lauf müssen die Pakete gebaut sein (`pnpm turbo run build --filter=@kartei/anki...`), sonst findet Vitest `@kartei/card-types` nicht. Der Probelauf nutzt eine erzeugte `.colpkg` aus `pnpm --filter @kartei/anki fixtures`.


## Erkenntnisse aus einer echten Sammlung (2026-12-27, nur Strukturen)

* Anki setzt Feld-Tags auch beim normalen Lückentext (0 Text, 1 Rückseite Extra). Tags allein machen keinen Notiztyp zur Bildverdeckung, dazu gehört Ankis Bildverdeckungs-Markup in Vorlage oder CSS.
* Vorlagen verstecken Felder mit `style="display:none"` (z. B. die Antwort auf der Vorderseite für Skripte). Versteckte Verweise zählen bei der Erkennung nicht, und `htmlToMarkdown` lässt versteckte Elemente weg, damit die Antwort nie vorne erscheint.
* Mehrere Felder auf der Antwortseite (z. B. ein Bildfeld) gehören zur Rückseite und werden dort angehängt, statt die Notiz in den Ersatzweg zu schicken.
* Das Add-on Image Occlusion Enhanced speichert Beschriftungen als `<text>` in der Maske. Sie sind keine Verdeckungen und zählen als ausgelassene Beschriftungen.
* Revlog-Einträge gelöschter Karten bleiben in Anki stehen und werden als `orphan` gezählt. Das ist kein Verlust, Anki zeigt sie auch nicht mehr.
* Hintergrundfarben werden als Hervorhebung mit vielen Farbtönen genutzt. Seit ADR 0024 werden sie nach Farbton einer von sieben Markierungen zugeordnet. Die Schriftfarben daneben sind fast nur Weiß oder Schwarz und dienen der Lesbarkeit.

# Anki-Paketformat

- `.apkg` und `.colpkg` sind ZIP-Archive.
- Aktuelle Pakete enthalten die echte Datenbank zstd-komprimiert als `collection.anki21b`. Daneben liegt eine Attrappe `collection.anki2` mit nur einer Hinweiskarte („Please update to the latest Anki version…“). Wer nur `collection.anki2` liest, importiert also fälschlich eine einzige Karte.
- Ältere Pakete haben `collection.anki21` oder `collection.anki2` (unkomprimiertes SQLite).
- Die Datei `media` ist alt eine JSON-Zuordnung von Nummern zu Dateinamen, neu eine zstd-komprimierte Protobuf-Nachricht. Mediendateien heißen `0`, `1`, `2` …
- Viele JavaScript-Bibliotheken unterstützen `anki21b` nicht. Eigener Importer mit sql.js, fzstd und fflate (ADR 0011), im Web Worker.
- Bildverdeckung in Anki speichert Masken als Lückentext-artige Angaben mit relativen Koordinaten im Feld „Occlusion“. Pro Maske entsteht in Anki eine eigene Karte.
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

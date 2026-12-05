# Anki-Paketformat

* `.apkg` und `.colpkg` sind ZIP-Archive.
* Aktuelle Pakete enthalten die echte Datenbank zstd-komprimiert als `collection.anki21b`. Daneben liegt eine Attrappe `collection.anki2` mit nur einer Hinweiskarte („Please update to the latest Anki version…“). Wer nur `collection.anki2` liest, importiert also fälschlich eine einzige Karte.
* Ältere Pakete haben `collection.anki21` oder `collection.anki2` (unkomprimiertes SQLite).
* Die Datei `media` ist alt eine JSON-Zuordnung von Nummern zu Dateinamen, neu eine zstd-komprimierte Protobuf-Nachricht. Mediendateien heißen `0`, `1`, `2` …
* Viele JavaScript-Bibliotheken unterstützen `anki21b` nicht. Eigener Importer mit sql.js, fzstd und protobufjs, im Web Worker.
* Bildverdeckung in Anki speichert Masken als Lückentext-artige Angaben mit relativen Koordinaten im Feld „Occlusion“. Pro Maske entsteht in Anki eine eigene Karte.
* `.colpkg` ist eine ganze Sammlung inklusive Lernhistorie (`revlog`).

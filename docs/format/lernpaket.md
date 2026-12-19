# Format `.lernpaket` (Version 1)

Verbindlich: ADR 0016, Konzept 6. Diese Seite beschreibt, was Werkzeuge (Projekt-Pipeline, andere Agenten) schreiben dürfen. Das JSON Schema steht in `lernpaket-v1.schema.json` und wird aus den Zod-Schemas in `packages/format/src/schema/` erzeugt (`pnpm --filter @kartei/format schema`). Ein Test stellt sicher, dass die eingecheckte Datei aktuell ist.

## Aufbau

ZIP mit `manifest.json` (zuerst gelesen), `content.json`, optional `progress/cards.jsonl` und `progress/logs-NNNN.jsonl` (nur mit Lernstand) und `media/<id>.<ext>`.

Die Reihenfolge der Einträge im ZIP ist nicht festgelegt. Leser finden die Einträge über das zentrale Verzeichnis. Die App schreibt `manifest.json` als letzten Eintrag, weil erst dann die Zahlen in `counts` feststehen (siehe Export).

* **Manifest:** `format: "lernpaket"`, `version: 1`, `kind` (`share`, Standard, oder `backup`), `includesProgress` (Standard `false`), optional `createdAt`, `createdBy`, `counts`, `cardTypes`.
* **Inhalt:** `sources`, `presets`, `decks`, `notes`, `media`, `glossary`, bei Sicherungen `settings`. Alle Listen sind optional.
* **Lernstand:** eine Karte beziehungsweise ein Protokoll je JSON-Zeile. `fsrsBefore` und `fsrsAfter` dürfen fehlen, sie werden beim Import neu berechnet.

## Regeln für Pipelines

* **IDs** sind beliebige nicht leere Zeichenketten bis 200 Zeichen (`d-pharma`). Eine UUID bleibt, jede andere wird beim Import deterministisch zu einer UUIDv5 (`localId`). Dieselbe Datei ergibt immer dieselben lokalen IDs.
* **Zeitstempel** sind optional. Fehlende Werte setzt der Import.
* **Standardwerte:** `tier` = `kern`, `tags` und `sources` leer, `parentId` = `null`, `archived` = `false`. Fehlende Felder eines Kartentyps (zum Beispiel `reverse` bei `basic`) nimmt der Import aus dem Standard des Typs.
* **`fields`** werden gegen das Schema des Kartentyps geprüft. Ein unbekannter Typ ist gültig, die Felder bleiben unverändert erhalten.
* **Medien:** kanonisch `![](media:<id>)` und `image: { mediaId, width, height }`. Beim Einlesen sind auch Pfade erlaubt (`![](media/herz.webp)`, `image: "media/herz.webp"`).
* **Unbekannte Felder** bleiben in allen Datensätzen erhalten (neue optionale Felder erhöhen die Version nicht).
* **Glossar und Verknüpfungen** sind gültig, werden aber bis M8 nur im Bericht gezählt.

## Versionen

`version` steigt nur bei inkompatiblen Änderungen. Eine Datei mit höherer Version als die App wird vollständig abgelehnt (`UNSUPPORTED_VERSION`, „Bitte die App aktualisieren“). Ältere Versionen laufen über reine Funktionen `migrations[n]` (n nach n+1) auf dem rohen JSON vor der Prüfung. Für jede Version liegt eine selbst geschriebene Beispieldatei in `packages/format/fixtures/v<n>/`, die für immer importierbar bleiben muss.

## Fehlercodes

`NOT_A_ZIP`, `NOT_A_LERNPAKET`, `UNSUPPORTED_VERSION`, `BAD_JSON`, `INVALID` (mit Pfad der ersten ungültigen Stelle, ohne Inhalt), `TOO_LARGE`.

## Export der App

`exportLernpaket(store, { kind, deckIds, includeProgress, createdBy })` in `packages/format/src/export.ts` liefert die Datei als Folge von ZIP-Stücken (`AsyncGenerator<Uint8Array>`). Notizen und Protokolle werden seitenweise gelesen (höchstens 5.000 je Abruf) und sofort geschrieben, die App hält nie alle auf einmal. JSON wird mit `deflate` gepackt, Medien werden unverändert durchgereicht. MIME `application/vnd.kartei-affchen.lernpaket+zip` (`LERNPAKET_MIME`).

| | Teilen (`share`) | Sicherung (`backup`) |
| --- | --- | --- |
| Stapel | gewählte Stapel mit allen Unterstapeln, sonst alle lebenden. Ein gewählter Unterstapel wird im Paket zur Wurzel (`parentId: null`). | alle lebenden, archivierte eingeschlossen |
| Notizen | lebende Notizen dieser Stapel | alle lebenden Notizen |
| Karten und Protokolle | nur mit `includeProgress`: lebende Karten und deren Protokolle | immer: alle Karten lebender Notizen einschließlich weich gelöschter, alle Protokolle dieser Karten (alle Arten, `undo` eingeschlossen) |
| Presets | die von den Stapeln genutzten | alle lebenden |
| Quellen | die von den Notizen genutzten | alle lebenden |
| Medien | die in den Notizen verwiesenen | alle lebenden |
| `settings` | nein | ja, ohne `updatedAt` |

Weitere Regeln:

* Datensätze werden wörtlich geschrieben, mit Zeitstempeln und unbekannten Feldern. Beim Stapel heißt `overrides` im Paket `settings`. Ein Verweis auf ein gelöschtes Preset wird zu `presetId: null`.
* `progress/cards.jsonl` trägt `key`, sofern der Kartentyp den Schlüssel aus den heutigen Feldern ableiten kann. Eine weich gelöschte Karte, deren Schlüssel aus den Feldern verschwunden ist, hat keinen `key`. Beim Wiederherstellen in dieselbe Notiz zählt dann ihre Karten-ID.
* Ein Medium ohne gespeicherte Bytes fehlt in `content.media`, damit kein Eintrag auf eine fehlende Datei zeigt.
* Gelöschte Notizen, Stapel, Presets, Quellen und Medien, laufende Sitzungen, Fehlerprotokoll und Geräte-ID sind nie enthalten.

## Stand

Umgesetzt sind Schemas, JSON Schema, ID-Abbildung, Migrationsgerüst, Prüfung (`parsePackage`, `checkNoteFields`), Import-Kern (F5) und Export (F6, „Jetzt sichern“ in den Einstellungen). Das Lesen einer ZIP-Datei und das Wiederherstellen folgen mit F10.

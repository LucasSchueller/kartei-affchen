# Format `.lernpaket` (Version 1)

Verbindlich: ADR 0016, Konzept 6. Diese Seite beschreibt, was Werkzeuge (Projekt-Pipeline, andere Agenten) schreiben dürfen. Das JSON Schema steht in `lernpaket-v1.schema.json` und wird aus den Zod-Schemas in `packages/format/src/schema/` erzeugt (`pnpm --filter @kartei/format schema`). Ein Test stellt sicher, dass die eingecheckte Datei aktuell ist.

## Aufbau

ZIP mit `manifest.json` (zuerst gelesen), `content.json`, optional `progress/cards.jsonl` und `progress/logs-NNNN.jsonl` (nur mit Lernstand) und `media/<id>.<ext>`.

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

## Stand

Umgesetzt sind Schemas, JSON Schema, ID-Abbildung, Migrationsgerüst und Prüfung (`parsePackage`, `checkNoteFields`). ZIP lesen und schreiben, Import-Kern und Export folgen mit F5 und F6.

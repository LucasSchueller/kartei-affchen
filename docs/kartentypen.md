# Kartentypen

Grundlage: ADR 0010 (Kartentyp-Plugins, Kartenmodell, Rendering, Editor, Medien). Jeder Kartentyp ist eine reine Definition (`CardTypeDefinition` in `packages/card-types/src/<id>/`) plus eine Ansicht in `apps/web/src/card-types/<id>/`. Der Kern kennt keinen konkreten Typ.

## Schnittstelle

Eine Definition liefert `id`, `version`, `labelKey`, `icon` (Name aus `@kartei/ui`), `fieldsSchema` (Zod, `looseObject`, neue Felder optional), `emptyFields`, `generateCards`, `summary`, `faces`, `validate` und optional `mediaIds`, `subItems`, `grade`, `migrate`. Hilfen: `builtinCardTypes()`, `canEdit`, `collectMediaIds`, `cardRefFor`, `createRegistry`, `parseFields`, `generateCardsChecked`. Jedes `fieldsSchema` muss sich mit `z.toJSONSchema` umwandeln lassen, weil `.lernpaket` die Feldschemas veröffentlicht.

## Schlüsselregel

Ein Typ erzeugt seine Karten ausschließlich über `generateCards(fields)`, das Paare `{ ordinal, key }` liefert. Der **Schlüssel** bestimmt die Karten-ID (`uuidv5(key, noteId)`) und damit den Lernstand. Er beschreibt die *fachliche Identität* einer Karte, nie ihre Position. Folgen:

* Text, Antworten oder Form ändern lässt die Karten unberührt.
* Entfällt ein Schlüssel (Lücke entfernt, Moduswechsel, Gruppe aufgelöst), wird die Karte weich gelöscht. Ihre Protokolle bleiben, und kehrt der Schlüssel zurück, kommt dieselbe Karte mit Lernstand zurück.
* Nummern und IDs, die in Schlüsseln vorkommen, werden nie automatisch neu vergeben.
* Der Typ einer Notiz ist nach dem Anlegen fest.

## Versionierung

`version` zählt Änderungen am Feldformat. Neue Felder sind optional, damit ältere Daten ohne Migration gültig bleiben. Ändert sich das Format unverträglich, erhöht der Typ `version` und liefert `migrate(old, fromVersion)`; `parseFields` wendet sie beim Lesen an. Notizen mit größerer `typeVersion` als die Definition (neuere App auf anderem Gerät) bleiben les- und lernbar, `canEdit` ist dann `false` und der Editor sperrt sie.

## Basis (`basic`)

Felder (Version 1): `{ front: string; back: string; reverse: boolean }`.

| Schlüssel | `ordinal` | Karte |
| --- | --- | --- |
| `fwd` | 1 | Vorderseite zu Rückseite |
| `rev` | 2 | nur mit `reverse`, Seiten vertauscht |

`faces` vertauscht die Seiten beim Schlüssel `rev`, fehlende oder nicht-textuelle Felder zählen als leer. `validate`: die Vorderseite darf nicht leer sein (`note.validation.frontEmpty`). Symbol: `fileText`.

## Lückentext (`cloze`)

Folgt mit Auftrag C5.

## Bildverdeckung (`image-occlusion`)

Folgt mit Auftrag C6.

## Single/Multiple Choice (`choice`)

Folgt mit Auftrag C7.

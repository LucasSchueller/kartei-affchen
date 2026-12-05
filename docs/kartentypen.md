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

Felder (Version 1): `{ question, kind: 'single' | 'multiple', negated, shuffle, options: [{ id, text, correct, explanation?, pinned? }] }`. Genau eine Karte mit dem Schlüssel `q` (`ordinal` 1); Optionen hinzufügen, ändern oder umsortieren lässt den Lernstand unberührt.

* `correct` heißt „ist zu wählen“, auch bei `negated` (Verneinung, „Welche Aussage trifft nicht zu?“). `negated` ist nur Anzeige und ändert die Bewertung nie.
* `grade`: `response` ist `{ selected: string[] }`. Single ist richtig, wenn genau die richtige Option gewählt ist; Multiple nur bei Mengengleichheit mit den richtigen (alles oder nichts). Teilweise richtig zählt als falsch. Leere, doppelte oder unbekannte Auswahl und jede andere Antwortform sind falsch. Das Ergebnis ist nur eine Empfehlung (`suggested`: `pass` oder `fail`), die App bewertet nicht selbst (ADR 0010). `detail` enthält `selected` und `invalid`.
* `orderOptions(fields, rng)`: Fisher-Yates über die nicht festgehaltenen Optionen, `pinned` bleibt an seinem gespeicherten Index, `shuffle: false` liefert die gespeicherte Reihenfolge. `rng` liefert Werte in [0, 1) und wird injiziert; die Ansicht zieht den Seed einmal pro Anzeige.
* `faces`: Vorderseite ist die Frage mit der Optionsliste, Rückseite markiert richtige Optionen (`- [x]`, sonst `- [ ]`) und hängt die Erklärung eingerückt an.
* `validate` (Schlüssel `cardTypes.choice.validation.*`): `questionEmpty`, `tooFewOptions` (weniger als zwei), `noCorrect`, `singleNeedsOne` (Single mit mehr als einer richtigen), `optionEmpty` (Pfad `options.<i>.text`).

Symbol: `listChecks`.

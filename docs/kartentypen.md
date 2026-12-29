# Kartentypen

Grundlage: ADR 0010 (Kartentyp-Plugins, Kartenmodell, Rendering, Editor, Medien). Jeder Kartentyp ist eine reine Definition (`CardTypeDefinition` in `packages/card-types/src/<id>/`) plus eine Ansicht in `apps/web/src/card-types/<id>/`. Der Kern kennt keinen konkreten Typ.

## Schnittstelle

Eine Definition liefert `id`, `version`, `labelKey`, `icon` (Name aus `@kartei/ui`), `fieldsSchema` (Zod, `looseObject`, neue Felder optional), `emptyFields`, `generateCards`, `summary`, `faces`, `validate` und optional `mediaIds`, `subItems`, `grade`, `migrate`, `hidden`. `hidden` nennt, was `faces` nicht zeigt (Verneinung bei `choice`, Stichworte bei `free-text`, Hinweise bei `cloze`), damit eine Vorschau zum Annehmen nichts verschweigt. `summary(fields, repeated?)` ist der Titel in Listen: eine Zeile Klartext, ohne vorangestellte Überschrift und ohne die Titel in `repeated`, solange danach noch etwas kommt (`firstLine` in `shared.ts`). Hilfen: `builtinCardTypes()`, `canEdit`, `collectMediaIds`, `cardRefFor`, `createRegistry`, `parseFields`, `generateCardsChecked`. Jedes `fieldsSchema` muss sich mit `z.toJSONSchema` umwandeln lassen, weil `.lernpaket` die Feldschemas veröffentlicht.

## Erklärung und Beispiel

Jeder Kartentyp braucht Texte unter `demo.types.<id>` (`short`, `what`, `goodFor`, `tip`) in `apps/web/src/i18n/de.json` und mindestens ein Beispiel in `apps/web/src/i18n/demoCards.de.json`. `demo.test.tsx` schlägt fehl, wenn etwas davon fehlt. Die Beispiele stehen in einer eigenen Datei, weil die Lückensyntax `{{c1::…}}` mit den Platzhaltern von i18next kollidiert. Sie sind selbst geschrieben und allgemein verständlich, nie aus Büchern oder Nutzerdaten.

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

Felder (Version 1): `{ text: string; mode: 'perCloze' | 'single' }`, `mode` Standard `perCloze`. Syntax Anki-kompatibel `{{cN::Antwort}}` und `{{cN::Antwort::Hinweis}}`, Nummern 1 bis 999, gleiche Nummer mehrfach = eine Karte. Parsen und Rendern liegen in `@kartei/content` (`clozeNumbers`, `clozeToPlain`, `RenderOptions.cloze`). `RenderOptions.cloze.revealed` deckt einzelne Lücken auf (Indizes der aktiven Lücken in Textreihenfolge); dann tragen die Spans zusätzlich `data-cloze-index`.

| Modus | Schlüssel | `ordinal` | Karte |
| --- | --- | --- | --- |
| `perCloze` | `c<N>` je vorkommender Nummer | N | nur Lücke N verdeckt |
| `single` | `all` | 1 | alle Lücken verdeckt; in der Lernansicht einzeln antippbar (Tab, Enter oder Leertaste), die Hauptaktion deckt alle auf |

Text außerhalb der Lücken, Antworten und Hinweise ändern keinen Schlüssel. Entfernt man Lücke 2, entfällt nur `c2`. Nummern werden nie umnummeriert. Moduswechsel `perCloze` und `single` und zurück liefert dieselben Karten-IDs.

`faces`: `front` und `back` sind beide der volle `text`; `cloze.active` ist `[N]` (Schlüssel `c<N>`) bzw. `'all'`, die Ansicht rendert die Vorderseite verdeckt und die Rückseite aufgedeckt. `summary`: `clozeToPlain` mit Antworten, auf 120 Zeichen gekürzt. `validate`: mindestens eine Lücke (`cardTypes.cloze.validation.noCloze`, Pfad `text`). Symbol: `textCursor`.

## Bildverdeckung (`image-occlusion`)

Felder (Version 1): `{ image: { mediaId, width, height }, mode, masks[], header?, style? }`. `header` ist optionales Markdown über dem Bild (aus Ankis Feld „Kopfzeile“ bzw. „Header“, ADR 0015 Abschnitt 5); Bilder darin zählen zu den Medien der Notiz. Eine Maske hat `id`, `shape` (`rect`, `ellipse`, `polygon`), die Umrissbox `x, y, w, h` (relativ, 0 bis 1) und optional `points` (nur Vieleck, mindestens drei), `answer`, `hint`, `group`, `color`, `opacity`. `mode` ist `explore` (Vorgabe), `guessOneHideAll` oder `guessOneShowRest`. Keine Drehung.

**Teilfeld** = Gruppe (`group`) oder, ungruppiert, die einzelne Maske. `subItemsOf(fields)` liefert sie in der Reihenfolge des ersten Vorkommens; `label` ist die erste nichtleere Antwort, sonst die Nummer (das Wort „Feld“ ergänzt die Ansicht über i18n).

| Modus | Schlüssel | `ordinal` |
| --- | --- | --- |
| `explore` | `all` | 1 |
| `guessOneHideAll`, `guessOneShowRest` | `s:<Teilfeld-ID>` | Index + 1 |

Verschieben, Größe, Antwort, Farbe und Maskenreihenfolge ändern keinen Schlüssel. Gruppieren oder Lösen ändert genau die Schlüssel der betroffenen Teilfelder (Karte entfällt weich, der Rückweg holt sie zurück). `subItems` liefert nur im Modus `explore` Teilfelder, weil nur dort einzelne Felder markiert werden; die Markierungen landen in `ReviewLog.failedSubItems`.

**Hilfen.** `hitTest(fields, x, y)` gibt das Teilfeld unter einem relativen Punkt zurück (oberste Maske gewinnt, Ellipse und Vieleck exakt). `polygonBounds(points)` berechnet die Umrissbox.

**Erkunden** (`explore.ts`, reiner Reducer): `initialExplore(ids)` und `exploreReducer(state, event, ids)` mit `tap` (verdeckt: aufdecken, offen: „nicht gewusst“ umschalten) und `revealAll`. Zustand: `revealed`, `failed`, `complete` (alles offen). Alle Felder starten verdeckt, auch in einer Fehlerrunde; die Ansicht hebt die Fehler des letzten Mals dezent hervor. Sobald mindestens ein Feld markiert ist, meldet die Ansicht `onReveal({ suggested: 'fail' })` (Empfehlung „Nochmal“), sonst keine Empfehlung; Markieren nach dem Aufdecken aktualisiert die Empfehlung.

**Editor-Modell** (`editor.ts`, reiner Reducer für die Konva-Ansicht): `ioEditorReducer(state, action, newId)` mit den Aktionen `setTool`, `addShape`, `addFields`, `split`, `placeNext`, `polygonPoint`, `polygonClose`, `polygonCancel`, `select`, `transform`, `delete`, `group`, `ungroup`, `setProps`, `setMode`, `setImage`. Koordinaten bleiben auf 0 bis 1 begrenzt, Rechteck und Ellipse haben mindestens `MIN_MASK_SIZE` (0,01) je Seite, neue Masken- und Gruppen-IDs kommen aus `newId` und werden nie neu vergeben. Ein Vieleck mit weniger als drei Punkten wird beim Schließen verworfen. `group` fasst auch alle übrigen Mitglieder bereits berührter Gruppen zusammen; `delete` entfernt die gewählten Masken (leere Gruppen gibt es dadurch nicht mehr). `split` ersetzt ein Feld durch eines je Zeile; das erste behält die ID, hat die Antwort gleich viele Zeilen, bekommt jede ihr Feld. `placeNext` rückt im Werkzeug `order` ein Teilfeld hinter die schon angetippten.

**Kästen erkennen** (`boxes.ts`, reine Funktionen auf Bildpunkten, ADR 0038): `findBoxes` findet gefüllte Kästen eines Ablaufdiagramms mit Umriss und Farbe, `readingOrder` ordnet sie von oben nach unten (bei Verzweigungen zuerst geradeaus), `splitLines` teilt einen Sammelkasten in Zeilen, `groundOf` liefert Farbe und ob Schrift darauf steht. Die App rechnet auf dem Gerät auf einer Kopie mit höchstens 1200 Pixeln Kantenlänge (`looks.ts`) und speichert davon nur die Maske, die der Mensch anlegt.

**Aussehen beim Lernen:** Ein Feld liegt als Sticker auf dem Bild, in der Farbe der Maske, sonst der Notiz (`style`), sonst des Kastens darunter. Das gilt auch für vorhandene Karten. Steht die Schrift schon im Bild, wird die Antwort nicht darübergeschrieben. Weil sie vom Kasten abweichen kann, nennt eine Blase sie nach dem Antippen, und sind alle Felder offen, stehen die Antworten zusätzlich unter dem Bild. Ohne Antworttext erscheint kleine Schrift nach dem Antippen vergrößert in der Blase, noch verdeckte Felder bleiben darin verdeckt. Ein Tipp auf die Blase schließt nur sie, sonst verschwindet sie nach etwa zwei Sekunden von selbst (lange Texte bis fünf Sekunden). Ein Klick knapp neben ein offenes Feld zeigt nur seine Antwort, erst einer auf das Feld markiert es. Dauert das Erkennen länger als fünf Sekunden, erscheint das Bild ohne erkannte Kästen. „Nächstes Feld“ deckt in der Reihenfolge der Masken auf.

`summary` ist die erste Zeile des `header`, ohne `header` oder bei vielfach gleichem die Antworten. `searchTexts` sind `header`, Antworten und Hinweise.

`validate`: Bild vorhanden (`note.validation.imageMissing`), mindestens eine Maske (`masksMissing`), Koordinaten im Bereich (`maskOutOfRange`), Vieleck mit drei Punkten (`polygonPoints`). `faces` liefert den Text-Ersatz: Bild und Liste der Antworten (bei `s:<ID>` nur die des Zielfelds). Symbol: `image`.

## Single/Multiple Choice (`choice`)

Felder (Version 1): `{ question, kind: 'single' | 'multiple', negated, shuffle, options: [{ id, text, correct, explanation?, pinned? }] }`. Genau eine Karte mit dem Schlüssel `q` (`ordinal` 1); Optionen hinzufügen, ändern oder umsortieren lässt den Lernstand unberührt.

* `correct` heißt „ist zu wählen“, auch bei `negated` (Verneinung, „Welche Aussage trifft nicht zu?“). `negated` ist nur Anzeige und ändert die Bewertung nie.
* `grade`: `response` ist `{ selected: string[] }`. Single ist richtig, wenn genau die richtige Option gewählt ist; Multiple nur bei Mengengleichheit mit den richtigen (alles oder nichts). Teilweise richtig zählt als falsch. Leere, doppelte oder unbekannte Auswahl und jede andere Antwortform sind falsch. Das Ergebnis ist nur eine Empfehlung (`suggested`: `pass` oder `fail`), die App bewertet nicht selbst (ADR 0010). `detail` enthält `selected` und `invalid`.
* `orderOptions(fields, rng)`: Fisher-Yates über die nicht festgehaltenen Optionen, `pinned` bleibt an seinem gespeicherten Index, `shuffle: false` liefert die gespeicherte Reihenfolge. `rng` liefert Werte in [0, 1) und wird injiziert; die Ansicht zieht den Seed einmal pro Anzeige.
* `faces`: Vorderseite ist die Frage mit der Optionsliste, Rückseite markiert richtige Optionen (`- [x]`, sonst `- [ ]`) und hängt die Erklärung eingerückt an.
* `validate` (Schlüssel `cardTypes.choice.validation.*`): `questionEmpty`, `tooFewOptions` (weniger als zwei), `noCorrect`, `singleNeedsOne` (Single mit mehr als einer richtigen), `optionEmpty` (Pfad `options.<i>.text`).

Symbol: `listChecks`.

## Pfeilkette (`sequence`)

Felder (Version 1): `{ prompt: string; steps: [{ id, text }]; arrows: boolean }`. `steps` steht in der richtigen Reihenfolge, `arrows` (Standard `true`) zeigt Pfeile zwischen den Schritten. Genau eine Karte mit dem Schlüssel `q`; Schritte hinzufügen, ändern oder umsortieren lässt den Lernstand unberührt. Schritt-IDs werden nie neu vergeben.

* `orderSteps(fields, rng)`: gemischte Reihenfolge für die Lernansicht, nie schon die richtige, sobald mindestens zwei Texte verschieden sind. Sortiert wird per Ziehen oder mit den Knöpfen hoch und runter.
* `grade`: `response` ist `{ order: string[] }` (Schritt-IDs). `pass` nur, wenn jede Position stimmt; textgleiche Schritte sind austauschbar (Vergleich ohne Rand-Leerzeichen). `detail` enthält `order`, `wrong` (Positionen ab 0) und `invalid`. Nur eine Empfehlung.
* `faces`: Vorderseite ist die Aufgabe mit den Schritten alphabetisch (umgekehrt, falls das die Lösung wäre), Rückseite die nummerierte Liste.
* `validate` (`cardTypes.sequence.validation.*`): `promptEmpty`, `tooFewSteps` (weniger als zwei), `allSame`, `stepEmpty` (Pfad `steps.<i>.text`).

Symbol: `listOrdered`.

## Ablauf (`flow`)

Felder (Version 1): `{ prompt: string; boxes: [{ id, text, kind?, color?, given?, loose?, next?: [{ to, label? }] }]; original? }`. Genau eine Karte mit dem Schlüssel `all`; Kästen ändern, ergänzen oder umsortieren lässt den Lernstand unberührt. Kasten-IDs werden nie neu vergeben. Entscheidung in ADR 0042.

* `next` fehlt: weiter mit dem nächsten Kasten der Liste. `next: []`: Ende. `flowLinks(boxes, index)` liefert die Wege mit dieser Vorgabe.
* `layoutFlow(boxes)` berechnet Zeilen und Spuren ohne Koordinaten im Datenmodell. Ein Kasten steht unter allem, was zu ihm führt, der erste Weg bleibt in der Spur. Wege zu früheren Kästen sind Schleifen (`back`) und stehen als Text im Kasten.
* Die Ansicht misst die Kästen und zeichnet die Linien dazwischen (`flow/routes.ts`). Verdeckter Text behält seinen Platz, damit beim Umdrehen nichts springt, und bleibt für Vorleseprogramme verborgen.
* Umdrehen, Markieren, Empfehlung und `failedSubItems` wie „Erkunden“ (`explore.ts`). Kästen mit `given` sind immer offen und zählen nicht zu `subItems`.
* `color` ist die Farbe des Originals und in Hell und Dunkel gleich, die Schriftfarbe folgt aus `inkOn`.
* `faces`: vorne Nummern mit `?`, hinten die Texte mit ihren Wegen, zum Beispiel „Erde trocken? (ja → 3, nein → 5)“. So geht die Karte auch nach Anki.
* `validate` (`cardTypes.flow.validation.*`): `promptEmpty`, `tooFewBoxes`, `allGiven`, `duplicateIds`, `textEmpty`, `colorInvalid`, `targetInvalid`, `kindUnknown`, `placeMissing`, `sheetInvalid`.
* `loose` stellt einen Kasten neben den Ablauf. In der lesbaren Ansicht stehen lose Kästen darunter.
* **Wie im Original:** Mit `original` (`w`, `h`, …) und `at` an jedem Kasten zeichnet `FlowOriginal.tsx` das Blatt mit festen Plätzen. `look.ts` legt fest, wie Bausteine (`kind`) aussehen, wo Linien an der Form enden (`flowPaths`) und welche Farben durchkommen (nur `#rrggbb`). Fehlt `via`, rät es die Knicke. Alle Felder stehen in `docs/format/stapel-erstellen.md`.
* Das Blatt ist immer 1000 Einheiten breit und wird skaliert, Text schrumpft, bis er passt (höchstens auf 40 %). Unter 12 px Schrift zeigt eine Blase den Text groß. Zoom und große Ansicht teilt es sich mit der Bildverdeckung (`card-types/shared/`).
* Die gewählte Ansicht merkt sich das Gerät (`kartei.flow.view`), Vorgabe ist das Original.

Symbol: `workflow`.

## Steckbrief (`table`)

Felder (Version 1): `{ title: string; rows: [{ id, label, value }]; mode: 'explore' | 'perRow' }`, `mode` Standard `explore`. Zeilen-IDs werden nie neu vergeben.

| Modus | Schlüssel | `ordinal` | Karte |
| --- | --- | --- | --- |
| `explore` | `all` | 1 | alle Werte verdeckt |
| `perRow` | `r:<Zeilen-ID>` je Zeile | Index + 1 | nur der Wert dieser Zeile verdeckt, die anderen Zeilen sichtbar |

Im Modus `explore` verhält sich die Karte wie „Erkunden“ der Bildverdeckung (derselbe Reducer `explore.ts`): Zeile antippen deckt auf, nochmal antippen markiert „nicht gewusst“ (Empfehlung „Nochmal“). Die Markierungen landen in `ReviewLog.failedSubItems`, beim nächsten Mal sind diese Zeilen dezent hervorgehoben. `subItems` liefert die Zeilen nur für die Karte `all`.

`faces`: bei `all` vorne die Merkmale, hinten Merkmale mit Werten; bei `r:<ID>` vorne die Tabelle mit `?` in der gefragten Zeile. `validate` (`cardTypes.table.validation.*`): `titleEmpty`, `noRows`, `labelEmpty` (Pfad `rows.<i>.label`), `valueEmpty` (Pfad `rows.<i>.value`).

Symbol: `table`.

## Merkwort (`mnemonic`)

Felder (Version 1): `{ word: string; prompt: string; letters: [{ id, letter, meaning }] }`, `prompt` darf leer sein. Genau eine Karte mit dem Schlüssel `all`. Buchstaben-IDs werden nie neu vergeben.

Die Lernansicht deckt Buchstabe für Buchstabe auf; Markieren, Empfehlung, `failedSubItems` und die Hervorhebung vom letzten Mal wie beim Steckbrief im Modus `explore`. `subItems` liefert die Buchstaben. `faces`: vorne Wort, Frage und Buchstaben, hinten Buchstaben mit Bedeutung. `validate` (`cardTypes.mnemonic.validation.*`): `wordEmpty`, `noLetters`, `letterEmpty` (Pfad `letters.<i>.letter`), `meaningEmpty` (Pfad `letters.<i>.meaning`).

Symbol: `caseSensitive`.

## Zuordnen (`match`)

Felder (Version 1): `{ prompt: string; pairs: [{ id, left, right }] }`. Genau eine Karte mit dem Schlüssel `q`. Paar-IDs werden nie neu vergeben.

* `orderRights(fields, rng)`: Reihenfolge der rechten Spalte, nie deckungsgleich mit der linken, sobald die rechten Texte verschieden sind.
* Lernansicht (`MatchPicker`, auch in der Probeklausur): Begriffe links, Antworten rechts, beides bleibt immer an seinem Platz. Ein Begriff ist markiert, ein Tipp auf eine Antwort zieht die Linie und markiert den nächsten offenen Begriff. Eine Linie lässt sich auch mit Maus oder Finger ziehen (seitlich ziehen, hoch und runter scrollt). Eine vergebene Antwort wechselt zum neuen Begriff. Antippen eines Begriffs löst seine Linie, sind alle verbunden, auch Antippen einer Antwort. Ziffern wählen eine Antwort, Rücktaste löst die letzte Linie, danach prüft Enter. Nach dem Prüfen färben sich die Linien grün oder rot gestrichelt, die Lösung der falschen Paare steht darunter. Vorlesehilfen hören bei jedem Eintrag, womit er verbunden ist.
* Editor: Die Felder wachsen mit dem Text. Enter springt zum nächsten Feld und legt nach dem letzten ein neues Paar an, Umschalt+Enter macht einen Zeilenumbruch.
* `grade`: `response` ist `{ pairs: { <Paar-ID links>: <Paar-ID der gewählten rechten Seite> } }`. `pass` nur, wenn alle Paare stimmen; gleiche rechte Texte sind austauschbar. `detail` enthält `wrong` (linke Paar-IDs, auch nicht zugeordnete) und `invalid`.
* `faces`: vorne Aufgabe, linke Einträge und die rechten sortiert, hinten die Paare.
* `validate` (`cardTypes.match.validation.*`): `promptEmpty`, `tooFewPairs` (weniger als zwei), `leftEmpty`, `rightEmpty` (Pfade `pairs.<i>.left` bzw. `right`).

Symbol: `arrowLeftRight`.

## Beispiele (Feldwerte, auch für die Projekt-Pipeline)

Notizen im `.lernpaket` tragen `type`, `typeVersion` und `fields`. Die Schlüssel der Karten erzeugt die App aus den Feldern, die Pipeline liefert keine Karten-IDs.

```json
{ "type": "basic", "typeVersion": 1, "fields": { "front": "Wo liegt das Herz?", "back": "Im Mediastinum", "reverse": false } }
{ "type": "cloze", "typeVersion": 1, "fields": { "text": "Das {{c1::Herz}} liegt im {{c2::Mediastinum::Raum}}.", "mode": "perCloze" } }
{ "type": "choice", "typeVersion": 1, "fields": { "question": "Wie heißt die Hauptschlagader?", "kind": "single", "negated": false, "shuffle": true,
  "options": [ { "id": "a", "text": "Aorta", "correct": true, "explanation": "Größte Arterie." }, { "id": "b", "text": "Vene", "correct": false } ] } }
{ "type": "image-occlusion", "typeVersion": 1, "fields": { "image": { "mediaId": "<UUID>", "width": 800, "height": 600 }, "mode": "explore",
  "masks": [ { "id": "m1", "shape": "rect", "x": 0.1, "y": 0.2, "w": 0.2, "h": 0.1, "answer": "Aorta" } ] } }
{ "type": "sequence", "typeVersion": 1, "fields": { "prompt": "Vom Samen zur Frucht", "arrows": true,
  "steps": [ { "id": "s1", "text": "Keimung" }, { "id": "s2", "text": "Blüte" }, { "id": "s3", "text": "Frucht" } ] } }
{ "type": "table", "typeVersion": 1, "fields": { "title": "Der Mars", "mode": "explore",
  "rows": [ { "id": "r1", "label": "Farbe", "value": "rot" }, { "id": "r2", "label": "Monde", "value": "zwei" } ] } }
{ "type": "flow", "typeVersion": 1, "fields": { "prompt": "Pflanze welkt",
  "boxes": [ { "id": "b1", "text": "Erde trocken?", "color": "#F2C14E", "next": [ { "to": "b2", "label": "ja" }, { "to": "b3", "label": "nein" } ] },
    { "id": "b2", "text": "Gießen", "next": [] }, { "id": "b3", "text": "Wurzeln ansehen" } ] } }
{ "type": "mnemonic", "typeVersion": 1, "fields": { "word": "NOSW", "prompt": "Himmelsrichtungen im Uhrzeigersinn",
  "letters": [ { "id": "l1", "letter": "N", "meaning": "Norden" }, { "id": "l2", "letter": "O", "meaning": "Osten" } ] } }
{ "type": "match", "typeVersion": 1, "fields": { "prompt": "Welches Tier macht welches Geräusch?",
  "pairs": [ { "id": "p1", "left": "Katze", "right": "miau" }, { "id": "p2", "left": "Hund", "right": "wuff" } ] } }
```

Bilder liegen im Paket unter `media/`, die Medien-ID folgt der Regel aus `docs/lokale-datenbank.md`. Belege (`sources` an der Notiz) verweisen auf Quellen des Pakets.

## Abnahme im Browser

`e2e/bildverdeckung.spec.ts` (Szenario 6, Vieleck und Gruppe) und `e2e/bildverdeckung-touch.spec.ts` (Zoom, Verschieben, Hochformat) laufen in den Projekten `chromium` und `ipad`. `e2e/kartentypen.spec.ts` deckt Lückentext, Auswahl und Quellen ab, `e2e/offline-editor.spec.ts` den Editor ohne Netz.

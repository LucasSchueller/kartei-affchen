# 0015 · Anki-Import: Abbildung auf Kartentypen, Inhalte, Medien und Lernhistorie

Status: vorgeschlagen
Datum: 2026-12-06
Betrifft: `packages/anki` (Abbildung), `packages/content` (HTML nach Markdown), `packages/format` (Import-Kern, ADR 0016), `packages/core` (Schreibweg für Importe), `apps/web` (Worker, Oberfläche), ADR 0007, 0010, 0011, 0014, Konzept 4.3, 4.4, 4.12, 5, 9.7, 12 (Szenario 7)

## Kontext

Melli steigt ohne Parallelbetrieb ganz von Anki um (`docs/brain/offene-fragen.md`, 2026-12-05). Der Import muss deshalb vollständig sein: Karten, Bildverdeckung, Medien, Lernhistorie mit daraus berechnetem FSRS-Zustand, Stapelhierarchie, Tags, Aussetzungen. Testfall ist eine `.colpkg` mit 1.820 Notizen und 373 Bildverdeckungen (Konzept 4.12). Die Datei liegt nur lokal in `private/` (CLAUDE.md Regel 3), Inhalte und Namen daraus dürfen nicht ins Repo und nicht in Testausgaben.

Vorhanden:

- `readAnkiPackage` liefert die neutrale `AnkiCollection` (ADR 0011): Stapel mit Pfad, Notiztypen mit Feldern und Vorlagen, Notizen, Karten mit Planungsdaten, Revlog, Medien auf Abruf. Keine Stapel-Optionen, keine Tagesgrenze.
- Kartentypen `basic`, `cloze`, `image-occlusion`, `choice` mit festen Schlüsselregeln (ADR 0010 Abschnitt 1), `cardIdFor(noteId, key)`, `mediaIdFor(sha256(Originalbytes))`, `ingestImage` (WebP, 2560 px, kein SVG).
- Protokolle sind die Quelle der Wahrheit, der Kartenzustand ist `recomputeSchedule(cardId, logs)` (ADR 0007), Tagesbezug über Adapter 2 (ADR 0014).
- `MediaRepository.put` ist idempotent über `id`. `notes` hat einen Dexie-Index auf `externalId`.

Offen sind: wie Anki-Notiztypen auf unsere Typen abgebildet werden, wie HTML sicher zu Markdown wird, wie aus dem Revlog unsere Protokolle entstehen, wie ein zweiter Import nichts verdoppelt und nichts verliert, und wie der Import auf einem iPad im Speicher bleibt.

## Entscheidung

### 1 · Ablauf und Aufteilung

```
Datei ─► Worker: readAnkiPackage ─► mapAnkiCollection (rein) ─► ImportBundle ─► applyImport (ADR 0016) ─► Dexie
                                   │  MediaResolver (Worker: Hash, Dedupe, WebP)
                                   └► Analyse ohne Schreiben (Vorschau, Bericht)
```

- **Abbildung** (`packages/anki/src/mapping/`) ist rein und ohne DOM. Sie erzeugt dieselbe Zwischendarstellung wie der `.lernpaket`-Leser (`ImportBundle`, ADR 0016). Damit gibt es genau einen Schreibweg, eine Idempotenzregel und eine Neuberechnung für beide Formate.
- **Medien** laufen über eine eingespeiste Schnittstelle `MediaResolver` (Worker: `crypto.subtle`, `createImageBitmap`, `OffscreenCanvas`; Node-Tests: Attrappe). So bleibt die Abbildung auch auf dem Server lauffähig (Konzept 9.7).
- **Analyse vor dem Schreiben:** Derselbe Lauf ohne Schreiben liefert Zahlen und Hinweise für die Vorschau im Dialog und für den lokalen Test mit `ANKI_PRIVATE_FIXTURE`.

### 2 · Notiztypen werden nach Struktur erkannt, nie nach Namen

Anki benennt Standardtypen je Sprache („Einfach“, „Lückentext“, „Bildverdeckung“), Nutzer kopieren und benennen sie um. Erkannt wird deshalb in dieser Reihenfolge:

| Prüfung | Ergebnis |
| --- | --- |
| `isImageOcclusion` (Leser, `original_stock_kind = 6` oder alte Struktur) | `image-occlusion` (Abschnitt 5) |
| Felder des Add-ons „Image Occlusion Enhanced“ (`ID (hidden)`, `Question Mask`, `Original Mask`; ersatzweise Medien `*-Q.svg`/`*-O.svg` in den Feldern) | `image-occlusion`, mehrere Anki-Notizen werden zu einer (Abschnitt 5) |
| `kind = cloze` | `cloze` |
| Standardtyp, dessen Vorlagen das Basis-Muster erfüllen | `basic` |
| alles andere | Ersatzweg „gerenderte Vorlage“ (Abschnitt 4) |

**Basis-Muster.** Aus jeder Vorlage werden die Feldverweise gelesen (`{{Feld}}`, `{{text:Feld}}`, `{{type:Feld}}`, Bedingungen `{{#Feld}}`/`{{^Feld}}` zählen als Verweis, `{{FrontSide}}` nicht). Vorlage 0 passt, wenn die Frage genau ein Feld V zeigt und die Antwort ein weiteres Feld R. Vorlage 1 (falls vorhanden) passt, wenn ihre Frage R und ihre Antwort V zeigt, auch in einer Bedingung (Anki „Einfach (optional umgekehrte Karte)“). Mehr als zwei Vorlagen passen nie.

**Abbildung der Felder:**

| Anki | Kartei-Äffchen |
| --- | --- |
| Basis: V, R | `front`, `back`; `reverse = true`, wenn die Notiz eine Karte mit `ord = 1` hat |
| Lückentext: Feld aus `{{cloze:X}}` der ersten Vorlage | `text`, `mode: 'perCloze'` |
| alle übrigen nicht leeren Felder (z. B. „Back Extra“, „Extra“, „Quelle“) | `note.extra`, je Feld ein Absatz `**Feldname:** Inhalt` in Feldreihenfolge; ist es nur ein Feld, ohne Präfix |
| Tags | `tags` unverändert (Anki und wir nutzen `::` für Hierarchie, `marked` und `leech` bleiben Tags) |
| `guid` | `externalId = "anki:<guid>"` |
| Notiz-ID (ms) | `createdAt` (wenn plausibel, sonst Importzeit) |

Damit geht kein Feldinhalt verloren, auch wenn ihn keine Vorlage zeigt.

**Karten und Schlüssel** (ADR 0010 Abschnitt 1):

| Typ | Anki-Karte | Schlüssel |
| --- | --- | --- |
| `basic` | `ord` 0 / 1 | `fwd` / `rev` |
| `cloze` | `ord` n | `c<n+1>` |
| `image-occlusion` | `ord` n | `s:<Gruppen-ID von c<n+1>>` |
| Ersatzweg | Vorlage `ord` n | `fwd` der Notiz für Vorlage n |

Anki-Karten ohne Gegenstück in unserem Typ (leere Karten, z. B. `c3` ohne `{{c3::…}}` im Text) werden nicht angelegt. Ihre Protokolle werden nicht übernommen und im Bericht gezählt. Umgekehrt entstehen Karten, die Anki nicht hatte, als neue Karten.

### 3 · Feld-HTML wird sicheres Markdown

Neue reine Funktion in `@kartei/content`:

```ts
export interface HtmlToMarkdownOptions {
  /** Maps an <img src> / [sound:] file name to a media id; null = missing. */
  resolveMedia(name: string): string | null;
}
export interface HtmlToMarkdownResult {
  markdown: string;
  /** Counters for the import report, never content. */
  dropped: { color: number; font: number; underline: number; script: number; unknownTag: number; svg: number };
  missingMedia: string[];
}
export function htmlToMarkdown(html: string, o: HtmlToMarkdownOptions): HtmlToMarkdownResult;
```

- Kette ohne DOM, damit sie im Worker und in Node läuft: `rehype-parse` (Fragment) → `rehype-sanitize` mit eigener Erlaubnisliste → eigener Durchlauf für Medien, `<sub>`/`<sup>`, Zeilenumbrüche → `rehype-remark` → `remark-gfm` → `remark-stringify`. Das ist dieselbe unified-Familie, die `renderMarkdown` schon nutzt.
- **Erlaubt** und abgebildet: Absätze, `div` (Absatz), `br` (harter Umbruch), `b`/`strong`, `i`/`em`, `s`/`del`, Überschriften, Listen, Tabellen (GFM), `code`/`pre`, `blockquote`, Links nur mit `http:`, `https:` oder `mailto:`, `img` nur mit auflösbarem Mediennamen.
- **Entfernt, Inhalt bleibt:** (Hintergrundfarben seit ADR 0026 als Markierung übernommen) `span`, `font`, Farben, Hervorhebung per `style`, `u` (Markdown hat keine Unterstreichung). Gezählt in `dropped`.
- **Entfernt mit Inhalt:** `script`, `style`, `iframe`, `object`, `embed`, Formulare, Ereignis-Attribute, `javascript:`-Adressen, eingebettetes SVG.
- `<sub>`/`<sup>` mit Ziffern, `+`, `-`, `=`, `(`, `)` werden zu Unicode-Hoch- und Tiefzeichen (CO₂, Na⁺). Andere Inhalte bleiben normaler Text.
- **Geschützte Syntax:** Lücken `{{cN::…}}` und `{{cN::…::…}}`, MathJax `\(…\)` und `\[…\]` werden vor der Umwandlung durch Platzhalter aus dem Unicode-Bereich für private Nutzung ersetzt und danach wörtlich wieder eingesetzt, damit `remark-stringify` darin nichts maskiert. Anki-Inhalt, der zufällig unsere Erweiterungen bildet (`[[`, `:::`), wird maskiert, damit er Text bleibt.
- Medien: `<img src>` wird HTML- und URL-dekodiert, über `resolveMedia` zu `![](media:<id>)`. `[sound:name]` wird zum Link `[Audio: name](media:<id>)` (Abschnitt 6). Fehlt die Datei, bleibt `[Bild fehlt: name]` als Text und der Name geht in `missingMedia`.
- Leerzeichen: `&nbsp;` wird normales Leerzeichen, mehr als eine Leerzeile wird zusammengefasst.

Die Ausgabe läuft beim Anzeigen ohnehin durch das bereinigende `renderMarkdown`. Der Sanitizer hier ist die zweite Sicherung und hält zusätzlich gespeicherte Daten sauber, die später exportiert oder synchronisiert werden.

### 4 · Ersatzweg für unbekannte Notiztypen

Konzept 4.12 verlangt, dass nichts verloren geht. Für jede **Vorlage** mit einer Anki-Karte entsteht eine eigene `basic`-Notiz:

- `front` = gerenderte Frage, `back` = gerenderte Antwort ohne den `{{FrontSide}}`-Teil, beides über `htmlToMarkdown`.
- Gerendert wird eine kleine Mustache-Teilmenge: `{{Feld}}`, `{{#Feld}}…{{/Feld}}`, `{{^Feld}}…{{/Feld}}`, `{{text:Feld}}`, `{{Tags}}`, `{{Deck}}`, `{{FrontSide}}`. Unbekannte Filter (`hint:`, `furigana:`, `tts …`) zeigen den Feldinhalt, `{{type:…}}` entfällt. `<script>` und CSS der Vorlage entfallen immer.
- `externalId = "anki:<guid>:t<ord>"`, Schlüssel `fwd`. So bleibt die Lernhistorie **jeder** Anki-Karte erhalten, auch bei drei und mehr Vorlagen.
- Alle Rohfelder, die die Vorlage nicht zeigt, gehen nach Abschnitt 2 in `extra`.
- Hinweis: Tag `Anki-Import::Prüfen` und Eintrag im Bericht (Zahl je Notiztyp). Der Tag ist ein gewöhnlicher Nutzer-Tag, Melli kann danach filtern und ihn löschen.

### 5 · Bildverdeckung

**Anki ab 23.10 (eingebaut).** Feld „Occlusion“ enthält je Form `{{cN::image-occlusion:<form>:<eigenschaft>=<wert>:…}}`, Feld „Image“ das Bild.

| Anki | Kartei-Äffchen |
| --- | --- |
| `rect` mit `left`, `top`, `width`, `height` | `shape: 'rect'`, `x`, `y`, `w`, `h` |
| `ellipse` mit `left`, `top`, `rx`, `ry` | `shape: 'ellipse'`, Rahmenrechteck |
| `polygon` mit `points="x,y x,y …"` | `shape: 'polygon'`, `points`, Rahmenrechteck aus `polygonBounds` |
| beliebige Form mit `angle` ≠ 0 | `polygon` aus den gedrehten Eckpunkten (Ellipse: 32 Punkte), ADR 0010 Abschnitt 4 |
| `text` (sichtbare Beschriftung, keine Verdeckung) | entfällt, im Bericht gezählt |
| alle Formen mit derselben Nummer N | eine Gruppe, Gruppen-ID `uuidv5("c<N>", noteId)`; Masken-ID `uuidv5("c<N>:<i>", noteId)` |
| `oi=1` an den Formen (andere Felder bleiben verdeckt) | `mode: 'guessOneHideAll'` |
| ohne `oi=1` | `mode: 'guessOneShowRest'` |
| Feld „Header“ | neues optionales Feld `header` (Markdown, über dem Bild, rückwärtsverträglich) |
| „Back Extra“, „Comments“ | `note.extra` nach Abschnitt 2 |

- **Immer eine Gruppe**, auch bei nur einer Form. Damit bleibt der Schlüssel `s:<Gruppen-ID>` stabil, wenn in Anki später eine Form dazukommt, und ein erneuter Import trifft dieselbe Karte.
- **Koordinaten:** Anki 23.10 speicherte zeitweise Pixel statt Anteile. Liegt ein Wert über 1, wird durch die Originalgröße des Bildes geteilt (`MediaResolver` liefert sie). Werte werden auf 0..1 begrenzt, die Zahl der Korrekturen kommt in den Bericht.
- **Modus bleibt „Eins raten“.** Jede Anki-Karte hat eigene Historie. Erkunden hätte eine Karte für alle Felder, die Historien lassen sich nicht sinnvoll zu einer FSRS-Karte zusammenlegen. Melli kann je Notiz im Editor auf Erkunden umstellen; dabei entsteht die Karte `all` neu, die Einzelkarten werden weich gelöscht und kommen mit Lernstand zurück, wenn sie zurückstellt (ADR 0010). Ob der Import optional gleich auf Erkunden umstellen soll, ist eine offene Frage an Melli.
- Die Lesart von `oi` und der Pixel-Koordinaten ist Vorwissen und vor dem Merge gegen den Anki-Quelltext (`ts/routes/image-occlusion/`) und die Inventur aus Abschnitt 10 zu prüfen.

**Add-on „Image Occlusion Enhanced“ (ältere Sammlungen).** Das Add-on legt je verdecktem Feld eine eigene Anki-Notiz an. Feld „ID (hidden)“ hat die Form `<uuid>-<ao|oa>-<n>`, „Original Mask“ verweist auf ein SVG mit allen Formen in Pixeln der Bildgröße.

- Alle Notizen mit derselben `<uuid>` werden zu **einer** Notiz zusammengeführt, `externalId = "anki-ioe:<uuid>"`, Notiz-ID `uuidv5(externalId)`.
- Das SVG wird mit einem kleinen eigenen Tokenizer gelesen (Worker haben kein `DOMParser`): `rect`, `ellipse`, `polygon`, `g` (Gruppe = ein Teilfeld), `transform` nur als `translate`/`matrix` ohne Scherung. Das SVG selbst wird nie gespeichert (kein SVG, ADR 0010).
- `ao` (alle verdeckt, eines raten) wird `guessOneHideAll`, `oa` wird `guessOneShowRest`. Teilfeld n ist die n-te oberste Form oder Gruppe, Gruppen-ID `uuidv5("ioe:<n>", noteId)`.
- Jede Add-on-Notiz liefert ihre Karte für Schlüssel `s:<Gruppen-ID von n>` samt Historie. Tags werden vereinigt, Stapel ist der der ersten Karte, abweichende „Remarks“/„Sources“/„Extra“ werden ohne Dopplung in `extra` zusammengefügt.
- Lässt sich das SVG nicht lesen, entsteht der Ersatzweg aus Abschnitt 4 mit dem Bild und dem Hinweis-Tag. Die Historie bleibt so trotzdem erhalten.

### 6 · Medien

- Nur Dateien, auf die importierte Notizen verweisen, werden übernommen. Nicht verwendete Medien der Sammlung werden gezählt, nicht gespeichert.
- **Bilder** gehen durch `ingestImage` (ADR 0010 Abschnitt 8) in einer Worker-Fassung: SHA-256 der Originalbytes → `mediaIdFor` → steht die ID schon in der Datenbank, wird **nicht** neu kodiert. Sonst `createImageBitmap`, längste Kante 2560 px, WebP 0,85 über `OffscreenCanvas` (Safari: JPEG bzw. PNG). Dieselbe Datei unter zwei Namen ergibt eine ID (Dedupe), ein zweiter Import kodiert nichts neu.
- `MediaResolver` liefert je Name `{ mediaId, mime, width, height, originalWidth, originalHeight } | null`. Bilder werden einzeln dekodiert und das `ImageBitmap` sofort geschlossen.
- **SVG** in Feldern wird nicht übernommen (Skriptrisiko), das Feld bekommt `[Bild fehlt: name]`, der Bericht zählt es.
- **Audio und Video** (`[sound:…]`) werden unverändert als Medium gespeichert (MIME aus der Endung, Größenlimit wie Bilder), damit nichts verloren geht. Abspielen kommt später; bis dahin zeigt die Karte den Link-Text.
- Mediennamen dienen nur als Schlüssel für die Zuordnung, nie als Dateiname (ADR 0011, Härtung). `originalName` wird auf den letzten Pfadteil gekürzt.

### 7 · Lernhistorie: Revlog wird zu Protokollen, Zustand wird neu berechnet

Der Kartenzustand wird **nicht** aus Ankis Karten übernommen, sondern wie überall aus den Protokollen berechnet (ADR 0007). Das ist genau das, was Anki beim Einschalten von FSRS selbst tut, und hält die Regel „neu berechnet == gespeichert“ ein.

**Abbildung je Revlog-Eintrag:**

| Revlog | Protokoll |
| --- | --- |
| `id` (ms) | `at = new Date(id).toISOString()`; `id = uuidv5("anki-revlog:<id>", cardId)` |
| `ease` 1..4 | `rating` 1..4, `answer = { scheme: 'anki', value: ease }` |
| `ease = 0` (Typ 4 „Manuell“, Typ 5 „Umgeplant“) | **kein** Protokoll, wirkt nur als Schnittpunkt (unten), im Bericht gezählt |
| Typ 0, 1, 2 (Lernen, Wiederholung, Wiederlernen) | `mode: 'scheduled'`, `countedForFsrs: true` |
| Typ 3 (gefilterter Stapel) mit `factor ≠ 0` | `mode: 'offSchedule'`, `countedForFsrs: true` (Anki plante dort um) |
| Typ 3 mit `factor = 0` (Vorschau ohne Umplanen) | `mode: 'offSchedule'`, `countedForFsrs: false` |
| `time` | `durationMs` (ganzzahlig, mindestens 0) |
| — | `kind: 'review'`, `deviceId = ANKI_IMPORT_DEVICE_ID` (feste UUID für alle Importe), ohne `sessionId` |
| Herkunft | zusätzliches Feld `import = { source: 'anki', revlogId, type }` (das Schema ist `looseObject`, ältere Clients behalten es) |

**„Vergessen“ in Anki.** Ein manueller Eintrag mit `ease = 0` und `interval = 0` setzt die Karte auf neu. Alle Protokolle der Karte **vor** dem letzten solchen Eintrag bekommen `countedForFsrs: false` und `import.beforeReset: true`. Sie bleiben für Statistik erhalten, die Neuberechnung beginnt danach mit einer neuen Karte, wie in Anki. So braucht es keine neue Protokollart und keine Änderung am Planer; ältere Clients rechnen gleich.

**Snapshot.** Jedes importierte Protokoll trägt `snapshotFromSettings(presetDerZielkarte, null, { timezone, dayStartHour })`, also Adapter 2 mit der beim Import aufgelösten Zone und Lerntag-Grenze (ADR 0014) und Standardgewichten. Die tatsächlichen Anki-Einstellungen der Vergangenheit sind nicht rekonstruierbar; maßgeblich ist, dass jedes Gerät dasselbe nachrechnet.

**Rekonstruktion ohne Rückgängig.** Anki löscht zurückgenommene Bewertungen aus dem Revlog. Der Import erzeugt deshalb nie `undo`-Protokolle. `fsrsBefore` und `fsrsAfter` füllt der Import-Kern (ADR 0016) durch Nachrechnen über die **vereinigte** Historie der Karte (vorhandene App-Protokolle plus neue Anki-Protokolle, sortiert nach `(at, id)`), danach wird `recomputeSchedule` geschrieben. Ein Test prüft für jede importierte Karte `recomputeSchedule(logs) == card.schedule`.

**Karten ohne Historie.** Hat eine Anki-Karte einen Lernzustand, aber keinen Revlog-Eintrag (sehr selten, etwa gekürzte Historie), wird sie als neue Karte übernommen und im Bericht gezählt. Synthetische Protokolle werden nicht erfunden. Ist die Zahl in Mellis Sammlung nennenswert, folgt ein eigenes ADR für eine Protokollart `manual` (ADR 0007 hat sie reserviert).

**Erwartbare Abweichung.** Fälligkeiten weichen von Anki ab (andere Gewichte, Fuzz nach ADR 0007, Lernschritte des Ziel-Presets). Der Bericht vergleicht deshalb nur Zahlen: fällig heute und in den nächsten 7 Tagen laut Anki und laut App. Das zeigt Melli vor dem Umstieg, was sie erwartet.

**FSRS-Parameter aus Anki** werden in M4 nicht übernommen (`weightsId: null`). Gewichte als eigene Datensätze gibt es noch nicht (ADR 0007). Weil die ganze Historie importiert ist, kann der spätere Optimierer dieselben Gewichte aus ihr berechnen.

### 8 · Stapel, Karten-Eigenschaften, Presets

- **Stapel:** Pfad aus `AnkiDeck.path`, Eltern über `parentId`. Deck-ID `uuidv5("anki-deck:<ankiDeckId>", ANKI_NAMESPACE)`, für den Standardstapel (Anki-ID 1, in jeder Sammlung gleich) stattdessen `uuidv5("anki-deck-name:<voller Name>")`. Der Standardstapel wird nur angelegt, wenn er Karten hat. Reihenfolge unter Geschwistern alphabetisch wie in Anki. Wahlweise kommen alle importierten Wurzelstapel unter einen neuen Elternstapel („Anki-Import“), Standard ist „nein“.
- **Gefilterte Stapel** werden nicht angelegt. Ihre Karten gehen in den Ursprungsstapel (`originalDeckId`).
- **Kartenreihenfolge** (`position`, feste Reihenfolge, Szenario 1): nach Anki-Notiz-ID (Anlagezeit), dann `ord`.
- **Aussetzen:** `queue = -1` wird `suspended: true`. Zurückgestellt (`-2`, `-3`) wird nicht übernommen, das gilt in Anki ohnehin nur bis zum nächsten Tag.
- **Flaggen** 1..7 werden `flags: ['anki:red' | 'anki:orange' | 'anki:green' | 'anki:blue' | 'anki:pink' | 'anki:turquoise' | 'anki:purple']`. Die Oberfläche nutzt `flags` noch nicht, die Information bleibt erhalten.
- **Presets:** Ohne Zusatzpaket bekommen importierte Stapel kein eigenes Preset (Vererbung vom Standard). Das optionale Paket F13 liest Ankis Stapel-Optionen (neu/Tag, Wiederholungen/Tag, Behaltensquote auf 0,7..0,97 begrenzt, Lernschritte) und legt je benutztem Anki-Preset ein Preset „Anki: <Name>“ an, dazu die Tagesgrenze (`rollover`) als Vorschlag im Dialog. Die Protokoll-Snapshots nutzen dann diese Werte.

### 9 · Idempotenz und erneuter Import

Alle IDs sind deterministisch (Notiz `uuidv5(externalId, ANKI_NAMESPACE)`, Karte `cardIdFor`, Protokoll und Stapel nach Abschnitt 7 und 8). Der Import-Kern (ADR 0016) sucht zuerst nach `externalId` (deckt auch Notizen ab, die über ein `.lernpaket` mit anderer `id` kamen), dann nach `id`.

| Lage beim erneuten Import | Verhalten |
| --- | --- |
| Notiz neu | anlegen |
| Notiz vorhanden, Anki-`modified` gleich dem beim letzten Import gemerkten Wert (`note.import.ankiModified`) | Inhalt bleibt, lokale Bearbeitungen bleiben |
| Anki geändert, lokal seit dem letzten Import unverändert | Inhalt aus Anki, Karten über `reconcile`, Lernstand bleibt |
| Anki **und** lokal geändert | lokale Fassung bleibt, Bericht zählt einen Konflikt |
| Notiz lokal gelöscht | bleibt gelöscht, Bericht zählt sie |
| Stapel vorhanden | Name, Elternstapel und Position bleiben (Melli kann umsortiert haben); weich gelöschte Stapel werden nur wiederhergestellt, wenn neue Notizen hineinmüssen |
| vorhandene Notiz in anderem Stapel | bleibt in ihrem Stapel |
| Protokoll-ID vorhanden | übersprungen, nie verglichen oder überschrieben |

Neue Anki-Bewertungen seit dem ersten Import kommen hinzu, die Karte wird über die vereinigte Historie neu berechnet. Damit ist auch „heute noch in Anki gelernt, abends importiert“ richtig.

### 10 · Fortschritt, Abbruch, Speicherbudget

- **Worker:** Lesen, Abbildung, Medien und Schreiben laufen in einem Modul-Worker mit eigener Dexie-Verbindung. Große Daten wandern nie zum Hauptthread. Die Oberfläche aktualisiert sich über Dexies Änderungsmeldungen zwischen Kontexten; schlägt das im Playwright-Test fehl, schickt der Worker nach jedem Stapel eine Nachricht zum Neuladen.
- **Stapelweise schreiben:** Notizen in Blöcken zu 100. Je Block: Medien der Block-Notizen auflösen, Notizen abbilden, dann **eine** Dexie-Transaktion mit Notizen, Karten, Protokollen und Kartenzustand. Eine Karte existiert also nie ohne ihre Historie. Medien liegen in eigenen Transaktionen davor (ADR 0006); bei Abbruch übrige Medien sind harmlos und werden vom späteren Aufräumjob entfernt.
- **Fortschritt:** Nachrichten `{ phase: 'read' | 'analyse' | 'media' | 'notes' | 'finish', done, total }` höchstens alle 100 ms.
- **Abbruch:** zwischen zwei Blöcken. Was geschrieben ist, bleibt vollständig und konsistent. Ein erneuter Import derselben Datei setzt durch die Idempotenz fort.
- **Speicher:** Die Sammlung liegt als `Uint8Array` und als sql.js-Datenbank im Worker (ADR 0011), Mediendateien werden einzeln entpackt. Vor dem Import `navigator.storage.persist()` und `estimate()`; reicht der freie Platz für die geschätzte Mediengröße nicht, warnt der Dialog. Während des Imports `navigator.wakeLock` (wo verfügbar) und der Hinweis, die App geöffnet zu lassen. Die Inventur (Paket F1) misst Größe und Anzahl in Mellis Datei; liegt das Paket über 200 MB, kommt ein ZIP-Zugriff über `Blob.slice` dazu (Risiko R2 im Plan).
- **Fehler einzelner Notizen** brechen den Import nicht ab: die Notiz geht in den Ersatzweg (Abschnitt 4), der Fehler kommt als Zahl in den Bericht und mit Code ins Fehlerprotokoll (ADR 0009, ohne Inhalte). Fatale Lesefehler zeigen die `AnkiError`-Codes als übersetzte Meldung.
- **Bericht** (nur Zahlen und Notiztyp-Namen, keine Inhalte): Notizen und Karten je Zieltyp, Ersatzweg, übersprungen, Konflikte, Protokolle übernommen/ohne FSRS/verworfen, Medien neu/schon vorhanden/fehlend/SVG, vereinfachte Formatierungen, Bildverdeckungen mit korrigierten Koordinaten, Fälligkeitsvergleich. Der letzte Bericht liegt lokal in `meta` und lässt sich kopieren (für das Journal).

## Alternativen

- **Anki-Zustand übernehmen statt neu berechnen** (`due`, `ivl`, FSRS-Werte aus `cards.data`): Fälligkeiten wären identisch mit Anki, aber der Zustand wiche von `recomputeSchedule` ab. Die erste Neuberechnung (Rückgängig, Sync in M7) würde ihn stillschweigend ändern. Bräuchte eine neue Protokollart als Startwert, die ältere Clients nicht kennen. Verworfen.
- **Vor „Vergessen“ alle Protokolle verwerfen:** einfacher, verliert aber Statistik. Verworfen zugunsten `countedForFsrs: false`.
- **Bildverdeckung gleich als „Erkunden“:** entspricht Mellis Wunsch, verliert aber die Historie von 373 Bildern. Als Option offen (Frage an Melli), Standard bleibt Historie behalten.
- **Unbekannte Typen als eine Basis-Notiz mit allen Feldern als Text:** einfacher, verliert aber die Historie aller Karten außer der ersten. Verworfen zugunsten einer Notiz je Vorlage.
- **Neuer Kartentyp „Anki-Vorlage“, der Vorlagen live rendert:** am treuesten, aber ein Typ, den der Kern pflegen muss, mit HTML-Vorlagen und CSS als Dauerlast. Verworfen.
- **`turndown` für HTML nach Markdown:** braucht ein DOM, das es im Worker nicht gibt. Verworfen zugunsten der unified-Kette.
- **Erkennung über Notiztyp-Namen:** scheitert an Sprache und Umbenennung. Verworfen.
- **Schreiben über die vorhandenen Einzel-Methoden** (`notes.create`, `reviews.record`): je Protokoll eine Transaktion, bei geschätzt 50.000 bis 100.000 Protokollen viele Minuten. Verworfen zugunsten des Schreibwegs aus ADR 0016.
- **Import auf dem Server:** bräuchte Upload der Sammlung samt Buchseiten-Screenshots und RAM im Container. Nur als spätere Option für sehr große Pakete (Konzept 9.7).

## Folgen

- `packages/anki` hängt künftig von `@kartei/core`, `@kartei/card-types`, `@kartei/content` und `@kartei/format` ab (nur die Abbildung, der Leser bleibt frei davon).
- `@kartei/content` bekommt `rehype-parse`, `rehype-remark`, `remark-stringify` (alle MIT, ohne DOM).
- Das Bildverdeckungs-Schema bekommt das optionale Feld `header` (keine neue `typeVersion`, ältere Clients behalten es über `looseObject` und zeigen es nur nicht).
- `ReviewLog` und `Note` tragen ein optionales Feld `import` (Herkunft, `ankiModified`). Keine Dexie-Version, keine Server-Migration, keine Umgebungsvariable, RAM des Servers unberührt.
- Statistik (M8) muss `ANKI_IMPORT_DEVICE_ID` und `import.beforeReset` kennen, wenn sie Geräte oder „gezählt“ auswertet.
- Fixture-Generator (ADR 0011) muss alle hier genannten Fälle erzeugen. Annahmen über Ankis Speicherformat (IO-Eigenschaften, Add-on-SVG, `factor = 0` bei Vorschau) sind mit **Vorwissen** getroffen und werden mit der lokalen Inventur von Mellis Datei geprüft, bevor der Plan sie als erledigt führt.
- Sync (M7): Importierte Daten sind gewöhnliche Datensätze und gehen über den normalen Sync. Dieselbe Datei auf zwei Geräten importiert ergibt dieselben IDs und damit keine Duplikate.

## Ergänzungen bei der Umsetzung (F7a, 2026-12-19)

Die Abbildung liegt in `packages/anki/src/mapping/` (`mapAnkiCollection`). Folgende Punkte ließ der Text oben offen und sind so entschieden:

- **Tippen-Antwort.** `{{type:Feld}}` auf der **Frage**seite ist ein Eingabefeld und zählt dort nicht als gezeigtes Feld, auf der Antwortseite schon. „Einfach (Antwort eintippen)“ wird damit eine gewöhnliche Basis-Notiz. Das Eintippen selbst gibt es bei uns nicht.
- **Bedingungsfelder.** Felder, die in allen Vorlagen nur als Bedingung (`{{#Feld}}`) vorkommen, sind meist Schalter (z. B. „Umgekehrt hinzufügen“). Ein Schalterwert (höchstens drei Buchstaben oder Ziffern, etwa `y`, `1`, `ja`) geht nicht nach `extra`, echter Inhalt schon.
- **Lückentext ohne Lücke, Karten ohne Gegenstück.** Ergibt der Text keine einzige Lücke, nimmt die Notiz den Ersatzweg. Ebenso, wenn eine Anki-Karte ohne Gegenstück Bewertungen hat (z. B. verschachtelte Lücken `{{c1::a {{c2::b}}}}`, die unser Lückentext nicht kennt, oder Lücken in einem zweiten `cloze:`-Feld). Nur Karten ohne Gegenstück **und** ohne Bewertung gelten als leer und entfallen.
- **Gefilterte Stapel.** Eine Karte geht nur dann in `originalDeckId` zurück, wenn ihr Stapel gefiltert ist oder fehlt. Ein veraltetes `odid` in einem normalen Stapel wird ignoriert.
- **Neu trotz Historie.** Anki-Karten mit `type 0`, aber gezählten Bewertungen ohne „Vergessen“-Eintrag (altes Vergessen ohne Revlog) werden bei uns nicht neu. Sie werden als `cards.newWithHistory` gezählt.
- **Stapel der Notiz** ist der (aufgelöste) Stapel ihrer ersten Karte. Karten in anderen Stapeln werden gezählt (`cards.otherDeck`). Fehlt der Stapel einer Karte in der Sammlung, landet sie im Standardstapel. Fehlende Elternstapel („A::B“ ohne „A“) entstehen über den Namen (`uuidv5("anki-deck-name:A")`).
- **Bündelart.** Das Anki-Bündel hat `kind: 'backup'`, sonst würde `applyImport` neue Bewertungen vorhandener Karten verwerfen. `update` ist `ifSourceChanged`.
- **Medienfehler.** Wirft der `MediaResolver`, bricht die Abbildung ab (`MediaResolveError`). Andere Fehler einer Notiz schicken sie in den Ersatzweg, scheitert auch der, fehlt sie und wird gezählt.
- **Namespace** für alle Anki-IDs: `ANKI_NAMESPACE = 6a2f0d4c-8b1e-5f37-a9c2-4e7d1b0f3a58` (nie ändern).

## Ergänzungen bei der Umsetzung (F7b, 2026-12-19)

Die Abbildung liegt in `packages/anki/src/mapping/io-native.ts`, `io-enhanced.ts`, `io-common.ts`, `io-geometry.ts` und `svg-shapes.ts`. Abschnitt 5 wurde gegen Ankis Quelltext (`rslib/src/image_occlusion`, `ts/routes/image-occlusion/shapes`) und den Quelltext des Add-ons (`ngen.py`) geprüft. Abweichungen und offene Punkte:

- **Felder nach Tag, nicht nach Name.** Anki übersetzt die Feldnamen der Bildverdeckung. Gefunden werden sie über das Feld-`tag` (0 Verdeckung, 1 Bild, 2 Kopfzeile), ohne Tags über die Positionen 0, 1, 2 wie in Anki. Der Leser liefert dafür `AnkiField.tag`; im alten Schema erkennt er Bildverdeckung jetzt auch über die Tags.
- **Drehung.** `angle` steht in Schritten von 1/10000 Umdrehung (seit Anki 25.07). Rechteck und Ellipse drehen sich um `left/top` in Pixeln, Vielecke ignorieren `angle` wie in Anki. Gedrehte Formen werden Vielecke (Ellipse mit 32 Punkten).
- **Vieleck-Lage.** Anki verschiebt die Punkte, bis ihre linke obere Ecke auf `left/top` liegt. Wir tun dasselbe.
- **Mehrere Nummern** (`{{c1,2::…}}`): Die Form gehört zu jeder dieser Gruppen, mit eigener Masken-ID. Nummer 0 (Textbeschriftung) entfällt.
- **Modus.** `guessOneHideAll`, sobald eine Form `oi=1` trägt (Anki setzt es für die ganze Notiz). Farbe `fill` wird `color`, wenn sie ein Hex-Wert ist.
- **Koordinaten** werden auf 1e-6 gerundet und auf 0..1 begrenzt; Formen, die danach kleiner als 1e-4 sind, entfallen und werden gezählt (`io.unsupportedShapes`).
- **Bild.** Gibt der `MediaResolver` für das Bild keine Größe zurück (nicht dekodierbar, fehlt), nimmt die Notiz den Ersatzweg.
- **Add-on: Maskenebene und Nummern.** Wie im Add-on ist die letzte Gruppe oberster Ebene mit `<title>` die Maskenebene; ohne sie gelten die Elemente oberster Ebene als Knoten. Die Feldnummer eines Knotens kommt aus seiner `id` (`<uuid>-<ao|oa>-<n>`, gleiche `uuid`), sonst aus seiner Position. Nach Bearbeiten im Add-on weicht die Reihenfolge von `n` ab, deshalb hat die ID Vorrang. Formen: `rect`, `ellipse`, `circle`, `polygon`, `polyline`, Gruppen; `transform` vollständig (auch `rotate`, `scale`, `skew`), weil svg-edit Drehungen als `rotate(…)` schreibt. `path`, `line`, `text` entfallen und werden gezählt. Normiert wird auf `width`/`height` der Maskendatei (sonst `viewBox`, sonst Originalgröße des Bildes). Gelesen wird die Maskendatei der zuletzt geänderten Notiz der Gruppe, bei Fehlern die nächste.
- **Add-on: Zusammenführen.** `note.import.ankiModified` ist der größte `modified`-Wert der Gruppe. Kopfzeile aus der ersten Notiz, `extra` je Notiz nach Abschnitt 2, gleiche Texte nur einmal. Maskendateien werden nicht übernommen und zählen als ungenutzte Medien.
- **Ersatzweg für Bildverdeckung.** Statt der Vorlage (die bei nativer Bildverdeckung nur die rohe Verdeckungs-Syntax zeigen würde) entsteht je Anki-Karte eine Basis-Notiz: vorne Kopfzeile und Bild, hinten „Feld n“, übrige Felder in `extra`, Tag `Anki-Import::Prüfen`, `externalId = "anki:<guid>:t<ord>"`. Anlass: Maskendatei unlesbar, Bild fehlt, keine gültige Maske, oder eine Anki-Karte mit Bewertungen ohne Gegenstück.
- **Zahlen im Bericht** unter `stats.io` (übernommen nativ/Add-on, Masken, Textbeschriftungen, nicht übernehmbare Formen, gedreht, Pixel-Notizen, begrenzt, unlesbare Maskendateien, Ersatzweg); `unsupported['anki.ioTextLabels']` und `unsupported['anki.ioShapes']`. `notes.skippedImageOcclusion` entfällt, dafür `notes.imageOcclusion`.
- **Kopfzeile** zeigt die Lernansicht über dem Bild (ohne Quellenverweise). Bearbeiten im Editor folgt später.
- **Noch an Mellis Datei zu prüfen (Inventur):** Pixel-Koordinaten (Anki 23.10), ob Add-on-Notizen ohne Maskenebene vorkommen, Anteil der Formen, die entfallen.

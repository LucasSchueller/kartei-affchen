# 0010 · Kartentyp-Plugins, Kartenmodell, Rendering, Editor und Medien

Status: angenommen (Lucas, 2026-12-05)
Datum: 2026-12-05
Betrifft: `packages/card-types`, `packages/content`, `packages/core` (Schemas, Repository), `packages/storage-dexie`, `packages/session` (Controller, Planer), `apps/web` (Lernansicht, Editor, Medien, Quellen), `packages/ui` (Icons), Konzept 3, 4.3, 4.4, 4.7, 5, 8, 9.6, 10, 12 (Szenario 6)

## Kontext

M3 bringt die Kartentypen für v0.1: Lückentext, Bildverdeckung, Single/Multiple Choice, dazu Quellen und Belege, Ebene Kern/Vertiefung und eine lokale Medienablage. Stand nach M2:

- Notiz und Karte sind getrennt (0005). `Note` trägt `type`, `typeVersion`, `fields`, `tags`, `tier`, `sources`, `extra`, `annotation`. Karten-IDs sind `uuidv5(key, noteId)` (`cardIdFor`), `notes.update(id, patch, specs)` legt neue Karten an, löscht entfallene weich und holt wieder auftauchende zurück.
- `CardTypeDefinition<F>` (rein, `@kartei/card-types`) mit `fieldsSchema`, `emptyFields`, `generateCards`, `summary`, `migrate?`; `CardTypeView<F>` in `apps/web/src/card-types/` hat nur einen `Editor`. Es gibt nur „Basis“.
- Die Lernansicht holt Vorder- und Rückseite aus `apps/web/src/study/cardFaces.ts`, das fest `front`/`back` liest (Review-Hinweis: über die Plugin-Schnittstelle führen).
- Dexie Version 3 hat die Tabellen `media`, `mediaBlobs`, `sources` schon (0006), ohne Repository und ohne Oberfläche. `Card.subItems` und `ReviewLog.failedSubItems` stehen im Schema, werden aber nicht benutzt.
- `renderMarkdown` (`@kartei/content`) kennt GFM, Kästen und `media:<id>` mit synchronem Resolver.

Konzept 10 skizziert ein einziges Plugin-Objekt mit React-Komponenten. 0005 hat es schon in einen reinen Teil und einen Ansichtsteil getrennt. Offen sind: wie die Lernansicht ohne Typwissen rendert, wie interaktive Typen (Bildverdeckung, Auswahl) mit Aufdecken und Bewertung zusammenspielen, wo Teil-Ergebnisse (Szenario 6) gespeichert werden, wie Kartenschlüssel stabil bleiben, wie Medien gespeichert und benannt werden, und ob bestehende Basis-Karten migriert werden müssen.

Prototyp (2026-12-05, aktueller `renderMarkdown`): `ASS {{c1::250 mg::Dosis}} i.v. {{c2::x:y}}` ergibt im mdast die Knoten `text "…{{c2::x"`, `textDirective "y"`, `text "}}"`. `remark-directive` zerlegt also Lücken, sobald die Antwort einen Doppelpunkt enthält. Lücken direkt im mdast zu suchen, reicht deshalb nicht.

## Entscheidung

### 1 · Kartenmodell bleibt, Kartenschlüssel werden verbindlich

Notiz und Karte bleiben getrennt wie in 0005. Ein Typ erzeugt seine Karten ausschließlich über `generateCards(fields) → { ordinal, key }[]`. Der **Schlüssel** bestimmt die Karten-ID und damit den Lernstand, er muss die *fachliche Identität* einer Karte beschreiben, nie ihre Position:

| Typ | Modus | Schlüssel | `ordinal` |
| --- | --- | --- | --- |
| `basic` | | `fwd`, `rev` (unverändert) | 1, 2 |
| `cloze` | `perCloze` | `c<N>` je vorkommender Lückennummer | N |
| `cloze` | `single` | `all` | 1 |
| `image-occlusion` | `explore` | `all` | 1 |
| `image-occlusion` | `guessOneHideAll`, `guessOneShowRest` | `s:<subItemId>` je Teilfeld | Index + 1 |
| `choice` | | `q` | 1 |

Teilfeld der Bildverdeckung = Gruppe (`group`-ID) oder, wenn ungruppiert, die einzelne Maske (Masken-ID). Masken- und Gruppen-IDs werden beim Anlegen einmal erzeugt (UUIDv7) und nie neu vergeben. Lückennummern werden nie automatisch umnummeriert.

Folgen der Regel: Text, Antworten oder Form ändern lässt die Karten unberührt. Moduswechsel (z. B. Erkunden → Eins raten), Entfernen einer Lücke oder Auflösen einer Gruppe löscht Karten weich; ihre Protokolle bleiben, und der Rückweg holt dieselbe Karte mit Lernstand zurück (deterministische ID plus `reconcile`). Der Editor zeigt vor dem Speichern, welche Karten entfallen und welche neu entstehen (Abschnitt 5). Der Typ einer Notiz ist nach dem Anlegen fest (Umwandeln kommt später als „Kopie als anderer Typ“).

### 2 · Plugin-Schnittstelle (rein, `@kartei/card-types`)

`CardTypeDefinition` wird erweitert. Alle neuen Teile sind rein und ohne UI:

```ts
export interface CardRef { key: string; ordinal: number }

/** Markdown of both sides with render hints; text fallback for every type. */
export interface CardFaces {
  front: string;
  back: string;
  /** Cloze rendering: which cloze numbers are active on this card. */
  cloze?: { active: readonly number[] | 'all' };
}

export interface SubItem { id: string; label: string }

export interface FieldIssue { path: string; messageKey: string; params?: Record<string, string | number> }

export type SuggestedRating = 'fail' | 'pass';
export interface GradeResult { correct: boolean; suggested: SuggestedRating; detail?: Readonly<Record<string, unknown>> }

export interface CardTypeDefinition<F> {
  id: string;
  version: number;
  labelKey: string;
  /** Lucide icon name from `@kartei/ui` `IconName` (string here, no UI dependency). */
  icon: string;
  fieldsSchema: z.ZodType<F>;        // looseObject, new fields optional
  emptyFields(): F;
  generateCards(fields: F): CardSpec[];
  summary(fields: F): string;
  /** Text faces of one card (list preview, default review view, later Anki export). */
  faces(fields: F, card: CardRef): CardFaces;
  /** Semantic checks beyond the schema; empty array = savable. */
  validate(fields: F): FieldIssue[];
  /** Media ids referenced by the note (default: `media:<id>` in all string fields). */
  mediaIds?(fields: F): string[];
  /** Separately markable parts of a card (image occlusion); ids go into `failedSubItems`. */
  subItems?(fields: F, card: CardRef): SubItem[];
  /** Automatic check of an answer (choice). */
  grade?(fields: F, card: CardRef, response: unknown): GradeResult;
  migrate?(old: unknown, fromVersion: number): F;
}

export function builtinCardTypes(): readonly CardTypeDefinition<unknown>[]; // basic, cloze, image-occlusion, choice
export function canEdit(def: CardTypeDefinition<unknown>, note: { typeVersion: number }): boolean; // typeVersion <= def.version
export function collectMediaIds(def: CardTypeDefinition<unknown>, fields: unknown): string[];
```

Jeder Typ liegt in `packages/card-types/src/<id>/` mit `schema.ts`, `definition.ts` und reinen Hilfen (Bildverdeckung: Geometrie, Erkunden-Zustand, Editor-Modell; Auswahl: Mischen, Bewerten). `toAnki`/`fromAnki` kommen in M4 dazu; jedes `fieldsSchema` muss sich schon jetzt mit `z.toJSONSchema` umwandeln lassen (Test), weil `.lernpaket` die Feldschemas veröffentlicht.

Ansichten in `apps/web/src/card-types/<id>/`:

```ts
export interface ReviewProps<F> {
  fields: F;
  card: CardRef;
  mode: ReviewMode;                       // 'scheduled' | 'offSchedule' | 'retryRound'
  revealed: boolean;
  /** Increments when the user triggers the primary action (dock button or space). */
  revealSignal: number;
  onReveal(detail?: { suggested?: SuggestedRating; response?: Readonly<Record<string, unknown>> }): void;
  /** Sub-items marked as not known in this showing (image occlusion). */
  onFailedSubItemsChange?(ids: readonly string[]): void;
  /** Sub-items marked as not known in the latest effective log of this card. */
  previousFailedSubItems: readonly string[];
  resolveMedia(id: string): string | undefined;
}
export interface CardTypeView<F> {
  Editor: ComponentType<{ fields: F; onChange(f: F): void; issues: readonly FieldIssue[] }>;
  /** Missing = default text view from `faces` (basic, cloze). */
  Review?: ComponentType<ReviewProps<F>>;
  /** i18n key of the primary action before revealing (default 'study.reveal'). */
  revealLabelKey?: string;
}
```

`cardFaces.ts` entfällt. Die Lernansicht sucht `def` und `view` über die Registry; ohne `Review` nutzt sie `TextFacesReview` (rendert `def.faces` mit `renderMarkdown`). Unbekannter Typ oder ungültige Felder: Platzhalter mit Hinweis, die Sitzung läuft weiter, der Fehler wird protokolliert (0009). Ein Test stellt sicher, dass jede eingebaute Definition eine Ansicht hat.

**Aufdecken und Bewertung bleiben beim Controller.** Der Hauptknopf der Lernleiste („Aufdecken“, bei Auswahl „Prüfen“, bei Erkunden „Alle aufdecken“) und die Leertaste erhöhen `revealSignal`; die Ansicht führt ihre Aufdeck-Logik aus und ruft `onReveal`. Die Ansicht kann auch selbst aufdecken (Erkunden: letztes Feld angetippt). Bewertet wird immer über die Bewertungsleiste, auch bei Auswahlfragen: `suggested` hebt den empfohlenen Knopf hervor („Nochmal“ bzw. die erste bestehende Stufe, Enter wählt ihn), bewertet aber nicht automatisch. So bleiben Bewertungsschemata, Rückgängig und Szenario 5 für alle Typen gleich.

### 3 · Lückentext

Felder (Version 1): `{ text: string; mode: 'perCloze' | 'single' }`. Syntax Anki-kompatibel `{{cN::Antwort}}` und `{{cN::Antwort::Hinweis}}`, gleiche Nummer mehrfach = eine Karte. Verschachtelte Lücken werden in M3 nicht unterstützt (äußere gilt, innere bleibt Text).

Rendering in `@kartei/content`: Wegen des Prototyp-Befunds werden Lücken **vor** dem Markdown-Parsen auf Quelltext-Ebene erkannt und durch Zeichen aus dem Unicode-Bereich für private Nutzung ersetzt (Anfang mit Nummer, Hinweis-Trenner, Ende); diese Zeichen werden vorher aus der Eingabe entfernt. Nach dem Parsen werden Anfang und Ende im mdast über Geschwisterknoten desselben Absatzes zusammengeführt (Formatierung in der Antwort bleibt erhalten, `inlineCode` bleibt wörtlich). `RenderOptions.cloze?: { active: readonly number[] | 'all'; reveal: boolean }`: aktive Lücken werden verdeckt als `[Hinweis]` bzw. `[…]` oder aufgedeckt hervorgehoben (`span.cloze`), inaktive als normaler Text. Zusätzlich `clozeNumbers(source): number[]` und `clozeToPlain(source, o)` für Zusammenfassung und Export.

Editor: Markdown-Textfeld mit Werkzeugleiste „Lücke“ (neue Nummer) und „Gleiche Lücke“ (höchste vorhandene Nummer), Tastenkürzel wie Anki (Strg/Cmd+Umschalt+C, mit Alt gleiche Nummer), Vorschau je erzeugter Karte. `validate`: mindestens eine Lücke.

### 4 · Bildverdeckung

Felder (Version 1):

```ts
{
  image: { mediaId: Id; width: number; height: number };  // natural size of the stored image
  mode: 'explore' | 'guessOneHideAll' | 'guessOneShowRest';  // default 'explore'
  masks: Array<{
    id: string; shape: 'rect' | 'ellipse' | 'polygon';
    x: number; y: number; w: number; h: number;              // relative 0..1, bounding box
    points?: Array<[number, number]>;                         // polygon only, relative 0..1, >= 3
    answer?: string; hint?: string; group?: string;
    color?: string; opacity?: number;                         // 0..1
  }>;
  style?: { color?: string; opacity?: number };               // defaults of the note
}
```

Keine Drehung (Anki-Formen mit Winkel bildet der Import in M4 als Vieleck ab). Teilfelder nach Abschnitt 1, `label` = Antworttext oder „Feld n“.

**Lernansicht ohne Konva.** Das Bild ist ein `<img>`, die Masken liegen als SVG-Ebene darüber (relative Koordinaten über `viewBox="0 0 1 1"` mit `preserveAspectRatio="none"`), jedes Teilfeld ist ein fokussierbares Element mit Rolle `button` und Namen. Zoomen und Verschieben über Zeiger-Ereignisse (zwei Finger, Doppeltippen, Knöpfe plus/minus/zurücksetzen) als CSS-Transformation eines gemeinsamen Containers. Das ist leichter, barrierearm und testbar; Konva wird nur im Editor gebraucht und dort per `lazy()` nachgeladen (eigener Chunk, vom Service Worker vorab gespeichert).

**Erkunden** (eine Karte): Antippen eines verdeckten Teilfelds deckt es auf (Gruppe gemeinsam), Antippen eines aufgedeckten Teilfelds schaltet „nicht gewusst“ um (rote Kontur und Symbol). „Alle aufdecken“ deckt den Rest auf. Sind alle Teilfelder offen, ruft die Ansicht `onReveal`. Teilfelder aus `previousFailedSubItems` sind vor dem Aufdecken farbig hervorgehoben (Szenario 6). In einer Fehlerrunde (`mode: 'retryRound'`) mit vorhandenen Markierungen sind nur diese verdeckt und der Rest offen („gezielt abgefragt“), sonst alle. Der Zustand liegt als reiner Reducer `exploreReducer` in `@kartei/card-types` (Ereignisse `tap`, `revealAll`, Ergebnis `revealed`, `failed`, `complete`).

**Eins raten** (Karte je Teilfeld): Zielfeld in Akzentfarbe verdeckt, andere verdeckt (`guessOneHideAll`) oder offen (`guessOneShowRest`); Aufdecken zeigt das Zielfeld mit Antworttext. Keine Markierung einzelner Felder.

**Teil-Ergebnisse kommen aus den Protokollen.** Die Markierungen einer Bewertung stehen in `ReviewLog.failedSubItems` (gibt es seit 0005). Hervorgehoben wird, was das **letzte wirksame Protokoll** der Karte (nach `effectiveLogs`, unabhängig von `countedForFsrs`) markiert. `Card.subItems` bleibt im Schema, wird aber nicht geschrieben (nicht entfernen, älterer Code liest es). Damit gelten Rückgängig, Neuberechnung und Sync (Vereinigungsmenge der Protokolle, M7) ohne neuen Schreibweg; Statistik „schwächste Felder“ (M8) zählt aus den Protokollen. Die Gesamtbewertung bleibt frei: markierte Felder erzwingen kein „Nochmal“.

**Editor** (Konva, `react-konva`): Bild aus Datei, Kamera (`capture`), Zwischenablage (Einfügen-Ereignis); Werkzeuge Auswahl, Rechteck, Ellipse, Vieleck, Verschieben; Größe ändern (Transformer ohne Drehung), Löschen, Gruppieren/Lösen, Antworttext, Hinweis, Farbe, Deckkraft je Feld; Zoom und Verschieben mit zwei Fingern; Modus-Wahl. Die Logik liegt als reines `ioEditorReducer` in `@kartei/card-types` (Vitest), die Konva-Komponente bildet sie nur ab (Playwright). `validate`: Bild vorhanden, mindestens eine Maske, Koordinaten im Bereich, Vieleck mit mindestens drei Punkten.

### 5 · Single und Multiple Choice

Felder (Version 1):

```ts
{
  question: string;                       // Markdown
  kind: 'single' | 'multiple';
  negated: boolean;                       // "Welche Aussage trifft nicht zu?" (display emphasis)
  shuffle: boolean;                       // default true
  options: Array<{ id: string; text: string; correct: boolean; explanation?: string; pinned?: boolean }>;
}
```

`correct` heißt „ist zu wählen“, auch bei Verneinung (der Editor beschriftet das Kästchen dann „trifft nicht zu“). `pinned` hält eine Option an ihrem Platz beim Mischen („Keine der genannten“). Bewertung: Single richtig, wenn genau die richtige gewählt ist; Multiple nur, wenn die Auswahl genau der Menge der richtigen entspricht (alles oder nichts), `suggested` entsprechend. Nach „Prüfen“ zeigt jede Option richtig/falsch und ihre Erklärung. `orderOptions(fields, rng)` mischt deterministisch (Fisher-Yates, `pinned` bleibt); die Ansicht zieht den Seed einmal pro Anzeige. Die gewählten Optionen gehen als `response: { selected: string[] }` ins Protokoll. `validate`: mindestens zwei Optionen, mindestens eine richtige, bei Single genau eine, Optionstexte nicht leer.

### 6 · Controller und Protokoll

- `SessionController.rate(value, detail?: { failedSubItems?: readonly string[]; response?: Readonly<Record<string, unknown>> })`. Die Werte landen im Protokoll (`failedSubItems` nur, wenn nicht leer). Beim Wiederholen eines ausstehenden Speicherns bleibt das Protokoll unverändert (0008 Nachtrag B8).
- `ReviewLog` bekommt optional `response?: looseObject` (rückwärtsverträglich, ältere Clients erhalten das Feld über `looseObject`).
- `StudyEntry.previousFailedSubItems: readonly string[]` aus `reviews.listByCard` plus `effectiveLogs`, letzter Eintrag nach `(at, id)`.
- Planer: `showTier` filtert Notizen in allen Auswahlen und in `deckCounts` (Standard beide Ebenen, also unverändertes Verhalten). In einer Sitzung gilt der Wert des Wurzelstapels (neues Feld `SessionConfig.tiers`, fehlt es in einem alten Snapshot, gelten beide Ebenen), in `deckCounts` der Wert des gezählten Stapels. In der Einstellungsoberfläche wandert `showTier` in die Gruppe „Sitzung“ („Ebenen lernen“).

### 7 · Quellen, Belege, Ebene, Zusatzinfo

- `SourceRepository` in core, Dexie (Tabelle `sources` gibt es) und Memory-Store: `list`, `get`, `create`, `update(id, patch)`, `softDelete`; Vertragstests. Quellenverzeichnis als Seite `/quellen` (Kürzel, Titel, Auflage, Jahr, Seitenversatz, Version, Lizenz).
- Editor: Abschnitt „Belege“ (Quelle wählen, Seite, Abschnitt), dazu Ebene, Tags, Zusatzinfo, eigene Anmerkung in einem einklappbaren Bereich „Mehr“ (Weißraum-Regeln, `docs/design.md`).
- Inline-Beleg `[NS 529]` (Konzept 5): `RenderOptions.resolveSource?(short) → { label: string } | undefined`; bekanntes Kürzel wird als kleiner grauer Beleg gerendert, unbekanntes bleibt wörtlich.
- Nach dem Aufdecken, für jeden Typ gleich und außerhalb der Typ-Ansicht: Zusatzinfo (`extra`, grau, wie Vertiefungskasten), Belege klein und grau („NS S. 529 · SAA S. 43“), Ebene „Vertiefung“ als dezente Pille. Verweis auf eine gelöschte oder unbekannte Quelle: „Quelle entfernt“ mit Seite, nie ein Fehler.

### 8 · Medien

- **ID und Hash.** `Media.id = uuidv5(sha256(Originalbytes), MEDIA_NAMESPACE)`: dieselbe Datei ergibt auf jedem Gerät und bei jedem Re-Import (M4) dieselbe ID. `Media.hash` = SHA-256 (hex) der *gespeicherten* Bytes, das ist der Dateiname auf dem Server (Konzept 9.6) und wird dort beim Upload geprüft. Neu optional: `size` (Bytes), `originalName?` (nur für die Anzeige im Editor). Zwei Geräte, die dieselbe Datei unterschiedlich kodieren, haben dieselbe ID und ggf. zwei Hashes; die Zusammenführung pro Feld (M7) wählt einen, der andere Blob wird vom Aufräumjob entfernt.
- **Aufbereitung** in `apps/web/src/media/` (Browser-APIs), reine Teile in `@kartei/core` (`mediaIdFor`, `fitWithin`, `ACCEPTED_IMAGE_TYPES`): Rasterbilder (PNG, JPEG, WebP, GIF, AVIF, HEIC soweit der Browser dekodiert), **kein SVG** (Skript-Risiko). Dekodieren mit `createImageBitmap` (Ausrichtung aus EXIF), längste Kante höchstens 2560 px, immer neu kodieren (entfernt EXIF samt GPS), WebP Qualität 0,85; liefert der Browser kein WebP (Ergebnis-`type` prüfen, Safari), dann JPEG 0,85 bzw. PNG bei Quellen mit Transparenz. Eingabe über 30 MB wird abgelehnt. Hash und Kodierung laufen vor der Dexie-Transaktion (0006).
- **`MediaRepository`** in core, Dexie, Memory: `get(id)`, `getBlob(id)`, `put(meta, blob)` idempotent über `id` (vorhandene ID: nichts überschreiben, vorhandenen Datensatz zurückgeben), `list()`. Kein Löschen in M3; verwaiste Medien räumt ein späterer Job auf (M7), damit kein Bild durch einen Fehler in der Referenzzählung verloren geht.
- **Anzeige.** `useMediaUrls(ids)` lädt Blobs und erzeugt Objekt-URLs, LRU-Cache mit höchstens 100 Einträgen, `revokeObjectURL` beim Verdrängen. `mediaRefs(markdown)` in content liefert die IDs vorab, weil `resolveMedia` synchron bleibt. Fehlender Blob: Platzhalter „Bild fehlt“, nie ein Fehlerzustand der Sitzung.
- Bilder in Markdown-Feldern: Knopf „Bild einfügen“ in Basis- und Lückentext-Editor setzt `![](media:<id>)` an die Cursorposition.

### 9 · Bestehende Daten und Rückwärtsverträglichkeit

- **Keine Datenmigration, keine neue Dexie-Version.** Basis bleibt `type: 'basic'`, `typeVersion: 1`, Felder und Schlüssel `fwd`/`rev` unverändert; `basic.faces` bildet das Verhalten von `cardFaces.ts` exakt nach (Golden-Test mit gespeicherten M2-Notizen). Alle neuen Tabellen gibt es seit Version 1, neue Schemafelder sind optional. Das Image `v0.0.3` (offener Tab) liest die Datenbank weiter: neue Typen zeigt es als Platzhalter, ihren Editor sperrt es („unbekannter Typ“); dafür gibt es seit M1 Tests.
- **Spätere Feldänderungen** eines Typs: Felder sind `looseObject`, neue Felder optional, `typeVersion` steigt nur bei inkompatiblen Änderungen. Migriert wird beim Lesen (`parseFields`), geschrieben wird die neue Version erst beim nächsten Bearbeiten, nie per Massenumschreibung. Ein Client mit älterer Definition (`typeVersion > def.version`) zeigt die Notiz zum Lernen an, sperrt aber das Bearbeiten (`canEdit`), damit er keine neueren Felder sinnwidrig überschreibt.
- Bearbeiten, das Karten entfallen lässt, zeigt vorher eine Bestätigung mit Zahl der Karten, die schon Protokolle haben, und dem Hinweis, dass der Lernstand bei Rückkehr wiederkommt.

### 10 · Editor ohne TipTap in M3

Felder bleiben Markdown-Textfelder mit typbezogener Werkzeugleiste (Lücke, Bild einfügen) und Live-Vorschau. TipTap (Konzept 8) kommt mit Glossar- und Notiz-Links (M8), wenn es Inline-Knoten wirklich braucht. Icons nur über `Icon` aus `@kartei/ui` (Lucide), neue Namen werden einmal gesammelt ergänzt.

## Alternativen

- **Ein Plugin-Objekt mit React-Komponenten in `packages/card-types`** (Konzept 10 wörtlich): bindet Fachlogik an React, verworfen schon in 0005.
- **Positionsbasierte Kartenschlüssel** (`ordinal` als Schlüssel, wie Anki): Löschen der ersten Maske verschöbe den Lernstand aller folgenden Masken auf falsche Felder. Verworfen.
- **Teil-Ergebnisse in `Card.subItems` pflegen:** zweiter Schreibweg neben den Protokollen, Rückgängig und Sync müssten ihn mitführen; zwei Geräte könnten auseinanderlaufen. Aus Protokollen ableiten kostet eine indizierte Abfrage je angezeigter Karte.
- **Konva auch in der Lernansicht:** Canvas ist für Screenreader und Tastatur unsichtbar, größeres Bundle im Lernpfad, schwer in jsdom zu testen. SVG reicht für Anzeige, Antippen und Zoom.
- **Lücken als mdast-Erweiterung (micromark):** sauber, aber viel Code für eine Syntax, die vor dem Parsen eindeutig erkennbar ist. Reine mdast-Suche scheitert am Prototyp-Befund.
- **Automatische Bewertung bei Auswahlfragen:** schneller, aber eine zweite Bewertungslogik neben den Schemata und kein Platz für „richtig geraten“. Empfehlung plus Enter ist fast genauso schnell; als offene Frage an Melli.
- **Medien-ID = Hash der gespeicherten Bytes:** WebP-Kodierung ist je Browser unterschiedlich, derselbe Import ergäbe auf zwei Geräten zwei Medien und doppelte Notiz-Verweise.
- **WebP-Kodierer als WASM** (für Safari): rund 300 KB zusätzlich; JPEG-Ausweichweg genügt, erst bei Bedarf nachrüsten.
- **TipTap schon in M3:** großer Aufwand (Markdown hin und zurück, eigene Knoten) ohne Nutzen, solange es keine Glossar-Links gibt.

## Folgen

- `cardFaces.ts` fällt weg, die Lernansicht kennt keinen Kartentyp mehr. Neue Typen (v0.2 Freitext, Erklärkarte) brauchen nur Definition und Ansicht.
- Moduswechsel und Gruppieren sind für den Lernstand folgenreich; Editor-Warnung und Tests auf Schlüsselstabilität (Eigenschaftstests: Ändern von Text, Antwort, Form, Reihenfolge ändert keine Schlüssel) sind Pflicht.
- Je angezeigter Karte eine zusätzliche Abfrage `listByCard` (Index `[cardId+at]`), vernachlässigbar.
- Neue Abhängigkeiten: `konva`, `react-konva` (MIT) nur in `apps/web` und nur im Editor-Chunk. Keine Server-Änderung, keine neue Umgebungsvariable, RAM-Budget des Servers unberührt.
- M4 (`.lernpaket`, Anki) baut auf `fieldsSchema` (JSON Schema), den Schlüsselregeln, `mediaIds` und `mediaIdFor` auf; Anki-Bildverdeckung (`image-occlusion:rect:left=…`) nutzt ebenfalls relative Koordinaten.
- M7: Medien-Upload nutzt `hash`, Zusammenführung von `Media` pro Feld; Hervorhebungen und Rückgängig folgen automatisch aus `effectiveLogs`.
- Ohne `navigator.storage.persist()` (M4) kann Safari Daten einer nicht installierten Web-App nach sieben Tagen ohne Nutzung löschen; Bilder machen den Verlust spürbarer. Bis M4 Hinweis an Melli: App vom Home-Bildschirm nutzen.
- `docs/kartentypen.md` beschreibt Felder, Schlüssel und Modi je Typ (Format-Doku für Pipeline und M4).

## Nachtrag (C8): Ebenen in unterbrochenen Sitzungen

- Eine fortgesetzte Sitzung behält die beim Start gespeicherten `tiers` (aus dem Snapshot). Ändert sich `showTier` während der Unterbrechung, fällt keine Karte der Sitzung heraus; die neue Einstellung gilt erst für die nächste neue Sitzung. Die Prüfung auf noch vorhandene Karten beim Fortsetzen ignoriert die Ebene.
- Fehlt `tiers` im Snapshot (Sitzung aus der Zeit vor M3) oder enthält es nur unbekannte Werte, gelten beide Ebenen; eine leere Liste wird nie übernommen.
- Lernkarten einer ausgeblendeten Ebene bleiben unbegrenzt überfällig (Annahme, siehe `docs/brain/offene-fragen.md`).

## Nachtrag (C3): offene Punkte für M7

- `media.put` auf eine weich gelöschte ID liefert den vorhandenen, gelöschten Datensatz unverändert zurück (idempotent über `id`); `media.get` blendet ihn aus. In M3 gibt es kein Löschen von Medien, der Fall tritt also erst mit Aufräumjob und Sync (M7) auf. Dort entscheiden: Wiederherstellen (`deletedAt` zurücksetzen) oder neue Kodierung ablehnen.
- Der Kern kennt kein DOM: `MediaRepository` nimmt und liefert das minimale `BlobLike` (`size`, `type`, `arrayBuffer()`); Dexie und Web verwenden echte `Blob`s.

## Nachtrag: Antworten Melli

Mellis Antworten ersetzen die Annahmen aus `docs/brain/offene-fragen.md`:

- **Bildverdeckung „Erkunden“:** Markierte Felder (nicht gewusst) empfehlen „Nochmal“ (`onReveal({ suggested: 'fail' })`, sobald mindestens ein Feld markiert ist, sonst keine Empfehlung; spätere Änderungen der Markierung aktualisieren sie). Die Bewertung bleibt bei Melli.
- **Fehlerrunde der Bildverdeckung:** Alle Felder sind verdeckt; frühere Fehler bleiben dezent hervorgehoben. `initialExplore` hat deshalb keine Parameter für Modus und Vormarkierungen mehr.
- **Lückentext „alle in einer Karte“:** Lücken lassen sich einzeln aufdecken (Tippen, Tab, Enter). `@kartei/content` bekam dafür `RenderOptions.cloze.revealed` und `data-cloze-index` (nur in diesem Modus, die übrige Ausgabe bleibt gleich). Neu: `CardTypeView.usesReview(card)`, damit nur die Karte `all` die eigene Ansicht nutzt, `c<N>` bleiben in der Textansicht.
- **Bewertungsschema:** `DEFAULT_SETTINGS.ratingScheme` ist `binary` (2 Tasten). Gespeicherte Werte ändern wir nicht; Presets, die den Schlüssel nie gesetzt hatten, folgen aber dem neuen Standard. Vier Tasten und fünf Stufen bleiben pro Preset wählbar.
- **Fehlerrunde beenden:** Geht jederzeit über „Zurück“. Der Snapshot hält die Fehlerliste, die Sitzung wird als unterbrochen angeboten und zählt für „Nur Fehler“ (Abnahmeszenario 4); dazu war keine Änderung nötig.

## Nachtrag: Links an Quellen

- `Source` hat ein optionales Feld `url`, genauso die Quelle im `.lernpaket`. Es ist eine Erweiterung ohne Migration: Ältere Fassungen der App behalten das Feld beim Sync und beim Import als unbekanntes Feld.
- Belege unter der Karte, im Glossar und im Text (`[KÜRZEL 12]`) werden damit zu Links, die in einem neuen Tab öffnen. Ohne Link bleiben sie Text.
- Quellen kommen auch aus fremden Paketen. `webUrl` in `apps/web/src/sources` lässt deshalb nur `http` und `https` ohne Benutzernamen zu und prüft beim Anzeigen, nicht nur beim Speichern. Eine abgelehnte Adresse macht den Import nicht ungültig, der Beleg bleibt dann Text. Der Hinweistext am Link nennt den Host, die Seite erfährt über `noreferrer` nicht, woher der Aufruf kommt.
- Ein Sprung zur Seite im PDF ist nicht dabei, weil er nicht in jedem Betrachter funktioniert.

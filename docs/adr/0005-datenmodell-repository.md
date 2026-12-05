# 0005 · Datenmodell, IDs, Preset-Vererbung und Repository-Schnittstellen

Status: angenommen (2026-12-05, mit Nachträgen aus M1)
Datum: 2026-12-05
Betrifft: `packages/core`, `packages/card-types`, Konzept 3, 4.1, 4.3, 5, 6, 9.5, 10

## Kontext

M1 braucht Stapel, Presets, Notizen, Karten und Protokolle lokal. Das Modell muss ab M7 pro Feld syncbar sein (HLC, Tombstones), Importe (M3) idempotent über `id`/`externalId`, und die Speicherung später gegen SQLite austauschbar. Konzept 5 ist eine Skizze; einige Punkte (Vererbung, Positionen, Karten-IDs) lässt sie offen.

## Entscheidung

**Schemas.** Alle Entitäten aus Konzept 5 als Zod-4-Schemas in `packages/core/src/schema/`, Typen per `z.infer`, JSON Schema per `z.toJSONSchema` (Export ab M3 über `packages/format`). Gespeicherte Objekte werden mit `z.looseObject` gelesen, unbekannte Felder bleiben erhalten (Vorwärtsverträglichkeit, Konzept 6).

| In M1 benutzt                                                                                 | Nur Schema                                                                                                                  |
| --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `Deck`, `Preset`/`PresetSettings`, `Note`, `Card`/`CardSchedule`, `ReviewLog`, `UserSettings` | `Source`, `SourceRef`, `Link`, `Glossary` (neu, fehlt in Konzept 5), `GlossaryEntry`, `Exam`, `DayPlan` (mit `id`), `Media` |

**IDs.** `Id` = beliebige UUID (`z.uuid()`), neu erzeugt als UUIDv7 (`uuid` v14, `newId()`). Ausnahme **Karten-ID**: deterministisch `uuidv5(name = key ?? String(ordinal), namespace = noteId)`. Zwei Geräte, die offline dieselbe Lücke anlegen, erzeugen so dieselbe Karte statt Duplikate; eine gelöschte und wieder angelegte Lücke findet ihre Protokolle wieder.

**Zeit.** Zeitpunkte als ISO-8601-UTC-Strings mit Millisekunden (`2026-12-05T10:00:00.000Z`, lexikografisch sortierbar). Lerntage als `YYYY-MM-DD`.

**Sync-Vorbereitung.** Jede bearbeitbare Entität trägt `createdAt`, `updatedAt`, `deletedAt: string | null` (weiches Löschen, nie hartes Löschen in M1). `ReviewLog` ist unveränderlich und hat nur `id` und `at` (bewusste Abweichung von „alle Objekte tragen updatedAt/deletedAt“). Per-Feld-HLCs werden in M1 **nicht** gespeichert: vor dem ersten Sync gibt es nur ein Gerät, M7 initialisiert alle Feld-Uhren per lokaler Migration aus `updatedAt`. Damit das in einem Punkt nachrüstbar ist, schreibt jeder Code ausschließlich über Repository-Methoden mit **Patches** (geänderte Felder), nie über ganze Objekte. `deviceId` (UUIDv7) entsteht beim ersten Start und liegt lokal.

**Abweichungen von Konzept 5.**

- `Deck.presetId: Id | null` (null = vom Elternstapel erben), `Deck.overrides?: Partial<PresetSettings>`.
- `position` bei Stapel und Karte ist ein **String** (fraktionaler Index, Paket `fractional-indexing`), Sortierung nach `(position, id)` per Code-Unit-Vergleich (`<`, nie `localeCompare`). Umsortieren ändert ein Feld eines Objekts statt aller Geschwister; gleiche Schlüssel nach Sync werden beim nächsten Umsortieren neu vergeben.
- `Note` bekommt `extra?: string` (Zusatzinfo nach dem Aufdecken) und `annotation?: string` (eigene Anmerkung), Konzept 4.3 „allgemeine Kartenfelder“.
- `Card.fsrs` heißt `CardSchedule` und enthält zusätzlich `scheduledDays`, `learningStep`, `status` (siehe 0007). `Card` hat kein `deckId`, Stapel kommt über die Notiz.
- `UserSettings` (Singleton): `dayStartHour` (Standard 4), `timezone: string | null` (null = Gerätezone), `defaultPresetId: Id | null`.

**Preset-Vererbung** als reine Funktion in `packages/core/src/presets.ts`:

```ts
const DEFAULT_SETTINGS: PresetSettings;            // vollständig, im Code
resolveSettings(deckId: Id, decks: ReadonlyMap<Id, Deck>, presets: ReadonlyMap<Id, Preset>,
                defaultPresetId: Id | null): PresetSettings;
resolveAllSettings(...): Map<Id, PresetSettings>;  // ein Durchlauf für den ganzen Baum
```

`Preset.settings` ist `Partial<PresetSettings>`. Auflösung: Basis = `DEFAULT_SETTINGS` ⊕ Standard-Preset. Dann für jeden Stapel von der Wurzel bis zum Ziel: hat er `presetId`, ersetzt dessen Preset die bisherige Basis (über `DEFAULT_SETTINGS` gelegt), danach werden seine `overrides` flach pro Schlüssel darübergelegt (Arrays und `timer` als Ganzes). Fehlende Presets und Eltern gelten als nicht vorhanden, nie als Fehler. **Zyklen** im Baum (nach Sync möglich) und Waisen werden in `buildDeckTree` als Wurzeln behandelt; `moveDeck` verbietet das Ablegen im eigenen Teilbaum.

**Kartentyp-Plugins.** Konzept 10 trennt sich in zwei Teile, weil `packages/*` keine UI kennen:

- `CardTypeDefinition<F>` in `@kartei/card-types` (rein): `id`, `version`, `labelKey` (i18n-Schlüssel statt `label`), `fieldsSchema`, `emptyFields()`, `generateCards(fields): { ordinal: number; key: string }[]`, `summary(fields): string`, `migrate?`, später `grade?`, `toAnki?`, `fromAnki?`.
- `CardTypeView<F>` (`Editor`, `Review`) in `apps/web/src/card-types/<id>/`.
  Unbekannter `type` (z. B. von neuerem Client) bleibt gespeichert und wird als Platzhalter angezeigt.

**Repository-Schnittstellen** in `packages/core/src/repository.ts`, nur `Promise`s und Core-Typen, keine Dexie-Typen. Atomare Fachoperationen statt generischer Transaktionen:

```ts
interface Subscribable<T> {
  subscribe(o: { next(v: T): void; error?(e: unknown): void }): { unsubscribe(): void };
}
interface KarteiStore {
  decks: DeckRepository;
  presets: PresetRepository;
  notes: NoteRepository;
  cards: CardRepository;
  reviews: ReviewLogRepository;
  settings: SettingsRepository;
  live<T>(query: () => Promise<T>): Subscribable<T>; // reaktiv, auch über Tabs
  close(): void;
}
```

Methoden (Details im Plan): `create`, `get`, `list`, `update(id, patch)`, `softDelete(id)` (Stapel: kaskadiert auf Unterstapel, Notizen, Karten in einer Transaktion), `notes.create(note, cardSpecs)`, `notes.update(id, patch, cardSpecs)` (Karten abgleichen: neue anlegen, entfallene weich löschen, wieder auftauchende zurückholen), `reviews.record(log, after, expectedBefore)`. Geprüft wird beim Schreiben mit Zod, nicht beim Lesen.

**Nachtrag (Review A2).**

- `decks.move(id, parentId, position)` ist bis M7 Last-Writer-Wins: Zwei Geräte, die offline denselben Stapel verschieben, überschreiben sich gegenseitig; Zyklen, die dabei entstehen können, fängt `buildDeckTree` ab (Wurzeln).
- `reviews.record` vergleicht `expectedBefore` mit dem gespeicherten Lernstand über `scheduleEquals` (alle bekannten `CardSchedule`-Felder, unbekannte ignoriert) und hängt das Protokoll **immer** an (Protokolle sind die Quelle der Wahrheit). Bei Abweichung bleibt nur der Kartenzustand unverändert (`'stale'`), der Aufrufer rechnet aus allen Protokollen neu und setzt ihn mit `cards.setSchedule`.
- Vertragstests für Speicher-Implementierungen: `describeKarteiStoreContract` aus `@kartei/core/testing` (mit Referenz-`createMemoryStore`).

**Medien in M1.** Nur Schema `Media` und Dexie-Tabellen (`media`, `mediaBlobs`), keine Oberfläche. `packages/content` bekommt einen Resolver-Haken für `media:<id>`.

**Nachtrag (Review A1).**

- `DayPlan.id` ist deterministisch: `dayPlanIdFor(date)` = UUIDv5(Datum, fester Namespace). Zwei Geräte, die offline denselben Tag planen, erzeugen dieselbe ID statt Duplikate. Der Server nutzt ab M7 `(user_id, id)` als Schlüssel, weil deterministische IDs nur pro Konto eindeutig sind.
- `ReviewLog.kind` ist ein offener String (Standard `'review'`, bekannte Werte in `KNOWN_REVIEW_KINDS`: `review`, `manual`, `reset`; Protokollarten aus 0007). Unbekannte Arten (von neueren Clients) werden bei der Neuberechnung übersprungen und unverändert erhalten. `Deck.archived` (Standard `false`) und `Glossary.defaultSourceId` (optional) sind neu.
- Alle verschachtelten Objekte sind ebenfalls `looseObject`; `Link.to` verlangt mindestens ein Ziel. Zeitpunkte und Lerntage werden als echte Kalenderdaten geprüft (nur UTC, genau drei Millisekundenstellen).

## Alternativen

- Per-Feld-HLC schon in M1 speichern: kostet jede Schreiboperation, bringt ohne zweites Gerät keinen Informationsgewinn.
- Zufällige Karten-IDs mit Deduplizierung über `(noteId, ordinal)` beim Sync: Sonderregel im Merge, Protokolle hängen an zwei IDs.
- `position: number` (Gleitkomma-Mitte): Genauigkeit nach etwa 50 Einfügungen an derselben Stelle erschöpft, dann Umnummerieren vieler Objekte.
- `deckId` an der Karte (Index nach Stapel und Fälligkeit): schneller, aber ein zweites, auseinanderlaufendes Feld im Sync. Erst einführen (nur lokal, abgeleitet), wenn Messungen es verlangen.
- React-Komponenten im Plugin-Paket: widerspricht der Regel „Fachlogik ohne UI“.

## Folgen

- Import (M3) muss Paket-IDs, die keine UUID sind, auf UUIDs abbilden (Vorschlag: UUIDv5 aus `externalId`), eigenes ADR dort.
- M7 braucht eine lokale Migration „Feld-Uhren aus `updatedAt`“ und eine erste Voll-Übertragung statt Ausgangswarteschlangen-Historie.
- Konzept 5 sollte bei Gelegenheit an `presetId | null`, `position: string`, `extra`, `annotation`, `Glossary` angeglichen werden.

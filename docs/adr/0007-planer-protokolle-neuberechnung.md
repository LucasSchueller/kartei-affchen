# 0007 · Planer, Protokolle als Quelle der Wahrheit, deterministische Neuberechnung

Status: angenommen (2026-12-05, mit Nachträgen aus M1)
Datum: 2026-12-05
Betrifft: `packages/scheduler`, `packages/core` (`ReviewLog`, `CardSchedule`), Konzept 4.8, 9.5

## Kontext

Konzept 9.5: Der Kartenzustand wird im Client aus den Protokollen neu berechnet (Reihenfolge Zeitpunkt, dann ID), die Intervallstreuung muss deterministisch sein. M1-Abschlusskriterium: neu berechneter Zustand == beim Lernen gespeicherter Zustand.

Geprüft am 2026-12-05 (`pnpm view`, Prototyp unter Node 22): `ts-fsrs` 6.0.1 ist ein Umbau (srs-kit, Middleware, `DefaultScheduler` asynchron, Standardmodell **FSRS-7**). Der Fuzz-Zufall wird dort aus `cardId + reps` geseedet (FNV-1a plus Mulberry32). `engines.node` ist `>=24`, läuft aber unter Node 22 (nur pnpm-Warnung). Prototyp-Ergebnis: Faltung von `review()` ab einer frischen Karte mit festem Startzeitpunkt, `Reschedule.reschedule()` und der live gelernte Zustand sind bitgleich, auch nach JSON-Rundreise; `preview()` liefert für jede Note genau das Ergebnis von `review()`; andere Karten-ID ergibt anderes Fälligkeitsdatum. Die Tagesdifferenz rechnet ts-fsrs in UTC-Kalendertagen, also unabhängig von der Gerätezeitzone.

## Entscheidung

**Bibliothek.** `ts-fsrs` **exakt** `6.0.1` (ohne `^`), Modell ausdrücklich `version: 'FSRS-6'` (Konzept 4.8, Anki-kompatible Gewichte). Ein Update von ts-fsrs ist eine bewusste Entscheidung: Golden-Test-Vektoren (`packages/scheduler/src/fixtures/golden.json`, Protokolle → erwarteter Zustand) schlagen bei Abweichung fehl, danach werden alle Karten neu berechnet und die Adapter-Version erhöht.

**Fuzz.** Eingebauter Seed von ts-fsrs `cardId + reps` (Abweichung vom Konzept-Wortlaut „Karten-ID und Protokoll-ID“). `reps` folgt eindeutig aus der sortierten Protokollliste, damit gleich deterministisch; Vorteil: die Vorschau auf den Bewertungsknöpfen zeigt genau das spätere Intervall, kein eigener Zufallsgenerator. `enableFuzz: true`.

**Protokoll.** `ReviewLog` (Core-Schema): `id`, `cardId`, `at`, `rating: 1|2|3|4` (FSRS-Note; Umrechnung aus `ratingScheme` ab M2), `durationMs`, `mode`, `countedForFsrs`, `failedSubItems?`, `fsrsBefore`, `fsrsAfter` (je `CardSchedule`), `deviceId`, und neu `scheduler: SchedulerSnapshot`:

```ts
type SchedulerSnapshot = {
  model: 'FSRS-6';
  adapter: 1;
  desiredRetention: number;
  learningSteps: string[];
  relearningSteps: string[];
  maximumInterval: number;
  enableFuzz: boolean;
  weightsId: string | null;
}; // null = Standardgewichte
```

Jedes Protokoll wird mit den Einstellungen nachgerechnet, die beim Lernen galten. Ändert Melli die Behaltensquote, wirkt das ab der nächsten Bewertung, wie in Anki ohne „Umplanen“. Optimierte Gewichte (später) liegen als unveränderliche Datensätze mit Inhalts-Hash als ID, das Protokoll verweist nur darauf.

**`CardSchedule`** = ts-fsrs-Karte ohne `cardId`, Zeiten als ISO-Strings: `due`, `lastReview | null`, `stability`, `difficulty`, `state 0..3`, `status 'new'|'learning'|'review'`, `reps`, `lapses`, `scheduledDays`, `learningStep`. Eine nie gelernte Karte hat genau `initialSchedule()` (fester `due = 2000-01-01T00:00:00.000Z`), unabhängig vom Anlagedatum; neue Karten werden nach `position` gezogen, nicht nach `due`.

**Neuberechnung** (`recomputeSchedule(cardId, logs)`): nur `countedForFsrs`-Protokolle, sortiert nach `(at, id)`, Start `newCard({ now: EPOCH, cardId })`, je Protokoll `review({ card, grade: rating, now: at })` mit dem Scheduler aus `log.scheduler` (Instanzen per Snapshot-Schlüssel zwischengespeichert). Ohne Protokolle: `initialSchedule()`. Gleichheit heißt tiefe Gleichheit der gespeicherten Struktur.

**Lerntag und Fälligkeit** (außerhalb der Neuberechnung, Gerätezone darf hier einfließen): `studyDay(instant, { timezone, dayStartHour })` über `Intl.DateTimeFormat` (Ortszeit ermitteln, vor `dayStartHour` gilt der Vortag, DST-fest, kein Temporal nötig). Fällig ist eine Karte mit `scheduledDays === 0` (Lernschritte), wenn `due <= now`, sonst, wenn `studyDay(due) <= heute`. So wird eine Karte „in 3 Tagen“ am Morgen des dritten Lerntags fällig und nicht erst zur Uhrzeit der letzten Bewertung.

**Tageslimits** (`newPerDay`, `reviewLimitPerDay` aus dem aufgelösten Preset) als reine Funktion: Zählung aus den Protokollen des aktuellen Lerntags (`fsrsBefore.state === 0` → neu, `=== 2` → Wiederholung), Zuordnung über den heutigen Stapel der Karte, Limit eines Stapels gilt für seinen Teilbaum. Eine Karte aus Stapel D darf gezogen werden, wenn jeder Stapel von D bis zum gewählten Lernstapel noch Kontingent hat (wie Anki v3). Lernschritt-Karten zählen nicht gegen Limits.

## Alternativen

- FSRS-7 (ts-fsrs-Standard): neuer, aber Gewichte nicht mit Anki-FSRS-6 austauschbar, Konzept nennt FSRS-6. Wechsel später per Neuberechnung aus vollständiger Historie möglich.
- Eigenes RNG mit Seed aus Protokoll-ID über `createSchedulerFuzzingMiddleware({ rng })`: der Seed-String enthält nur Karten-ID und `reps`, die Protokoll-ID käme nur über einen Kunstgriff hinein, und die Vorschau bräuchte eine vorab vergebene Protokoll-ID.
- ts-fsrs 5.x (alte API): veraltet, eigener Seed nur über interne Strategien.
- Nachrechnen immer mit aktuellen Einstellungen: Abschlusskriterium wäre nach jeder Einstellungsänderung verletzt, und Geräte mit unterschiedlichem Sync-Stand rechneten verschieden.
- Zeitzonen-abhängige Chronologie (`temporalInstantChrono`): Ergebnis hinge von der Gerätezone ab, Temporal fehlt in Node 22.

## Folgen

- `Math.exp`/`Math.pow` sind in JavaScript-Engines nicht zwingend bitgleich (V8 vs. JavaScriptCore auf dem iPad). ts-fsrs rundet auf 8 Stellen, Abweichungen sind selten und betreffen nur die Anzeige eines Geräts, nie Protokolle. Ab M7 laufen die Golden-Vektoren zusätzlich in Playwright mit WebKit.
- Rückgängig machen einer Bewertung, Zurücksetzen und manuelles Umplanen brauchen eigene Protokollarten (z. B. `kind: 'reset'`, Rating `Manual`), Entscheidung in M2.
- `ReviewLog.kind` ist ein offener String (0005): Die Neuberechnung überspringt unbekannte Arten und lässt solche Protokolle unverändert erhalten.
- Leech-Erkennung, Tagesbudget in Minuten, Dienstplan und Prüfungen bauen auf diesen Funktionen auf (M2, M6).

## Nachtrag 2026-12-25: Lernstand zurücksetzen

- `kind: 'reset'` verwirft alle Bewertungen bis einschließlich seiner Position in der Reihenfolge `(at, id)`. Der Verlauf bleibt erhalten, Statistik und Tageslimits zählen den Reset nicht.
- Der Reset behält seine echte Uhrzeit. Bewertungen mit späterem Zeitpunkt, die beim Zurücksetzen schon da waren (vorgehende Uhr), stehen in `discards`. Den Reset hinter sie zu schieben hätte alle echten Bewertungen bis dahin verschluckt. Ein in `discards` genannter früherer Reset zählt selbst auch nicht mehr.
- Bekannte Grenze: Setzt ein Gerät mit vorgehender Uhr eine Karte zurück, zählen Bewertungen anderer Geräte erst ab dieser Uhrzeit. Ein weiterer Reset hebt das auf.
- Ältere App-Versionen speichern den Reset, wenden ihn aber nicht an. Nach dem Update nimmt der lokale Speicher betroffene Karten einmalig in die Neuberechnung auf. Dafür genügt ein Merker, das Datenbankschema bleibt gleich und ein Rollback möglich.

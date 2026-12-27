# 0008 · Sitzungs-Engine: Zustandsmaschine, Fehlerrunden, Wiederaufnahme, Rückgängig, Bewertungsschemata

Status: vorgeschlagen
Datum: 2026-12-05
Betrifft: `packages/session`, `packages/core` (Schemas, Repository), `packages/scheduler` (Neuberechnung, Tageszählung), `packages/storage-dexie` (Version 3), `apps/web` (Lernansicht, Einstellungen), Konzept 4.2, 4.8, 12 (Szenarien 1 bis 5)

## Kontext

M1 hat eine minimale Lernsitzung in `apps/web/src/study/` (`queue.ts` baut die Warteschlange „fällig“, `studyStore.ts` hält Zustand und schreibt Protokolle). Fachlogik in der App widerspricht der Regel „Fachlogik in `packages/*`“, und die drei Achsen aus Konzept 4.2 fehlen. Das Preset-Schema (`PresetSettingsSchema`) enthält die Achsen schon als Felder (`selection`, `order`, `subdeckMode`, `failedHandling`, `failedAfterN`, `learningSteps`, `maxRetryRounds`, `offScheduleRunsAffectFsrs`, `resumeInterrupted`, `ratingScheme`), aber ohne Semantik. ADR 0007 hat Rückgängig und eigene Protokollarten an M2 verwiesen. Aus dem M1-Review: `reviews.record` wirft bei gelöschter Karte, `binary`/`confidence5` sind Platzhalter, `treeMoves.ts` gehört nach `packages/core`.

Randbedingungen: offline zuerst (Regel 5), Protokolle sind unveränderlich und die Quelle der Wahrheit (0005, 0007), ab M7 werden Protokolle als Vereinigungsmenge synchronisiert, deterministische Neuberechnung muss auf allen Geräten gleich sein.

## Entscheidung

### 1 · Aufbau

`packages/session` hat drei Schichten, nur die äußerste kennt den Speicher:

1. **Planer** (`plan.ts`, rein): Auswahl und Reihenfolge, ergibt einen `SessionPlan` (geordnete Karten-IDs des ersten Durchgangs, Stapel je Karte, Seed). Übernimmt `buildQueue`, `deckCounts`, `loadStudyContext` aus `apps/web/src/study/queue.ts`.
2. **Engine** (`engine.ts`, rein, synchron): `Session = { plan, config, events }`, der Zustand ist `replay(plan, config, events)`, eine Faltung über Ereignisse. Keine Uhr, kein Zufall, kein FSRS in der Engine: Zeitpunkte kommen mit den Ereignissen, der Zufall nur über den Seed im Plan. Gleiche Eingabe ergibt bitgleichen Zustand.
3. **Controller** (`controller.ts`, asynchron, frameworkfrei, Vertrag von `useSyncExternalStore`): lädt Daten über `KarteiStore`, ruft den Planer, berechnet FSRS (`@kartei/scheduler`), schreibt Protokolle und den Sitzungsstand, reicht Ereignisse an die Engine. Uhr (`clock: () => Date`) und Zufallsquelle (`random: () => number`, nur für den Seed) werden injiziert. `apps/web/src/study/studyStore.ts` entfällt.

Ereignisse der Engine: `rate { cardId, logId, failed, at }`, `remove { cardIds, at }` (Karte gelöscht oder nicht mehr im Teilbaum), `tick { at }` (Wartezeit der Lernschritte), `end { at }`. Rückgängig ist kein Ereignis, sondern entfernt das letzte `rate` und alle späteren `tick` und `end` aus der Liste (`remove` bleibt), danach wird neu gefaltet. Der Seed ist eine 32-Bit-Zahl, PRNG Mulberry32 im Paket (keine Abhängigkeit), Mischen per Fisher-Yates.

### 2 · Achsen und ihre Semantik

Die Einstellungen der Sitzung kommen aus dem **aufgelösten Preset des Stapels, auf dem die Sitzung gestartet wird** (Wurzel der Sitzung). Pro Karte gelten weiter die Einstellungen ihres eigenen Stapels für FSRS (`desiredRetention`, Schritte, Snapshot nach 0007) und die Tageslimits jedes Stapels im Pfad (0007).

**Auswahl.**

- `due`: wie M1 (fällig nach `isDue`, Lernschritt-Karten, neue Karten bis Tageslimit, `mayTake` pro Stapel im Pfad). Nur hier gelten Tageslimits.
- `all`: alle nicht gelöschten Karten im Teilbaum, ohne Limits.
- `mistakes`: `mistakesScope: 'lastRun'` = Karten, die in der zuletzt beendeten oder abgebrochenen Sitzung dieses Wurzelstapels mindestens einmal falsch waren (aus dem Sitzungsdatensatz, siehe 4); `'days'` = Karten mit mindestens einem wirksamen Protokoll mit Note 1 in den letzten `mistakesDays` Lerntagen.
- `filter`: strukturierter Filter `SessionFilter { tags?: string[]; tiers?: Tier[]; cardTypes?: string[] }` (UND zwischen Feldern, ODER innerhalb). Die Volltextsuche kommt später und ersetzt den Filter nicht, sie ergänzt ihn um `query?`.

**Reihenfolge und Unterstapel.** Gruppen sind die Stapel des Teilbaums in Vorordnung (eigene Karten eines Stapels vor seinen Unterstapeln, Geschwister nach `(position, id)`), Karten in einer Gruppe nach `(position, id)` (Code-Unit-Vergleich, 0005).

| `order`       | `subdeckMode: 'sequential'`                                                                                       | `subdeckMode: 'mixed'`                                                                                                                                      |
| ------------- | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fixed`       | Gruppen nacheinander, Karten in fester Reihenfolge                                                                | Rundlauf über die Gruppen (je eine Karte, erschöpfte Gruppen fallen heraus)                                                                                 |
| `random`      | Gruppen nacheinander, jede Gruppe gemischt                                                                        | alle Karten gemeinsam gemischt                                                                                                                              |
| `due`         | wie M1: Lernschritt-Karten nach `due`, dann Wiederholungen nach `due`, dann neue nach Position, jeweils je Gruppe | eine gemeinsame Sortierung nach Fälligkeit über alle Gruppen (kein Rundlauf; Schlüssel liefert der Planer, Gleichstand nach Gruppen- und Kartenreihenfolge) |
| `interleaved` | wie `fixed` + `mixed` (bleibt als Wert erhalten, ist ein Kurzname)                                                | wie `fixed` + `mixed`                                                                                                                                       |

Szenario 1 und 3 folgen daraus direkt. Neu öffnen erzeugt einen neuen Plan, also wieder A, B, C, D, E bzw. einen neuen Seed bei `random` (Szenario 2).

**Umgang mit Fehlern.** „Falsch“ heißt: FSRS-Note 1 nach Abbildung des Bewertungsschemas (Abschnitt 6).

- `endOfRun`: Fehler eines Durchgangs sammeln sich in `retry` (Reihenfolge des Auftretens). Ist der Durchgang leer und `retry` nicht, beginnt Runde `round + 1` mit genau diesen Karten; bei `order: 'random'` gemischt mit Seed `hash(seed, round)`. Abbruch, wenn `round` die Höchstzahl erreicht hat.
- `afterNCards`: die Karte wird an Index `min(N, Restlänge)` der verbleibenden Warteschlange eingefügt (`failedAfterN`, Standard 5).
- `learningSteps`: sitzungslokale Schritte aus `learningSteps` (Standard `['1m', '10m']`, Anki-Semantik): falsch → Wartezeit `steps[0]`; richtig in einer Wiederholung mit weiteren Schritten → nächster Schritt; nach dem letzten Schritt fertig. Wartende Karten kommen zurück, sobald `dueAt <= at` eines beliebigen Ereignisses mit Zeitpunkt (`tick`, `rate`, `remove`); sie werden hinter der nächsten Karte der Warteschlange eingefügt (Index 1, nach `dueAt` sortiert), nie vor ihr, damit die angezeigte Karte nicht wechselt; ist die Warteschlange leer, wird die Karte sofort aktuell. Wird nur noch gewartet, ist der Status `waiting` mit `nextDueAt`. Die Engine rechnet die Zeit selbst aus den Schritten, unabhängig davon, ob FSRS zählt.
- `none`: keine Wiederholung in der Sitzung.

**Höchstzahl Runden** `maxRetryRounds`: bei `endOfRun` Zahl der Fehlerrunden, bei `afterNCards` und `learningSteps` Zahl der Wiederholungen pro Karte. Fehlt der Wert, gilt: unbegrenzt, bis alles gekonnt ist (Mellis Wunsch); die Sitzung lässt sich jederzeit beenden. `0` bedeutet keine Wiederholung.

**Zählt für FSRS.** `mode` des Protokolls: erster Durchgang `scheduled` bei `selection: 'due'`, sonst `offSchedule`; jede Wiederholung in der Sitzung `retryRound`. `countedForFsrs = selection === 'due' || offScheduleRunsAffectFsrs` (Einstellung des Wurzelstapels), gleich für alle Bewertungen der Sitzung. Bei `false` gilt `fsrsAfter = fsrsBefore`, der Kartenzustand wird nicht geschrieben, das Protokoll schon (Szenario 5). Die Reihenfolge des Stapels ändert sich nie durch Bewertungen.

### 3 · Protokolle: neue Felder und Rückgängig

`ReviewLog` bekommt optionale Felder (looseObject, rückwärtsverträglich): `sessionId?: Id`, `answer?: { scheme: string; value: number }` (Rohwert der Taste, für Statistik), `undoes?: Id`. `KNOWN_REVIEW_KINDS` wird um `'undo'` erweitert.

**Rückgängig** hängt ein Protokoll `kind: 'undo'` an, mit `undoes = id` des zurückgenommenen Protokolls, `rating` und `mode` kopiert, `countedForFsrs: false`, `fsrsBefore` = aktueller Zustand, `fsrsAfter` = neu berechneter Zustand. Kein Protokoll wird gelöscht oder geändert. **Wirksame Protokolle** = `kind === 'review'` und nicht Ziel eines `undo`-Protokolls (`effectiveLogs(logs)` in `@kartei/scheduler`). `recomputeSchedule`, `countToday` und die Auswahl `mistakes` arbeiten nur auf wirksamen Protokollen. Der Controller berechnet den Zustand nach dem Rückgängig immer per `recomputeSchedule` (nicht über `fsrsBefore`), weil zwischendurch ein anderer Tab bewertet haben kann, und schreibt ihn über `reviews.record` (Compare-and-set, bei `stale` neu rechnen und `cards.setSchedule`). Undo eines Undo (Wiederholen) gibt es nicht. Rückgängig geht mehrfach hintereinander, solange die Sitzungsansicht offen ist (auch auf dem Abschluss-Bildschirm); nach dem Rückgängig ist die Karte wieder die aktuelle (ein ausdrückliches `end` nach dem zurückgenommenen `rate` wird dabei ebenfalls verworfen, die Sitzung ist dann wieder aktiv).

Das ist eine 2P-Menge im Sinne des Sync (M7): Bewertung und Rücknahme sind je ein unveränderliches Protokoll, jedes Gerät mit beiden Protokollen rechnet dasselbe.

### 4 · Persistenz und Wiederaufnahme

Neue Dexie-Version 3 mit Tabelle `sessions: 'rootDeckId'` (nur Tabelle hinzufügen, keine Datenmigration; älterer Code öffnet die Datenbank weiter, 0006). Ein Datensatz pro Wurzelstapel, nur lokal, wird **nicht** synchronisiert (Fehlerrunde gehört zur Sitzung des Geräts, Konzept 4.2).

Core kennt nur die Hülle: `StoredSessionSchema = looseObject({ rootDeckId, schemaVersion: int ≥ 1, updatedAt })`, Repository `sessions.get(rootDeckId) / put(record) / delete(rootDeckId)`. Den Inhalt prüft `packages/session` mit `SessionSnapshotSchema` (Version 1):

```ts
{ schemaVersion: 1, id: Id /* = sessionId in Protokollen */, rootDeckId, status: 'active' | 'finished',
  studyDay: 'YYYY-MM-DD', startedAt, updatedAt, config: SessionConfig, plan: SessionPlan,
  events: SessionEvent[], failedEver: Id[] }
```

Schreibreihenfolge im Controller: Snapshot beim Start, Protokoll vor Ereignis, Snapshot nach jedem Ereignis (nacheinander, Fehler beim Snapshot verlieren nie eine Bewertung, siehe 0009). **Wiederherstellung** (`restoreSession`): Ereignisse aus dem Snapshot plus Protokolle mit derselben `sessionId`, die dort fehlen (Absturz zwischen Protokoll und Snapshot), minus zurückgenommene; dann Karten entfernen, die gelöscht sind oder nicht mehr im Teilbaum liegen (`remove`-Ereignis, auch aus der Fehlerliste). Geänderte Inhalte werden einfach neu geladen (die Engine hält nur IDs), neu angelegte Karten kommen nicht in die laufende Sitzung. Die `config` bleibt die vom Start, Preset-Änderungen wirken ab der nächsten Sitzung.

Verworfen (neuer Start, nie Fehler) wird ein Snapshot, wenn `schemaVersion` unbekannt oder der Inhalt ungültig ist, `resumeInterrupted` aus ist, oder bei `selection: 'due'` der Lerntag ein anderer ist. Ist `resumeInterrupted` an und ein aktiver Snapshot gültig, zeigt die Lernansicht die Wahl „Weitermachen (Karte 4 von 5)“ oder „Neu beginnen“ (Szenario 4). Ein beendeter Sitzungsdatensatz (`status: 'finished'`, oder durch „Neu beginnen“ abgelöst) bleibt mit `failedEver` stehen und speist `mistakesScope: 'lastRun'`. Zwei Tabs mit demselben Wurzelstapel: der letzte Schreiber gewinnt, Protokolle gehen nicht verloren.

### 5 · Repository-Änderungen

- `reviews.record` gibt `'ok' | 'stale' | 'gone'` zurück und wirft nicht mehr bei gelöschter oder fehlender Karte: Existiert die Karte (auch weich gelöscht), wird das Protokoll angehängt und `'gone'` gemeldet, wenn sie oder ihre Notiz gelöscht ist; existiert sie gar nicht, wird nichts geschrieben und `'gone'` gemeldet. Der Controller entfernt die Karte dann aus der Sitzung.
- `reviews.record` ist **idempotent über `log.id`**: Existiert das Protokoll schon, wird es nicht erneut angehängt (Wiederholen nach einem Schreibfehler).
- `reviews.listBySession(sessionId)` (Dexie-Index `sessionId` in Version 3: `reviewLogs: 'id, cardId, at, [cardId+at], sessionId'`).
- `sessions` wie oben. Vertragstests in `describeKarteiStoreContract`.

### 6 · Bewertungsschemata

`RATING_SCHEMES` in `packages/session`, je Option `{ value, grade, labelKey, key }`:

| Schema        | Tasten (Wert → FSRS-Note)                                             |
| ------------- | --------------------------------------------------------------------- |
| `binary`      | 1 Nicht gewusst → 1, 2 Gewusst → 3                                    |
| `four`        | 1 Nochmal → 1, 2 Schwer → 2, 3 Gut → 3, 4 Einfach → 4                 |
| `confidence5` | 1 Gar nicht → 1, 2 Kaum → 1, 3 Halbwegs → 2, 4 Gut → 3, 5 Perfekt → 4 |

Unbekanntes Schema (neuerer Client) fällt auf `four` zurück. Die Vorschau auf den Knöpfen kommt aus `previewReview` über die Abbildung, bei `countedForFsrs: false` ohne Intervallanzeige. Tastatur: Ziffern 1 bis n, Leertaste deckt auf, `Z` macht rückgängig.

### 7 · Einstellungen (Presets)

Neue optionale Felder in `PresetSettingsSchema` mit Werten in `DEFAULT_SETTINGS` (alte gespeicherte Presets bleiben gültig, Vererbung nach 0005 unverändert): `mistakesScope: 'lastRun' | 'days'` (Standard `'lastRun'`), `mistakesDays` (7), `filter?: SessionFilter`, `failedAfterN` (5), `learningSteps` (`['1m', '10m']`). `maxRetryRounds` bleibt ohne Standard (= unbegrenzt). `sessionConfigFrom(settings)` in `packages/session` erzeugt die eingefrorene `SessionConfig`. Für die Oberfläche liefert core `explainSettings(deckId, …)`: pro Schlüssel Wert und Herkunft (`default`, `preset` mit Stapel, von dem es geerbt wurde, oder `override` mit Stapel).

## Alternativen

- **Engine mit veränderlichem Zustand und Rückgängig-Stapel aus Kopien:** mehr Speicher, Persistenz müsste den Stapel mitschreiben. Die Ereignisfaltung macht Rückgängig, Wiederaufnahme und Tests mit einem Mechanismus ab.
- **Engine ruft FSRS selbst:** `ts-fsrs` ist hier asynchron (0007), die Engine wäre nicht mehr synchron und schwerer zu testen. Die Engine braucht nur „falsch ja/nein“ und Zeitpunkte.
- **Rückgängig durch Löschen des Protokolls:** widerspricht 0005/0007 und bricht den Sync (ein gelöschtes Protokoll käme vom anderen Gerät zurück).
- **Rückgängig als `manual`-Protokoll mit gesetztem Zustand:** würde die Neuberechnung an einen gespeicherten Zustand binden statt an die Protokolle; zwei Geräte rechneten unterschiedlich.
- **Sitzungsstand in `meta` oder `localStorage`:** kein Index, Größenlimit, keine Transaktion mit Dexie. Eine eigene Tabelle ist billig.
- **Sitzung synchronisieren:** Konzept will die Fehlerrunde pro Sitzung; über Geräte fortsetzen ist ein späterer Wunsch, dann eigenes ADR.
- **Fällige Karten in einem Durchgang außer der Reihe immer zählen lassen:** wörtlich widerspricht das Szenario 5; als offene Frage an Melli vorgemerkt.

## Folgen

- Ältere Clients (offener Tab mit M1-Code) kennen `kind: 'undo'` nicht und würden bei einer Neuberechnung die zurückgenommene Bewertung mitzählen. Vor M7 gibt es nur ein Gerät, und die PWA aktualisiert sich beim nächsten Laden; ab M7 verlangt der Sync eine Mindest-Client-Version (dort festhalten).
- Golden-Vektoren aus 0007 bleiben gültig, sie enthalten nur `review`-Protokolle. Neue Vektoren mit `undo` kommen dazu.
- Ein Plan für einen großen Stapel (2 000 Karten) belegt im Snapshot etwa 80 KB IDs; jede Bewertung schreibt den Snapshot neu. Messen in M6; bei Bedarf Ereignisse anhängen statt Snapshot neu schreiben.
- `deckCounts` bleibt teuer (M1-Review), wird nur verlagert, Optimierung vor M4/M6.
- `cardFaces.ts` über die Plugin-Schnittstelle bleibt bei M3.
- Leech-Erkennung (später) kann `failedEver` und wirksame Protokolle nutzen.

### Nachtrag (Review M2-B1)

`reviews.record` mit bereits bekannter `log.id` und **anderem Inhalt** schreibt nichts und wirft `KarteiError('conflict')`; gleicher Inhalt (tiefer Vergleich, `reviewLogEquals`) bleibt idempotent `'ok'`.

### Nachtrag (Review M2-B10)

Die Einstellungsoberfläche (`apps/web/src/presets/`) speichert gültige Eingaben sofort, ohne Speichern-Knopf; ungültige Werte bleiben im Feld und werden nicht geschrieben. Schaltet man am Stapel einen Override für einen ungesetzten Wert ein, startet er mit einem Wert: `maxRetryRounds` mit 3, `filter` mit `{}`. Ein Stapel, dessen Preset gelöscht wurde, wird wie „erben“ behandelt; die Oberfläche zeigt das an und setzt `presetId` bei der nächsten Änderung auf `null`.

### Nachtrag (Review M2-B6, Planer)

* Archivierte Stapel samt Unterstapeln fehlen in Auswahl und Zählern (`deckCounts`, auch in den Zählern der Elternstapel).
* Pausierte Karten fehlen bei `all`, `filter` und `mistakes` (wie bei `due`); zurückgestellte Karten (`buriedUntil`) sind dort enthalten, nur `due` überspringt sie.
* „Letzte N Lerntage“ (`mistakesScope: 'days'`) schließt den heutigen Lerntag ein. Das Fenster kommt aus `config.mistakesDays`; die Option `mistakesDays` von `loadStudyContext` überschreibt es und bestimmt, wie viele Protokolle geladen werden. Fehlt beides, wirft `selectCards` `KarteiError('validation')`.
* `dueKey` für `order: 'due'`: drei Klassen (Lernschritte, Wiederholungen, neue Karten), innerhalb der Klasse nach `due`, neue Karten gleichrangig (Gleichstand nach Gruppen- und Kartenreihenfolge). Bei `sequential` ordnet jede Gruppe für sich.
* `sessionConfigFrom` fällt bei ausschließlich ungültigen `learningSteps` auf den Standard zurück und meldet das über den optionalen Callback `warn` (das Paket hat keine Logger-Abhängigkeit).

### Nachtrag (Review M2-B8, Controller)

* **Fehlerliste und „Nur Fehler“:** Eine unterbrochene (abgebrochene) Sitzung zählt für `mistakesScope: 'lastRun'`: der Controller liest `failedEver` des Sitzungsdatensatzes, egal ob `finished` oder `active`. Eine neue Sitzung erbt die Fehlerliste des Vorlaufs bis zur ersten Bewertung (Feld `inheritedFailed` im Snapshot, unbekannte Felder bleiben erhalten); öffnet man sie und verlässt sie ohne Bewertung, geht die Liste nicht verloren. Das gilt auch, wenn alle Bewertungen zurückgenommen werden, in neuer wie in fortgesetzter Sitzung. „Neu beginnen“ aus dem Wiederaufnahme-Angebot plant mit der aus Snapshot und Protokollen wiederhergestellten Liste, nicht mit dem veralteten Snapshot-Wert.
* **Wiederaufnahme:** Ein Snapshot ohne Bewertung wird nicht angeboten (neuer Plan). Beendete oder verworfene Snapshots werden wie in Abschnitt 4 behandelt.
* **Ausstehendes Speichern (`pending`):** Solange ein Protokoll (Bewertung oder Rückgängig) nicht gespeichert ist, tun `rate`, `undo`, `end`, `restart` und `open` nichts; der Zustand meldet weiter `saveError`. Nur `retrySave` wiederholt dasselbe Protokoll (gleiche `log.id`). Ein Tastendruck bestätigt nie ein Rückgängig und ersetzt nie ein Protokoll.
* Rückgängig einer nicht gezählten Bewertung ändert den Kartenzustand nicht. Eine bei `rate` schon gelöschte Karte erzeugt kein Protokoll, nur ein `remove`.

### Nachtrag (Review M2-B9, Lernansicht)

* **Schnellwahl:** `SessionControllerOptions.selection` (in der Oberfläche `?selection=all|mistakes`, „Ganzer Stapel“ und „Nur Fehler“) ersetzt `selection` der aufgelösten Einstellungen des Wurzelstapels, und zwar nur für neue Pläne dieses Controllers; `countsForFsrs` folgt daraus. Die Wiederaufnahme ignoriert die Schnellwahl: ein gespeicherter Stand wird mit seiner eigenen Konfiguration fortgesetzt. Beginnt man neu (oder gibt es keinen Stand), ersetzt der neue Plan den gespeicherten Stand des Wurzelstapels.
* **Kurze FSRS-Intervalle:** Eine Karte, die nach „Gut“ ein Lernschritt-Intervall von wenigen Minuten bekommt, kehrt nicht in dieselbe Sitzung zurück. Das M1-Verhalten (Karte erscheint nach dem Wartebildschirm erneut) entfällt bewusst; nur `failedHandling: 'learningSteps'` bringt Karten nach einem Fehler zurück. Offene Frage an Lucas und Melli: Ist das für das Lernen mit neuen Karten gewünscht?
* **Ticks und Beenden:** Ein `tick` während einer anderen Operation wird danach nachgeholt; die Oberfläche tickt zusätzlich jede Sekunde, solange die Wartezeit abgelaufen ist. Nach `dispose` schreibt `persist` keinen Snapshot mehr, außer eine bereits laufende Bewertung wird zu Ende gespeichert. `undo` liefert `true` nur, wenn die Rücknahme gespeichert wurde.
* **Ausstehendes Speichern in der Oberfläche:** Verlassen der Lernansicht (Navigation, `beforeunload`) fragt nach, solange ein Speicherfehler offen ist.

### Nachtrag (Mellis Antworten zu Lernschritten, Fehlerrunden und „Nur Fehler“, 2026-12-05)

Die wissenschaftliche Begründung, Quellen und die vollständige Änderungsliste stehen in ADR 0013. Hier steht nur, was sich an diesem ADR ändert (vorgeschlagen, wirksam mit Annahme von 0013):

* **Kurze FSRS-Intervalle (ersetzt den entsprechenden Punkt im Nachtrag M2-B9 für `selection: 'due'`):** Steht eine Karte nach einer gezählten Bewertung in einem FSRS-Lern- oder Wiederlernschritt, der vor Beginn des nächsten Lerntags fällig wird, setzt der Controller `returnAt = fsrsAfter.due` am `rate`-Ereignis, und die Karte kehrt in dieselbe Sitzung zurück. Wo sie einsortiert wird, bestimmt `failedHandling` (`endOfRun`: nächste Runde, `afterNCards`: nach N Karten, `learningSteps`/`none`: nach Zeit). Gezeigt wird sie frühestens bei `returnAt − learnAhead` (Standard 20 Min., wie Ankis Learn-ahead-Limit). Sind nur noch Lernkarten außerhalb dieses Fensters übrig, ist der Status `waiting` mit „Jetzt trotzdem wiederholen“ (`pull`) oder „Für heute beenden“ (`end`). Bei `all`, `mistakes`, `filter` bleibt es beim bisherigen Verhalten (Szenario 1 unverändert).
* **Sitzungslokale Schritte** (`failedHandling: 'learningSteps'`) bekommen ein eigenes Feld `sessionSteps` (Rückfall auf `learningSteps`) und gelten nur noch ohne `returnAt`.
* **Fehlerrunde abbrechen:** Vor jeder Runde ein Zwischenbildschirm („Weiter“ oder „Für heute fertig“ = `end`), dazu das neue Ereignis `dismiss { cardId, at }` („für heute raus“, angeboten nach drei Fehlern derselben Karte in der Sitzung). `dismiss` bleibt beim Rückgängig erhalten, `pull` wird wie `tick` verworfen. Runden bleiben ohne Obergrenze, Kriterium ein richtiger Abruf je Runde.
* **„Nur Fehler“** bleibt `failedEver`: jede Karte, die in der letzten Sitzung mindestens einmal Note 1 bekam, auch wenn sie später gekonnt wurde. Lernschritt-Rückkehrer sind keine Fehler, entlassene Karten (`dismiss`) bleiben in der Liste.
* **Zur Entscheidung durch Lucas und Melli** (0013 Abschnitte 4, 6, 7): Standard `offScheduleRunsAffectFsrs: true`, `ratingScheme: 'binary'`, `failedAfterN: 10`, eigene Reihenfolge für `selection: 'due'` (`orderDue`).

### Nachtrag (Umsetzung ADR 0013)

Umgesetzt in `packages/session`:

* **Ereignisse:** `rate` hat optional `returnAt` (FSRS-Fälligkeit eines Lernschritts, der vor dem nächsten Lerntag endet; gesetzt nur bei `selection: 'due'` und gezählter Bewertung). Neu: `dismiss { cardId, at }` und `pull { at }`. Undo verwirft `tick`, `pull` und `end` nach der zurückgenommenen Bewertung, `remove` und `dismiss` bleiben. Der Snapshot (`schemaVersion` 1) nimmt die Felder optional auf, ein älterer Client verwirft einen Snapshot mit unbekanntem Ereignistyp und beginnt neu.
* **Konfiguration:** `learnAheadMs` (Standard 1 200 000) und `sessionStepsMs` (Rückfall `learningStepsMs`), beide optional. Die Zeitzone der Sitzung steht im Snapshot unter `timezone` (zusätzliches Feld, unbekannte Felder bleiben erhalten) und wird zusammen mit `dayStartHour` an `snapshotFromSettings` übergeben.
* **Zustand:** `failures` (Fehler je Karte), `dismissed`, `pendingSteps`. `progress.done` zählt entlassene Karten mit. `retry` enthält zuerst die Fehler, dann die Lernschritt-Rückkehrer.
* **Regeln:** `maxRetryRounds` begrenzt weiter die Fehler, Lernschritt-Rückkehrer sind ausgenommen. Bei `learningSteps` und `none` wartet die Karte bis `returnAt`, mit leerer Warteschlange wird sie ab `returnAt − learnAhead` gezeigt. Bei `endOfRun` und `afterNCards` liegt die früheste Anzeige bei `returnAt − learnAhead`.
* **Controller:** neue Befehle `pull()`, `dismiss()` (ab drei Fehlern, `canDismiss`) und `continueRound()`, neuer Zustand `roundBreak`; `openFailures` und `openSteps` getrennt. Beim Fortsetzen erscheint der Zwischenbildschirm der laufenden Runde nicht erneut. Eine nur aus Protokollen wiederhergestellte Bewertung trägt kein `returnAt`.

### Nachtrag (Aussetzen, Zurückstellen, `buryRelated`)

* **Neues Ereignis** `setAside { cardId, at, action: 'suspend' | 'bury', until?, previousBuriedUntil? }`: wirkt wie `remove`, wird aber wie eine Bewertung zurückgenommen. `undo` entfernt das letzte `rate` oder `setAside`. Es entsteht kein Protokoll; die Kartenfelder schreibt der Controller vor dem Ereignis, bei einem Speicherfehler wiederholt `retrySave` genau diesen Schreibzugriff. Ein älterer Client verwirft einen Snapshot mit diesem Ereignis und beginnt neu.
* **`buryRelated`** (Einstellung des Stapels der Karte): `buildQueue` plant höchstens eine Karte je Notiz; Lernschritt-Karten werden nie weggelassen, belegen aber ihre Notiz. Weggelassene Karten verbrauchen kein Tageslimit. So passen die Zähler (`deckCounts`) zur Sitzung. Bei der ersten gezählten Bewertung mit Auswahl „fällig“ werden alle übrigen Karten der Notiz zurückgestellt (auch solche außerhalb der Sitzung, damit sie nicht in der nächsten Sitzung desselben Tages erscheinen), außer Karten in Lernschritten, ausgesetzte und in dieser Sitzung schon bewertete. Das `rate`-Ereignis trägt `buried { until, cardIds }`; `undo` hebt das Zurückstellen auf, sofern `buriedUntil` noch den gesetzten Wert hat.
* **Archiv:** archiviert heißt der Stapel oder ein Vorfahre hat `archived` (`archivedDeckIds` in core). Solche Karten fehlen auch in Kartenlisten-Sitzungen und verknüpften Karten.

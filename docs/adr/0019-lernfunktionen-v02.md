# 0019 · Lernfunktionen v0.2: Glossar, Verknüpfungen, Freitext, Prüfungen, Dienstplan, Pomodoro, Statistik

Status: angenommen (2026-12-20)
Datum: 2026-12-20
Betrifft: `packages/core` (Repositories), `packages/storage-dexie` (Version 5), `packages/content`, `packages/glossary`, `packages/links`, `packages/card-types`, `packages/scheduler`, `packages/session`, `packages/stats`, `packages/format`, `apps/web`, ADR 0005, 0006, 0007, 0008, 0010, 0013, 0016, 0017, Konzept 4.3, 4.5, 4.6, 4.8, 4.9, 4.11, 5, 6

## Kontext

Die Schemas `Link`, `Glossary`, `GlossaryEntry`, `Exam` und `DayPlan` existieren seit M1 in `packages/core`, die Dexie-Tabellen `links`, `glossaries`, `glossaryEntries`, `exams`, `dayPlans` seit Version 1. Es fehlen Repositories, Logik und Oberfläche. Der Sync (ADR 0017) führt diese Tabellen schon als `SyncedTable`, verlangt aber, dass jedes neue Repository in seiner Transaktion stempelt. Der Import (ADR 0016) zählt `glossary` und `links` bisher nur.

Das Konzept lässt offen: wie Auto-Verlinkung Begriffe erkennt, wie Rückverweise gespeichert werden, wie Prüfungstermine die Planung beeinflussen, wie der Dienstplan das Budget verteilt, ohne die Neuberechnung aus Protokollen (ADR 0007) zu brechen, und wie die Statistik ihre Zahlen berechnet.

## Entscheidung

### 1 · Repositories und Speicher

Neue Repositories in `KarteiStore`, alle nach dem Muster von `SourceRepository` (`list`, `get`, `create`, `update`, `softDelete`) und alle mit `stamp` aus ADR 0017 in derselben Transaktion:

| Repository | Zusätzliche Abfragen |
| --- | --- |
| `glossaries` | – |
| `glossaryEntries` | `listByGlossary(glossaryId)`, `listByGlossaries(ids)` |
| `links` | `listFrom(noteId)`, `listTo(noteId)`, `listToDeck(deckId)`, `listToTag(tag)` |
| `exams` | – |
| `dayPlans` | `listRange(fromDate, toDate)`, `getForDate(date)` |

Weich gelöschte Datensätze liefern `list*` nicht. `notes.softDelete` löscht ausgehende Verknüpfungen der Notiz in derselben Transaktion weich mit. Eingehende Verknüpfungen auf eine gelöschte Notiz bleiben gespeichert, werden aber beim Anzeigen ausgefiltert (die Notiz kann per Sicherung zurückkommen). `glossaries.softDelete` löscht die Einträge mit.

**Dexie Version 5** ergänzt nur Indizes: `links: 'id, fromNoteId, to.noteId, to.deckId, to.tag'`, `dayPlans: 'id, date'` bleibt, `glossaryEntries: 'id, glossaryId, term'` bleibt. Kein Datenumbau.

**Dienstplan ein Datensatz je Datum.** Zwei Geräte können offline für dasselbe Datum je einen Datensatz anlegen. Lesen nimmt pro Datum den nicht gelöschten Datensatz mit dem jüngsten `updatedAt`, bei Gleichstand die größere `id`. Schreiben ändert den gefundenen Datensatz statt einen neuen anzulegen. Damit braucht es keine eindeutige Spalte und keine Sonderregel im Sync.

**Nutzereinstellungen** (`UserSettings`, alle optional, damit alte Daten und Sicherungen gültig bleiben):

- `dayKinds?: { key: string; label: string; minutes: number | null; color?: string }[]` — Tagesarten des Dienstplans. `minutes: null` heißt ohne Grenze. Fehlt das Feld, gelten neutrale Standardwerte aus dem Code: „Normaler Tag“ (ohne Grenze), „Wenig Zeit“ (15), „Frei“ (ohne Grenze), „Kein Lernen“ (0). Beschriftungen der Standardarten kommen aus i18n, eigene Arten sind Nutzerdaten. Nichts ist auf einen Beruf zugeschnitten.
- `defaultDailyMinutes?: number | null` — Budget für Tage ohne Eintrag, Standard `null` (keine Grenze).
- `linkKinds?: { key: string; label: string; inverseLabel?: string }[]` — eigene Verknüpfungsarten zusätzlich zu den eingebauten (Abschnitt 3).

`PresetSettings.timer` und `autoLinkGlossary`, `glossaryIds`, `studyLinkedOnFail` gibt es schon. `dailyMinutes` im Preset bleibt ungenutzt, das Budget hängt am Tag, nicht am Stapel.

### 2 · Glossar

**Syntax** (Konzept 5): `[[g:Begriff]]`, `[[g:Begriff|Text]]`, `[[g:<uuid>|Text]]`. `packages/content` erkennt sie als Inline-Erweiterung und rendert `<span class="ka-glossary" data-glossary-ref="…">Text</span>`. Der Verweis löst sich beim Anzeigen auf: UUID direkt, sonst Begriff, Synonym oder lateinische Form (ohne Groß- und Kleinschreibung, Unicode-normalisiert NFC) in den Glossaren des Presets (`glossaryIds`, leer heißt alle Glossare). Nicht auflösbare Verweise werden als normaler Text mit dezenter Kennzeichnung angezeigt, nie als Fehler.

**Auto-Verlinkung** (`packages/glossary`, rein, ohne DOM): Aus den Einträgen der aktiven Glossare entsteht ein Matcher. Regeln:

- Kandidaten sind Begriff, Synonyme und lateinische Form, mindestens 3 Zeichen. Vergleich ohne Groß- und Kleinschreibung, nur an Wortgrenzen (Unicode-Buchstaben und Ziffern, Bindestrich gehört zum Wort). Abkürzungen aus Großbuchstaben (alle Buchstaben groß) vergleichen genau, damit „RR“ nicht in „rr“ trifft.
- Längster Treffer zuerst, keine Überlappungen. Bei gleichem Text gewinnt der Eintrag aus dem früher in `glossaryIds` stehenden Glossar, dann der ältere Eintrag.
- Nicht verlinkt wird in Code, in vorhandenen Glossar- und Notizverweisen, in Links, in Lücken (`{{c…}}`, damit keine Antwort verraten wird) und in Überschriften von Kästen.
- Modus `first` verlinkt je Eintrag nur das erste Vorkommen pro Karte (Vorder- und Rückseite getrennt gezählt), `all` jedes.
- Die Erkennung läuft auf dem gerenderten HTML-Baum (Textknoten) in der Web-App über eine reine Funktion `findMatches(text, matcher)` aus dem Paket. Gespeichert wird nichts, die Notiz bleibt unverändert.
- Der Matcher wird pro Sitzung einmal gebaut und gecacht (Leistung: 5.000 Einträge, 1.000 Zeichen Text unter 2 ms, Test in `test:perf`).

**Popup**: Antippen öffnet ein Popover mit Begriff, lateinischer Form, Kurzerklärung und Quelle (`sources` des Eintrags, sonst `defaultSourceId` des Glossars). „Mehr“ öffnet den vollen Eintrag als Überlagerung, die Sitzung läuft weiter. Tastatur: Fokus auf dem Begriff, Enter öffnet, Escape schließt.

**Glossar-Einträge als Karten**: In der Glossar-Ansicht legt „Als Karten lernen“ für ausgewählte Einträge Basis-Notizen in einem gewählten Stapel an (Vorderseite Begriff, Rückseite Kurzerklärung; mit lateinischer Form optional zusätzlich Latein → Deutsch). `externalId = glossary:<entryId>:<variante>`, ein zweiter Lauf legt nichts doppelt an. Kein eigener Kartentyp, damit der Kern keinen Sonderfall kennt.

### 3 · Verknüpfungen

**Arten.** Eingebaut sind sechs Schlüssel mit i18n-Beschriftung für beide Richtungen:

| `kind` | vorwärts | rückwärts |
| --- | --- | --- |
| `relevantFor` | auch relevant für | auch wichtig bei |
| `seeAlso` | siehe auch | siehe auch |
| `causeOf` | Ursache von | Folge von |
| `consequenceOf` | Folge von | Ursache von |
| `oppositeOf` | Gegenteil von | Gegenteil von |
| `confusableWith` | Verwechslungsgefahr mit | Verwechslungsgefahr mit |

Eigene Arten stehen in `UserSettings.linkKinds`. Unbekannte `kind`-Werte (z. B. aus einem Paket) werden mit dem Schlüssel selbst beschriftet.

**Beidseitig ohne zweiten Datensatz.** Gespeichert wird nur die Richtung, in der der Nutzer verknüpft hat. Rückverweise entstehen beim Lesen über den Index `to.noteId` (bzw. `to.deckId`, `to.tag`). So kann der Sync keine halben Paare erzeugen.

**Ziele.** Notiz, Stapel oder Tag. Für Stapel und Tag zeigt die Notiz B keinen Rückverweis (es gibt keine Notiz B); die Stapelseite zeigt „Verknüpft von“ mit den Quellnotizen.

**Anzeige.** Nach dem Aufdecken ein Kasten mit Verknüpfungen und Rückverweisen (Art, Titel der Zielnotiz aus `summary()` des Kartentyps, Stapelname). Antippen öffnet eine Vorschau (Vorder- und Rückseite der ersten Karte der Zielnotiz) als Überlagerung. Notizverweise im Text `[[n:<id>|Text]]` öffnen dieselbe Vorschau.

**Fehlerrunde (`studyLinkedOnFail`).** Wird eine Karte im Durchgang mit „nicht gewusst“ bewertet und ist die Einstellung im Preset an, nimmt die Engine für bis zu 3 verknüpfte Notizen (ausgehend und eingehend, nur Notizziele, Reihenfolge: ausgehend vor eingehend, dann `createdAt`) je die erste nicht ausgesetzte Karte in die nächste Fehlerrunde auf, sofern sie nicht schon in der Sitzung ist. Diese Karten laufen als `retryRound` ohne Einfluss auf FSRS, wie alle Fehlerrunden-Karten nach ADR 0008. Die Engine bekommt die Verknüpfungen über eine neue, optionale Abhängigkeit `linkedCards(cardId): Promise<CardId[]>` und bleibt ohne sie unverändert. Wiederaufnahme speichert die hinzugenommenen Karten mit.

### 4 · Freitext und Erklärkarte

Zwei neue `CardTypePlugin`s in `packages/card-types`, je eine Karte pro Notiz.

- **Freitext** (`free-text`): Felder `prompt`, `answer` (Musterlösung), `keywords: string[]` (optional), `extra`. Lernansicht: Textfeld, „Aufdecken“ zeigt die eigene Antwort neben der Musterlösung. Mit Stichworten markiert `grade` gefundene und fehlende Stichworte (Vergleich ohne Groß- und Kleinschreibung, ohne Umlaut-Unterschied ae/ä, Teilwort genügt) und schlägt „gekonnt“ vor, wenn alle gefunden sind, sonst „nicht gewusst“. Ohne Stichworte keine Empfehlung. Bewertet wird immer vom Menschen. Die getippte Antwort wird nicht gespeichert.
- **Erklärkarte** (`explain`): Felder `prompt`, `answer`, `extra`. Lernansicht: Aufforderung „Erkläre laut“, optional Aufnahme über `MediaRecorder` (nur wenn verfügbar), Wiedergabe neben der Musterlösung nach dem Aufdecken. Aufnahmen bleiben nur im Speicher der laufenden Karte und werden nie gespeichert oder synchronisiert. Handschrift (Pencil) folgt mit M9.

Anki-Import und `.lernpaket` brauchen keine Änderung, die Typen sind über die Registry bekannt.

### 5 · Dienstplan und Tagesbudget

**Grundsatz: Das Budget ändert keine Fälligkeit.** Fälligkeiten bleiben das Ergebnis von FSRS aus den Protokollen (ADR 0007, M1-Abnahme „neu berechnet = gelernt“). Ein Lastausgleich, der Fälligkeiten nach der Last anderer Karten verschiebt, wäre bei der Neuberechnung nicht reproduzierbar. Das Budget wirkt deshalb nur auf die Auswahl:

1. **Budget des Tages** = `minutes` der Tagesart aus dem Dienstplan, sonst `defaultDailyMinutes`, sonst keine Grenze.
2. **Zeitschätzung pro Karte** = Median von `durationMs` der letzten 30 Tage, getrennt für neue Karten und Wiederholungen, gedeckelt auf 60 s je Antwort. Ohne Daten: 20 s für Wiederholungen, 40 s für neue Karten.
3. **Neue Karten passen sich an.** Neue Karten pro Tag = `min(newPerDay, floor((Budget − geschätzte Zeit der fälligen Wiederholungen) / Zeit pro neuer Karte))`, nie unter 0. Ist das Budget 0, gibt es keine neuen Karten.
4. **Sanftes Ende.** Erreicht die gelernte Zeit des Tages das Budget, bietet die Sitzung einmal an, aufzuhören („Dein Ziel für heute ist geschafft“). Weiterlernen bleibt möglich, die Sitzung bricht nie von selbst ab. Kein roter Zähler (Konzept 1.6).
5. **Vorarbeiten.** Haben die nächsten 3 Tage ein Budget, das kleiner ist als die geschätzte Last dieser Tage, zeigt die Startseite an einem Tag mit freiem Budget „Vorarbeiten für <Wochentag>“. Die Sitzung lernt dann Karten, die an diesen Tagen fällig werden, als normale Wiederholungen mit `mode: 'offSchedule'`; ob sie für FSRS zählen, folgt `offScheduleRunsAffectFsrs` des Presets (Standard ja). FSRS behandelt frühe Wiederholungen korrekt, sie fließen in die Neuberechnung ein.

Logik in `packages/scheduler/src/budget.ts` (rein): `dayBudget`, `estimateSeconds`, `adjustedNewLimit`, `preworkSuggestion`. Die Web-App zeigt einen Monatskalender mit Tagesarten zum Antippen, eine Liste der Arten mit Minuten und eine Anzeige „Heute: 15 Minuten“.

Kalenderimport (iCal) ist nicht Teil von M8.

### 6 · Prüfungstermine

**Datensatz** (`Exam`): `name`, `date`, `scope.deckIds` (inklusive Unterstapel), neu optional `scope.tags: string[]` (Karte gehört dazu, wenn ihre Notiz in einem der Stapel liegt **oder** einen der Tags trägt; beide leer ist ungültig), `targetRetention` (Standard 0,9). `scope.query` bleibt ungenutzt. Optional `shortTerm: boolean` für den Kurzfrist-Modus.

**Bereitschaft** (`packages/scheduler/src/exam.ts`, rein): Für jede Karte im Umfang die vorhergesagte Abrufwahrscheinlichkeit am Prüfungstag aus Stabilität und letzter Wiederholung (`ts-fsrs` `forgetting_curve`), neue Karten zählen 0. Bereitschaft = Mittelwert. Dazu Anteil „mindestens einmal gelernt“.

**Plan bis zur Prüfung.** Ein Prüfungsplan liefert für heute:

- **Neue Karten:** Restliche neue Karten im Umfang werden auf die Tage bis 2 Tage vor der Prüfung verteilt (mindestens 1 Tag): `ceil(neu / verbleibende Tage)`. Dieser Wert ersetzt für Karten im Umfang `newPerDay`, wenn er größer ist, und wird weiterhin durch das Tagesbudget aus Abschnitt 5 begrenzt. Reicht das Budget nicht, zeigt die Prüfungsseite ehrlich „Mit deinem Budget schaffst du bis zur Prüfung etwa N von M neuen Karten“ und schlägt mehr Minuten oder den Kurzfrist-Modus vor, ohne Alarmfarben.
- **Auffrischen:** Karten im Umfang, deren nächste Fälligkeit nach dem Prüfungstag liegt und deren vorhergesagte Abrufwahrscheinlichkeit am Prüfungstag unter `targetRetention` fällt, werden innerhalb der letzten Tage vor der Prüfung angeboten (Fenster: 7 Tage, im Kurzfrist-Modus alle Tage). Gelernt wird mit `mode: 'offSchedule'`, zählt für FSRS nach Preset.

Die Prüfungsseite hat „Für diese Prüfung lernen“: Sitzung mit Auswahl „fällige Karten im Umfang + Auffrischen + neue Karten nach Plan“, Reihenfolge nach niedrigster vorhergesagter Abrufwahrscheinlichkeit am Prüfungstag. Die Sitzungs-Engine bekommt dafür eine fertige Kartenliste von außen (wie die bestehende Auswahl `filter`), keinen neuen Modus. Die normale Sitzung eines Stapels bleibt unverändert, zeigt aber auf der Stapelseite einen Hinweis, wenn eine Prüfung den Stapel umfasst.

**Kurzfrist-Modus** „Prüfung in 7 Tagen“: Knopf beim Anlegen, setzt das Datum auf heute + 7 und `shortTerm: true`.

`mode: 'exam'` in `ReviewLog` bleibt für die Probeklausur (v1.0) reserviert.

### 7 · Pomodoro

`PresetSettings.timer = { pomodoroWork, pomodoroBreak }` in Minuten, `null` aus. Vorschlag beim Einschalten 50/20 (Konzept 4.9), frei einstellbar 5 bis 120 bzw. 1 bis 60. Der Zeitgeber läuft in der Lernansicht mit kleiner Anzeige oben. Ist die Arbeitszeit um, wird die aktuelle Karte zu Ende bewertet, dann erscheint eine Pause mit Restzeit; die Sitzung pausiert (die Dauer der nächsten Antwort beginnt erst nach der Pause). „Pause überspringen“ und „Pause verlängern um 5 Minuten“ sind möglich. Zustand des Zeitgebers (Phase, Startzeit) liegt in der gespeicherten Sitzung, damit Wiederaufnahme und Neuladen ihn erhalten. Beim Wechsel in den Hintergrund läuft die Zeit weiter (Uhrzeit, kein Intervallzähler). Ohne Benachrichtigungen in M8 (lokale Erinnerungen kommen mit M9).

### 8 · Statistik

Reine Funktionen in `packages/stats`, die Web-App liest die Daten über die Repositories. Alle Tage sind Lerntage nach `dayStartHour` und Zeitzone (ADR 0014).

| Kennzahl | Berechnung |
| --- | --- |
| Heatmap | Wiederholungen je Lerntag der letzten 365 Tage, alle Modi, ohne zurückgenommene (Undo) |
| Wiederholungen pro Tag | wie Heatmap, letzte 30 Tage, getrennt neu / Wiederholung / Fehlerrunde |
| Echte Behaltensquote | Anteil „gekonnt“ an Protokollen mit `countedForFsrs`, Zustand vor der Bewertung `review` (nicht Lernphase), letzte 30 Tage, je Stapel und gesamt; unter 20 Bewertungen „noch zu wenig Daten“ |
| Prognose | fällige Karten je Lerntag der nächsten 30 Tage aus `schedule.due` nicht ausgesetzter Karten, Überfälliges zählt zu heute |
| Fortschritt pro Stapel | neu (`state` 0), in Arbeit (Lernphase oder Stabilität < 21 Tage), gefestigt (Stabilität ≥ 21 Tage), getrennt für Kern und Vertiefung |
| Schwächste Karten | Fehlerquote der letzten 90 Tage mit mindestens 4 Bewertungen, danach `lapses`, höchstens 20 |
| Schwächste Felder | Bildverdeckungsfelder aus `card.subItems` nach `failCount`, höchstens 20 |
| Prüfungsbereitschaft | Abschnitt 6 |

Leistung: 100.000 Protokolle und 10.000 Karten in unter 500 ms (Test in `test:perf`). Die Ansicht lädt Protokolle der letzten 365 Tage über den Index `at`.

Ton: Überschriften und leere Zustände ermutigend („Noch keine Wiederholungen. Leg los, wenn du magst.“), keine Strafanzeigen, keine Streaks.

### 9 · Austauschformat und Sicherung

- **Import** (`packages/format`, `applyImport`): `glossary` und `links` werden übernommen statt gezählt, idempotent über `id` bzw. `externalId` nach den Regeln aus ADR 0016 Abschnitt 5. Glossare ohne eigenes Objekt in der Datei: ein Eintrag mit `glossaryId`, den es nicht gibt, legt ein Glossar „Importiert“ an. Verknüpfungen, deren `fromNoteId` nicht existiert, werden gezählt und verworfen. Ziele dürfen fehlen (Verknüpfung bleibt, Anzeige filtert).
- **Export und Sicherung**: Glossare, Einträge und Verknüpfungen immer, Prüfungen und Dienstplan nur in Sicherungen (`kind: 'backup'`, persönliche Planung gehört nicht in geteilte Pakete). Format-Version bleibt 1 (ADR 0016 sieht die Felder vor); neue Felder sind optional.

## Folgen

- `KarteiStore` wächst um fünf Repositories. Memory- und Dexie-Speicher setzen sie um, die Vertragstests in `contract.ts` und `contract-sync.ts` decken Stempeln und weiches Löschen ab.
- Der Sync braucht keine Änderung am Protokoll, die Tabellen sind schon `SyncedTable`. Zu prüfen ist, dass der Sync-Client entfernte Datensätze dieser Tabellen anwendet (Vertragstest mit zwei Speichern).
- Kein Lastausgleich über Fälligkeiten. Wenn sich im Pilot zeigt, dass Vorarbeiten und angepasste neue Karten nicht reichen, kann ein späteres ADR einen reproduzierbaren Ausgleich (z. B. Streuung nur innerhalb des deterministischen Fuzz-Bereichs nach festen Tagesarten) prüfen.
- Auto-Verlinkung kostet Rechenzeit beim Anzeigen jeder Karte. Der Leistungstest begrenzt das.
- Aufnahmen der Erklärkarte gehen beim Verlassen der Karte verloren. Das ist Absicht (Datenschutz, Speicher). Speichern kann mit M9 kommen.

## Nachtrag zur Umsetzung

Abweichungen und Entscheidungen aus M8, am Code geprüft.

* **Mindestlänge 3 auch für Abkürzungen.** „RR“ wird nie automatisch verlinkt, ist aber über `[[g:RR]]` auflösbar.
* **`findMatches`-Offsets** beziehen sich auf den NFC-normalisierten Text (`normalizeText`); Aufrufer setzen den Textknoten zuerst auf diese Form.
* **`[[n:…]]`** wird als `a.ka-note-ref` mit `data-note-ref`, aber ohne `href` gerendert. Tastaturzugang ist offen.
* **Standard-Tagesarten** haben die Schlüssel `normal`, `short`, `free`, `none` (`packages/core/src/planning-defaults.ts`), Beschriftung über i18n (`dayKind.*`).
* **Dexie-Stubs entfernt.** `byIndex` liest mit `Dexie.getByKeyPath`, dadurch auch für verschachtelte Indizes wie `to.noteId`.
* **`Link.to`** ist im Sync ein einzelnes Feld, nicht je Unterfeld.
* **Listen-Sitzungen** (fremde Kartenliste, Prüfung, Vorarbeiten) haben `origin: 'list'` und einen eigenen Speicherschlüssel.
* **Verknüpfte Karten** werden am `rate`-Ereignis aufgenommen, nicht bei `failedHandling: 'none'`, und lösen selbst keine weiteren aus.
* **Pause** endet nur über den Knopf (Weiter, Überspringen); eine bei der Wiederaufnahme abgelaufene Pause gilt als beendet.
* **Auffang-Glossar „Importiert“** kommt über i18n (`fallbackGlossary`).
* **Import:** Ungültige Prüfungen werden einzeln verworfen und unter `exams.discarded` gezählt.
* **Geteilte Pakete** zählen Prüfungen und Dienstplan im Import unter `unsupported`.
* **Freitext** meldet die getippte Antwort nie nach außen (keine Ereignisse, kein Protokoll).
* **Statistik:** „gekonnt“ heißt Bewertung > 1; der Fortschritt zählt je Stapel ohne Unterstapel.
* **Navigation:** Neue Einträge Planung und Statistik mit den neuen Icons `calendar` und `chart`.


### Nachtrag nach dem Web-Review (2026-12-20)

- `DayPlan.minutes` ist `number | null`; `null` heißt „ohne Grenze“, damit ein Tag nicht auf 0 Minuten fällt, wenn seine Tagesart später gelöscht wird. Ältere Clients kennen `null` nicht, synchronisieren aber auch nicht (Sync kommt mit demselben Release v0.2.0), deshalb kein Verträglichkeitsproblem.
- Dialoge der Lernfunktionen (Pomodoro-Pause, Notiz-Vorschau) halten den Fokus über `apps/web/src/a11y/useDialogFocus.ts`. Der Hinweis „Ziel für heute geschafft“ (`GentleEnd`) folgt noch.

### Nachtrag zum Teilen einzelner Stapel (2026-12-25)

Ändert Abschnitt 9. Beim Teilen gewählter Stapel (`deckIds` gesetzt) enthält das Paket nur noch die Glossar-Einträge, die deren Karten zeigen (`[[g:…]]` und, falls eingeschaltet, Auto-Verlinkung), mit ihren Glossaren, Quellen und Bildern. Vorher ging das ganze Glossar mit, auch Einträge ohne Bezug zum geteilten Stapel. Das Teilen aller Stapel und Sicherungen bleiben vollständig. Ein leeres `glossaryIds` heißt beim Empfänger weiterhin „alle Glossare“, also auch dessen eigene.

Geerbte Einstellungen schreibt der Export auf die obersten Stapel des Pakets, als Preset-Verweis plus abweichende Werte (`packages/format/src/share.ts`). Verworfen wurde, alle wirksamen Werte einzeln in den Stapel zu schreiben, weil der Empfänger dann statt eines benannten Presets über 20 Einzelwerte sähe. Folge: Importiert der Absender sein eigenes Paket wieder, stehen die geerbten Abweichungen danach fest am Stapel.

# 0034 · Lernplan-Ansicht: Vorschau je Tag, Prüfungen, ausfallende Tage

Status: angenommen (2026-12-27)
Datum: 2026-12-27
Betrifft: `packages/scheduler` (`study-plan.ts`, `load.ts`), `apps/web` (`planning`, `exams`), ADR 0019 Abschnitte 5 und 6, Konzept 4.8 und 4.11

## Kontext

M10 sieht eine Lernplan-Ansicht vor. Das Konzept beschreibt sie nur als „Themen mit Fortschritt“. Tagesarten, Zeitbudget, Prüfungen und eine Lastschätzung gibt es seit ADR 0019, aber getrennt voneinander. Drei Fragen bleiben offen: Was steht an welchem Tag an? Reicht es bis zur Prüfung? Was ändert sich, wenn ein Tag ausfällt?

Die Lastschätzung der Statistik beantwortet das nicht. Sie rechnet ohne Budget und zählt jede vorhandene Karte nur einmal. Die Machbarkeit auf der Prüfungsseite zählte die Wiederholungen der neuen Karten nicht mit und war dadurch zu optimistisch.

## Entscheidung

1. **Nur Vorschau.** Der Plan wird bei jedem Öffnen aus dem lokalen Stand berechnet und nicht gespeichert. Er schreibt und verschiebt keine Fälligkeit. Kein neues Datenfeld, kein Sync, keine Migration.
2. **Tageweise Simulation** (`prepareStudyPlan`, `simulateStudyPlan`):
   - Zuerst fällige Karten, dann neue, höchstens bis zum Budget des Tages. Was nicht passt, wartet auf den nächsten Tag und kommt dort zuerst dran. Solange etwas wartet, gibt es keine neuen Karten.
   - Neue Karten einer Prüfung laufen nach der Regel aus ADR 0019 Abschnitt 6 (gleichmäßig bis 2 Tage vorher, mindestens `newPerDay`), die nächste Prüfung zuerst. Danach folgen die übrigen Stapel mit ihren Tagesgrenzen.
   - Folgewiederholungen kommen aus `ts-fsrs` mit durchgehend „gut“ und einem Aufschlag für Vergessenes, wie in der Lastschätzung. Karten mit ähnlicher Stabilität und Schwierigkeit teilen sich eine Rechnung.
   - Eine neue Karte kostet ihre Lernschritte am selben Tag mit. Deshalb nennt der Plan bei knappem Budget weniger neue Karten, als die Sitzung anbietet. Ein Tag mit Zeit bekommt immer mindestens eine Karte.
   - Die Tagesgrenze für Wiederholungen gilt wie in der Stapelsitzung samt Unterstapeln. Karten einer anstehenden Prüfung sind ausgenommen, weil „Für diese Prüfung lernen“ alle fälligen anbietet.
   - Gehört eine neue Karte zu mehreren Prüfungen, zählt sie am selben Tag für alle.
   - Zeitraum: bis zur letzten Prüfung, mindestens 28 und höchstens 366 Tage.
3. **„Reicht es?“** heißt: Jede neue Karte kommt bis 2 Tage vor der Prüfung einmal dran, und am Vorabend ist keine Wiederholung der Prüfung offen. Sonst nennt die Ansicht die Zahl und die zusätzlichen Minuten je Lerntag (in Fünferschritten), mit denen es passt. Freie Tage bleiben dabei frei.
4. **„Wenn dieser Tag ausfällt“** ist dieselbe Simulation mit Budget 0 für diesen Tag.
5. **Eine Quelle.** Auch die Prüfungsseite nimmt ihre Aussage zur Machbarkeit aus diesem Plan. `ExamPlan.feasible` bleibt im Paket, wird in der Oberfläche aber nicht mehr verwendet.
6. **Ort:** `/planung` zeigt zuerst den Lernplan, der Kalender liegt daneben (`?tab=kalender`). Themen einer Prüfung sind ihre Stapel, bei nur einem Stapel dessen Unterstapel.

## Alternativen

- **Plan speichern und abhaken.** Verworfen, weil er nach jedem ausgefallenen Tag veraltet wäre und Rückstände sichtbar machen würde.
- **Fälligkeiten nach Last verteilen.** Schon in ADR 0019 verworfen, die Neuberechnung aus Protokollen würde nicht mehr stimmen.
- **Eigene Themenliste zum Eintippen.** Verworfen, Stapel und Unterstapel bilden die Themen schon ab.

## Folgen

- Die Zahlen sind eine Schätzung. Je weiter der Tag weg ist, desto gröber.
- Die Lastschätzung der Statistik zeigt für spätere Tage andere Werte, weil sie kein Budget kennt. Sie beantwortet eine andere Frage (Last ohne Grenze).
- Leistung: 10.000 Karten mit drei Prüfungen über ein halbes Jahr, Grenze im Test `study-plan.perf.test.ts`.

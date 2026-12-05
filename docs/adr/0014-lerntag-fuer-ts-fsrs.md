# ADR 0014: Lerntag als Tagesbezug für ts-fsrs

Datum: 2026-12-05
Betrifft: `packages/scheduler`, `packages/core` (Snapshot), ADR 0007, ADR 0013 Abschnitt 5

## Kontext

ts-fsrs entscheidet über „gleicher Tag“ (Kurzzeitformel) und `elapsed_days` nach UTC-Kalendertagen. Unser Lerntag beginnt dagegen zu `dayStartHour` (Standard 4 Uhr) in der Ortszeit. In Deutschland liegt die UTC-Mitternacht bei 1 bzw. 2 Uhr, Nachtdienste landen dadurch in der falschen Formel. Die Neuberechnung aus Protokollen (ADR 0007) muss auf jedem Gerät gleich ausfallen, darf also nicht von der Gerätezone abhängen.

## Entscheidung

* Vor der Übergabe an ts-fsrs werden Zeitpunkte so verschoben, dass die UTC-Mitternacht auf die Lerntag-Grenze fällt: `virtuell(t) = Ortszeit(t) − dayStartHour`, als UTC gelesen (`studyDayShiftMs` in `day.ts`). Der UTC-Tag des virtuellen Zeitpunkts ist dann genau der Lerntag.
* Verschoben werden `now` und `lastReview`. `due` wird um dieselbe Verschiebung wie `now` hinein- und wieder herausgerechnet, der echte Abstand zu `now` (Lernschritte in Minuten, Intervalle in Tagen) bleibt erhalten. `lastReview` im Ergebnis ist der echte Zeitpunkt. Fälligkeit entscheidet weiter `isDue` über den Lerntag (ADR 0007).
* Zone und Grenze stehen im `SchedulerSnapshot` des Protokolls: neue `adapter`-Version **2** mit `timezone` (IANA) und `dayStartHour`. So rechnet jedes Gerät ein Protokoll mit dem Tagesbezug nach, der beim Lernen galt, auch nach späterer Änderung der Einstellungen oder auf Reisen. Protokolle mit `adapter: 1` werden unverändert nach UTC gerechnet, ihre bisherigen Ergebnisse bleiben bitgleich (die vorhandenen Golden-Vektoren gelten weiter).
* `snapshotFromSettings(settings, weightsId, day?)` erzeugt Adapter 2, wenn `day` (`{ timezone, dayStartHour }`) übergeben wird, sonst Adapter 1. Die Sitzungs-Engine muss die aufgelöste Zone (`UserSettings.timezone ?? Gerätezone`) und `dayStartHour` übergeben. Das ist ein Folgeauftrag für `packages/session`.

## Alternativen

* `temporalInstantChrono` von ts-fsrs: hängt von der Gerätezone ab und braucht Temporal (fehlt in Node 22). Verworfen (ADR 0007).
* `elapsed_days` selbst berechnen: ts-fsrs nutzt die Chronologie an mehreren Stellen, der Eingriff über die Zeitverschiebung ist kleiner und sauberer.
* Feste Verschiebung um Stunden: bricht bei Sommer-/Winterzeit, die Verschiebung wird deshalb je Zeitpunkt aus der Ortszeit bestimmt.

## Folgen

* Protokolle, Undo (ADR 0008) und Sync (M7): Das Protokoll bleibt Quelle der Wahrheit, die Neuberechnung ist eine reine Funktion aus `(at, rating, snapshot)` und damit unabhängig von Gerät und aktuellen Einstellungen.
* Ändert jemand `dayStartHour`, gilt die neue Grenze erst für neue Protokolle, ältere behalten ihre.
* Grenzfall Zeitumstellung: In der wiederholten Stunde im Herbst kann der virtuelle Zeitpunkt um bis zu eine Stunde zurückspringen. Das betrifft nur Minutenabstände um die Umstellung, nicht den Lerntag (die Umstellung liegt nachts um 2 bis 3 Uhr, vor 4 Uhr).
* Schema: `adapter` ist 1 oder 2, `timezone` und `dayStartHour` sind optional und nur bei 2 belegt. Ein Adapter-2-Snapshot ohne beides führt beim Rechnen zu einem Fehler.
* Fälligkeit in Tagen (`scheduledDays > 0`): Der verschobene Fälligkeitszeitpunkt wird über die Ortszeit zurückgerechnet (`fromStudyDayShifted`). Die Karte ist damit zur selben Ortsuhrzeit N Lerntage später fällig, auch über eine Zeitumstellung. Minutenschritte (`scheduledDays` 0) bleiben echte Zeit.
* Ungültige Zone: Das Schema prüft `timezone` als IANA-Zone. Trifft der Scheduler trotzdem auf eine unbekannte Zone (z. B. durch anderen tzdata-Stand), zählt er mit Warnung wie Adapter 1 nach UTC, statt die Karte scheitern zu lassen.
* Ältere Clients mit `adapter: z.literal(1)` lehnen Adapter-2-Protokolle ab. Offene Aufgabe vor M7 (Sync): Schema-Version und Verhalten alter Clients absichern (Updatepflicht oder Ablehnung vor dem Schreiben), bevor Adapter 2 in Protokolle geschrieben wird.
* Restrisiko: Geräte mit unterschiedlichem tzdata-Stand können einen Zeitpunkt rund um beschlossene Zeitumstellungsänderungen verschieden einordnen, die Neuberechnung wäre dann nicht bitgleich.

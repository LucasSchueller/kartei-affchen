# ts-fsrs 6.0.1 mit FSRS-6

- `DefaultScheduler(options)` ist asynchron und nimmt standardmäßig **FSRS-7**. Immer `version: 'FSRS-6'` setzen. Instanzen sind teuer, `packages/scheduler` cached sie je Snapshot-Schlüssel.
- Feldnamen der Karte: `dueAt`, `lastReviewAt`, `scheduleStatus` (nicht `due`, `last_review`, `state` allein). `CardSchedule` in `@kartei/core` nutzt `due`, `lastReview`, `status`, der Adapter übersetzt.
- `preview()` ist iterierbar und liefert `{ grade, card, revlog }`; der Eintrag je Note ist identisch mit `review()`.
- Fuzz-Seed ist `cardId + reps` (ADR 0007). Fuzz greift erst bei Intervallen ab etwa 2,5 Tagen, kurze Historien zeigen keinen Unterschied zwischen Karten-IDs.
- `desiredRetention` ändert nur das gewählte Intervall des aktuellen Schritts, nicht die Stabilität. Ein Test, der Einstellungsänderungen nachweisen will, muss das Fälligkeitsdatum direkt nach dem Schritt vergleichen, nicht den Endzustand einer späteren Bewertung.
- `engines.node >= 24`: unter Node 22 nur eine pnpm-Warnung, Tests laufen.
- Neue Golden-Vektoren: `pnpm --filter @kartei/scheduler make-golden`, nur bewusst bei ts-fsrs-Update oder Adapter-Version.
- Optimierte Gewichte (`weightsId`) werden in M1 noch nicht aufgelöst, es gelten die Standardgewichte.
- „Gleicher Tag“ (Kurzzeitformel von FSRS-6) bestimmt ts-fsrs über `dateChrono` ohne `fractionalDays` als **UTC-Kalendertag** (`dateDiffInDays` in `@open-spaced-repetition/srs-kit`), nicht über unseren Lerntag (`dayStartHour`, Ortszeit). In Deutschland wechselt der FSRS-Tag um 1 bzw. 2 Uhr Ortszeit. Relevant für Nachtlernen, siehe ADR 0013 Abschnitt 5.
- FSRS-Lernschritte kommen aus `PresetSettings.learningSteps`, Wiederlernschritte sind fest `['10m']` (`packages/scheduler/src/fsrs.ts`). Dasselbe Feld speist bisher auch die sitzungslokalen Schritte der Engine (ADR 0013 trennt das).
- Tagesbezug (ADR 0014): `adapter: 2` im Snapshot verschiebt `now` und `lastReview` per `studyDayShiftMs` so, dass der UTC-Tag dem Lerntag entspricht; `due` wird mit derselben Verschiebung hinein- und herausgerechnet. `snapshotFromSettings(settings, weightsId, { timezone, dayStartHour })` erzeugt Adapter 2, ohne dritten Parameter bleibt es Adapter 1 (UTC). `packages/session` muss die Zone noch übergeben. Vor Tests von `packages/scheduler` in frischem Worktree einmal `pnpm build` (core wird als Paket aufgelöst).

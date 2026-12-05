# 0013 · Lernablauf: wissenschaftliche Grundlage, Lernschritte in der Sitzung, Fehlerrunden, „Nur Fehler“

Status: angenommen (Lucas, 2026-12-05: „mach alles wie empfohlen“)
Datum: 2026-12-05
Betrifft: `packages/session`, `packages/scheduler`, `packages/core` (Einstellungen), `packages/card-types` (Bewertungsvorschlag), `apps/web` (Lernansicht), ADR 0007, ADR 0008, ADR 0010, Konzept 4.2, 4.8, 12 (Szenarien 1 bis 6)

## Kontext

Melli hat auf die offenen Fragen aus ADR 0008 geantwortet:

- **(a)** Eine Karte, die nach einer Bewertung einen kurzen Lernschritt bekommt (z. B. 10 Min.), soll noch in derselben Lernrunde wiederkommen. Grundlage sollen Best Practice und Forschung sein.
- **(b)** Fehlerrunden laufen, bis alles gekonnt ist, sollen sich aber individuell abbrechen lassen.
- **(c)** Ob „Nur Fehler“ auch Karten enthält, die in der Fehlerrunde später gekonnt wurden, soll nach Best Practice entschieden werden.

Lucas möchte zusätzlich, dass alle Entscheidungen zum Lernablauf wissenschaftlich begründet sind. Dieses ADR geht deshalb jedes Thema einzeln durch: Befund mit Quelle, Empfehlung, Standardwert und Abgleich mit dem heutigen Verhalten. Es enthält keinen Produktivcode, nur die Entscheidungsvorlage und die Liste der nötigen Änderungen (Abschnitt 10).

Stand des Codes, auf den sich der Abgleich bezieht:

- `packages/session/src/engine.ts` kennt eigene Lernschritte nur bei `failedHandling: 'learningSteps'`. Eine Karte, die FSRS nach „Gut“ in einen Lernschritt legt, kehrt nicht in die Sitzung zurück (ADR 0008, Nachtrag M2-B9).
- `PresetSettings.learningSteps` (Standard `['1m', '10m']`) speist **zwei** Dinge: die FSRS-Lernschritte im Scheduler-Snapshot (`packages/scheduler/src/fsrs.ts`) und die sitzungslokalen Schritte der Engine. Die FSRS-Wiederlernschritte sind fest `['10m']`.
- Standards (`packages/core/src/schema/settings.ts`): `order: 'fixed'`, `subdeckMode: 'sequential'`, `failedHandling: 'endOfRun'`, `failedAfterN: 5`, `offScheduleRunsAffectFsrs: false`, `ratingScheme: 'four'`, `newPerDay: 20`, `maxRetryRounds` ohne Wert (unbegrenzt). Lerntag-Grenze `dayStartHour: 4`.

### Zur Qualität der Quellen

Die Recherche lief am 2026-12-05 über eine Websuche. `docs.ankiweb.net`, `forums.ankiweb.net` und `l-m-sherlock.notion.site` waren aus der Sitzung nicht direkt abrufbar. Aussagen von dort stützen sich auf Suchauszüge und sind mit **(Auszug)** markiert. Aussagen, die nur aus dem Vorwissen stammen und nicht online geprüft wurden, sind mit **(Wissen)** markiert. Das ts-fsrs-Verhalten in Abschnitt 5 wurde direkt im installierten Quelltext geprüft (`ts-fsrs@6.0.1`, `@open-spaced-repetition/srs-kit@1.0.1`). Forenbeiträge sind Erfahrungswissen und keine Studien. Sie werden nur für Anki- und FSRS-Praxis herangezogen.

## Befunde

**B1 · Abrufen schlägt Wiederlesen.** Wiederholter Abruf verbessert das Behalten deutlich. Erneutes Lernen einer Karte, die schon abgerufen wurde, bringt dagegen kaum etwas. Wer Karten nach dem ersten richtigen Abruf ganz weglässt, verliert viel ([Q9]).

**B2 · Abstand zwischen Abrufen innerhalb einer Sitzung (Lag).** Richtige Abrufe nach längerem Abstand nützen mehr als solche nach kurzem. Gemessen wird der Abstand in dazwischenliegenden Karten. Auch mehr richtige Abrufe nützen mehr, aber mit abnehmendem Ertrag ([Q10], Pyc und Rawson 2009). Ein großer Stapel, also großer Abstand, schlägt vier kleine Stapel, obwohl 72 % der Teilnehmenden das Gegenteil glaubten ([Q15]). Der ideale Abstand wächst mit dem Behaltenszeitraum ([Q16]).

**B3 · Successive Relearning.** In jeder Sitzung lernt man bis zu einem Kriterium, typischerweise einem richtigen Abruf je Karte, und das über mehrere Sitzungen an verschiedenen Tagen. Diese Verteilung wirkt viel stärker als mehr Abrufe in einer Sitzung. In Rawson et al. (2018) behielten Lernende nach einer Woche 68 % der Inhalte, wenn sie in drei verteilten Sitzungen je einmal richtig abriefen, aber nur 26 %, wenn sie dreimal in einer Sitzung richtig abriefen ([Q11], Auszug). Für die erste Sitzung empfehlen Rawson und Dunlosky ein höheres Kriterium (etwa 3 richtige Abrufe), für spätere Sitzungen 1 ([Q12], Wissen).

**B4 · Selbsteinschätzung und Aussortieren.** Wer sich überschätzt, sortiert Karten zu früh aus und lernt weniger ([Q13], [Q14]). Ein Vergleich mit der vollständigen Musterlösung senkt die Überschätzung beim Selbstbewerten deutlich, laut Sekundärquelle von 55 % auf 25 % ([Q14], Auszug). Fehler, die man mit hoher Sicherheit gemacht hat, werden nach Rückmeldung besonders gut korrigiert (Hyperkorrektur), kehren aber nach einer Woche öfter zurück als unsichere Fehler ([Q18]).

**B5 · Verschachteln.** Gemischtes Üben (Interleaving) ist besser als geblocktes, im Mittel mit Hedges' g = 0,42. Der Effekt ist am stärksten, wenn sich Kategorien ähneln und leicht zu verwechseln sind. Bei Wortmaterial und Texten ist er unklar ([Q17]).

**B6 · FSRS und Wiederholungen am selben Tag.** FSRS-6 hat eine eigene Formel für die Stabilität nach einer Wiederholung am selben Tag: S′ = S · e^(w17·(G − 3 + w18)) · S^(−w19). Der Zuwachs ist bei kleiner Stabilität groß und strebt bei großer gegen 1 ([Q1]). Wiederholungen am selben Tag verbessern die Vorhersage nur wenig ([Q2]). FSRS ist nicht dafür gebaut, kurzfristiges Gedächtnis vorherzusagen. Kurzfristige Ergebnisse werden beim Optimieren nicht als Zielwerte genutzt ([Q3], Auszug). Für die Praxis empfiehlt die FSRS-Gemeinschaft Lern- und Wiederlernschritte, die noch am selben Tag enden, oft nur einen Schritt von 10 bis 30 Min. Längere Schritte verschlechtern die Planung ([Q4], Auszug). Schritte ganz leer zu lassen, wird nicht empfohlen ([Q4], Auszug).

**B7 · Anki-Verhalten.** Lernkarten, deren Schritt während des Lernens abläuft, kommen in derselben Sitzung zurück. Ist sonst nichts mehr zu tun, zeigt Anki Lernkarten bis zu 20 Min. zu früh (Learn-ahead-Limit, Standard 20 Min.). Längere Wartezeiten führen zu „Später heute fällig“ ([Q6], Auszug). Gefilterte Stapel planen nach Standard neu, die Bewertungen zählen dann für den Scheduler ([Q5], Wissen). Die Lerntag-Grenze liegt standardmäßig um 4 Uhr und soll mitten in der Schlafenszeit liegen ([Q6], Auszug).

**B8 · Zwei Tasten.** Die Anki-FSRS-FAQ bejaht, dass FSRS mit nur „Nochmal“ und „Gut“ funktioniert, teils sogar genauer ([Q7], [Q8], Auszug). Auswertungen im Forum sind widersprüchlich. Unstrittig ist, dass „Schwer“ und „Einfach“ schaden, wenn man sie uneinheitlich benutzt ([Q8], Auszug). FSRS braucht für die Wahrscheinlichkeit nur „vergessen“ oder „erinnert“. Bei „Gut“ ändert sich die Schwierigkeit nicht, nur bei Fehlern, sie strebt dann zum Mittelwert zurück (FSRS-6-Formel, [Q1], Wissen).

**B9 · Schlaf.** Schlaf festigt frisch Gelerntes ([Q19], Wissen). Wiederholungen derselben Wachphase haben einen anderen Effekt als solche nach einer Nacht. Das spricht dafür, „gleicher Tag“ an die Schlafphase zu koppeln und nicht an Mitternacht.

## Entscheidung (Empfehlungen)

Für jedes Thema: Empfehlung, Standardwert und ob das heutige Verhalten passt.

### 1 · Lernschritte innerhalb der Sitzung (Mellis Frage a)

**Empfehlung.** Eine Karte, die nach einer gezählten Bewertung in einem FSRS-Lern- oder Wiederlernschritt steht, kommt in derselben Sitzung zurück, sofern ihre Fälligkeit vor dem Beginn des nächsten Lerntags liegt. Das entspricht Anki (B7). Die Forschung stützt es, weil neue Karten in der ersten Sitzung mehr als einen richtigen Abruf brauchen (B3) und weil Abrufe mit Abstand mehr bringen (B2). Die Zeit kommt von FSRS (`fsrsAfter.due`) und nicht aus eigenen Schritten. So bleiben Sitzung und Planer übereinstimmend.

Regeln:

1. **Wann.** Der Controller setzt am Ereignis `rate` das optionale Feld `returnAt = fsrsAfter.due`, wenn alle drei Bedingungen gelten:
   * `countsForFsrs` ist wahr,
   * `fsrsAfter.status` ist `learning` oder `relearning`,
   * `fsrsAfter.due` liegt vor `studyDayStart(nächster Lerntag)`.

   Die Engine bleibt rein: Sie liest nur `returnAt`, die Faltung bleibt deterministisch, und Rückgängig funktioniert unverändert.
2. **Nur bei `selection: 'due'`.** In Durchgängen außer der Reihe (`all`, `mistakes`, `filter`) bestimmt allein `failedHandling` die Wiederholung, auch wenn die Bewertung für FSRS zählt. Der FSRS-Schritt bleibt am Kartenzustand und wird in der nächsten Sitzung mit „fällig“ abgearbeitet. Damit bleiben Szenario 1 (ein Ganzer-Stapel-Durchgang, in dem gekonnte neue Karten nicht wiederkommen) und Mellis Wunsch nach festen Durchgängen unverändert. Es ist auch fachlich richtig: Ein Komplettdurchgang ist Abruf über den ganzen Stapel und kein Lernen neuer Karten.
3. **Wo die Karte wieder einsortiert wird.** Das richtet sich nach `failedHandling`, damit Mellis Ablauf erhalten bleibt:
   * `endOfRun`: Die Karte kommt in die nächste Runde, hinter die Fehler und in der Reihenfolge ihres Auftretens. Die Runde heißt in der Oberfläche dann „Wiederholungsrunde“, getrennt gezählt nach „offene Fehler“ und „Lernschritte“.
   * `afterNCards`: Die Karte wird nach N Karten eingefügt (wie bei Fehlern).
   * `learningSteps` und `none`: Die Karte wartet nach Zeit (Wartemechanik aus 0008).
4. **Frühestens.** Unabhängig vom Modus wird eine Karte frühestens bei `returnAt − learnAhead` gezeigt. Der Standard von `learnAhead` ist **20 Min.**, wie bei Anki. Bei Schritten bis 20 Min. muss Melli also nie warten. Die Position im Stapel liefert ohnehin den Abstand (B2). FSRS rechnet mit der tatsächlichen Zeit, eine vorgezogene Wiederholung ist also korrekt protokolliert (B6).
5. **Wenn nur noch Lernkarten übrig sind.**
   * Ist eine davon innerhalb von `learnAhead` fällig, wird die früheste sofort gezeigt (Vorziehen).
   * Sonst zeigt die Ansicht den Status `waiting` mit Countdown und zwei Knöpfen: „Jetzt trotzdem wiederholen“ (Ereignis `pull`, zieht die früheste Karte vor) und „Für heute beenden“ (`end`).
   * Beendet Melli, bleiben die Karten nach FSRS im Lernschritt und erscheinen in der nächsten Sitzung mit „fällig“ am selben Lerntag. Dort sind sie wie heute Lernschritt-Karten der Klasse 1 von `dueKey`.
   * Es gibt kein automatisches Vorziehen über `learnAhead` hinaus. Ein sofortiger Abruf (Abstand 0) testet das Kurzzeitgedächtnis und bringt kaum etwas (B2).
6. **Begrenzung.** `maxRetryRounds` zählt Lernschritt-Rückkehrer nicht mit. Die Zahl der FSRS-Schritte begrenzt sie von selbst.

**Standardwerte.**

* FSRS-Lernschritte bleiben `['1m', '10m']`. Eine neue Karte braucht dann in der ersten Sitzung zwei richtige Abrufe nach dem ersten Kontakt, das liegt nahe am Kriterium aus B3. Der 1-Min.-Schritt wirkt durch die Positionsregel praktisch als „ein paar Karten später“.
* Wiederlernschritte bleiben `['10m']` (B6).
* Neu ist `learnAhead: '20m'` als Preset-Feld.
* Die Validierung warnt, wenn ein Schritt 12 h oder länger ist (B6), verbietet ihn aber nicht.

**Abgleich.** Das heutige Verhalten passt nicht zu Mellis Wunsch (a). Der Nachtrag M2-B9 in 0008 („kehrt nicht zurück“) wird für `selection: 'due'` aufgehoben.

**Getrennte Schritte.** Die sitzungslokalen Schritte von `failedHandling: 'learningSteps'` werden von den FSRS-Lernschritten getrennt: Neues Feld `sessionSteps` mit Standard `['1m', '10m']`. Fehlt es, gilt `learningSteps`, damit gespeicherte Presets ihr Verhalten behalten. Die sitzungslokalen Schritte wirken nur noch, wenn die Bewertung nicht zählt oder kein `returnAt` gesetzt ist. Heute verändert eine Preset-Änderung der Schritte zugleich FSRS und die Sitzung, das ist schwer zu erklären.

### 2 · Fehlerrunde: Abstand und Abbruchkriterium (Mellis Frage b, Lucas Punkt 6)

**Empfehlung.**

* `endOfRun` bleibt Standard. Die Wiederholung am Ende des Durchgangs gibt den größtmöglichen Abstand innerhalb der Sitzung (B2) und passt zu Mellis fester Reihenfolge.
* Kriterium je Runde: **ein richtiger Abruf**. Wer in einer Runde richtig liegt, fällt heraus. Das ist die Dropout-Methode von Successive Relearning (B3).
* Mehr Abrufe am selben Tag lohnen sich weniger als dieselben Karten an späteren Tagen wieder zu lernen. Das übernehmen „Nur Fehler“ und FSRS (B3).
* Die Runden laufen ohne Obergrenze, bis alles gekonnt ist (`maxRetryRounds` ohne Wert).

**Individuell abbrechen.** Abbrechen ist auf drei Ebenen jederzeit möglich, ohne Datenverlust:

1. **Zwischenbildschirm vor jeder Runde.** Zum Beispiel „Runde 2: 3 Karten“ mit den Knöpfen „Weiter“ und „Für heute fertig“. „Für heute fertig“ ist ein `end`, die Fehlerliste bleibt für „Nur Fehler“ erhalten. Der Bildschirm ist neu, er macht den Abbruch sichtbar, ohne die Runde zu erzwingen.
2. **„Sitzung beenden“ jederzeit** wie bisher.
3. **Einzelne Karte „für heute raus“.** Das neue Ereignis `dismiss { cardId, at }` nimmt die Karte aus Warteschlange, Runde und Warteliste. Anders als `remove` zählt sie weiter zum Fortschritt und bleibt in `failedEver`. Nachdem eine Karte in einer Sitzung 3-mal falsch war, bietet die Ansicht den Knopf von sich aus an, mit dem Hinweis „Morgen nochmal lernen bringt mehr“. Begründung: Mehr Abrufe in derselben Sitzung bringen immer weniger (B2, B3), und häufige Fehler deuten auf eine zu schwere oder unklare Karte hin (Leech, Konzept 4.8).

**`afterNCards`.** Der Standard für `failedAfterN` steigt von 5 auf **10**. Ein längerer Abstand nützt mehr (B2), und ist der Rest kürzer, gilt wie bisher die Restlänge.

**Abgleich.** Kriterium und unbegrenzte Runden passen schon. Neu sind der Zwischenbildschirm, `dismiss` und der Standard 10.

### 3 · Definition „Nur Fehler“ (Mellis Frage c)

**Empfehlung.** „Nur Fehler“ enthält **jede Karte, die in der letzten Sitzung mindestens einmal falsch war**, auch wenn sie in der Fehlerrunde später gekonnt wurde. Das entspricht dem heutigen `failedEver` und Ankis Suche `rated:n:1` (Wissen).

Begründung: Ein später richtiger Abruf in derselben Sitzung beruht auf kurzem Abstand und sagt wenig über das Behalten am nächsten Tag (B2, B3). Gerade diese Karten profitieren davon, an einem späteren Tag wieder gelernt zu werden. Sicher gemachte Fehler kehren besonders oft zurück (B4).

**Abgrenzungen.**

* „Falsch“ heißt FSRS-Note 1. „Schwer“ zählt nicht als Fehler.
* Lernschritt-Rückkehrer aus Abschnitt 1 sind keine Fehler.
* Mit `dismiss` herausgenommene Karten bleiben in der Liste.
* Rückgängig nimmt den Eintrag wie heute zurück.

`mistakesScope: 'days'` bleibt als Alternative. Eine dritte Option „noch nicht gekonnt“ (nur Karten, deren letzte Bewertung falsch war) wird **nicht** eingeführt. Sie würde genau die Karten aussortieren, die laut B3 und B4 eine weitere Sitzung brauchen.

**Abgleich.** Passt. Die Definition wird nur in der Oberfläche erklärt, zum Beispiel „Karten, die du beim letzten Mal mindestens einmal nicht wusstest“.

### 4 · Durchgänge außer der Reihe und FSRS (Lucas Punkt 1)

**Befund.** FSRS rechnet mit der Zeit, die seit der letzten Wiederholung vergangen ist. Wird eine Karte vorzeitig wiederholt, wächst die Stabilität nur wenig, weil die Abrufwahrscheinlichkeit noch hoch ist. Am selben Tag gilt die Kurzzeitformel (B6). Zählt eine Wiederholung dagegen **nicht**, hält FSRS den Abstand zur nächsten gezählten Wiederholung für länger, als er war. Ein Erfolg dort gilt dann als Erfolg bei niedriger vorhergesagter Abrufwahrscheinlichkeit. Das überschätzt die Stabilität, die Intervalle werden zu lang, und die tatsächliche Behaltensquote liegt unter dem Ziel (Herleitung aus dem FSRS-Modell, [Q1]). Ankis gefilterte Stapel zählen nach Standard ebenfalls (B7).

**Empfehlung.** Der Standard für `offScheduleRunsAffectFsrs` wird **`true`**. Das betrifft alle Bewertungen außer der Reihe, auch die in Fehlerrunden. Die Einstellung „aus“ bleibt für Fälle, in denen Bewertungen bewusst nichts bedeuten sollen: Vorschau, Probeklausur (Konzept 4.9), Lernen mit anderen. Sie wird in der Oberfläche entsprechend erklärt.

Das Konzept begründet „aus“ mit „damit Komplettdurchgänge die Intervalle nicht verfälschen“. Diese Sorge trifft auf FSRS nicht zu, das Gegenteil verfälscht.

**Entscheidung offen für Lucas und Melli,** weil der Konzepttext abweicht. Szenario 5 bleibt unverändert gültig, es prüft die Einstellung „aus“.

**Abgleich.** Der heutige Standard `false` widerspricht dem Befund. Gespeicherte Presets mit ausdrücklichem Wert behalten ihn.

### 5 · Lerntag-Grenze, Schichtdienst und Tageslimits (Lucas Punkt 4)

**Lerntag-Grenze.**

* `dayStartHour` bleibt pro Profil einstellbar (Standard 4). Die Oberfläche empfiehlt, die Grenze mitten in die Hauptschlafphase zu legen (B7, B9).
* Bei Nachtdiensten verschiebt man die Grenze nicht von Tag zu Tag. Häufiges Umstellen verschiebt Fälligkeiten und die Zuordnung „gleicher Tag“ (Q6, Auszug). Schichttage regelt der Dienstplan-Modus über Budgets (Konzept 4.8).

**Befund im Code.** ts-fsrs bestimmt „gleicher Tag“ (Kurzzeitformel ja oder nein) mit `dateChrono` ohne `fractionalDays` über den **UTC-Kalendertag**: `dateDiffInDays`, geprüft in `srs-kit/dist/esm/chrono/date`. Unser Lerntag beginnt dagegen um 4 Uhr Ortszeit. In Deutschland liegt die UTC-Mitternacht bei 1 bzw. 2 Uhr Ortszeit. Zwei Wiederholungen um 0:30 und 1:30 Uhr gehören bei uns zum selben Lerntag, für FSRS aber zu zwei Tagen (Langzeitformel). Bei Nachtdiensten kommt das regelmäßig vor.

**Empfehlung.** Eigenes ADR für `packages/scheduler`. Es klärt, ob ts-fsrs mit `temporalInstantChrono` (Zeitzone) oder mit einem verschobenen Zeitbezug an `dayStartHour` gekoppelt wird. Die Änderung braucht eine neue `adapter`-Version und neue Golden-Vektoren (0007), sie ist nicht Teil dieses ADR.

**Neue Karten.**

* `newPerDay` bleibt 20 (Konzept 4.8). Laut FAQ funktioniert FSRS gleich gut mit 5 oder 50 neuen Karten am Tag ([Q7], Auszug). Die Grenze ist also eine Frage der Arbeitslast, nicht der Genauigkeit.
* Die Oberfläche zeigt die geschätzte künftige Last (Simulator, Konzept 4.8).
* Neue Karten zählen nur bei `selection: 'due'` gegen das Limit, wie heute.

### 6 · Bewertungsschema: 2 Tasten oder 4/5 Stufen (Lucas Punkt 2)

**Empfehlung.**

* `binary` wird **globaler Standard** für neue Presets (B8). FSRS braucht nur „erinnert“ oder „vergessen“, uneinheitliches „Schwer“ und „Einfach“ verschlechtert die Vorhersage, und zwei Tasten machen die Entscheidung schneller.
* `four` und `confidence5` bleiben wählbar. Die Abbildung von `binary` bleibt 1 → Note 1, 2 → Note 3 (0008 Abschnitt 6). Note 2 („Schwer“) wird bewusst nicht benutzt, weil sonst die Schwierigkeit steigt, obwohl die Karte gekonnt war.
* Anki-Importe übernehmen das Schema nicht. Der Import setzt kein Preset-Schema.

**Metakognition.**

* Selbstbewertet wird immer erst nach dem Aufdecken der vollständigen Antwort. Das ist heute schon so, und es senkt die Überschätzung (B4).
* Die Oberfläche formuliert die Tasten als Kriterium und nicht als Gefühl: „Nicht gewusst“ und „Gewusst (vollständig)“, mit dem Hinweis „Teilweise gewusst zählt als nicht gewusst“.
* `confidence5` bildet „Gar nicht“ und „Kaum“ auf Note 1 ab. Die Sicherheitsstufe (`answer.value`) wird protokolliert und kann später für Statistik genutzt werden, zum Beispiel um sichere Fehler hervorzuheben (Hyperkorrektur, B4). Für FSRS gibt es keine Änderung.

**Abgleich.** Das Schema passt. Nur der Standard ändert sich von `four` zu `binary`. Gespeicherte Presets mit ausdrücklichem Wert bleiben unberührt.

**Folge für Tests.** Tests, die sich auf den Standard `four` verlassen, setzen das Schema ausdrücklich. Die Akzeptanztests tun das schon (`ratingScheme: 'four'` in der Bildverdeckungs-Umgebung).

### 7 · Reihenfolge in der Sitzung (Lucas Punkt 3)

**Befund.** Verschachteln und großer Abstand helfen (B2, B5), besonders bei leicht verwechselbaren Inhalten wie EKG-Rhythmen oder Medikamenten mit ähnlicher Indikation. Eine feste Reihenfolge birgt das Risiko, dass die Position im Stapel als Hinweis mitgelernt wird (Wissen, Effekte der Reihenfolge bei Listenlernen). Lernende schätzen Blocken und kleine Stapel als wirksamer ein, als sie sind (B2, [Q15]).

**Empfehlung.**

* Pro Auswahl gelten unterschiedliche Reihenfolgen:
  * Für `selection: 'due'` gilt als Standard `order: 'due'` mit `subdeckMode: 'mixed'`. Das entspricht der gemeinsamen Sortierung nach Fälligkeit, Anki-üblich und faktisch verschachtelt.
  * Für Durchgänge außer der Reihe (`all`) bleibt `fixed` mit `sequential` Standard, wie Melli es ausdrücklich will.

  Technisch ist das ein neues optionales Preset-Feld `orderDue` (Standard `due`/`mixed`), das `order` und `subdeckMode` nur bei `selection: 'due'` ersetzt. So bleibt Konzept 4.2 (feste Reihenfolge bei jedem Öffnen) für Durchgänge erfüllt.
* Neue und fällige Karten werden innerhalb der Klasse `dueKey` nicht weiter verändert. Lernschritte kommen vor Wiederholungen vor neuen Karten (0008, Nachtrag M2-B6). Da neue Karten am Ende kommen, sind ihre 10-Min.-Schritte bei einem langen Wiederholungsblock ohnehin vor Sitzungsende fällig. Wird ein Mischen von neuen Karten gewünscht, ist das ein späteres Feld `newMix`.
* Ein Hinweis in der Einstellungsoberfläche erklärt in einem Satz, warum Mischen beim täglichen Lernen hilft. Kein Zwang.

**Entscheidung offen für Melli,** weil Konzept 4.2 die feste Reihenfolge als ihren Wunsch führt. Der Vorschlag lässt sie für Komplettdurchgänge unangetastet.

### 8 · Teil-Ergebnisse und automatische Bewertung (Lucas Punkt 5)

**Bildverdeckung im Modus Erkunden.**

* Ist ein Feld als falsch markiert, schlägt die Ansicht „Nicht gewusst“ vor (`suggested: 'fail'`, hervorgehoben, Enter wählt). Begründung: Eine FSRS-Beobachtung ist binär. Eine Karte gilt nur als gekonnt, wenn alles saß, wie beim Kriterium in B3. Teilweise gewusst ist laut B4 eine Quelle von Überschätzung.
* Melli kann den Vorschlag überstimmen. Die markierten Felder werden wie in Szenario 6 beim nächsten Mal hervorgehoben.
* Für Inhalte, bei denen einzelne Felder oft scheitern, empfiehlt die Oberfläche die Modi `guessOneHideAll` bzw. `guessOneShowRest` (eine Karte je Feld, 0010). Dann plant FSRS jedes Feld einzeln. Das ist die genauere Lösung, wie Ankis „Hide all, guess one“.

**Lückentext.** `perCloze` (eine Karte je Lücke) bleibt Standard. Bei `single` gilt dieselbe Regel: Ist eine Lücke falsch, lautet der Vorschlag „Nicht gewusst“.

**Auswahlfragen.**

* Die automatische Prüfung bleibt ein **Vorschlag**, Melli bestätigt mit einer Taste (0010). Die Wertung bleibt „alles oder nichts“.
* Zusätzlich zeigt die Ansicht nach einer richtigen Antwort den Hinweis „Geraten? Dann ‚Nicht gewusst‘ wählen.“ Begründung: Raten bei 4 Optionen ist in 25 % der Fälle richtig, das blähte die Stabilität auf. Die Selbstbewertung nach Sicherheit nutzt außerdem die Hyperkorrektur (B4).
* Es gibt keine automatische Bewertung ohne Bestätigung. Das bleibt die Entscheidung aus 0010.

**Abgleich.** Für Auswahlfragen passt das (0010). Für Bildverdeckung im Modus Erkunden ist neu, dass markierte Felder `suggested: 'fail'` erzeugen.

### 9 · Auswirkungen auf Protokolle und Abnahmeszenarien 1 bis 5

**Protokolle.**

* Keine neuen Protokollfelder.
* Rückkehrer aus Lernschritten (Abschnitt 1) werden wie jede Wiederholung in der Sitzung mit `mode: 'retryRound'` protokolliert, `countedForFsrs` wie die Sitzung.
* Vorgezogene Wiederholungen tragen die tatsächliche Zeit. FSRS-6 verrechnet sie über die Kurzzeitformel.
* `dismiss` und `pull` sind nur Sitzungsereignisse und erzeugen kein Protokoll.
* Der neue Standard `offScheduleRunsAffectFsrs: true` erzeugt bei Durchgängen außer der Reihe `countedForFsrs: true`.
* Golden-Vektoren aus 0007 bleiben unverändert, weil sich die FSRS-Lernschritte nicht ändern.

**Szenarien.**

1. **Szenario 1** (fest, `endOfRun`, `selection: 'all'`) bleibt unverändert. `returnAt` gilt nur bei `due`. Neu ist ein Test 1b: dieselbe Abfolge unter `due` mit neuen Karten A bis E. A, C und E kommen nach „Gewusst“ einmal in der Wiederholungsrunde zurück (FSRS-Schritt 10 Min., mit `learnAhead` vorgezogen), B und D als Fehler. Neu öffnen ergibt wieder einen Plan in fester Reihenfolge (bei `orderDue` nach Fälligkeit).
2. **Szenario 2** bleibt gültig. Der Test setzt `failedAfterN` ausdrücklich. Mit dem neuen Standard 10 ist „nach N Karten“ bei kleinen Stapeln oft „am Ende“, der Test muss N also festlegen.
3. **Szenario 3** bleibt unverändert (`selection: 'all'`). Für `orderDue` kommt ein Plantest hinzu.
4. **Szenario 4.** Die Wiederaufnahme muss Karten mit `returnAt` wiederherstellen. Die Zeit ist im Ereignis gespeichert, nach der Wiederaufnahme gilt die Regel aus Abschnitt 1 gegen die aktuelle Uhr. `dismiss` bleibt bei der Wiederaufnahme erhalten. Neuer Test: Unterbrechung während eine Lernkarte wartet, Wiederaufnahme nach 15 Min., die Karte ist sofort an der Reihe.
5. **Szenario 5** bleibt unverändert. Der Test setzt `offScheduleRunsAffectFsrs: false` ausdrücklich, das tut er schon. Ein Gegentest prüft den neuen Standard.

## 10 · Nötige Änderungen (Liste, kein Code in diesem ADR)

**`packages/session`**

* `types.ts`:
  * `SessionEvent.rate` bekommt `returnAt?: IsoDateTime`.
  * Neue Ereignisse `dismiss { cardId, at }` und `pull { at }`.
  * `SessionConfig` bekommt `learnAheadMs` (Standard 1 200 000) und `sessionStepsMs`, das `learningStepsMs` ersetzt. Alte Snapshots: Fehlt es, gilt `learningStepsMs`.
  * `SessionState` bekommt `dismissed` und `pendingSteps`. `progress` zählt entlassene Karten als erledigt.
* `engine.ts`:
  * `replay` reiht Karten mit `returnAt` je `failedHandling` ein (Abschnitt 1.3), mit Sperre bis `returnAt − learnAhead`.
  * Wenn die Warteschlange leer ist, gilt die Vorziehregel. Sonst `waiting` mit `nextDueAt`.
  * `advanceRound` berücksichtigt Rückkehrer aus Lernschritten.
  * `dismiss` und `pull` falten.
  * `undo` verwirft nach dem zurückgenommenen `rate` zusätzlich `pull`, weil es wie `tick` zeitabhängig ist. `dismiss` bleibt erhalten, wie `remove`.
* `snapshot.ts`: `SessionSnapshotSchema` nimmt die neuen Ereignisse und Felder optional auf. `schemaVersion` bleibt 1, weil alles optional ist. Ein älterer Client verwirft einen Snapshot mit unbekanntem Ereignistyp als ungültig und beginnt neu. Das ist hinnehmbar (0008 Abschnitt 4) und wird so festgehalten.
* `controller.ts`:
  * `returnAt` aus `fsrsAfter` und `studyDayStart` berechnen, nur bei `selection: 'due'` und gezählter Bewertung.
  * Neue Befehle `dismiss(cardId)`, `pull()`, `continueRound()`.
  * Zustand `roundBreak` für den Zwischenbildschirm vor jeder Runde.
  * `openFailures` getrennt von `openSteps`.
* `plan.ts`: `orderDue` in `sessionConfigFrom` auflösen. `sessionSteps` mit Rückfall auf `learningSteps`, Warnung über `warn` bei Schritten ≥ 12 h.

**Betroffene Tests**

* `src/index.test.ts` (Engine):
  * Neue Fälle für `returnAt` je `failedHandling`, Vorziehen innerhalb von `learnAhead`, `waiting` jenseits davon, `pull`, `dismiss` (Fortschritt, `failedEver` bleibt), Undo mit `pull` und `dismiss`.
  * Bestehende `learningSteps`-Fälle auf `sessionStepsMs` umstellen.
* `src/plan.test.ts`: `orderDue`, `sessionSteps`-Rückfall, Warnung bei langen Schritten, neuer Standard `failedAfterN`.
* `src/snapshot.test.ts`: alte Snapshots ohne neue Felder, Rundlauf mit `returnAt`, `dismiss` und `pull`.
* `src/acceptance/acceptance.test.ts`:
  * Szenario 1b (`due`, Lernschritte kehren zurück).
  * Szenario 4 mit wartender Lernkarte.
  * Rundenpause mit „Für heute fertig“ (Fehlerliste bleibt).
  * `dismiss` nach drei Fehlern.
  * Gegentest zu Szenario 5 mit dem neuen Standard.
  * `baseSettings` setzt `ratingScheme` und `failedAfterN` ausdrücklich.
  * Bestehende Tests „learning steps: waits, then tick“ und „tick during another operation“ bleiben.

**Außerhalb von `packages/session`** (je eigene Aufträge)

* `packages/core`, `settings.ts`:
  * Neue Felder `learnAhead`, `sessionSteps` und `orderDue`.
  * Neue Standards: `offScheduleRunsAffectFsrs: true`, `ratingScheme: 'binary'`, `failedAfterN: 10`.
  * `explainSettings` zeigt die neuen Felder.
  * Tests: `schema.test.ts`, `presets.test.ts`.
* `packages/scheduler`: eigenes ADR zum Tagesbezug von ts-fsrs (UTC gegen `dayStartHour`, Abschnitt 5).
* `packages/card-types`: Erkunden-Modus der Bildverdeckung liefert `suggested: 'fail'` bei markierten Feldern.
* `apps/web`:
  * Wartebildschirm mit „Jetzt trotzdem wiederholen“ und „Für heute beenden“.
  * Rundenpause, Knopf „Für heute raus“.
  * Texte zu den Bewertungstasten, Hinweis „Geraten?“, Erklärtexte in den Einstellungen.
  * Alle Texte über i18n-Schlüssel.
* `docs/konzept.md` 4.2: Begründung „Durchgänge außer der Reihe zählen“ und Standard nach Entscheidung von Lucas und Melli anpassen.

## Alternativen

**Lernschritte in der Sitzung (Abschnitt 1)**

* **Lernschritte immer nach Zeit, auch bei `endOfRun`.** Das bricht Mellis feste Durchgänge auf: Karten erschienen mitten im Durchgang. Die Position liefert den nützlichen Abstand ohnehin.
* **FSRS-Schritte auch in Komplettdurchgängen zurückholen.** Das ändert Szenario 1 (gekonnte neue Karten kämen wieder) und widerspricht dem Zweck eines Durchgangs.
* **Kein Vorziehen, immer warten.** Das erzeugt Leerlauf ohne Lerngewinn. Der Abstand kommt bei Karten-Abständen aus den dazwischenliegenden Karten, nicht aus der Uhr (B2).
* **Immer sofort vorziehen.** Das ergibt Abrufe ohne Abstand (B2).

**„Nur Fehler“ (Abschnitt 3)**

* **Nur Karten, die am Ende noch falsch waren.** Das sortiert zu früh aus (B3, B4).

**Fehlerrunde (Abschnitt 2)**

* **Harte Obergrenze für Runden als Standard.** Melli will „bis alles gekonnt ist“. Der Abbruch geht über die Rundenpause und `dismiss`.

**Durchgänge außer der Reihe (Abschnitt 4)**

* **Nur den ersten Durchgang zählen, Fehlerrunden nicht.** Das hat dieselbe Verzerrung wie „aus“ für die Karten, die in der Fehlerrunde gekonnt wurden. FSRS-6 modelliert Wiederholungen am selben Tag ausdrücklich (B6).

## Folgen

* Melli bekommt Anki-ähnliches Lernen neuer Karten in der Sitzung mit „fällig“, ohne dass ihre festen Komplettdurchgänge sich ändern.
* Zwei Standardänderungen (`offScheduleRunsAffectFsrs`, `ratingScheme`) und eine Änderung der Reihenfolge bei „fällig“ (`orderDue`) brauchen die Zustimmung von Lucas und Melli. Ohne Zustimmung bleiben die heutigen Standards, und nur die Abschnitte 1 bis 3 werden umgesetzt.
* Der Tagesbezug von ts-fsrs (UTC) ist ein eigener Befund mit Folgen für Nachtdienste und bekommt ein eigenes ADR.
* Später prüfen:
  * Messen, wie oft Melli die Rundenpause mit „Für heute fertig“ beendet und wie oft sie `dismiss` nutzt.
  * Ob die FSRS-Optimierung (sobald aktiv) mit gezählten Durchgängen außer der Reihe eine geringere Abweichung (RMSE) erreicht.

## Quellen

- [Q1] open-spaced-repetition, „The Algorithm“ (FSRS-6, Stabilität nach Wiederholung am selben Tag): https://github.com/open-spaced-repetition/awesome-fsrs/wiki/The-Algorithm
- [Q2] Expertium, „Benchmark of Spaced Repetition Algorithms“: https://expertium.github.io/Benchmark.html
- [Q3] L. M. Sherlock, „Clarifications about FSRS-5 short-term memory and learning steps“ (Auszug): https://l-m-sherlock.notion.site/Clarifications-about-FSRS-5-short-term-memory-and-learning-steps-156c250163a180b3bdd5fe4c96f1cdda
- [Q4] Anki-Forum, „[FSRS-Helper] Learning-Steps Recommendations“ (Auszug): https://forums.ankiweb.net/t/fsrs-helper-learning-steps-recommendations/55417 und „FSRS 5: <1d Scheduling and Learning Steps“: https://forums.ankiweb.net/t/fsrs-5-1d-scheduling-and-learning-steps/50242
- [Q5] Anki-Handbuch, Deck Options: https://docs.ankiweb.net/deck-options.html
- [Q6] Anki-Handbuch, Preferences (Learn ahead limit, Next day starts at; Auszug): https://docs.ankiweb.net/preferences.html sowie https://forums.ankiweb.net/t/set-learn-ahead-limit-to-zero/49146
- [Q7] Anki, Frequently Asked Questions about FSRS (Auszug): https://docs.ankiweb.net/faqs/frequently-asked-questions-about-fsrs
- [Q8] Anki-Forum, „Pass/Fail Grading as Default“ (Auszug): https://forums.ankiweb.net/t/pass-fail-grading-as-default/34147 und „Low-key Anki“: https://digitalwords.net/anki/low-key/
- [Q9] Karpicke, J. D., & Roediger, H. L. (2008). The critical importance of retrieval for learning. Science, 319, 966–968: https://pubmed.ncbi.nlm.nih.gov/18276894/
- [Q10] Pyc, M. A., & Rawson, K. A. (2009). Testing the retrieval effort hypothesis. Journal of Memory and Language, 60, 437–447: https://doi.org/10.1016/j.jml.2009.01.004 (Befunde über Folgearbeiten, z. B. https://link.springer.com/article/10.3758/s13423-013-0434-z)
- [Q11] Successive Relearning, Übersichten: Dunlosky et al.: https://www.unh.edu/teaching-learning-resource-hub/sites/default/files/media/2023-06/itow-successive-relearning-dunlosky-greve-badali-wissman-rawson.pdf; Rawson & Dunlosky (2022), Current Directions in Psychological Science: https://journals.sagepub.com/doi/full/10.1177/09637214221100484; Higham et al.: https://eprints.soton.ac.uk/449677/1/Higham_et_al._in_press_JEdPsych.pdf
- [Q12] Rawson, K. A., & Dunlosky, J. (2011). Optimizing schedules of retrieval practice for durable and efficient learning: How much is enough? Journal of Experimental Psychology: General, 140, 283–302: https://doi.org/10.1037/a0023956 (Wissen, nicht online geprüft)
- [Q13] Kornell, N., & Bjork, R. A. (2008). Optimising self-regulated study: The benefits—and costs—of dropping flashcards. Memory, 16, 125–136: https://bjorklab.psych.ucla.edu/wp-content/uploads/sites/13/2016/07/Kornell_Bjork_2008_Memory.pdf
- [Q14] Dunlosky, J., & Rawson, K. A. (2012). Overconfidence produces underachievement. Learning and Instruction, 22, 271–280: https://doi.org/10.1016/j.learninstruc.2011.08.003; Sekundärquelle zu Feedback-Standards: https://pmc.ncbi.nlm.nih.gov/articles/PMC10381660
- [Q15] Kornell, N. (2009). Optimising learning using flashcards: Spacing is more effective than cramming. Applied Cognitive Psychology, 23, 1297–1317: https://doi.org/10.1002/acp.1537
- [Q16] Cepeda, N. J., et al. (2006). Distributed practice in verbal recall tasks. Psychological Bulletin, 132, 354–380: https://pubmed.ncbi.nlm.nih.gov/16719566/
- [Q17] Brunmair, M., & Richter, T. (2019). Similarity matters: A meta-analysis of interleaved learning and its moderators. Psychological Bulletin, 145, 1029–1052: https://pubmed.ncbi.nlm.nih.gov/31556629/
- [Q18] Butterfield, B., & Metcalfe, J. (2001). Errors committed with high confidence are hypercorrected. JEP:LMC, 27, 1491–1494: https://doi.org/10.1037/0278-7393.27.6.1491; Persistenz nach einer Woche: https://pubmed.ncbi.nlm.nih.gov/21989771/
- [Q19] Diekelmann, S., & Born, J. (2010). The memory function of sleep. Nature Reviews Neuroscience, 11, 114–126: https://doi.org/10.1038/nrn2762 (Wissen, nicht online geprüft)
- ts-fsrs 6.0.1 / srs-kit 1.0.1, Quelltext im Repo: `node_modules/.pnpm/@open-spaced-repetition+srs-kit@1.0.1/.../dist/esm/chrono/date/index.js` (`dateDiffInDays`, UTC-Kalendertag)

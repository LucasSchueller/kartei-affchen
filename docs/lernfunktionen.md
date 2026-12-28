# Lernfunktionen (v0.2)

Überblick für Nutzer und Entwickler. Grundlage: [ADR 0019](adr/0019-lernfunktionen-v02.md). Alles läuft offline, der Sync (ADR 0017) überträgt die Daten wie bisher.

## Glossar

* **Syntax in Karten:** `[[g:Begriff]]`, `[[g:Begriff|Text]]`, `[[g:<uuid>|Text]]`. Der Verweis löst sich beim Anzeigen auf: UUID direkt, sonst Begriff, Synonym oder lateinische Form (ohne Groß- und Kleinschreibung, NFC) in den Glossaren des Presets (`glossaryIds`, leer = alle). Nicht auflösbare Verweise erscheinen als normaler Text.
* **Auto-Verlinkung** (`packages/glossary`, ohne DOM): Begriffe, Synonyme und lateinische Formen ab 3 Zeichen, nur an Wortgrenzen, längster Treffer zuerst, keine Überlappung. Abkürzungen in Großbuchstaben vergleichen genau. Nicht verlinkt wird in Code, vorhandenen Verweisen, Links und Lücken. Modus `first` (erstes Vorkommen je Eintrag und Kartenseite) oder `all`. Die Notiz bleibt unverändert.
* **Popup:** Antippen (oder Enter auf dem fokussierten Begriff) zeigt Begriff, lateinische Form, Kurzerklärung und Quelle. „Mehr“ öffnet den vollen Eintrag, die Sitzung läuft weiter. Escape schließt.
* **Als Karten lernen:** legt für gewählte Einträge Basis-Notizen in einem Stapel an (`externalId = glossary:<entryId>:<variante>`). Ein zweiter Lauf legt nichts doppelt an.

## Verknüpfungen

* **Arten:** `relevantFor`, `seeAlso`, `causeOf`, `consequenceOf`, `oppositeOf`, `confusableWith`, dazu eigene Arten unter Einstellungen, „Verknüpfungsarten“. Jede hat eine Beschriftung je Richtung.
* **Rückverweise** werden nicht gespeichert, sondern beim Lesen über den Index auf dem Ziel gefunden. Ziele sind Notiz, Stapel oder Tag. Gelöschte Zielnotizen werden ausgefiltert, ausgehende Verknüpfungen einer gelöschten Notiz werden mitgelöscht.
* **`[[n:<id>|Text]]`** im Text öffnet die Vorschau der Zielnotiz.
* **Fehlerrunde:** Ist `studyLinkedOnFail` im Preset an und eine Karte wird mit „nicht gewusst“ bewertet, kommen bis zu 3 Karten verknüpfter Notizen in die nächste Fehlerrunde. Ohne FSRS-Protokoll, nicht doppelt.

* **Netzansicht** (`/verknuepfungen`, Einstieg auf der Stapelseite unter „Nachschlagen“ und im Kasten beim Lernen): Notizen (Kreis), Stapel (Quadrat) und Tags (Raute) als SVG mit Stapelfilter, Zoom und Verschieben; dieselben Verbindungen darunter als Liste. Antippen einer Notiz öffnet die Vorschau. Mit `?notiz=<id>` nur die Nachbarschaft bis Tiefe 2. Höchstens 150 Knoten (die nächsten bzw. am besten vernetzten), mit Hinweis. Notizen archivierter Stapel fehlen. Aufbau und Layout (kleine Kräfte-Simulation ohne Zufall, ohne Bibliothek) liegen in `packages/links`.

## Freitext und Erklärkarte

* **Freitext:** Eigene Antwort tippen, nach dem Aufdecken neben der Musterlösung. Mit Stichworten werden gefundene und fehlende markiert (Groß/klein und ae/ä egal, Teilwort genügt) und „gekonnt“ vorgeschlagen, wenn alle da sind. Bewertet wird immer vom Menschen. Die getippte Antwort wird nie gespeichert oder nach außen gemeldet.
* **Erklärkarte:** „Erkläre laut“, optional mit Aufnahme (nur wenn `MediaRecorder` da ist). Aufnahmen bleiben im Speicher der laufenden Karte.

## Dienstplan und Budget

* Pro Datum gibt es eine Tagesart (Standard: Normaler Tag, Wenig Zeit 15 Minuten, Frei, Kein Lernen 0). Eigene Arten und ein Standardbudget sind Nutzerdaten.
* **Regel: Fälligkeiten bleiben unverändert.** Das Budget wirkt nur auf die Auswahl, sonst stimmte die Neuberechnung aus den Protokollen nicht mehr.
* Neue Karten heute = `min(newPerDay, floor((Budget − Zeit der fälligen Wiederholungen) / Zeit je neuer Karte))`, nie unter 0. Zeitschätzung: Median der letzten 30 Tage, je Antwort höchstens 60 s (ohne Daten 20 s Wiederholung, 40 s neu).
* **Sanftes Ende:** Ist das Budget erreicht, wird einmal angeboten aufzuhören. Weiterlernen bleibt möglich.
* **Vorarbeiten:** Sind die nächsten 3 Tage knapper als ihre Last, bietet ein freier Tag Karten an, die dann fällig werden (`offSchedule`, zählt für FSRS nach Preset).

## Lernplan

Startansicht unter „Planung“ (`/planung`), der Kalender liegt daneben (`?tab=kalender`). Grundlage ist [ADR 0034](adr/0034-lernplan-ansicht.md), Logik in `packages/scheduler/src/study-plan.ts`.

* **Prüfungen:** Je Prüfung steht da, ob es reicht, sonst wie viele neue Karten drankommen und mit wie vielen Minuten mehr je Lerntag es passt. Aufgeklappt zeigen die Themen (Stapel der Prüfung oder Unterstapel) ihren Fortschritt.
* **Tage:** Wiederholungen, neue Karten, Minuten, Tagesart und Prüfungen, zuerst 14 Tage.
* **Ein Tag aufgeklappt:** die Stapel des Tages, was passiert, wenn er ausfällt, und die Wahl der Tagesart.
* Der Plan ist eine Vorschau. Er wird nicht gespeichert und **verschiebt keine Fälligkeit**.

## Prüfungen

* **Bereitschaft:** Mittelwert der vorhergesagten Abrufwahrscheinlichkeit am Prüfungstag (`forgettingCurve` aus `ts-fsrs`), neue Karten zählen 0. Umfang: Stapel (mit Unterstapeln) oder Tags.
* **Plan für heute:** Neue Karten verteilt auf die Tage bis 2 Tage vor der Prüfung (`ceil(neu / Tage)`), begrenzt durch das Tagesbudget. Auffrischen nur im Fenster der letzten 7 Tage und nur für Karten unter der Zielquote (Standard 0,9), die erst nach der Prüfung fällig wären. Die Reihenfolge geht nach niedrigster Abrufwahrscheinlichkeit.
* **Kurzfrist-Modus** („Prüfung in 7 Tagen“): Datum heute + 7, Auffrischen an allen Tagen.

## Pomodoro

Im Preset `timer = { pomodoroWork, pomodoroBreak }` in Minuten (Vorschlag 50/20, null = aus). Ist die Arbeitszeit um, wird die laufende Karte zu Ende bewertet, dann beginnt die Pause. „Pause überspringen“ und „5 Minuten länger“ sind möglich. Die Pause zählt nicht in die Antwortdauer. Der Zustand (Phase, Startzeit) liegt in der gespeicherten Sitzung und geht über Neuladen nicht verloren. Die Zeit läuft nach der Uhr, auch im Hintergrund. Keine Benachrichtigungen.

## Statistik

Alle Tage sind Lerntage nach `dayStartHour` und Zeitzone. Zurückgenommene Bewertungen zählen nie.

| Kennzahl | Formel |
| --- | --- |
| Heatmap | Wiederholungen je Lerntag, 365 Tage |
| Wiederholungen pro Tag | 30 Tage, getrennt neu, Wiederholung, Fehlerrunde |
| Behaltensquote | Anteil „gekonnt“ (Bewertung > 1) an Protokollen mit `countedForFsrs` und Zustand `review`, 30 Tage. Unter 20 Bewertungen: zu wenig Daten |
| Prognose | fällige Karten je Lerntag, 30 Tage, Überfälliges zählt zu heute |
| Fortschritt | neu, in Arbeit (Stabilität < 21 Tage), gefestigt (≥ 21 Tage), je Stapel ohne Unterstapel, getrennt nach Kern und Vertiefung |
| Schwächste Karten | Fehlerquote 90 Tage, mindestens 4 Bewertungen, höchstens 20 |
| Schwächste Felder | Bildverdeckungsfelder nach `failCount`, höchstens 20 |

## Austausch

Verknüpfungen stehen in jedem Export. Das Glossar ist in Sicherungen und beim Teilen aller Stapel vollständig enthalten, beim Teilen einzelner Stapel nur mit den Einträgen, die deren Karten zeigen. Prüfungen und Dienstplan nur in Sicherungen, ein geteiltes Paket enthält sie nicht (sie zählen im Import unter `unsupported`).

## Karten aussetzen, zurückstellen, archivieren

Konzept 4.1 und 4.8.

* **Aussetzen** (Menü „Karte“ in der Lernansicht oder Taste `S`): `Card.suspended`. Die Karte kommt in keiner Auswahl mehr dran, bis sie wieder freigegeben wird.
* **Bis morgen zurückstellen** (Menü oder Taste `B`): `Card.buriedUntil` ist der Beginn des nächsten Lerntags (`dayStartHour`, Zeitzone der Sitzung). Nur die Auswahl „fällig“ überspringt zurückgestellte Karten.
* Beides nimmt die Karte ohne Bewertungsprotokoll aus der laufenden Sitzung, auch aus Fehlerrunde und Lernschritten. Die Gesamtzahl im Fortschritt sinkt um eins, die Karte steht nicht mehr in der Fehlerliste dieser Sitzung. `Z` nimmt die letzte Aktion zurück (Karte und Sitzung), auch nach dem Fortsetzen.
* **Verwandte Karten zurückstellen** (`buryRelated`, je Stapel): nur bei der Auswahl „fällig“. Geplant wird höchstens eine Karte je Notiz; mit der ersten gezählten Bewertung werden die übrigen Karten der Notiz bis zum nächsten Lerntag zurückgestellt. Karten in Lernschritten sind ausgenommen. Rückgängig hebt das wieder auf.
* **Problemkarten:** ab 8 Fehlschlägen (`LEECH_LAPSES`) erscheint nach dem Aufdecken ein Hinweis mit Link zum Bearbeiten. Es wird nichts automatisch ausgesetzt.
* **Archivieren** („Bearbeiten“, dann „…“ am Stapel): Der Stapel samt Unterstapeln fehlt in Übersicht, Zählern, Sitzungen, Planung, Prüfungen und allem Vorausschauenden der Statistik (Prognose, Fortschritt, Schwachstellen). Heatmap und Behaltensquote zeigen die Vergangenheit weiter vollständig. Unten auf der Stapelseite lässt er sich unter „Archiviert“ wieder hervorholen.

## Karten ansehen und einzeln lernen

* Ein Klick in der Kartenliste klappt die Optionen auf, „Ansehen“ öffnet `/decks/<id>/ansehen?karte=<ID>`: aufdecken und durchblättern, ohne dass sich der Lernstand ändert.
* Der **Play-Knopf** an einer Zeile startet eine Sitzung nur mit den Karten dieser Notiz (`?list=note:<ID>`). Sie zählt normal.
* Regeln und Zahlen im Stapel: ADR 0031.

## Probeklausur

Unter `/probeklausur` (Einstieg auf der Prüfungsseite, mit `?pruefung=<id>` vorbelegt). Logik in `packages/session/src/mockExam.ts`, Oberfläche in `apps/web/src/exams/`.

* **Umfang:** ein Stapel mit Unterstapeln oder eine Prüfung. Archivierte Stapel und ausgesetzte Karten bleiben draußen, zurückgestellte gehören dazu.
* **Fragenarten:** Kartentypen mit `grade` und eigener Eingabe (`mockKinds.ts`). Vorausgewählt sind Single/Multiple Choice und Freitext, Reihenfolge und Zuordnen sind zuwählbar. Die Lernansichten werden nicht benutzt, weil sie Lösungen zeigen. Zuordnen teilt sich mit der Lernansicht nur die Auswahl (`MatchPicker`), die nie sagt, ob ein Paar stimmt.
* **Durchführung:** Vor und zurück, keine Auflösung. Die Restzeit läuft nach der Uhr und gibt bei Ablauf selbst ab. Verlassen fragt nach. Ein Neuladen verwirft die laufende Klausur, sie wird nicht gespeichert.
* **Auswertung:** `grade` bewertet, Freitext schätzt der Mensch neben der Musterlösung ein. Unbeantwortete Fragen gelten im Ergebnis als nicht richtig.
* **Protokolle:** geschrieben erst mit der Auswertung (bei Freitext nach der Selbsteinschätzung), Modus `exam`, richtig = 3, falsch = 1, je Karte einmal. Unbeantwortete Fragen werden nicht protokolliert. „Zählt für die Planung“ (Standard aus) rechnet wie eine Sitzung, sonst `countedForFsrs: false` und unveränderter Zustand. Getippter Text wird nie gespeichert. Die Log-IDs stehen beim Start fest, „Erneut speichern“ erzeugt keine Dubletten.
* **Falsche jetzt üben:** Kartenliste `?list=mock:<id>` der Lernansicht, nur für diesen Tab (`sessionStorage`).

## Kritzelblock

Zeichenfläche unter der Karte (`apps/web/src/study/ScratchPad.tsx`), per Stift-Knopf ein- und ausblendbar; die Wahl liegt nur lokal (`kartei.scratchPad`). Druck wirkt beim Stift auf die Strichstärke. Sobald ein Stift benutzt wurde, zeichnen Finger bis zum Neuladen der App nicht mehr (Handballen). „Strich zurück“ und „Leeren“. Die Zeichnung bleibt nach dem Aufdecken sichtbar, gehört zur gezeigten Karte und wird nie gespeichert.

## Abfragen zu zweit

Unter `/zu-zweit/<deckId>`, Einstieg im Auswahlmenü der Lernansicht. Eine Person hält das Gerät und sieht Frage und Lösung zugleich, die andere antwortet mündlich. Alle Karten des Stapels mit Unterstapeln in zufälliger Reihenfolge (`selection: 'all'`, ohne ausgesetzte Karten und archivierte Stapel). „Gewusst“, „Nicht gewusst“, „Weiter“ (Tasten 2, 1, Pfeil rechts), Hinweis auf Rollentausch alle 3, 5 oder 10 Karten, Ergebnis am Ende. Es wird **nichts** geschrieben, weder Protokolle noch Lernstand. Gezeigt werden die Textseiten des Typs; Bildverdeckung nutzt ihre eigene Ansicht (`solutionNeedsReview`), damit die gefragte Stelle erkennbar ist.

## Karten markieren

Das Fähnchen oben in der Lernansicht (Taste M) und an jeder Zeile im Kartenbrowser markiert eine einzelne Karte (`card.flags`, Wert `marked`, ADR 0030). Fähnchen aus Anki gelten ebenfalls als Markierung. Wiederfinden: Kartenbrowser mit Status „Markiert“ oder `ist:markiert`. Lernen: auf der Stapelseite „… markierte Karten lernen“ oder im Auswahlmenü der Lernansicht „Nur markierte“, jeweils mit Unterstapeln und auch, wenn nichts fällig ist. An einer markierten Karte lässt sich eine Frage oder ein gefundener Fehler notieren („Notiz ergänzen“, `card.markNote`). Beim Teilen eines Lernpakets gehen diese Notizen auf Wunsch mit, damit sie in den Stapel eingearbeitet werden können. Markieren ändert den Lernstand nicht und hat mit „zu prüfen“ nichts zu tun.

## Neue Version einer Quelle

Konzept 4.7. Wird beim Bearbeiten einer Quelle eine neue, nicht leere Version gespeichert, fragt die App, ob alle Karten der belegenden Notizen als „zu prüfen“ markiert werden sollen (`card.flags`, Wert `review-needed`; andere Flags bleiben). Gezählt werden die Belege der Notiz, nicht Zitate `[KÜRZEL 12]` im Text. Je Quelle führt ein Link in den Kartenbrowser (`quelle:KÜRZEL ist:prüfen`). In der Lernansicht steht nach dem Aufdecken „Zu prüfen“ mit dem Knopf „Geprüft“, der die Markierung entfernt. Der Lernstand bleibt unberührt.

## Lastschätzung

Konzept 4.8. „So viel kommt auf dich zu“ (Statistik) zeigt die geschätzten Minuten der nächsten 30 Lerntage, wenn weiter `newPerDay` neue Karten beginnen (`packages/scheduler/src/load.ts`, Zeiten aus `estimateSeconds`).

* Vorhandene Fälligkeiten zählen einmal am Fälligkeitstag (Überfälliges heute). Ihre späteren Wiederholungen im Zeitraum werden nicht simuliert, die Schätzung liegt dort eher niedrig.
* Eine neue Karte wird mit `ts-fsrs` durchgespielt (immer „Gut“, ohne Streuung, Behaltensquote und Lernschritte des Presets). Die erste Antwort kostet die Zeit einer neuen Karte, jede weitere die einer Wiederholung.
* Vergessen: Jede Wiederholung wird mit Wahrscheinlichkeit `1 − Behaltensquote` um eine Antwort teurer.
* Tageslimits gelten je Stapel samt Unterstapeln. Archivierte Stapel und ausgesetzte Karten zählen nicht.
* Hinweis auf der Planungsseite nur, wenn mindestens die Hälfte der 30 Tage ein Budget hat (in der Regel über das Standardbudget), ihre Last im Schnitt darüber liegt und überhaupt neue Karten anstehen.

## Belohnungen

Bananen, Level und Abzeichen unter `/sammlung`, berechnet aus den Lernprotokollen (`packages/stats/src/rewards.ts`, ADR 0024). Nichts verfällt, importierte Anki-Antworten zählen nicht, abschaltbar unter „Aussehen“. Dazu gehören eigene Rekorde (`records`) und ein Kleiderschrank für das Äffchen, der mit den Leveln wächst.

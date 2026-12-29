# 0024 · Belohnungen aus den Lernprotokollen

Status: angenommen (Auftrag Lucas, 2026-12-27: „verspielter, dynamischer und animiert, damit es mehr Gamification und Spaß gibt“)
Datum: 2026-12-27
Betrifft: `packages/stats`, `apps/web`, Konzept 1 (Leitprinzip 6) und 4.11

## Kontext

Die App soll mehr Spaß machen. Das Konzept verlangt zugleich wenig Druck, keinen Zwang durch Serien und keine Strafanzeigen. Die App läuft offline und auf mehreren Geräten.

## Entscheidung

- **Bananen:** Jede gewusste Antwort (Bewertung über „Nochmal“) bringt eine. Zurückgenommene Antworten zählen nicht.
- **Level:** Zwölf Stufen mit Namen, die Abstände wachsen (`LEVEL_STEPS`).
- **Abzeichen:** Sechs Arten mit Sternen (`BADGE_GOALS`): Lerntage insgesamt, Antworten, längste Serie an einem Tag, erst nicht und dann doch gewusste Karten, gefestigte Karten, Rückkehr nach mindestens sieben Tagen Pause.
- **Nichts verfällt.** Lerntage zählen insgesamt und nicht am Stück. Eine einmal gefestigte Karte zählt weiter, auch wenn sie später vergessen wird.
- **Alles wird aus den Protokollen berechnet**, nichts wird gespeichert. Dadurch gibt es keine Migration und kein neues Sync-Feld, und alle Geräte zeigen nach dem Abgleich dasselbe.
- **Aus Anki übernommene Antworten zählen nicht** (`ANKI_IMPORT_DEVICE_ID`), sonst wären alle Level vor der ersten Karte erreicht.
- Belohnungen und Animationen lassen sich getrennt abschalten.

## Alternativen

- Tagesserie wie bei Duolingo: widerspricht Leitprinzip 6 und bestraft Schichtdienst.
- Eigener Punktestand im Datenmodell: bräuchte Regeln für das Zusammenführen und könnte von den Protokollen abweichen.
- Punkte nach Schwierigkeit oder Tempo: lädt dazu ein, unehrlich zu bewerten, und verschlechtert damit die Planung.

## Folgen

- Bananen nur für gewusste Karten könnten zu geschönten Bewertungen verleiten. Dagegen stehen das Abzeichen „Drangeblieben“ für erst nicht gewusste Karten, die Zählung aller Antworten bei „Fleißige Pfoten“ und der Verzicht auf Ranglisten und Tagesziele. Nach dem Pilot mit Melli prüfen.
- Sitzungsende und Sammlung lesen alle Protokolle einmal. Die Startseite liest nur die von heute.
- Neue Ziele oder Stufen gelten rückwirkend. Bestehende Ziele deshalb nur ergänzen und nicht anheben.

## Ergänzung 2026-12-27: eigene Rekorde und Kleiderschrank

Auftrag Lucas: weitere Sprüche und Animationen, Highscores und Kleinigkeiten beim Leveln.

- **Rekorde sind nur eigene Bestwerte**, ohne Vergleich mit anderen und ohne Anzeige, wie viel noch fehlt: längste Serie an einem Tag, längste Zeit, nach der eine Karte noch gewusst wurde, meiste Fehlversuche vor dem Knacken einer Karte und meiste Bananen an einem Tag.
- **Gemeldet wird ein Rekord erst am Sitzungsende**, ab einem Mindestwert (`RECORD_CHEER_FROM`) und nur, wenn ein früherer Wert übertroffen wurde. Der beste Tag wird nie gemeldet, damit niemand für die Zahl zu lange lernt. Er steht nur in der Sammlung.
- **Die längste Erinnerung** zählt ab der letzten Antwort auf die Karte, auch wenn diese nur zum Üben war und nicht für FSRS zählte. Bei Karten aus Anki beginnt sie mit der letzten Wiederholung dort. Die Antwort selbst ist hier gegeben, der Bestwert also echt.
- Treffen später Antworten eines zweiten Geräts ein, können sie eine Serie teilen. Ein Rekord kann dadurch kleiner werden.
- „Härteste Nuss“ würdigt Karten, die lange nicht saßen. Ehrliches „Nochmal“ ist damit auch ein Weg zu einem Rekord.
- **Kleidungsstücke hängen allein am Level** und brauchen keine eigene Speicherung. Nur die Auswahl liegt auf dem Gerät.

## Ergänzung 2026-12-29: 1000 Level

Wunsch von Melli („mach gerne so 1000 Level“), Freigabe Lucas.

- **Kleine, fast gleiche Abstände:** 25 Bananen am Anfang, ab Level 150 immer 100. Level 1000 liegt bei 94.350 Bananen, bei 100 gewussten Karten am Tag nach etwa zweieinhalb Jahren.
- **Niemand verliert etwas.** Keine der zwölf alten Schwellen steigt, ein Test prüft das. Die bisherigen Kleidungsstücke kommen bei fast derselben Bananenzahl wie vorher, höchstens 25 Bananen früher und nie später. Die Krone kommt mit Level 100.
- **Namen gehören zu Rängen.** 20 Ränge, jeder ab dem zweiten mit einem neuen Kleidungsstück. Zwischen zwei Rängen nennt der Aufstieg nur das Level.

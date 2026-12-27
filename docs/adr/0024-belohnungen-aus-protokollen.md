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

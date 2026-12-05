# Offene Fragen

## Offen

* 2026-12-05 · Melli · Soll eine Karte, die nach „Gut“ in einen kurzen Lernschritt (z. B. 10 Minuten) kommt, in derselben Sitzung noch einmal drankommen (wie in Anki und in M1), oder erst in der nächsten Sitzung (aktuelles Verhalten nach ADR 0008)? Und soll für „Fällige Karten“ standardmäßig „Lernschritte“ statt „Ende des Durchgangs“ gelten (Konzept 4.2 empfiehlt das)? Annahme bis zur Antwort: erst in der nächsten Sitzung, Standard „Ende des Durchgangs“ (ADR 0008).
- 2026-12-05 · Melli · Sollen bereits fällige Karten in einem Durchgang außer der Reihe (zählt nicht für FSRS) trotzdem für FSRS zählen? Annahme in ADR 0008: nein (Abnahmeszenario 5).
- 2026-12-05 · Melli · Fehlerrunden standardmäßig unbegrenzt, bis alles gekonnt ist? Annahme in ADR 0008: ja.
- 2026-12-05 · Melli · Auswahl „Nur Fehler“: zählen auch Karten, die in der Fehlerrunde später gekonnt wurden? Annahme in ADR 0008: ja.
- 2026-12-05 · Melli · Passt ein Tagesbeginn um 4 Uhr (Lerntag-Grenze für Fälligkeit und Tageslimits) zu Nacht- und Schichtdiensten? Einstellbar ist er ohnehin (ADR 0007).
- 2026-12-05 · Melli · Mellis Sprach-Transkript bricht bei den Verknüpfungen ab. Welche Wünsche kamen danach noch?
- 2026-12-05 · Melli · Hauptgerät zum Lernen (iPad, iPhone oder Laptop)?
- 2026-12-05 · Melli · Reichen zwei Bewertungstasten (gekonnt, nicht gekonnt)?
- 2026-12-05 · Melli · Soll im Bildverdeckungs-Modus „Erkunden“ jedes Feld einzeln als nicht gewusst markiert werden können?
- 2026-12-05 · Melli · Standardquelle für Glossar-Erklärungen?
- 2026-12-05 · Melli · Läuft Anki während des Umstiegs parallel weiter oder gibt es einen Stichtag?
- 2026-12-05 · Melli · (M3) Auswahlfragen: Soll die App nach „Prüfen“ selbst bewerten, oder reicht eine hervorgehobene Empfehlung, die du mit einem Tipp bestätigst? Annahme: Empfehlung, Bewertung bleibt bei dir.
- 2026-12-05 · Melli · (M3) Multiple Choice: Zählt eine teilweise richtige Antwort als falsch? Annahme: ja, alles oder nichts; Empfehlung „Nochmal“.
- 2026-12-05 · Melli · (M3) Bildverdeckung „Erkunden“: Ist „aufgedecktes Feld noch einmal antippen = nicht gewusst“ verständlich, und sollen markierte Felder automatisch „Nochmal“ empfehlen? Annahme: verständlich, keine automatische Empfehlung.
- 2026-12-05 · Melli · (M3) Fehlerrunde bei Bildverdeckung: Nur die als falsch markierten Felder verdecken und den Rest zeigen? Annahme: ja.
- 2026-12-05 · Melli · (M3) Lückentext „alle in einer Karte“: Lücken einzeln antippen und aufdecken wie bei der Bildverdeckung? Annahme: in M3 alle auf einmal, einzeln als späterer Wunsch.
- 2026-12-05 · Melli · (M3) „Ebenen lernen“: Ist „nur Kern lernen“ als Filter der Sitzung gemeint, oder soll Vertiefung nur ausgeblendet angezeigt werden? Annahme: Filter der Sitzung und des Zählers.
- 2026-12-05 · Melli/Lucas · (M3) Lernkarten (Lernschritt, Neu-Lernen) einer ausgeblendeten Ebene bleiben unbegrenzt überfällig, bis die Ebene wieder sichtbar ist. Ist das gewollt? Annahme: ja.
- 2026-12-05 · Lucas · Mailanbieter (Kriterien in Konzept 9.4), wird später entschieden.
- 2026-12-05 · Lucas · Zeitpunkt für das Apple-Entwicklerkonto (spätestens M9).

## Beantwortet

- 2026-12-05 · Lucas · `konva` und `react-konva` (MIT) als Abhängigkeiten nur im Editor-Chunk? Ja (Plan M3, Frage 7).
- 2026-12-05 · Lucas · TipTap erst in M8, in M3 Markdown-Textfelder mit Werkzeugleiste? Ja (Plan M3, Frage 8, ADR 0010 Abschnitt 10).
- 2026-12-05 · Lucas · Bilder höchstens 2560 px lange Kante, WebP 0,85 (Ausweichweg JPEG)? Ja (Plan M3, Frage 9).
- 2026-12-05 · Lucas · Darf Melli vor M6 den Bildverdeckungs-Editor auf dem echten iPad testen? Ja (Plan M3, Frage 10).
- 2026-12-05 · Sichtbarkeit des ghcr-Pakets? Öffentlich (Lucas). Nach dem ersten Push einmal in den Paket-Einstellungen umstellen, Watchtower braucht dann keinen Token.

- 2026-12-05 · Mehrere Nutzer? Ja, Melli und eine Freundesgruppe, Registrierung nur per Einladung.
- 2026-12-05 · Login? E-Mail und Passwort, Passkeys, SSO mit Google (kostenlos) und Apple (mit Entwicklerkonto).
- 2026-12-05 · Hosting? Eigener Root-Server, Postgres, eigenes Backend statt Supabase.
- 2026-12-05 · Lucas · Impressum und Datenschutzerklärung: Wer schreibt sie? Lucas selbst, wir liefern Vorlagen mit Platzhaltern als Arbeitspaket K11 in M5 (Plan M5, ADR 0012 Abschnitt 10). Vorlagen ins Repo, echte Texte nur als Dateien auf dem Server.
- 2026-12-05 · Lucas · Konto löschen: Daten auf dem Gerät bleiben standardmäßig, Kästchen „Auch hier löschen“ aus? Ja (ADR 0012 Abschnitt 6).
- 2026-12-05 · Lucas · 60 Tage Sitzungsdauer, Sperre ab 10 Fehlversuchen, höchstens 60 Minuten Sperrzeit? Ja (ADR 0012 Abschnitte 3 und 4).
- 2026-12-05 · Lucas · Erster Admin: Der Server-Koordinator legt ihn per `docker exec … cli.js invite` an und gibt Lucas den Link? Ja (Plan M5, ADR 0012 Abschnitt 5, Entwurf 007).
- 2026-12-05 · Lucas · Passwort-Mindestlänge 7 Zeichen? „7 reichen“. Im ADR vermerkt, dass NIST SP 800-63B mindestens 8 empfiehlt. Ausgleich: Argon2id, Rate Limits, Sperre, Prüfung gegen häufige Passwörter (Vorschlag, noch nicht beauftragt) (ADR 0012 Abschnitt 3, Plan M5 „Entschiedene Fragen“).
- 2026-12-05 · Vermarktung? Später denkbar, nur im Hinterkopf behalten (Konzept 9.10).

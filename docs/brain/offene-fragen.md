# Offene Fragen

## Offen

* 2026-12-05 · Melli · (Umfang „Nur Fehler“) Zählen Karten auch, die in der Fehlerrunde später gekonnt wurden? Annahme in ADR 0008: ja. Stand: Best Practice wird recherchiert, noch keine Antwort.
* 2026-12-05 · Melli · (M3, neu formuliert, a) Auswahlfragen: Soll die App nach „Prüfen“ selbst bewerten, oder reicht eine hervorgehobene Empfehlung, die du mit einem Tipp bestätigst? Die bisherige Frage wurde nicht verstanden. Annahme bis zur Antwort: nur Empfehlung, Bewertung bleibt bei dir.
* 2026-12-05 · Melli · (M3, neu formuliert, b) „Nur Kern lernen“: Die Antwort „ausgeblendet“ ist mehrdeutig. Meint sie (1) Vertiefungskarten aus der Runde nehmen oder (2) den Vertiefungsinhalt auf der Karte einklappen? Bisherige Annahme aus dem Plan: Filter der Sitzung und des Zählers, also Option 1.
* 2026-12-05 · Lucas · Mailanbieter (Kriterien in Konzept 9.4), wird später entschieden.
* 2026-12-05 · Lucas · Zeitpunkt für das Apple-Entwicklerkonto (spätestens M9).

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

- 2026-12-05 · Melli (über Lucas) · Läuft Anki während des Umstiegs parallel weiter oder gibt es einen Stichtag? Antwort: Nach dem Umstieg nur noch Kartei-Äffchen, kein Parallelbetrieb mit Anki. Folge: Einmaliger Umstieg, danach kein Anki-Parallelbetrieb.
- 2026-12-05 · Melli (über Lucas) · Hauptgerät zum Lernen (iPad, iPhone oder Laptop)? Antwort: Laptop und iPad. Folge: keine weitere Folge genannt.
- 2026-12-05 · Melli (über Lucas) · Abgebrochenes Sprach-Transkript (Verknüpfungen): Welche Wünsche kamen danach noch? Antwort: Transkript verworfen. Folge: Daraus kommen keine Wünsche in die Planung.
- 2026-12-05 · Melli (über Lucas) · Passt ein Tagesbeginn um 4 Uhr zu Nacht- und Schichtdiensten? Antwort: Tagesbeginn später frei konfigurierbar, bleibt einstellbar, Standard 4 Uhr. Folge: Standard 4 Uhr bleibt, Einstellung bleibt verfügbar (ADR 0007).
- 2026-12-05 · Melli (über Lucas) · Reichen zwei Bewertungstasten (gekonnt, nicht gekonnt)? Antwort: Zwei reichen, aber einstellbar. Folge: Standard 2 Tasten, umgesetzt in `feat/m3-melli-answers`.
- 2026-12-05 · Melli (über Lucas) · Standardquelle für Glossar-Erklärungen? Antwort: Notfallsanitäter-Lehrbuch, sonst wissenschaftliche Quellen. Folge: Für das Glossar-Milestone vormerken; als Nutzerdaten speichern, nicht hart codiert.
- 2026-12-05 · Melli (über Lucas) · Lernschritte in derselben Runde: Soll eine Karte nach „Gut“ im kurzen Lernschritt (z. B. 10 Minuten) in derselben Sitzung wieder drankommen? Antwort: Ja, Best Practice wird recherchiert. Folge: Nachtrag ADR 0008 in Arbeit. Der Standard für „Fällige Karten“ (Lernschritte statt Ende des Durchgangs) ist in der Antwort nicht ausdrücklich genannt und im Nachtrag zu klären.
- 2026-12-05 · Melli (über Lucas) · Zählen bereits fällige Karten in einem Durchgang außer der Reihe für FSRS? Antwort: Nein, zählt nicht für FSRS. Folge: Bestätigt die Annahme aus ADR 0008 (Abnahmeszenario 5).
- 2026-12-05 · Melli (über Lucas) · Fehlerrunden standardmäßig unbegrenzt, bis alles gekonnt ist? Antwort: Fehlerrunden bis alles gekonnt, aber individuell abbrechbar. Folge: Abbrechen bleibt pro Fall möglich.
- 2026-12-05 · Melli (über Lucas) · Teilweise richtige Multiple-Choice-Antwort: falsch? Antwort: Ja, teilweise richtig gilt als falsch. Folge: Falsch Gewähltes wird markiert.
- 2026-12-05 · Melli (über Lucas) · (M3) Bildverdeckung „Erkunden“: Ist „aufgedecktes Feld noch einmal antippen = nicht gewusst“ verständlich? Antwort: Ja, Antippen = nicht gewusst ist verständlich. Folge: Markierte Felder empfehlen automatisch „Nochmal“. Plan M3 ist anzupassen (bisherige Annahme: keine automatische Empfehlung).
- 2026-12-05 · Melli (über Lucas) · (M3) Fehlerrunde bei Bildverdeckung: Nur die als falsch markierten Felder verdecken? Antwort: Alles verdeckt. Folge: Plan M3 ist anzupassen (bisherige Annahme: nur falsche Felder verdecken).
- 2026-12-05 · Melli (über Lucas) · (M3) Lückentext „alle in einer Karte“: Lücken einzeln antippen? Antwort: Lücken einzeln antippen. Folge: Plan M3 ist anzupassen (bisherige Annahme: alle auf einmal).
- 2026-12-05 · Melli (über Lucas) · (M3) Lernkarten einer ausgeblendeten Ebene bleiben unbegrenzt überfällig, bis die Ebene wieder sichtbar ist? Antwort: Ja. Folge: Annahme bestätigt.

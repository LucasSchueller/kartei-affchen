# Offene Fragen

## Offen

* 2026-12-25 · Lucas · Exportiertes `.apkg` (mit Bildverdeckung) und CrowdAnki-Paket einmal in echtem Anki öffnen. Bisher nur mit dem eigenen Leser geprüft.
* 2026-12-19 · Lucas · (M4) Inventur F1 mit Mellis Datei lokal ausführen und nur die Zahlen schicken: `pnpm --filter @kartei/anki inventory "<datei>"`.
* 2026-12-19 · Lucas · (M4) Privaten Abnahmetest F14 lokal ausführen (PowerShell): `pnpm turbo run build --filter=@kartei/anki...` und danach `$env:ANKI_PRIVATE_FIXTURE="C:\pfad\sammlung.colpkg"; pnpm --filter @kartei/anki test:integration`. Ausgabe nur Zahlen.
* 2026-12-19 · Lucas · (M4) Sicherung auf den Server vor M7 für den Pilot gewünscht? Vorschlag nein, Datei-Sicherung mit Erinnerung reicht bis M7.
* 2026-12-19 · Lucas · (M4) Tag `Anki-Import::Prüfen` für Ersatzweg-Notizen in Ordnung?
* 2026-12-19 · Melli · (M4) Bildverdeckungen beim Import als „Eins raten“ mit Historie (umgesetzt) oder gleich „Erkunden“ ohne Historie?
* 2026-12-19 · Melli · (M4) Nutzt sie Textfarben oder Unterstreichung mit Bedeutung (z. B. rot = Cave)? Audio oder Formeln? Der Import entfernt Farben und zählt sie im Bericht.
* 2026-12-19 · Melli · (M4) Eigene Anki-Optionen (neue Karten pro Tag, Behaltensquote, Lernschritte, Tagesgrenze) übernehmen? Davon hängt F13 ab.
* 2026-12-19 · Melli · (M4) War FSRS in Anki eingeschaltet? (Erwartung an Fälligkeiten nach dem Import)
* 2026-12-19 · Lucas · (M7) ReviewLog.at mit Serverzeit korrigieren? Empfehlung: nein.
* 2026-12-19 · Lucas · (M7) Manueller Test mit zwei Geräten und Flugmodus (Ablauf in `docs/plan/m7.md` Abschnitt 8) durchführen und Ergebnis schicken.
* 2026-12-05 · Lucas · Mailanbieter (Kriterien in Konzept 9.4), wird später entschieden.
* 2026-12-05 · Lucas · Zeitpunkt für das Apple-Entwicklerkonto (spätestens M9).
* 2026-12-27 · Lucas · Speicherort für die Sicherung außer Haus? Empfehlung: Hetzner Storage Box BX11 (ADR 0035). Vorhandener zweiter Speicherort mit SFTP oder S3 geht genauso.

## Beantwortet

* 2026-12-27 · Lucas · Farbige Hintergrund-Markierungen aus Anki darstellen? **Antwort:** später als Funktion bauen (Markierung mit kleiner Farbpalette in Editor und Anzeige). Bis dahin übernimmt der Import den Text ohne Farbe und zählt die Stellen; ein erneuter Import holt die Farben nach. **Umgesetzt** am 2026-12-27 (ADR 0026).
* 2026-12-19 · Lucas · (M7) Erste Anmeldung mit lokalen Daten an ein Konto mit Daten: automatisch zusammenführen oder nach Hinweis? Derzeit passiver Hinweis, Abgleich startet sofort. **Antwort (2026-12-20):** ja, nach Hinweis.
* 2026-12-19 · Lucas · (M7) Grabsteine dauerhaft behalten? **Antwort (2026-12-20):** ja.
* 2026-12-19 · Lucas · (M7) Jedes Gerät lädt alle Bilder, Auswahl je Stapel später? **Antwort (2026-12-20):** ja.
* 2026-12-19 · Lucas · (M7) Grenzen 2 GB je Nutzer und 32 MB je Datei? **Antwort (2026-12-20):** ja.

* 2026-12-05 · Melli · Umfang „Nur Fehler“: **Entschieden nach Recherche (ADR 0013, von Lucas angenommen):** jede Karte, die in der Runde mindestens einmal falsch war, auch wenn sie später gekonnt wurde.
* 2026-12-05 · Melli · (M3) Auswahlfragen: App zeigt nach „Prüfen“ eine hervorgehobene Empfehlung, Melli bestätigt mit einem Tipp. **Antwort:** „find ich gut mit Tipp“. Folge: aktuelles Verhalten (C13) bleibt.
* 2026-12-05 · Melli · (M3) „Nur Kern lernen“: **Antwort:** einstellbar. Folge: bleibt die Einstellung „Ebenen lernen“ pro Preset (C8/C10, Filter von Sitzung und Zähler); Einklappen von Vertiefungsinhalt innerhalb einer Karte ist nicht vorgesehen, bei Bedarf später.
- 2026-12-05 · Melli · Zwei Bewertungstasten (gekonnt, nicht gewusst) reichen und sind der Standard; vier Tasten und fünf Stufen bleiben pro Preset wählbar (ADR 0010, Nachtrag „Antworten Melli“).
- 2026-12-05 · Melli · Bildverdeckung „Erkunden“: jedes Feld einzeln als nicht gewusst markieren ist verständlich; markierte Felder empfehlen automatisch „Nochmal“.
- 2026-12-05 · Melli · Fehlerrunde bei Bildverdeckung: alle Felder verdeckt, nicht nur die markierten; frühere Fehler bleiben dezent hervorgehoben.
- 2026-12-05 · Melli · Lückentext „alle Lücken in einer Karte“: Lücken einzeln antippen und aufdecken, „Aufdecken“ öffnet alle.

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

## M8 Lernfunktionen

Gearbeitet wird mit der Empfehlung, bis Lucas anders entscheidet (Quelle: `docs/plan/m8.md`).

1. Das Tagesbudget verschiebt keine Fälligkeiten, sondern begrenzt neue Karten, beendet sanft und schlägt Vorarbeiten vor (ADR 0019 Abschnitt 5). **Empfehlung ja**, sonst stimmt die Neuberechnung aus Protokollen nicht mehr.
2. Neutrale Standard-Tagesarten („Normaler Tag“, „Wenig Zeit“, „Frei“, „Kein Lernen“), Melli legt Schule, Wache usw. selbst an? **Empfehlung ja** (nichts auf einen Beruf zuschneiden).
3. Sprachaufnahmen der Erklärkarte nur während der Karte, nie gespeichert? **Empfehlung ja**, Speichern frühestens mit M9.
4. Google: keine Tokens speichern, Verknüpfen nur bei gleicher bestätigter Adresse? **Empfehlung ja.**
5. Prüfungen und Dienstplan nur in Sicherungen, nicht in geteilten Paketen? **Empfehlung ja.**
6. Lucas legt in der Google Cloud Console einen OAuth-Client (Webanwendung) an, Redirect-URI `https://kartei.amoplex.de/api/auth/ba/callback/google`, und gibt ID und Secret direkt an den Server-Koordinator (Nachricht 013). Passt das? **Empfehlung ja.**


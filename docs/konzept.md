# App-Konzept · Kartei-Äffchen (modulare Karteikarten-App)

Stand 05.12.2026, Fassung 2 · Grundlage für den Umsetzungs-Agenten in Claude Code (Koordinator plus Teil-Agenten)

Fassung 2 übernimmt die Infrastruktur-Übergabe vom 05.12.2026 (Root-Server bei Strato, Docker Compose, Postgres, ca. 3 GB RAM, Deployment über GitHub Actions, ghcr.io und Watchtower). Supabase entfällt, an seine Stelle tritt ein eigenes schlankes Backend (Abschnitt 9). Inhalte und Lizenzfragen der Karten werden getrennt betrachtet, hier geht es um die technische Umsetzung.

Dieses Dokument beschreibt Funktionsumfang, Datenmodell, Austauschformat, Architektur und Tech-Stack. Es ist bewusst allgemein gehalten. Die App ist eine konfigurierbare Alternative zu Anki, die für beliebigen Stoff taugt. Mellis Notfallsanitäter-Ausbildung ist der erste Anwendungsfall und liefert die Anforderungen, darf aber nirgends fest im Code stehen (keine fest verdrahteten Fachgebiete, Quellen oder Kartenraster).

Bezug zu den anderen Projektdokumenten. `Projektplan.md` sah die App als Phase 4 nach einem Entscheidungstor vor. Dieses Konzept ersetzt den dort genannten Verweis auf `07_Karten_und_App_Konzept.md`. Anforderungen aus `Lernprofil_Melli.md` und `Bestandsaufnahme.md` sind unten eingearbeitet und mit **[Profil]** markiert. Mellis Wünsche aus dem Sprach-Transkript vom 05.12.2026 sind mit **[Melli]** markiert.

---

## 1 · Ziele und Leitprinzipien

1. **Allgemein und modular.** Kern, Kartentypen, Import/Export, Sync und Oberfläche sind getrennte Module. Neue Kartentypen kommen als Plugin dazu, ohne den Kern anzufassen.
2. **Konfigurierbar statt festgelegt.** Fast jedes Lernverhalten ist pro Stapel einstellbar, mit Voreinstellungen (Presets), die an Unterstapel vererbt werden. Gute Standardwerte, damit man ohne Einstellen sofort lernen kann.
3. **Offen im Format.** Alles lässt sich als JSON (plus Medien) exportieren und wieder importieren, ohne Lernfortschritt zu verlieren. Anki-Import und Anki-Export sind Pflicht, damit es keinen Lock-in gibt.
4. **Evidenzbasiert.** Abrufübung, verteilte Wiederholung (FSRS), Verschachteln, Elaboration und Dual Coding sind eingebaut. Keine Lerntyp-Etiketten.
5. **Offline zuerst.** Lernen muss auf der Wache, im Rettungswagen und im Krankenhaus ohne Netz funktionieren. Sync ist ein Zusatz, keine Voraussetzung.
6. **Wenig Druck.** Kein Zwang durch Streaks oder rote Zahlen. Prüfungsdruck setzt Melli stark zu **[Profil]**, also motivieren statt mahnen.
7. **Belegbar.** Jede Karte kann Quellenangaben tragen und zeigt sie dezent an. Das ist für Mellis Vertrauen zentral **[Profil]**.

---

## 2 · Marktüberblick · was andere Apps gut machen

| App                                          | Stärke, die wir übernehmen                                                                                                                                                                                                                        | Schwäche, die wir vermeiden                                                                                                                                                                                                                           |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Anki** (Desktop, AnkiMobile, AnkiDroid)    | FSRS-6 als Planer, Notiztypen mit Feldern und Vorlagen, Lückentext, Bildverdeckung, Unterstapel, Presets, Tags, Suchsyntax, Lastausgleich und „Easy Days“, FSRS-Simulator, Leech-Erkennung, Kartenbrowser, Statistiken, Kritzelblock auf dem iPad | Bedienung sperrig, viele Einstellungen ohne Erklärung, Bildverdeckung erzeugt immer eine Karte pro Feld, feste Stapelreihenfolge mit „Fehler am Ende“ nur über Umwege, keine Verknüpfungen zwischen Karten, kein Prüfungstermin, iOS-App kostet extra |
| **RemNote**                                  | Notizen und Karten verknüpft, Konzepte und Rückverweise, Prüfungsplaner mit Prüfungsdatum, PDF-Anmerkungen mit Kartenbezug                                                                                                                        | Notizen-Zwang, Abo für Kernfunktionen                                                                                                                                                                                                                 |
| **Brainscape**                               | Selbsteinschätzung der Sicherheit auf 1 bis 5 (Confidence-Based Repetition), sehr einfache Bewertung                                                                                                                                              | kein moderner Planer, wenig Kartentypen                                                                                                                                                                                                               |
| **Quizlet**                                  | mehrere Lernmodi für denselben Stoff (Karten, Test, Zuordnen, Schreiben)                                                                                                                                                                          | kaum echte verteilte Wiederholung                                                                                                                                                                                                                     |
| **Mochi**                                    | Karten in Markdown, schlank, Vorlagen                                                                                                                                                                                                             | kleine Community, wenig Kartentypen                                                                                                                                                                                                                   |
| **SuperMemo**                                | Prioritäten pro Element, inkrementelles Lesen                                                                                                                                                                                                     | sehr komplex                                                                                                                                                                                                                                          |
| **Medizin-Fragenbanken** (z. B. AMBOSS-Stil) | Prüfungsfragen mit ausführlicher Erklärung pro Antwortoption, Probeklausuren mit Zeitlimit                                                                                                                                                        | Fremdinhalte, keine eigene Kartenerstellung                                                                                                                                                                                                           |
| **Duolingo**                                 | sanfte tägliche Routine, kleine Ziele                                                                                                                                                                                                             | aggressive Streak-Mechanik                                                                                                                                                                                                                            |

Fazit. Kein verbreitetes Werkzeug deckt Mellis Kombination ab (feste Reihenfolge pro Stapel, eine Bildkarte mit frei aufdeckbaren Feldern, Begriffs-Popups mit Quelle, Querverweise zwischen Karten, Prüfungstermin, Schichtdienst). Anki kommt am nächsten und dient als Referenz für das Datenmodell, damit der Import von Mellis 1.836 Karten sauber klappt.

---

## 3 · Kernkonzepte

```
Sammlung
 └─ Stapel (Baum, beliebig tief)            ← Einstellungen über Preset, vererbbar
     └─ Notiz (Inhalt, Kartentyp, Felder)   ← Quellen, Tags, Ebene Kern/Vertiefung, Verknüpfungen
         └─ Karte(n) (aus der Notiz erzeugt) ← Lernzustand FSRS, Position im Stapel
             └─ Wiederholungsprotokoll       ← jede Bewertung, nur anhängen, nie ändern
Glossar (Fachbegriffe)   Quellen (Bücher, Leitlinien)   Prüfungstermine   Lernplan
```

- **Notiz und Karte sind getrennt** (wie in Anki). Eine Notiz „ASS · Dosis“ kann eine Karte erzeugen, eine Lückentext-Notiz mehrere. Lernfortschritt hängt an der Karte, Inhalt an der Notiz.
- **Eine Notiz liegt in genau einem Stapel**, kann aber über Tags und Verknüpfungen in beliebig vielen Zusammenhängen auftauchen. Gefilterte Ansichten („alle Karten mit Tag Kardio und Ebene Kern“) ersetzen Mehrfachablage.
- **Stapel sind ein Baum.** Unterstapel beliebig tief **[Melli]**. Lernen eines Elternstapels schließt die Unterstapel ein, wahlweise gemischt oder nacheinander (Einstellung, siehe 4.2).

---

## 4 · Funktionen im Detail

### 4.1 Stapel und Organisation

- Stapel anlegen, verschachteln, per Ziehen umsortieren, umbenennen, verschieben, archivieren.
- Pro Stapel Farbe und Symbol (z. B. Atmung grün, Gyn rosa, Pädiatrie lila **[Profil]**). Die Farbe färbt Kartenkopf und Kartenrand beim Lernen.
- Karten innerhalb eines Stapels per Ziehen in eine feste Reihenfolge bringen **[Melli]**. Die Position ist eine Eigenschaft des Stapels, nicht der Sitzung.
- Tags mit Hierarchie (`Kardio::ACS`), Suche mit einfacher Syntax (`tag:Kardio ebene:kern fällig:heute typ:bildverdeckung "Orthopnoe"`).
- Kartenbrowser als Tabelle mit Filter, Mehrfachauswahl und Sammelaktionen (verschieben, taggen, zurücksetzen, aussetzen).
- Aussetzen (Karte pausiert) und Zurückstellen bis morgen, wie in Anki.

### 4.2 Lernsitzung · Reihenfolge und Wiederholen der Fehler

Das ist der wichtigste Wunsch **[Melli]** und gleichzeitig der Punkt, an dem Anki unflexibel ist. Die Sitzung wird deshalb über drei unabhängige Einstellungen gesteuert.

**Achse 1 · Auswahl** (welche Karten kommen dran)

| Option                    | Beschreibung                                                                                   |
| ------------------------- | ---------------------------------------------------------------------------------------------- |
| Fällige Karten (Standard) | FSRS entscheidet, was heute fällig ist, plus neue Karten bis zum Tageslimit                    |
| Ganzer Stapel             | alle Karten des Stapels, unabhängig von Fälligkeit, ideal für Durchgänge in fester Reihenfolge |
| Nur Fehler                | Karten, die im letzten Durchgang oder in den letzten X Tagen falsch waren                      |
| Eigener Filter            | Suche als Grundlage (z. B. nur Ebene Kern, nur Bildverdeckung)                                 |

**Achse 2 · Reihenfolge**

| Option                    | Beschreibung                                                         |
| ------------------------- | -------------------------------------------------------------------- |
| Feste Reihenfolge         | genau die im Stapel festgelegte Reihenfolge, bei jedem Öffnen gleich |
| Zufällig                  | bei jedem Öffnen neu gemischt                                        |
| Gemischt über Unterstapel | Karten aus allen Unterstapeln abwechselnd (Verschachteln)            |
| Nach Fälligkeit           | dringendste zuerst (wie Anki)                                        |

Bei Elternstapeln mit fester Reihenfolge gilt die Reihenfolge der Unterstapel und darin die jeweilige Kartenreihenfolge.

**Achse 3 · Umgang mit nicht gekonnten Karten**

| Option                                                               | Beschreibung                                                                                                                              | Passt zu                      |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| Am Ende des Durchgangs wiederholen (Standard bei fester Reihenfolge) | erst den Stapel vollständig in Reihenfolge, danach eine Fehlerrunde, so lange bis alle gekonnt oder die Höchstzahl an Runden erreicht ist | feste Reihenfolge **[Melli]** |
| Nach N Karten wieder einstreuen                                      | die Karte taucht nach z. B. 5 Karten wieder auf                                                                                           | zufällig                      |
| Nach Zeit (Lernschritte)                                             | wie Anki, nach 1 Min. und 10 Min.                                                                                                         | Fällige Karten                |
| Gar nicht in dieser Sitzung                                          | nur FSRS plant neu                                                                                                                        | schnelle Durchgänge           |

Verhalten beim Schließen. Die Fehlerrunde gehört nur zur laufenden Sitzung. Wird der Stapel neu geöffnet, startet er wieder in der festgelegten Reihenfolge **[Melli]**. Optional „Dort weitermachen, wo ich aufgehört habe“, falls eine Sitzung unterbrochen wurde (Einsatz, Alarm).

**Zusammenspiel mit FSRS.** Jede Bewertung wird protokolliert und aktualisiert den Gedächtniszustand der Karte, auch in Durchgängen mit fester Reihenfolge. Die Reihenfolge des Stapels ändert sich dadurch nie. Pro Stapel einstellbar ist „Durchgänge außer der Reihe zählen für die Planung“ (an/aus). Standard ist **an** (ADR 0013): FSRS rechnet mit der tatsächlich vergangenen Zeit, eine vorzeitige Wiederholung ist also korrekt verbucht, während nicht gezählte Wiederholungen die Stabilität überschätzen ließen. „Aus“ bleibt für Vorschau, Probeklausur oder Lernen mit anderen. Bei „aus“ wird nur protokolliert und die Fehlerliste gepflegt.

**Lernschritte in der Sitzung (ADR 0013).** Steht eine Karte nach einer gezählten Bewertung in einem FSRS-Lernschritt, der noch vor dem nächsten Lerntag endet, kommt sie bei „Fällige Karten“ in derselben Sitzung zurück. Bei „Am Ende des Durchgangs“ in die nächste Runde (hinter die Fehler), sonst nach N Karten oder nach Zeit. Wenn nichts anderes mehr ansteht, werden Lernkarten bis zu „Vorziehen bis“ (Standard 20 Min.) früher gezeigt. Liegt der Schritt weiter weg, erscheint ein Wartebildschirm mit „Jetzt trotzdem wiederholen“ und „Für heute beenden“. Ganzer Stapel, Nur Fehler und Filter ändern sich dadurch nicht.

**Fehlerrunden abbrechen (ADR 0013).** Vor jeder Runde erscheint ein Zwischenbildschirm („Weiter“ oder „Für heute fertig“). Nach drei Fehlern derselben Karte in einer Sitzung bietet die Ansicht „Für heute raus“ an. „Nur Fehler“ enthält jede Karte, die in der letzten Sitzung mindestens einmal falsch war, auch wenn sie später gekonnt wurde.

**Reihenfolge bei fälligen Karten.** Bei „Fällige Karten“ gilt `orderDue` (Standard: nach Fälligkeit, über Unterstapel gemischt), bei allen anderen Auswahlen `order` und `subdeckMode`. Feste Reihenfolge bleibt damit für Komplettdurchgänge unangetastet.

**Bewertungsschema** (pro Preset wählbar)

- 2 Tasten · Nicht gewusst / Gewusst (vollständig) **[Melli]**, Standard für Melli. Hinweis in der Oberfläche: „Teilweise gewusst zählt als nicht gewusst“
- 4 Tasten · Nochmal / Schwer / Gut / Einfach (wie Anki)
- 5 Stufen Sicherheit (wie Brainscape), intern auf FSRS abgebildet

### 4.3 Kartentypen (als Plugins)

Jeder Typ ist ein Modul mit eigenem Schema, Editor, Lernansicht, Bewertungslogik und der Regel, wie viele Karten er aus einer Notiz erzeugt.

| Typ                          | Beschreibung                                                                                                                                               | Priorität |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| **Basis**                    | Vorderseite, Rückseite, optional umgekehrt                                                                                                                 | MVP       |
| **Lückentext**               | `{{c1::Antwort}}` wie Anki, mehrere Lücken in einer Karte oder eine Karte pro Lücke                                                                        | MVP       |
| **Bildverdeckung**           | siehe 4.4                                                                                                                                                  | MVP       |
| **Single/Multiple Choice**   | mit Verneinungsfragen („Welche Aussage trifft **nicht** zu?“), Erklärung pro Antwortoption, Optionen mischen **[Profil]**                                  | MVP       |
| **Freitext**                 | Antwort tippen oder handschriftlich (Apple Pencil), dann Selbstvergleich mit Musterlösung, optional Stichwort-Abgleich **[Profil]**                        | v0.2      |
| **Erklärkarte**              | „Erkläre in drei Sätzen, was bei COPD passiert“, laut antworten, optional Sprachaufnahme und Vergleich mit Musterlösung **[Profil]**                       | v0.2      |
| **Pfeilkette / Reihenfolge** | Schritte einer Ursache-Folge-Kette in die richtige Reihenfolge bringen (Pathophysiologie) **[Profil]**                                                     | v0.3      |
| **Ablauf** | Farbige Kästen mit Verzweigungen, einzeln umdrehbar (Behandlungspfade) **[Profil]** | v0.7 |
| **Steckbrief / Tabelle**     | Tabelle mit verdeckbaren Zellen, z. B. SAA-Medikament mit Indikation, KI, Dosis, Altersbegrenzung, Durchführung, jede Zeile einzeln abfragbar **[Profil]** | v0.3      |
| **Zuordnen**                 | Begriff zu Definition ziehen                                                                                                                               | später    |
| **Merkwort**                 | Akronym aufdecken Buchstabe für Buchstabe (ABTABS, GLÜSAUM) **[Profil]**                                                                                   | später    |

Allgemeine Kartenfelder für alle Typen: Quellenangaben, Ebene (Kern, Vertiefung), Tags, Verknüpfungen, Notizfeld „Eigene Anmerkung“, Zusatzinfo, die erst nach dem Aufdecken erscheint (die graue Vertiefung **[Profil]**).

### 4.4 Bildverdeckung · eine Karte mit frei aufdeckbaren Feldern

Mellis Wunsch **[Melli]** ist eine einzige Karte pro Bild, in der alle verdeckten Felder in beliebiger Reihenfolge angetippt und aufgedeckt werden. Anki erzeugt dagegen pro Feld eine eigene Karte. Deshalb drei Modi pro Notiz:

| Modus                         | Lernen                                                                               | Planung                                                                                                                                                                             |
| ----------------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Erkunden** (Standard)       | eine Karte, alle Felder verdeckt, Antippen deckt einzeln auf, Knopf „Alle aufdecken“ | eine Gesamtbewertung, optional Markierung einzelner Felder als „nicht gewusst“. Diese Felder werden beim nächsten Mal farbig hervorgehoben und in der Fehlerrunde gezielt abgefragt |
| **Eins raten, alle verdeckt** | eine Karte pro Feld, alle anderen Felder verdeckt                                    | eine FSRS-Karte pro Feld (wie Anki)                                                                                                                                                 |
| **Eins raten, Rest sichtbar** | eine Karte pro Feld, andere Felder offen                                             | wie oben                                                                                                                                                                            |

Editor. Bild einfügen (Datei, Kamera, Zwischenablage, Screenshot), Rechteck, Ellipse und Freiform-Vieleck zeichnen, Felder gruppieren (Gruppe wird gemeinsam aufgedeckt), pro Feld optionaler Antworttext und Hinweis, Feldfarbe, Deckkraft. Koordinaten werden relativ (0 bis 1) gespeichert, damit sie bei jeder Bildgröße stimmen. Zoomen und Verschieben beim Lernen auf dem iPad.

Optional später. Felder automatisch über Texterkennung vorschlagen (Beschriftungen im Bild finden und verdecken).

### 4.5 Fachbegriffe verlinken (Glossar mit Popup)

**[Melli]** Ein Wort auf der Karte antippen öffnet ein kleines Feld mit Erklärung aus einer festgelegten Quelle.

- **Glossar** als eigene Sammlung. Eintrag mit Begriff, Synonymen, lateinischer Form **[Profil]**, Kurzerklärung, ausführlicher Erklärung, Quellenangabe (z. B. „retten NS S. 529“), optional Bild.
- **Standardquelle** pro Glossar einstellbar (z. B. „retten Notfallsanitäter, 2023“). Mehrere Glossare möglich (Fachbegriffe, Abkürzungen, Medikamente).
- **Verlinken** manuell im Editor oder automatisch: Begriffe aus dem Glossar werden beim Anzeigen erkannt und dezent unterstrichen (pro Stapel an/aus, nur erstes Vorkommen oder alle).
- Popup zeigt Kurzerklärung und Quelle, Antippen auf „Mehr“ öffnet den vollen Eintrag, ohne die Sitzung zu verlassen.
- Glossar-Einträge können selbst als Karten gelernt werden (Begriff → Erklärung, Latein → Deutsch).
- Die Glossar-Inhalte können über die Projekt-Pipeline aus den Büchern erzeugt und geprüft werden (Belegpflicht wie bei den Zusammenfassungen).

### 4.6 Verknüpfungen zwischen Karten und Themen

**[Melli]** Eine Karte soll anzeigen, dass ihre Info auch für ein anderes Thema oder eine Karte in einem anderen Stapel relevant ist.

- Verknüpfungen zwischen Notizen mit Art: „auch relevant für“, „siehe auch“, „Ursache von“, „Folge von“, „Gegenteil von“, „Verwechslungsgefahr mit“. Die Arten sind frei erweiterbar.
- Verknüpfungen sind beidseitig. Karte A zeigt „relevant für B“, Karte B zeigt automatisch den Rückverweis.
- Verknüpfungen zu Themen statt einzelnen Karten möglich (Ziel ist dann ein Stapel oder Tag).
- Anzeige beim Lernen nach dem Aufdecken als kleiner Kasten „🔗 Auch wichtig bei · Herzinsuffizienz (Kardio)“. Antippen zeigt eine Vorschau der verknüpften Karte als Überlagerung, die Sitzung bleibt bestehen.
- Option pro Stapel: „Verknüpfte Karten bei Fehlern mit abfragen“ (wenn eine Karte nicht gewusst wurde, kommt die verknüpfte Karte in die Fehlerrunde). Das stützt die Pathophysiologie, Mellis größte Schwäche **[Profil]**.
- Später eine Netzansicht der Verknüpfungen pro Thema.

Hinweis. Das Transkript bricht bei diesem Punkt mitten im Satz ab („… dass man die Info zum Beispiel bei“). Der Rest von Mellis Wunschliste fehlt noch und muss nachgereicht werden.

### 4.7 Quellen und Belege

- Quellenverzeichnis (Werk, Auflage, Jahr, Kürzel wie NS, AP, SAA, Seitenversatz zwischen PDF und gedruckter Seite).
- Pro Notiz beliebig viele Belege `{Quelle, Seite, optional Abschnitt}`. Anzeige klein und grau am Ende **[Profil]**.
- Feld „Lizenz“ an Quelle und Medien (z. B. „nur Eigengebrauch“). Beim Teilen wird gewarnt und auf Wunsch entfernt (siehe 4.12).
- Versionsstand pro Quelle (SAA 2025, nächste Fassung Juli 2027). Bei neuer Version lassen sich alle betroffenen Karten filtern und als „zu prüfen“ markieren **[Profil]**.

### 4.8 Planung · FSRS, Tagesbudget, Schichtdienst, Prüfungen

- **FSRS-6** über die Bibliothek `ts-fsrs`. Gewünschte Behaltensquote pro Preset (Standard 0,9). Parameter-Optimierung aus den eigenen Wiederholungen, sobald genug Daten da sind.
- **Tagesbudget in Minuten statt nur in Kartenzahl.** Die App schätzt die Dauer aus den bisherigen Antwortzeiten.
- **Dienstplan-Modus.** Tage als Schule, Wache, Krankenhaus, Frei oder Nachtdienst markieren (manuell oder per Kalenderimport). Jede Art hat ein eigenes Budget, z. B. Krankenhaus 15 Minuten **[Profil]**. Die Planung verteilt die Last vorausschauend, ähnlich Ankis „Easy Days“ und Lastausgleich.
- **Prüfungstermine.** Prüfung anlegen mit Datum und Umfang (Stapel, Tags). Die App sorgt dafür, dass bis dahin alle Karten mindestens einmal gelernt sind und die geschätzte Erinnerungswahrscheinlichkeit am Prüfungstag hoch ist (vergleichbar mit dem Prüfungsplaner von RemNote). Blockabschlüsse werden oft erst eine Woche vorher bekannt **[Profil]**, deshalb auch ein Kurzfrist-Modus „Prüfung in 7 Tagen“.
- **Neue Karten begrenzen.** Tageslimit pro Preset, Warnung wenn die künftige Last das Budget übersteigt (FSRS-Simulator wie in Anki). Hintergrund ist der Befund, dass 72 % der Anki-Karten nie gelernt wurden **[Profil]**.
- **Leech-Erkennung.** Karten, die wiederholt scheitern, werden markiert und zum Überarbeiten vorgeschlagen (meist zu lang oder unklar).

### 4.9 Lernmodi neben der normalen Sitzung

- **Probeklausur.** Zufällige MC/SC- und Freitextfragen aus einem Umfang, mit Zeitlimit, Auswertung am Ende, optional ohne Einfluss auf FSRS. Gegen Prüfungsangst **[Profil]**. Keine festen Abfragerunden, nur auf Wunsch.
- **Pomodoro-Timer** 50/20 eingebaut **[Profil]**, Länge einstellbar, Sitzung pausiert in der Pause.
- **Laut lernen.** Option „Antwort laut sprechen“ mit Aufnahme und Wiedergabe neben der Musterlösung, später Sprache-zu-Text mit Abgleich. Melli lernt durch Sprechen **[Profil]**.
- **Kritzelblock.** Mit Apple Pencil auf die Karte schreiben, bevor man aufdeckt (wie in AnkiMobile).
- **Lernen mit anderen.** Später ein Abfragemodus für zwei Personen am selben Gerät (eine fragt, die andere antwortet), passend zum Wiederholen mit Mit-Azubis **[Profil]**.
- **Fallbeispiel-Modus** und **SAA-Dosierungstrainer** stehen als Erweiterungen im Projektplan. Fallbeispiele trainiert Melli laut eigener Aussage lieber gesprochen als mit Karten **[Profil]**, deshalb niedrige Priorität.

### 4.10 Darstellung und Bedienung

- Hell, dunkel, automatisch. Schriftgröße, Zeilenabstand, optional leseschwäche-freundliche Schrift.
- Kartenvorlagen mit eigenem CSS pro Kartentyp und Stapel (wie Anki, aber mit fertigen Designs zur Auswahl).
- Fachgebietsfarben, Merke-, Cave- und Exkurs-Kästen als Formatvorlagen **[Profil]**.
- Tastenkürzel am Laptop, Wischgesten auf iPhone und iPad, große Tippflächen.
- Rückgängig für die letzte Bewertung.
- Alle Texte auf Deutsch, Oberfläche übersetzbar vorbereitet (i18n).

### 4.11 Statistik

- Kalender-Heatmap, Wiederholungen pro Tag, echte Behaltensquote, Prognose der nächsten 30 Tage.
- Fortschritt pro Stapel (neu, in Arbeit, gefestigt), Ebene Kern getrennt von Vertiefung.
- Schwächste Karten und Felder (auch einzelne Bildverdeckungsfelder).
- Prüfungsbereitschaft pro Prüfungstermin.
- Lernplan-Ansicht: Themen aus Mellis LERNPLAN 2 mit Fortschritt **[Profil]**.
- Ton bewusst ermutigend, keine Strafanzeigen.

### 4.12 Import, Export und Teilen

- **Eigenes Austauschformat** (siehe Abschnitt 6) für Stapel, Notizen, Medien, Glossar, Verknüpfungen, optional Lernfortschritt.
- **Anki-Import** von `.apkg` und `.colpkg` inklusive Bildverdeckung, Medien, Tags und Lernhistorie. Testfall ist Mellis Sammlung `Anki-save-29.11.26.colpkg` (1.820 Notizen, 373 Bildverdeckungen) **[Profil]**.
- **Anki-Export** als `.apkg`, damit Melli jederzeit zurück kann.
- **CSV-Import** für einfache Listen.
- **Wiederholter Import ohne Fortschrittsverlust.** Notizen tragen eine stabile ID. Wird eine korrigierte Fassung importiert (z. B. aus der Prüf-Pipeline), werden Inhalte aktualisiert und der Lernstand bleibt erhalten. Geänderte Karten lassen sich optional als „geändert, bitte ansehen“ markieren.
- **Anki-Stapel einlesen** ist ausdrücklich gewünscht (Lucas, 05.12.2026). Importierte Stapel werden vollständig in das eigene Datenmodell übernommen und sind danach normale Stapel der App. Notiztypen, die keinem eigenen Kartentyp entsprechen, landen als Basis-Karte mit dem gerenderten HTML, damit nichts verloren geht.
- **Teilen** (Ausbaustufe v1.0, Ansatz offen für Bessere, falls sich etwas Fertiges findet). Vorschlag in drei Stufen:
  1. **Als Datei.** `.lernpaket` exportieren und weitergeben, ohne Lernstand. Geht ab v0.1.
  2. **Als Abo-Stapel innerhalb der App.** Ein Nutzer veröffentlicht einen Stapel für bestimmte andere Nutzer oder per Einladungslink. Die Empfänger erhalten eine Kopie mit Verweis auf das Original. Veröffentlicht der Autor eine neue Version, werden Änderungen übernommen, der Lernstand der Empfänger bleibt erhalten, und Felder, die ein Empfänger selbst geändert hat, werden nicht überschrieben (Konflikt wird angezeigt). Das entspricht dem Modell gemeinsam gepflegter Anki-Stapel und baut auf denselben stabilen IDs wie der Re-Import auf.
  3. **Austausch mit Anki-Nutzern.** Export als `.apkg`. Zusätzlich lohnt sich Import und Export im **CrowdAnki-Format** (JSON plus Medienordner, verbreitet für gemeinsam auf GitHub gepflegte Anki-Stapel), weil es offen und textbasiert ist und gut zu unserem JSON-Format passt.
- Vor dem Teilen prüft die App Lizenzfelder und warnt bei Inhalten mit „nur Eigengebrauch“. Die inhaltliche Regelung wird getrennt geklärt.
- **Sicherung.** Automatisches lokales Backup und vollständiger Export als Datei.

### 4.13 KI-Funktionen (optional, später, standardmäßig aus)

- Karten aus Zusammenfassungen vorschlagen, immer mit Belegen und erst nach Freigabe.
- Freitext- und Erklärantworten gegen die Musterlösung bewerten.
- Zu lange Karten aufteilen (Minimalinformationsprinzip).
- Die App ruft KI nur über ein austauschbares Modul auf. Inhalte aus lizenzierten Büchern gehen nur dorthin, wo das geklärt ist **[Profil]**.

---

## 5 · Datenmodell (Kern)

TypeScript-Skizze. IDs sind UUIDv7 (zeitlich sortierbar, offline erzeugbar). Alle Objekte tragen `createdAt`, `updatedAt`, `deletedAt` (weiches Löschen für Sync).

```ts
type ID = string; // UUIDv7

interface Deck {
  id: ID;
  parentId: ID | null;
  name: string;
  position: number;
  color?: string;
  icon?: string;
  presetId: ID;
  overrides?: Partial<PresetSettings>;
  description?: string;
}

interface Preset {
  // vererbbare Einstellungen
  id: ID;
  name: string;
  settings: PresetSettings;
}

interface PresetSettings {
  selection: 'due' | 'all' | 'mistakes' | 'filter';
  order: 'fixed' | 'random' | 'interleaved' | 'due';
  subdeckMode: 'sequential' | 'mixed';
  failedHandling: 'endOfRun' | 'afterNCards' | 'learningSteps' | 'none';
  failedAfterN?: number; // Standard 10
  learningSteps?: string[]; // FSRS-Lernschritte, z. B. ['1m','10m']
  sessionSteps?: string[]; // nur für failedHandling 'learningSteps'; fehlt: learningSteps
  learnAhead?: string; // Standard '20m'
  orderDue?: { order: 'fixed' | 'random' | 'interleaved' | 'due'; subdeckMode: 'sequential' | 'mixed' }; // Standard due/mixed
  maxRetryRounds?: number;
  offScheduleRunsAffectFsrs: boolean;
  resumeInterrupted: boolean;
  ratingScheme: 'binary' | 'four' | 'confidence5';
  desiredRetention: number; // 0.7 bis 0.97
  newPerDay: number;
  reviewLimitPerDay: number;
  dailyMinutes?: number;
  showTier: ('kern' | 'vertiefung')[];
  autoLinkGlossary: 'off' | 'first' | 'all';
  glossaryIds: ID[];
  studyLinkedOnFail: boolean;
  buryRelated: boolean; // Geschwisterkarten zurückstellen
  timer: { pomodoroWork: number; pomodoroBreak: number } | null;
  fsrsParams?: number[]; // optimierte Gewichte
}

interface Note {
  id: ID;
  deckId: ID;
  type: string; // 'basic' | 'cloze' | 'image-occlusion' | 'choice' | ...
  typeVersion: number;
  fields: Record<string, unknown>; // vom Kartentyp-Schema definiert
  tags: string[];
  tier: 'kern' | 'vertiefung';
  sources: SourceRef[];
  externalId?: string; // stabile ID aus Pipeline oder Anki-GUID
  license?: string;
}

interface Card {
  id: ID;
  noteId: ID;
  ordinal: number; // welche Karte der Notiz (Lücke 2, Feld 5 …)
  position: number; // feste Reihenfolge im Stapel
  fsrs: {
    due: string;
    stability: number;
    difficulty: number;
    state: number;
    reps: number;
    lapses: number;
    lastReview?: string;
  };
  suspended: boolean;
  buriedUntil?: string;
  flags?: string[];
  subItems?: Record<string, { lastFailed?: string; failCount: number }>; // Bildverdeckungsfelder
}

interface ReviewLog {
  // nur anhängen
  id: ID;
  cardId: ID;
  at: string;
  rating: number;
  durationMs: number;
  mode: 'scheduled' | 'offSchedule' | 'exam' | 'retryRound';
  countedForFsrs: boolean;
  failedSubItems?: string[];
  fsrsBefore: object;
  fsrsAfter: object;
  deviceId: string;
}

interface Link {
  id: ID;
  fromNoteId: ID;
  to: { noteId?: ID; deckId?: ID; tag?: string };
  kind: string;
  note?: string;
}

interface GlossaryEntry {
  id: ID;
  glossaryId: ID;
  term: string;
  synonyms: string[];
  latin?: string;
  short: string;
  long?: string;
  sources: SourceRef[];
  image?: ID;
}

interface Source {
  id: ID;
  short: string;
  title: string;
  edition?: string;
  year?: number;
  pageOffset?: number;
  version?: string;
  license?: string;
  url?: string;
}
interface SourceRef {
  sourceId: ID;
  page?: string;
  section?: string;
}

interface Exam {
  id: ID;
  name: string;
  date: string;
  scope: { deckIds: ID[]; query?: string };
  targetRetention: number;
}

interface DayPlan {
  date: string;
  kind: string;
  minutes: number;
} // Dienstplan
interface Media {
  id: ID;
  mime: string;
  hash: string;
  width?: number;
  height?: number;
  license?: string;
}
```

Inhalte der Felder sind **Markdown mit festgelegten Erweiterungen**. Das ist für KI-erzeugte Karten, Versionierung und Lesbarkeit im Austauschformat am einfachsten.

| Syntax                                                   | Bedeutung                           |
| -------------------------------------------------------- | ----------------------------------- |
| `{{c1::Antwort::Hinweis}}`                               | Lücke (Anki-kompatibel)             |
| `[[g:Orthopnoe]]` oder `[[g:<id>\|Text]]`                | Glossar-Verweis                     |
| `[[n:<noteId>\|Text]]`                                   | Verweis auf andere Notiz            |
| `[NS 529]`                                               | Beleg (wird zu SourceRef aufgelöst) |
| `:rot[Text]` (auch gelb, orange, rosa, lila, blau, gruen) | farbige Markierung (ADR 0026)          |
| `:::merke … :::`, `:::cave … :::`, `:::vertiefung … :::` | Kästen                              |
| `![](media:<id>)`                                        | Bild aus der Mediathek              |

---

## 6 · Austauschformat `.lernpaket`

ZIP-Datei mit `manifest.json`, `content.json` (oder mehrere JSON-Dateien pro Stapel) und Ordner `media/`. Das Schema wird mit Zod definiert und daraus als JSON Schema veröffentlicht, damit externe Werkzeuge (Projekt-Pipeline, andere Agenten) gültige Pakete erzeugen können.

```json
{
  "format": "lernpaket",
  "version": 1,
  "createdBy": "projekt-pipeline melli",
  "includesProgress": false,
  "sources": [
    {
      "id": "src-ns",
      "short": "NS",
      "title": "retten Notfallsanitäter",
      "year": 2023,
      "license": "nur Eigengebrauch"
    },
    { "id": "src-saa", "short": "SAA", "title": "SAA und BPR 2025", "version": "2025-04-30" }
  ],
  "decks": [
    { "id": "d-pharma", "parentId": null, "name": "Pharmakologie", "color": "#7c3aed" },
    {
      "id": "d-ass",
      "parentId": "d-pharma",
      "name": "ASS",
      "settings": { "order": "fixed", "failedHandling": "endOfRun" }
    }
  ],
  "notes": [
    {
      "id": "n-ass-dosis-iv",
      "externalId": "melli/ass/dosis-iv",
      "deckId": "d-ass",
      "type": "basic",
      "tier": "kern",
      "tags": ["SAA", "Kardio::ACS"],
      "fields": {
        "front": "ASS · Dosis i.v. beim ACS (Erwachsene)?",
        "back": "250 mg i.v. [SAA 43]"
      },
      "sources": [{ "sourceId": "src-saa", "page": "43" }],
      "links": [{ "to": { "tag": "Kardio::ACS" }, "kind": "auch relevant für" }]
    },
    {
      "id": "n-herz-anatomie",
      "deckId": "d-anatomie",
      "type": "image-occlusion",
      "fields": {
        "image": "media/herz.webp",
        "mode": "explore",
        "masks": [
          {
            "id": "m1",
            "shape": "rect",
            "x": 0.12,
            "y": 0.3,
            "w": 0.18,
            "h": 0.06,
            "answer": "Aorta"
          },
          {
            "id": "m2",
            "shape": "ellipse",
            "x": 0.55,
            "y": 0.62,
            "w": 0.1,
            "h": 0.08,
            "answer": "linker Ventrikel",
            "group": "g1"
          }
        ]
      }
    }
  ],
  "glossary": [
    {
      "id": "g-orthopnoe",
      "term": "Orthopnoe",
      "short": "Atemnot, die sich im Liegen verstärkt",
      "sources": [{ "sourceId": "src-ns", "page": "529" }]
    }
  ]
}
```

Regeln: Import ist idempotent (gleiche `id` oder `externalId` aktualisiert statt dupliziert), unbekannte Felder bleiben erhalten (Vorwärtskompatibilität), `version` wird bei inkompatiblen Änderungen erhöht, für jede Version gibt es eine Migration.

---

## 7 · Plattform-Entscheidung · Web-App, PWA oder nativ?

**Empfehlung: eine Web-App in TypeScript, offline-fähig als PWA ab Tag 1, ab Version 0.3 zusätzlich mit Capacitor als iPhone- und iPad-App verpackt. Keine native Swift-App.**

Begründung:

- Eine Codebasis für Laptop, iPad, iPhone und Android. Bildverdeckungs-Editor, Rich-Text-Editor und Glossar-Popups sind im Browser (DOM, Canvas) am einfachsten zu bauen. Mit React Native oder Expo wären genau diese Teile aufwendiger, und die Web-Version wäre zweitrangig.
- Eine reine PWA reicht für den Start. Auf iPhone und iPad hat sie aber Grenzen. Push-Mitteilungen gibt es erst ab iOS 16.4 und nur, wenn die App auf dem Home-Bildschirm installiert ist, Hintergrund-Sync fehlt ganz, und Safari löscht Daten nicht installierter Web-Apps nach einiger Zeit ohne Nutzung. Für eine Lern-App mit Erinnerungen und großer lokaler Datenbank ist das ein echtes Risiko.
- Capacitor verpackt dieselbe Web-App in eine native Hülle. Damit gibt es dauerhaften Speicher, lokale Erinnerungen ohne Server, Dateiimport aus der Dateien-App, Teilen-Menü, Kamera und spätere App-Store- oder TestFlight-Verteilung. Live-Updates der Web-Schicht sind ohne erneute Prüfung durch Apple möglich.
- Für Melli allein genügt TestFlight oder eine Ad-hoc-Installation. Ein Apple-Entwicklerkonto (99 USD pro Jahr) wird erst mit Capacitor nötig.
- **Bis dahin muss die Web-App installiert genutzt werden.** Safari löscht Website-Daten nach sieben Tagen ohne Nutzung, auf dem Home-Bildschirm installierte Web-Apps sind davon ausgenommen und haben einen eigenen Speicher. Das Onboarding erklärt die Installation, die App fragt `navigator.storage.persist()` an und zeigt einen Hinweis, solange sie im normalen Safari-Tab läuft.
- **Passkeys in der Capacitor-App** brauchen Associated Domains (`/.well-known/apple-app-site-association` auf `kartei.amoplex.de`). Die Datei wird vom Backend schon ab v0.1 ausgeliefert, damit später nichts umgebaut werden muss.
- **Push** gibt es auf iOS als Web-Push nur für installierte Web-Apps, in der Capacitor-App über APNs. Erinnerungen laufen in v0.3 zuerst als lokale Mitteilungen ohne Server.

**Wege auf iPhone und iPad im Überblick** (Stand Dezember 2026)

| Weg                             | Kosten                                    | Für wen                                                      | Haken                                                                                                                       |
| ------------------------------- | ----------------------------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| Web-App auf dem Home-Bildschirm | 0 €                                       | alle, sofort                                                 | Grenzen einer Web-App (siehe oben)                                                                                          |
| Xcode mit kostenloser Apple-ID  | 0 €                                       | nur eigene Geräte, Mac nötig                                 | App läuft 7 Tage, dann neu aufspielen, höchstens 3 Apps pro Gerät, nicht weitergebbar, kein Push, kein „Mit Apple anmelden“ |
| TestFlight                      | Entwicklerkonto 99 USD/Jahr               | Freundesgruppe, bis 10.000 externe Tester per Mail oder Link | erster Build jeder Version geht durch eine Beta-Prüfung von Apple, jeder Build läuft nach 90 Tagen ab                       |
| Ad-hoc-Verteilung               | Entwicklerkonto                           | wenige registrierte Geräte                                   | Geräte-IDs einzeln eintragen, umständlich                                                                                   |
| Web-Distribution in der EU      | Entwicklerkonto plus Freigabe durch Apple | Installation direkt von der eigenen Website                  | App muss trotzdem von Apple notarisiert werden, Aufwand lohnt erst bei echter Vermarktung                                   |
| App Store                       | Entwicklerkonto                           | alle                                                         | volle App-Prüfung                                                                                                           |

Empfehlung. Die ersten Monate läuft alles als installierte Web-App, kostenlos. Das Entwicklerkonto kommt, sobald die Capacitor-App (v0.3) oder „Mit Apple anmelden“ gebraucht wird. Verteilt wird dann über TestFlight. Echtes Sideloading ohne Apple gibt es auf iOS auch in der EU nicht.

---

## 8 · Tech-Stack

| Bereich           | Wahl                                                                                                                                                                       | Warum                                                                                                                                                    |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sprache           | TypeScript (strict)                                                                                                                                                        | ein Typensystem von Datenmodell bis UI, Claude-Code-Agenten arbeiten darin sehr zuverlässig                                                              |
| Monorepo          | pnpm Workspaces plus Turborepo                                                                                                                                             | Module als eigene Pakete, getrennt testbar                                                                                                               |
| UI                | React 19, Vite, Tailwind CSS, shadcn/ui (Radix)                                                                                                                            | verbreitet, barrierearm, schnell                                                                                                                         |
| Routing und Daten | TanStack Router, TanStack Query, Zustand für Sitzungszustand                                                                                                               | typsicher, schlank                                                                                                                                       |
| Editor            | TipTap (ProseMirror) mit eigenen Erweiterungen für Lücke, Glossar-Link, Notiz-Link, Beleg, Kästen, Markdown hin und zurück                                                 | Rich Text für Melli, Markdown als Speicherformat                                                                                                         |
| Rendering         | unified/remark mit eigenen Plugins, KaTeX optional                                                                                                                         | gleiche Darstellung in Editor, Lernansicht, Export                                                                                                       |
| Bildverdeckung    | Konva (react-konva)                                                                                                                                                        | Zeichnen, Gruppieren, Zoom, Touch und Pencil                                                                                                             |
| Planer            | `ts-fsrs` (FSRS-6, MIT-Lizenz)                                                                                                                                             | gleiche Algorithmusfamilie wie Anki, aktiv gepflegt                                                                                                      |
| Lokale Datenbank  | IndexedDB über Dexie.js, hinter einer Repository-Schnittstelle                                                                                                             | offline, schnell, im Browser nutzbar, später austauschbar gegen SQLite-WASM mit OPFS oder natives SQLite in Capacitor                                    |
| Backend           | Node.js (aktuelle LTS) mit Hono, ein Container, der API und die gebaute Web-App ausliefert                                                                                 | passt ins RAM-Budget, gleiche Sprache und gleiche Schemas wie der Client                                                                                 |
| Datenbank         | Postgres (aktuelle Hauptversion) mit Drizzle ORM und Drizzle-Migrationen                                                                                                   | auf dem Server erprobt, typsichere Abfragen, Migrationen als Dateien im Repo                                                                             |
| Login             | Better Auth (Drizzle-Adapter) mit E-Mail und Passwort, Passkey-Plugin, Sitzungen in Postgres, Passwort-Hash auf Argon2id umgestellt                                        | spart viel Eigenbau bei Sitzungen, Passwort-Reset, Mail-Bestätigung und WebAuthn. Hinter einer eigenen Schnittstelle, damit ein Austausch möglich bleibt |
| Mail              | SMTP über Nodemailer zu einem EU-Anbieter, Anbieter per Umgebungsvariable austauschbar                                                                                     | Server hat keinen eigenen Mailversand                                                                                                                    |
| Sync              | eigenes Protokoll, siehe Abschnitt 9.5                                                                                                                                     | genau passend zum Datenmodell, keine weiteren Container                                                                                                  |
| Medien            | Bilder im Client zu WebP verkleinern, lokal als Blob, Ablage als Datei auf dem Server, Name ist der SHA-256-Hash, Upload in Stücken mit Fortsetzen (tus-Protokoll)         | kein Objektspeicher nötig, Duplikate fallen weg, Uploads überstehen Verbindungsabbrüche                                                                  |
| Offline/PWA       | vite-plugin-pwa (Workbox)                                                                                                                                                  | Service Worker, Installierbarkeit                                                                                                                        |
| Mobile            | Capacitor (aktuelle Hauptversion) plus Plugins (Local Notifications, Filesystem, Share, Haptics)                                                                           | siehe Abschnitt 7                                                                                                                                        |
| Anki-Interop      | sql.js (SQLite im Browser), JSZip, fzstd für `collection.anki21b`, eigener Mapper für Notiztypen und Bildverdeckung                                                        | vorhandene Bibliotheken decken neuere Anki-Formate oft nicht ab                                                                                          |
| Validierung       | Zod, daraus JSON Schema                                                                                                                                                    | ein Schema für App, Import und externe Werkzeuge                                                                                                         |
| Tests             | Vitest (Kern, Sitzungslogik, Sync-Zusammenführung), Integrationstests gegen echtes Postgres, Playwright (Oberfläche, auch iPad-Viewport), Testdaten aus Mellis Anki-Export | Sitzungslogik und Sync sind fehleranfällig und müssen vollständig getestet sein                                                                          |
| Hosting           | eigener Root-Server (Strato, Debian 13 VM, Docker Compose), Reverse Proxy mit TLS davor, Domain `kartei.amoplex.de`                                                        | Daten in Deutschland, keine Drittanbieter außer Mail                                                                                                     |
| Deployment        | GitHub Actions baut nach grünen Tests das Image nach ghcr.io, Watchtower holt es auf den Server                                                                            | siehe Abschnitt 9.8                                                                                                                                      |
| Qualität          | ESLint, Prettier, TypeScript strict, Conventional Commits                                                                                                                  | einheitlich für mehrere Agenten                                                                                                                          |

---

## 9 · Backend, Sync und Betrieb

Rahmen aus der Infrastruktur-Übergabe. Debian-13-VM mit Docker Compose, insgesamt ca. 3 GB RAM für alle Dienste der App, Plattenplatz reichlich, Bandbreite 100 MBit/s geteilt, Reverse Proxy übernimmt TLS, Server-Ausfälle von Stunden bis Tagen sind möglich. Nutzer- und Datenmengen sind klein, Skalierung ist kein Thema.

### 9.1 Container und RAM

| Container | Inhalt                                                                                                                                                                               | Speichergrenze (`mem_limit`)    |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------- |
| `app`     | Node.js mit Hono. Liefert unter `/` die gebaute Web-App, unter `/api` die Schnittstellen, führt beim Start die Migrationen aus und erledigt nächtliche Aufräumjobs im selben Prozess | 768 MB (typisch 150 bis 300 MB) |
| `db`      | Postgres, Konfiguration für kleinen Speicher (z. B. `shared_buffers` 256 MB)                                                                                                         | 1 GB                            |

Volumes: `pgdata` für die Datenbank, `media` für die Bilddateien. Zusammen bleiben gut 1 GB Reserve. Weitere Container (Redis, Queue, Objektspeicher) sind nicht nötig. Rate Limits und Sitzungen liegen in Postgres.

### 9.2 Domain und Pfade

Eine Domain, ein Origin, kein CORS.

| Pfad                                      | Zweck                                     |
| ----------------------------------------- | ----------------------------------------- |
| `https://kartei.amoplex.de/`              | Web-App (PWA)                             |
| `/api/auth/*`                             | Login, Registrierung, Passkeys, Sitzungen |
| `/api/sync/*`                             | Abgleich (9.5)                            |
| `/api/media/*`                            | Medien prüfen, hochladen, abrufen         |
| `/api/export`, `/api/import`              | Datenexport als JSON+Medien-ZIP           |
| `/gesund`                                 | Gesundheitsprüfung ohne sensible Daten    |
| `/.well-known/apple-app-site-association` | Passkeys in der späteren iOS-App          |

Passkey-RP-ID ist `kartei.amoplex.de`. Mail-Absender auf eigener Subdomain, z. B. `noreply@post.kartei.amoplex.de`, mit SPF, DKIM und DMARC (DNS-Einträge setzt der Server-Chat).

### 9.3 Login und Konten

- **Better Auth** mit Drizzle-Adapter auf Postgres. E-Mail und Passwort ab dem Start, Passkeys über das Passkey-Plugin (mehrere pro Konto).
- **Passwort-Hash Argon2id** über `@node-rs/argon2` (Hash- und Prüffunktion in Better Auth überschrieben), Parameter nach OWASP-Empfehlung.
- **Sitzungen in Postgres**, im Browser als Cookie (`HttpOnly`, `Secure`, `SameSite=Lax`), in der Capacitor-App als Bearer-Token. Liste der Sitzungen in den Einstellungen, „Auf allen Geräten abmelden“ widerruft serverseitig.
- **Schutz gegen Passwort-Raten in der App.** Rate Limits pro IP und pro Konto mit Speicher in Postgres, dazu eigene Sperrzeit pro Konto mit wachsender Dauer nach wiederholten Fehlversuchen. Client-IP aus `X-Forwarded-For` nur, wenn die Verbindung von einer Adresse aus `TRUSTED_PROXIES` kommt.
- **Mails.** Adresse bestätigen, Passwort zurücksetzen (30 Minuten gültig, einmal verwendbar), Hinweis bei Änderung von Adresse, Passwort oder Passkeys, Einladung.
- **Single Sign-On** (gewünscht, 05.12.2026). Better Auth bringt Anmeldung über Google, Apple und weitere Anbieter (z. B. Microsoft, GitHub, allgemeines OpenID Connect) mit. Reihenfolge nach Kosten:
  - **Google** ab v0.2. Der OAuth-Client in der Google Cloud Console ist kostenlos.
  - **Apple** sobald das Apple-Entwicklerkonto da ist. „Mit Apple anmelden“ braucht auch für eine reine Website eine Services-ID im Entwicklerkonto, ist also nicht kostenlos. Nutzer, die „E-Mail verbergen“ wählen, bekommen eine Relay-Adresse, deshalb muss die Absenderdomain bei Apple registriert werden.
  - Weitere Anbieter nur bei Bedarf, das Login-Modul ist dafür offen.
  - Zusammenspiel mit der Einladungspflicht. Ein neues Konto über Google oder Apple entsteht nur mit gültigem Einladungslink. Bestehende Konten können Google oder Apple in den Einstellungen verknüpfen. Automatisch verknüpft wird nur bei bestätigter, identischer Mailadresse.
- **Registrierung per Einladung** (entschieden). Lucas als Admin (`ADMIN_EMAILS`) erstellt Einladungen, gebunden an eine Mailadresse, 7 Tage gültig, einmal verwendbar. Umschaltbar über `REGISTRATION_MODE=invite|open`, damit später eine offene Registrierung ohne Umbau möglich ist.
- **Start ohne Mailanbieter.** Solange kein Anbieter eingerichtet ist (`SMTP_URL` leer), zeigt der Admin-Bereich Einladungs- und Passwort-Reset-Links zum Kopieren an, die Lucas z. B. per Messenger verschickt. Mailbestätigung wird in diesem Modus übersprungen, weil die Adresse über die persönliche Einladung schon bekannt ist. Sobald `SMTP_URL` gesetzt ist, laufen dieselben Abläufe per Mail.
- **Konto löschen** in der App entfernt alle Daten inklusive Medien sofort (Pflicht im App Store, siehe 9.10).
- Better Auth liegt hinter einer eigenen Schnittstelle (`packages/auth`). Falls es irgendwo nicht passt, lässt es sich durch eine eigene Umsetzung mit SimpleWebAuthn ersetzen.

### 9.4 Mailanbieter

Kriterien: Sitz und Verarbeitung in der EU, SMTP-Relay oder API, eigene Absenderdomain mit DKIM, Auftragsverarbeitungsvertrag, kostenloser oder sehr günstiger Tarif für wenige hundert Mails im Monat, reine Transaktionsmails ohne Marketing-Zwang.

Kandidaten zum Prüfen: **Lettermint** (Niederlande, auf Entwickler ausgerichtet), **Scaleway Transactional Email** (Frankreich, Verarbeitung nach eigener Angabe vollständig in der EU, Abrechnung pro Mail), **Brevo** (Frankreich, großer kostenloser Rahmen, eher Marketing-Plattform). Empfehlung Lettermint oder Scaleway. Die App spricht nur SMTP (`SMTP_URL`), der Anbieter ist damit jederzeit austauschbar. Für Entwicklung und CI fängt Mailpit die Mails ab.

### 9.5 Sync-Protokoll

Grundsätze aus der Übergabe, hier konkretisiert.

**Wiederholungsprotokolle sind die Quelle der Wahrheit.** Jede Bewertung ist ein unveränderlicher Datensatz mit UUIDv7. Zusammenführen heißt Vereinigungsmenge (`INSERT … ON CONFLICT DO NOTHING`). Der FSRS-Zustand einer Karte wird im Client aus ihren Protokollen neu berechnet (sortiert nach Zeitpunkt, dann ID). Damit das auf allen Geräten gleich herauskommt, ist der Zufall bei der Intervallstreuung (Fuzz) aus Karten-ID und Protokoll-ID abgeleitet, und die FSRS-Parameter sind versioniert. Der Server rechnet kein FSRS.

**Bearbeitbare Objekte** (Stapel, Presets, Notizen, Karten-Metadaten wie Position und Aussetzen, Glossar, Verknüpfungen, Quellen, Prüfungen, Dienstplan) werden pro Feld zusammengeführt, die letzte Änderung gewinnt. Jedes Feld trägt einen hybriden Zeitstempel (HLC, physische Zeit plus Zähler plus Geräte-ID), damit falsch gehende Uhren nicht stören. Löschen ist ein Feld `deleted` mit eigenem HLC. Endgültig entfernt wird erst nach 90 Tagen.

**Ablauf**

1. Der Client schreibt jede Änderung lokal und zusätzlich in eine Ausgangswarteschlange.
2. `POST /api/sync/push` sendet Änderungen und neue Protokolle in Paketen (höchstens 500 Einträge). Der Server führt pro Feld zusammen, vergibt jeder angenommenen Änderung eine fortlaufende Server-Nummer (`server_seq`, eine Postgres-Sequenz) und bestätigt.
3. `GET /api/sync/pull?cursor=<seq>&limit=1000` liefert alles mit höherer Server-Nummer, der Client führt nach derselben Regel zusammen und speichert den neuen Cursor. `hasMore` steuert das Weiterblättern.
4. Abgleich beim Start, nach jeder Lernsitzung, alle paar Minuten bei Verbindung und beim Wechsel in den Vordergrund. Fehler werden mit wachsender Wartezeit wiederholt, der Client arbeitet währenddessen ohne Einschränkung weiter.

**Server-Ausfall und Wiederherstellung von einem Gerät.** Der Server hat eine `instance_id` und meldet seine höchste Server-Nummer. Weicht die `instance_id` ab oder liegt die Server-Nummer unter dem Cursor des Geräts, hat der Server Daten verloren (zum Beispiel nach Rückspielen einer alten Sicherung). Die App bietet dann „Server aus diesem Gerät wiederherstellen“ an und schiebt ihren vollständigen Stand samt HLCs und Protokollen hoch. Weil alles idempotent zusammengeführt wird, schadet ein doppelter Upload nicht. Ist das Konto selbst verloren, registriert sich der Nutzer neu und lädt danach seinen Stand hoch.

**Versionierung.** Jeder Aufruf trägt `X-Sync-Protocol`. Der Server unterstützt die aktuelle und die vorige Version. Ist ein Client zu alt, antwortet er mit 426, und die App aktualisiert sich über den Service Worker.

### 9.6 Medien

- Ablage als Datei `media/<user_id>/<sha256>`. Duplikate fallen pro Nutzer zusammen. Keine Deduplizierung über Nutzer hinweg, damit Löschen einfach bleibt und niemand über Hashes herausfinden kann, welche Bilder andere haben.
- `POST /api/media/missing` mit einer Liste von Hashes liefert die fehlenden zurück. Hochgeladen wird nur, was fehlt.
- Upload über das tus-Protokoll in Stücken von etwa 5 MB mit Fortsetzen nach Abbruch. Der Server prüft beim Abschluss den Hash.
- `GET /api/media/<hash>` mit Login-Prüfung und `Cache-Control: immutable`. Der Client lädt Bilder bei Bedarf oder für einen ganzen Stapel vorab („offline verfügbar“).
- Nicht mehr verwendete Medien löscht ein nächtlicher Job nach 30 Tagen.

### 9.7 Daten auf dem Server

- Jede Tabelle hat `user_id`. Inhalte flexibler Kartentypen liegen als `jsonb`, Felder mit HLC als `jsonb`-Spalte `field_hlc`.
- **Row Level Security** als zweite Sicherung. Jede Transaktion setzt `SET LOCAL app.user_id`, die Policies vergleichen damit. Zur Laufzeit nutzt die App eine Datenbankrolle ohne Superuser-Recht und ohne `BYPASSRLS`. Migrationen laufen mit einer eigenen Eigentümer-Rolle.
- Anki-Import läuft im **Web Worker im Client** (sql.js, fzstd, protobufjs). Erkannt werden `collection.anki21b` (zstd-komprimiert, daneben eine Attrappe `collection.anki2` mit nur einer Hinweiskarte), `collection.anki21`, `collection.anki2`, die Medienliste als JSON (alt) oder als zstd-komprimierte Protobuf-Nachricht (neu) sowie `.colpkg`. Die importierten Daten gehen danach über den normalen Sync zum Server. Das Paket `packages/anki` ist so geschrieben, dass es bei sehr großen Paketen auch auf dem Server laufen kann.

### 9.8 Deployment

- **Branches.** Feature-Branches → `dev` (Integration) → `main` (Release). Jeder Push auf `main` geht nach grünen Tests live. Nach `dev` wird nur zusammengeführt, was lokal getestet und reviewt ist. Nach `main` kommen nur gesammelte Releases aus `dev` mit Versions-Tag, typischerweise am Ende eines Meilensteins (Ablauf in `docs/arbeitsweise.md` Abschnitt 4).
- **Sparsam mit GitHub Actions.** Getestet wird lokal. Der Workflow läuft nur bei Push auf `main` und manuell, mit `paths-ignore` für reine Doku (`docs/**`, `**/*.md`, `.claude/**`), als ein einziger Job mit `concurrency` (ältere Läufe abbrechen), Cache für pnpm-Store und Docker-Layer und Playwright nur mit Chromium. Feature-Branches, `dev` und Pull Requests lösen keine Actions aus. Standard-Runner sind für öffentliche Repos zwar kostenlos, die Regel gilt trotzdem (kürzere Deploys, gilt weiter, falls das Repo privat wird).
- **Repo** `github.com/LucasSchueller/kartei-affchen` (persönliches Konto, derzeit öffentlich). Weil das Repo öffentlich ist, dürfen Geheimnisse nie im Code oder in Workflows stehen, nur als GitHub-Secrets bzw. auf dem Server.
- **Image** `ghcr.io/lucasschueller/kartei-affchen` (ghcr.io verlangt Kleinschreibung) mit den Tags `latest` und `sha-<kurz>`. Watchtower beobachtet `latest`. Ist das Paket privat, braucht Watchtower einen Lese-Token für ghcr.io (Sache des Server-Chats).
- **Workflow (ein Job):** Installieren, Lint, Typprüfung, Unit-Tests, Integrationstests gegen einen Postgres-Service-Container, Migrationstest (leere Datenbank und Datenbank im Stand des letzten Releases), Image bauen, das Image in CI per Docker Compose starten und Playwright-Smoke-Tests gegen `/gesund` und die Login-Seite laufen lassen, erst dann das Image pushen. Gepusht wird nur, wenn der Lauf auf `main` stattfindet. Ein manueller Lauf auf einem anderen Branch testet nur. Schlägt ein Schritt fehl, entsteht kein Image, und live bleibt der alte Stand.
- **Migrationen** laufen beim Start automatisch mit einem Postgres-Advisory-Lock und folgen dem Muster „erweitern, dann aufräumen“. Spalten werden nie im selben Release umbenannt oder gelöscht, in dem der Code aufhört sie zu nutzen. So bleibt jedes Release mit der Datenbank des vorigen verträglich, und ein Zurückrollen auf ein älteres `sha`-Image ist möglich.
- **Testdaten und öffentliches Repo.** Echte Nutzerdaten, insbesondere Mellis Anki-Sammlung (enthält Screenshots aus lizenzierten Büchern), kommen nie ins Repo. Test-Pakete für alle Anki-Varianten erzeugt ein Skript zur Laufzeit aus selbst geschriebenen Inhalten. Mellis Datei liegt lokal im Ordner `private/` (per `.gitignore` ausgeschlossen), Tests mit ihr laufen nur, wenn `ANKI_PRIVATE_FIXTURE` gesetzt ist, in CI nie.
- **Alte Clients.** Die Web-App erkennt neue Versionen über den Service Worker und lädt nach der laufenden Lernsitzung neu, nie mittendrin.

### 9.9 Konfiguration, Gesundheit, Sicherung

- Konfiguration über Umgebungsvariablen. Jedes Geheimnis kann auch als Datei kommen (`<NAME>_FILE`, z. B. `DATABASE_URL_FILE`, `AUTH_SECRET_FILE`, `SMTP_URL_FILE`). Weitere Variablen: `BASE_URL`, `PORT`, `TRUSTED_PROXIES`, `MAIL_FROM`, `REGISTRATION_MODE`, `ADMIN_EMAILS`, `MEDIA_DIR`, `DATABASE_MIGRATION_URL` (Eigentümer-Rolle für Migrationen), ab v0.2 `GOOGLE_CLIENT_ID` und `GOOGLE_CLIENT_SECRET`. Die Übersicht mit Pflicht und Standardwert pflegt `docs/betrieb.md`, ein Beispiel steht in `docker/compose.example.yaml`.
- `/gesund` liefert Status, Datenbank erreichbar, freien Plattenplatz und Versionsnummer, sonst nichts.
- **Sicherung.** Erst `pg_dump`, danach den Medienordner kopieren. Weil Mediendateien unveränderlich und nach Inhalt benannt sind, ist diese Reihenfolge immer konsistent (überzählige Dateien schaden nicht). Rückspielen in umgekehrter Reihenfolge ist in `docs/betrieb.md` beschrieben.
- **Selbstsicherung der Nutzer.** Export aller eigenen Daten als JSON+Medien-ZIP jederzeit in den Einstellungen, zusätzlich zur Wiederherstellung vom Gerät (9.5).
- **Datenschutz.** Datenschutzerklärung und Impressum als Seiten in der App. KI-Funktionen über externe Anbieter nur optional, pro Nutzer einschaltbar und vorher erklärt. Keine echten Patientendaten oder Einsatzfotos in Karten (Hinweis im Editor beim Bild-Upload).

### 9.10 Spätere Vermarktung und App Store (im Hinterkopf)

Die ersten Monate nutzen nur Melli und eine Gruppe von Freunden die App. Eine spätere Vermarktung oder ein Eintrag im App Store ist denkbar. Darauf wird jetzt nichts ausgelegt, aber diese Punkte werden von Anfang an so gebaut, dass später kein Umbau nötig ist:

- Mehrere Nutzer mit sauberer Datentrennung (9.7) und umschaltbarer Registrierung (9.3).
- Konto löschen direkt in der App, Datenexport, Datenschutzerklärung. Apple verlangt das Löschen in der App für Apps mit Kontoerstellung.
- Login über Google in einer App aus dem App Store zieht nach Apples Richtlinien eine gleichwertige datenschutzfreundliche Login-Option nach sich, praktisch „Mit Apple anmelden“. Das ist mit dem SSO-Plan (9.3) abgedeckt. Für die Web-App gilt diese Regel nicht.
- Oberflächentexte über i18n, Marke und Farben über Design-Tokens, nichts fest auf Notfallsanitäter oder Melli zugeschnitten.
- Der App-Server bleibt zustandslos (alles in Postgres und im Medienordner), damit er bei Bedarf umziehen oder mehrfach laufen kann.
- Mitgelieferte Inhalte gibt es nicht. Die App ist ein leeres Werkzeug, Inhalte bringen die Nutzer selbst mit.
- Bewusst später: Bezahlfunktionen, Analytics, Namens- und Markenprüfung für „Kartei-Äffchen“, Store-Einträge, Support-Wege.

---

## 10 · Modulstruktur (Monorepo)

```
apps/
  web/                 React-Oberfläche, PWA
  server/              Hono-Backend: API, Auslieferung der Web-App, Migrationen, Jobs
  mobile/              Capacitor-Hülle (ab v0.3)
packages/
  core/                Datenmodell, Preset-Vererbung, Repository-Schnittstellen, keine UI
  scheduler/           FSRS-Adapter, Tagesbudget, Dienstplan, Prüfungsplanung, Simulator
  session/             Sitzungs-Engine (Auswahl, Reihenfolge, Fehlerrunden, Wiederaufnahme)
  card-types/          Plugin-Registry plus je ein Unterordner pro Kartentyp
  content/             Markdown-Erweiterungen, Renderer, TipTap-Erweiterungen
  glossary/            Glossar, Auto-Verlinkung, Popup-Komponente
  links/               Verknüpfungen, Rückverweise
  format/              Zod-Schemas, JSON Schema, .lernpaket Import/Export, Migrationen
  anki/                apkg/colpkg Import, apkg Export
  storage-dexie/       lokale Persistenz
  sync-protocol/       HLC, Zusammenführung pro Feld, Nachrichtenformate (Client und Server gemeinsam)
  sync-client/         Ausgangswarteschlange, Push/Pull, Wiederherstellung vom Gerät, Medien-Upload (tus)
  auth/                Schnittstelle für Login, Umsetzung mit Better Auth
  db/                  Drizzle-Schema, Migrationen, RLS-Policies
  stats/               Kennzahlen und Diagramm-Daten
  ui/                  gemeinsame Komponenten, Design-Tokens, Themes
docker/                Dockerfile, compose.yaml für Entwicklung und CI (mit Postgres und Mailpit)
.github/workflows/     Test, Build, Push nach ghcr.io
docs/                  Architekturentscheidungen (ADR), Formatdoku, betrieb.md
```

Schnittstelle eines Kartentyp-Plugins:

```ts
interface CardTypePlugin<F> {
  id: string;
  version: number;
  label: string;
  fieldsSchema: z.ZodType<F>;
  generateCards(fields: F): { ordinal: number; key?: string }[];
  Editor: React.FC<{ value: F; onChange(v: F): void }>;
  Review: React.FC<{
    fields: F;
    ordinal: number;
    revealed: boolean;
    onReveal(): void;
    onSubItemResult?(id: string, ok: boolean): void;
  }>;
  grade?(fields: F, answer: unknown): { correct: boolean; detail?: unknown };
  toAnki?(fields: F): AnkiNote;
  fromAnki?(note: AnkiNote): F | null;
  migrate?(old: unknown, fromVersion: number): F;
}
```

---

## 11 · Ausbaustufen

| Stufe        | Inhalt                                                                                                                                                                                                                                                                                                                   | Abnahme                                                                                                                                                                                                                                                                                                                    |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **v0.1 MVP** | Stapelbaum mit Farben, Presets mit Vererbung, Sitzungs-Engine mit allen drei Achsen, Kartentypen Basis, Lückentext, Bildverdeckung (Modus Erkunden und Eins raten), Single/Multiple Choice mit Verneinung, Quellen und Ebene Kern/Vertiefung, FSRS, `.lernpaket` Import/Export, Anki-Import, PWA offline, lokales Backup | Melli lernt eine Woche ausschließlich mit der App, Mellis Anki-Sammlung ist vollständig importiert, Szenarien aus Abschnitt 12 laufen als automatische Tests. Dazu ab v0.1 Backend mit Login (E-Mail, Passwort, Einladungen), Deployment-Workflow und `/gesund`, damit Melli von Anfang an auf dem eigenen Server arbeitet |
| **v0.2**     | Sync zwischen iPad, iPhone und Laptop inklusive Medien und Wiederherstellung vom Gerät, Passkeys, Login mit Google, Glossar mit Popups und Auto-Verlinkung, Verknüpfungen mit Rückverweisen, Freitext- und Erklärkarten, Statistik, Prüfungstermine, Dienstplan-Budget, Pomodoro                                         | Lernen auf zwei Geräten ohne Datenverlust, auch nach Offline-Phasen                                                                                                                                                                                                                                                        |
| **v0.3**     | Capacitor-App für iOS, lokale Erinnerungen, Kritzelblock mit Pencil, Pfeilketten- und Steckbrief-Karten, Sprachaufnahme, Anki-Export, Leech-Hinweise                                                                                                                                                                     | App via TestFlight auf Mellis iPad                                                                                                                                                                                                                                                                                         |
| **v1.0**     | Teilen als Abo-Stapel, CrowdAnki-Import und -Export, Probeklausur, Lernplan-Ansicht, optionale KI-Module, Netzansicht der Verknüpfungen                                                                                                                                                                                  | stabil über einen Blockabschluss                                                                                                                                                                                                                                                                                           |
| **später**   | BPR-Flussdiagramme durchklicken, SAA-Dosierungstrainer, Fallbeispiel-Modus, Zwei-Personen-Abfrage, Texterkennung für Bildverdeckung                                                                                                                                                                                      | nach Bedarf                                                                                                                                                                                                                                                                                                                |

---

## 12 · Abnahmeszenarien für Sitzungs-Engine und Sync

1. Stapel mit fester Reihenfolge A, B, C, D, E. Melli kann B und D nicht. Ablauf A, B, C, D, E, dann B, D. Kann sie D wieder nicht, folgt D erneut (bis Höchstzahl an Runden). Stapel schließen und neu öffnen ergibt wieder A, B, C, D, E.
2. Gleicher Stapel auf „zufällig“. Fehler kommen nach N Karten oder am Ende, Reihenfolge bei jedem Öffnen anders.
3. Elternstapel „Kardio“ mit Unterstapeln in fester Reihenfolge und Modus „nacheinander“. Unterstapel und Karten kommen in definierter Reihenfolge. Im Modus „gemischt“ werden Unterstapel verschachtelt.
4. Unterbrechung nach Karte C mit Option „dort weitermachen“. Wiedereinstieg bei D mit erhaltener Fehlerliste.
5. Bewertungen in einem Durchgang außer der Reihe mit Einstellung „zählt für FSRS: aus“ ändern Fälligkeit und Stabilität nicht, werden aber protokolliert.
6. Bildverdeckung im Modus Erkunden mit 6 Feldern. Melli deckt in der Reihenfolge 4, 1, 6 auf, markiert Feld 1 als falsch, deckt den Rest auf. Eine Bewertung, Feld 1 wird beim nächsten Mal hervorgehoben.
7. Re-Import eines korrigierten `.lernpaket` mit gleicher `externalId` ändert den Text, der Lernstand bleibt.
8. Zwei Geräte bewerten offline verschiedene Karten und eine identische Karte. Nach dem Sync sind alle Protokolle vorhanden, der Kartenzustand ist aus den Protokollen neu berechnet und auf beiden Geräten identisch.
9. Zwei Geräte ändern offline dieselbe Notiz, eines die Vorderseite, das andere die Tags. Nach dem Sync sind beide Änderungen da. Ändern beide die Vorderseite, gewinnt die spätere nach HLC, auch wenn die Uhr eines Geräts eine Stunde falsch geht.
10. Der Server ist drei Tage nicht erreichbar. Lernen, Bearbeiten und Bilder hinzufügen funktionieren ohne Einschränkung, danach gleicht alles ohne Eingriff ab.
11. Der Server wird aus einer Sicherung von vor einer Woche zurückgespielt. Das Gerät erkennt den Datenverlust, bietet die Wiederherstellung an, und danach hat der Server wieder den vollständigen Stand.
12. Ein Upload von 200 MB Bildern bricht bei 60 % ab und setzt nach Wiederverbindung an derselben Stelle fort.
13. Zehn falsche Passwörter für ein Konto führen zu einer Sperrzeit, auch wenn die Versuche über verschiedene IPs hinter dem Proxy kommen. Ein gefälschter `X-Forwarded-For`-Header von außerhalb der vertrauten Proxys wird ignoriert.
14. Ein Release mit neuer Migration startet auf einer Datenbank im Stand des vorigen Releases, und das vorige Image läuft danach weiterhin gegen die migrierte Datenbank.

---

## 13 · Offene Fragen an Melli und an euch

1. **Transkript unvollständig.** Der Text bricht bei den Verknüpfungen ab. Was wollte Melli noch sagen, und gibt es weitere Wünsche?
2. **Hauptgerät.** iPad, iPhone oder Laptop zum Lernen? Davon hängen Layout-Prioritäten und der Zeitpunkt der Capacitor-App ab.
3. **Bewertung.** Reichen zwei Tasten (gekonnt, nicht gekonnt), oder will sie feiner bewerten?
4. **Bildverdeckung.** Soll beim Modus Erkunden pro Feld markiert werden können, was nicht saß, oder nur eine Gesamtbewertung?
5. **Glossar-Quelle.** Welche Quelle ist Standard für Begriffserklärungen (retten NS, AP, Pschyrembel)? Sollen die Erklärungen aus der Projekt-Pipeline kommen?
6. **Anki parallel.** Soll Anki während des Umstiegs weiterlaufen? Dann braucht es Zwei-Wege-Abgleich oder einen klaren Stichtag.
7. **Mailanbieter** wird später entschieden (Kriterien in 9.4). Bis dahin laufen Mails in Entwicklung und Test über Mailpit. Für den Start mit echten Nutzern ist ein Anbieter nötig, weil Einladungen und Passwort-Reset per Mail kommen.
8. **Apple-Entwicklerkonto** ab v0.3 bzw. für „Mit Apple anmelden“. Wann soll es angeschafft werden?

Geklärt am 05.12.2026: Mehrere Nutzer (Melli und eine Freundesgruppe), Name vermutlich „Kartei-Äffchen“, eigener Server statt Supabase, spätere Vermarktung nur im Hinterkopf (9.10), Anki-Stapel einlesen ist gewünscht, Registrierung nur per Einladung, Login mit E-Mail und Passwort plus Passkey plus SSO (Google zuerst, Apple mit Entwicklerkonto), Repo `LucasSchueller/kartei-affchen` auf Lucas' persönlichem Konto.

---

## Quellen der Recherche (Stand Dezember 2026)

- Anki Releases und Changelogs (FSRS-6 ab 25.07, Lastausgleich, Easy Days, Bildverdeckung): https://github.com/ankitects/anki/releases
- AnkiMobile im App Store (Bildverdeckung, Kritzelblock): https://apps.apple.com/app/id373493387
- ts-fsrs (FSRS-6, MIT): https://github.com/open-spaced-repetition/ts-fsrs
- RemNote Prüfungsplaner: https://help.remnote.com/en/articles/9102040-understanding-the-exam-scheduler
- Brainscape Confidence-Based Repetition: https://en.wikipedia.org/wiki/Brainscape
- iOS-PWA-Grenzen 2026: https://www.mobiloud.com/blog/progressive-web-apps-ios und https://swoff.netlify.app/docs/concepts/ios-safari-limitations
- React Native, Expo, Capacitor im Vergleich: https://www.pkgpulse.com/guides/react-native-vs-expo-vs-capacitor-cross-platform-mobile-2026
- Better Auth Passkey-Plugin (auf Basis von SimpleWebAuthn): https://better-auth.com/docs/plugins/passkey
- EU-Anbieter für Transaktionsmails: https://european-alternatives.eu/category/transactional-email-service und https://ahasend.com/blog/best-european-email-apis-2026/
- Infrastruktur-Übergabe „Kartei-Äffchen, Rahmen für die technische Planung“ vom 05.12.2026 (Server-Chat)
- Anki-Paketformat (apkg, anki21b mit zstd): https://github.com/74Genesis/anki-apkg-parser

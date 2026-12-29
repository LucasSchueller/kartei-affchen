# Designsprache „B · Wolkenleicht“

Entwurf und Begründung: [Design-Canvas](https://claude.ai/artifact/VujLb3N8wG1zWwhLGdNcHP). Diese Seite beschreibt, wie die Sprache im Code umgesetzt ist.

## Tokens

* Einzige Quelle: `packages/ui/src/tokens.ts` (Farben, Abstände, Radien, Schatten, Glas, Schrift).
* `packages/ui/src/theme.css` wird daraus erzeugt (`pnpm --filter @kartei/ui gen:css`), nicht von Hand ändern. Die Variablen heißen `--ka-*`.
* `apps/web/src/styles.css` bindet `theme.css` und `components.css` ein und bildet die Tokens für Tailwind ab. Werte werden nirgends sonst dupliziert.

## Farben für Symbole, Stapel und Tabs

Grundlage ist ADR 0040. Hintergrund, Hauptknopf, Links und Fokusring haben überall dieselbe Farbe (Blau oder die gewählte Farbwelt), Farbe kommt nur in kleinen Flächen dazu.

* **Tab-Leiste:** Der aktive Tab trägt die Farbe seines Bereichs. Stapel blau, Planung violett, Statistik türkis, Einstellungen orange (`data-hue` in `router.tsx`).
* **Farbtöne:** `hue.blue`, `teal`, `green`, `amber`, `orange`, `pink`, `violet`, jeweils mit einer zarten Fläche (`.soft`). Symbole in Kacheln (`IconTile`) bekommen ihren Ton über `iconHue` (`packages/ui/src/hues.ts`), dasselbe Symbol also überall denselben. Ein neues Symbol, das nicht blau sein soll, gehört dort hinein.
* **Stapel ohne gewählte Farbe** tragen einen zarten Ton, der fest aus ihrer Kennung folgt (`hueOf`, `icons/DeckTile.tsx`). Eine gewählte Farbe erscheint voll.
* **Diagramme:** neue Karten grün (`hue-green`), Wiederholungen blau (`hue-blue`), überall gleich. Das Lernjahr hat nur eine Reihe und bleibt in der Primärfarbe.
* Neue Farbpaare brauchen mindestens 4,5:1, `packages/ui/src/index.test.ts` prüft alle Töne.

## Dunkelmodus

* Beide Paletten stehen in `tokens.ts` (`colors.light`, `colors.dark`).
* Standard ist „Automatisch“ (Systemeinstellung). Die Auswahl unter Einstellungen, „Aussehen“ (Automatisch, Hell, Dunkel) setzt `data-theme` am Wurzelelement; die Wahl liegt nur lokal (`localStorage`, Schlüssel `kartei.theme`, Logik in `packages/ui/src/theme.ts`).
* Bei `prefers-reduced-transparency` und ohne `backdrop-filter` fallen Glasflächen auf die deckende Variante zurück.
* Die Farbe der Browserleiste (`theme-color`) ist `bg.top` und folgt derselben Auswahl (`apps/web/src/theme/themeColor.ts`). Die Werte in `apps/web/index.html` müssen den Tokens entsprechen, ein Test prüft das. Die Farben im Manifest (`apps/web/vite.config.ts`) sind ebenfalls `bg.top` in Hell und werden von Hand nachgezogen.

## Farbwelten

* Unter „Aussehen“, „Farbwelt“ gibt es Himmel (Vorgabe, blau), Rosa, Flieder und Minze, jeweils in Hell und Dunkel (ADR 0041). Die Wahl liegt nur auf dem Gerät (`kartei.accent`, `data-accent` am Wurzelelement, Logik in `packages/ui/src/accent.ts`).
* Eine Farbwelt überschreibt nur, was sonst blau ist: Hintergrund, Flächen, Linien, Hauptknopf, Links und Fokusring (`accents` in `tokens.ts`). Farbtöne der Symbole, Stapel und Tabs, Rot, Gelb und Grün bleiben gleich, sonst verlören sie ihre Bedeutung.
* Eigene Farbwerte im CSS sind deshalb tabu, immer die Tokens nehmen. Ein Test prüft den Kontrast jeder Farbwelt.

## Seitenkopf und Linkvorschau

* `apps/web/index.html` enthält Beschreibung, Linkvorschau (Open Graph) und `noindex`. Die App ist privat und soll nicht in Suchmaschinen stehen.
* `robots.txt` sperrt nur `/api/`. Eine Sperre für `/` würde verhindern, dass Suchmaschinen das `noindex` lesen, und könnte die Vorschau in Messengern abschalten.
* Die Vorschau ist für jede Adresse gleich. Namen von Stapeln, Karten oder Glossaren dürfen nie hinein, denn wer den Link bekommt, ist nicht unbedingt angemeldet.
* Das Vorschaubild `vorschau.png` entsteht zusammen mit den App-Symbolen (siehe „Das Äffchen“). Der Server setzt `BASE_URL` vor seine Adresse, weil Messenger eine vollständige Adresse erwarten.

## Stapelfarben-Regel

Stapelfarben sind Nutzerdaten. Die volle Farbe erscheint nur dort, wo kein Text darauf steht (Punkt, Kachel, Balken). Für Text gibt es eine getönte Fläche (16 % Farbanteil hell, 24 % dunkel) mit berechneter Schriftfarbe, Kontrast mindestens 4,5:1. Erreicht die volle Farbe gegenüber der Fläche keine 3:1, bekommen Kacheln einen 1,5 px Rand in der Textfarbe. Umsetzung: `packages/ui/src/deckColor.ts`, in Komponenten über `deckStyleVars`.

## Komponenten

In `packages/ui/src/components/`, Stile in `components.css`: Button (primary, secondary, glass, danger), Notice, Pill, DeckDot, PillTabs, TabBar, RatingGroup mit RatingButtonView, Progress, Dialog und das Äffchen. Fokusring und Tastaturbedienung sind in `components.css` zentral geregelt.

Die schwebende Tab-Leiste (`TabBar`) sitzt in der App-Shell (`apps/web/src/router.tsx`, Wurzelroute) mit den Zielen Stapel und Einstellungen. Sie ist ein `nav` mit Beschriftung, der aktive Eintrag trägt `aria-current="page"`. In der Lernansicht (Fokusmodus) ist sie ausgeblendet; dort liegen Aufdecken, Bewertung und Rückgängig in einer unten festen Leiste (`.ka-dock`, berücksichtigt `env(safe-area-inset-bottom)`).

Einstellungen: siehe Abschnitt „Einstellungen“. Die Stapelseite zeigt oben eine Begrüßung mit Äffchen und die Zahl der heute fälligen Karten. Alle Stapel liegen auf einer Fläche, Unterstapel sind eingerückt. Eine Zeile zeigt Symbol, Name, was offen ist („3 fällig · 2 neu“, sonst „Nichts offen“ oder „Noch leer“) und Lernen. Im Bearbeitungsmodus (Stift neben „Stapel“) hat jede Zeile nur den Ziehgriff und „…“. Dahinter klappt `DeckOptions` in der Karte auf, mit Symbol und Text je Zeile: Name, Farbe und Symbol, Lerneinstellungen, Unterstapel, Verschieben, Archivieren und zuletzt Löschen. Es ist immer nur ein Stapel aufgeklappt.

Stapel mit Unterstapeln haben in beiden Modi vorn einen Pfeil, der die Unterstapel ein- und ausklappt. Anfangs ist alles ausgeklappt. Die Wahl liegt nur lokal (`localStorage`, `kartei.collapsedDecks`, Logik in `apps/web/src/decks/collapsed.ts`). Die Zahlen eines Stapels enthalten seine Unterstapel immer, auch eingeklappt. Wer einen Stapel in einen eingeklappten verschiebt dort einen Unterstapel anlegt oder aus dem Archiv holt, klappt ihn damit aus.

Icons kommen aus `lucide-react` (ISC-Lizenz, tree-shakeable), gekapselt in der Komponente `Icon` in `packages/ui` (Namen wie `stacks`, `edit`, `trash`; Aufrufer importieren Lucide nie direkt). Einheitlich Strichstärke 2, abgerundet, Größen 16, 24 oder 32. Icons sind rein dekorativ (`aria-hidden`), der Knopf trägt den zugänglichen Namen. Nie Zeichen wie ✎ oder 🗑.

Entscheidung (ADR-Stil): Die zuerst selbst gezeichneten Icons wirkten uneinheitlich. Lucide liefert ein durchgängiges, modernes Set bei kleinem Bundle (nur genutzte Icons). Folge: eine zusätzliche Abhängigkeit in `packages/ui`; der Wrapper hält die Aufrufer stabil, ein späterer Wechsel betrifft nur eine Datei.

## Bewertungsstufen

Die fünfstufige Skala heißt: Nochmal, Schwer, Unsicher, Gut, Leicht (Texte in `apps/web/src/i18n/de.json`, Schlüssel `study.rating`). Bei vier Stufen entfällt „Unsicher“, bei zwei heißt es Nochmal und Gewusst. Die Farbtöne ordnet `ratingTones` zu.

## Das Äffchen

* Grafik `Aeffchen` mit den Stimmungen joy, encourage, focus, rest, celebrate, curious. Bewegung kommt nur über Klassen: `ka-aeffchen--jump` (Abschluss), `--breathe` (Warten, Rundenpause), `--hop` (Startseite, Sammlung) und `--step` (Fortschritt). Jede endet von selbst.
* Startseite: Das Äffchen grüßt passend zur Tageszeit, ist antippbar, bewegt sich reihum anders (`--hop`, `--swing`, `--spin`, `--nod`, `--squash`) und sagt einen kurzen Satz (`decks/Greeting.tsx`).
* Lernansicht: Es läuft über dem Fortschrittsbalken von Karte zu Karte auf eine Banane zu (`study/Runner.tsx`). Es bewegt sich nur beim Kartenwechsel und steht still, während eine Karte gelesen wird. In Fehlerrunden ohne Balken steht es klein daneben.
* Bei 5, 10 und dann jeder zehnten gewussten Karte in Folge schaut es 1,6 Sekunden über den Kartenrand (`study/StreakCheer.tsx`). Es nimmt keine Eingaben an.
* Dazu am Ende einer Sitzung (celebrate) und in leeren Zuständen.
* App-Symbol, Browser-Tab und Linkvorschau zeigen den Kopf desselben Äffchens (`MONKEY_HEAD` in `packages/ui/src/aeffchenArt.ts`). `apps/web/scripts/make-icons.mjs` erzeugt daraus alle Dateien in `apps/web/public/`, sie werden nie von Hand geändert. Im Tab steht der Kopf ohne Hintergrund, damit er bei 16 px erkennbar bleibt. Nach einer Änderung am Äffchen das Skript laufen lassen, ein Test erinnert daran. Ändert sich ein Symbol, bekommt die Datei einen neuen Namen, damit installierte Apps und Zwischenspeicher es bemerken.
* **Sprüche** stehen als Listen unter `sayings` in `de.json` und kommen über `Saying`, `MonkeySaying` oder `useSay` (`theme/sayings.ts`). Jede Liste wird wie ein gemischter Stapel gezogen: Erst wenn alle dran waren, wiederholt sich einer, auch nach einem Neustart (`kartei.sayings`). Regeln für neue Texte: kurz, nie auf Kosten des Lernstoffs oder von Patienten, nach vielen Fehlern freundlich statt witzig, kein Druck und kein Hinweis auf Versäumtes.
* **Kleiderschrank:** Jedes Level ab 2 bringt ein Kleidungsstück (`packages/ui/src/outfits.ts`), auswählbar in der Sammlung und direkt nach dem Levelaufstieg. Angezogen wird nur auf Antippen. Die Auswahl gilt auf diesem Gerät (`kartei.outfit`) und überall, wo `Mascot` steht.
* Einstellung „Äffchen anzeigen“ (Einstellungen, „Aussehen“), Standard an, lokal gespeichert (`kartei.mascot`, `packages/ui/src/mascot.ts`). Im Web immer `Mascot` aus `apps/web/src/theme/mascot.tsx` verwenden, nicht `Aeffchen` direkt, damit die Einstellung überall gilt.

## Frage und Antwort

Die Lösung sieht bei jedem Kartentyp gleich aus: Grün, immer mit Wort oder Häkchen, nie nur über Farbe oder Schriftgröße.

* Ein eigener Lösungstext steht in `AnswerPanel` (`card-types/shared/AnswerPanel.tsx`, Stil `ka-answer`): grüner Rahmen, Kopfzeile mit Häkchen und „Antwort“, „Musterlösung“ oder „Richtige Reihenfolge“. Der Text steht auf der festen Fläche, damit farbige Markierungen lesbar bleiben. Die Vorschau einer verknüpften Karte benutzt dasselbe Feld.
* Einzelne Lösungen in einer Zeile (Tabelle, Merkwort) tragen `ka-solution`, aufgedeckte Lücken `cloze-revealed`, aufgedeckte Bildfelder `io-field--answer`. Bei „Eins raten“ steht die Antwort zusätzlich unter dem Bild.
* Bildverdeckung: Verdeckte Felder sind Sticker ohne Rand, die einen Kasten des Bildes in Form und Farbe genau ausfüllen, denn die Farbe hat dort oft eine Bedeutung. Zustände stehen deshalb nie nur in der Farbe: gefragt ist ein Ring mit „?“, nicht gewusst ein Kreuz, beim letzten Mal nicht gewusst ein Punkt.
* Zuordnen verbindet zwei feste Spalten mit Linien in den Farben `pair.1` bis `pair.6` (Kontrast mindestens 4,5:1 zur Fläche). Beim Zuordnen und beim Prüfen ändert nichts seinen Platz, darum steht die Lösung unter den Linien.
* Ein Lückentext wird nach dem Aufdecken nicht noch einmal darunter wiederholt, die Antwort steht in der Lücke.
* Was die lernende Person selbst geschrieben oder gesagt hat, steht ruhig davor (`ka-own-answer`). Nicht gewählte falsche Optionen treten zurück.
* Neue Kartentypen setzen `data-answer` an die Lösung (`AnswerPanel` tut das schon). Liegt sie unterhalb des sichtbaren Bereichs, rollt die Lernansicht dorthin. Zeigt eine Karte das Ergebnis an Ort und Stelle (Zuordnen), setzt sie `data-answer-in-place`, dann rollt nichts.

## Tastatur

Alles ist ohne Maus erreichbar. `?` öffnet überall die Übersicht (`a11y/ShortcutsDialog.tsx`), sie steht auch in den Einstellungen. Ein neues Kürzel gehört dort hinein.

* **Beim Lernen** (`study/StudyPage.tsx`, `study/cardKeys.ts`): Leertaste oder Enter deckt auf, Ziffern bewerten, Pfeil links und rechts wählen eine Bewertung und Enter bestätigt, Pfeil hoch und runter gehen durch die Teile der Karte (Optionen, Zeilen, Lücken, Bildfelder, Textfeld). `Z` nimmt zurück, `E` bearbeitet, `M` markiert, `S` setzt aus, `B` stellt zurück. Strg+Enter deckt auch aus dem Textfeld auf, Esc verlässt es. Eine gehaltene Taste läuft nie zur nächsten Karte weiter.
* **Überall sonst** (`a11y/AppKeys.tsx`): `G` und dann `S`, `P`, `T` oder `E` wechselt den Bereich, `/` öffnet die Kartensuche, auf einer Stapelseite zuerst nur für diesen Stapel. Seiten machen über Attribute mit, nicht über eigene Listener: `data-nav-item` (Eintrag einer Liste, Pfeil hoch und runter), `data-shortcut="l"` (Element für eine Taste, zuerst in der fokussierten Zeile, sonst nur wenn es genau eines gibt) und `data-enter` (Hauptaktion, wenn nichts fokussiert ist).
* Auf Seiten mit offenem Formular, beim Import und in der Probeklausur wechseln Einzeltasten nie die Seite (`mayLeave`), sonst ginge Ungespeichertes verloren.
* Einzeltasten hören am `window`, prüfen `isTyping` (`a11y/keys.ts`) und ruhen, solange ein `ModalScrim` offen ist.
* Der Fokusring gilt für alles Fokussierbare (`styles.css`). Tastenkappen (`ka-key`) und Hinweise (`ka-keyboard-only`) erscheinen nur mit Maus oder Trackpad und ab 640 px Breite.

## Bewegung

Alle Animationen stehen in `packages/ui/src/components.css` und nutzen die Zeiten aus `tokens.ts` (`motion`). Regeln:

* Die App darf verspielt sein (Lucas, 27.12.2026), bleibt aber schnell: Jede Animation läuft höchstens wenige Male, endet von selbst und blockiert keine Eingabe. Bedienung und Kartenwechsel dauern höchstens 360 ms, Wege wie der des Äffchens 560 ms. Länger dürfen nur Belohnungen sein (Jubel, Level, Konfetti).
* **Seitenwechsel** nutzen die View Transitions API über den Router (`theme/transitions.ts`). Tabs gleiten in ihrer Reihenfolge zur Seite, tiefere Seiten kommen von rechts, zurück geht es nach links, die Lernansicht öffnet und schließt sich wie eine Karte. Tab-Leiste und Kopf bleiben stehen, die Markierung wandert zum neuen Tab. Browser ohne die API wechseln ohne Animation. Eine neue Seite gehört in `AREAS`, sonst kommt sie immer von rechts.
* **Kartenwechsel:** Eine gewusste Karte fliegt mit Banane davon, eine nicht gewusste rutscht zurück unter den Stapel, „Rückgängig“ holt die Karte von links zurück (`study/CardExit.tsx`). Die wegfliegende Karte zeigt nie Kartentext.
* **Aufdecken:** Ein Tipp auf die Karte deckt sie auf, sie dreht sich dabei um (`ka-card-flip`, 360 ms) und die Antwort erscheint erst auf der zweiten Hälfte der Drehung. Das gilt für Karten ohne eigene Felder (Basis, Lückentext, Erklären, Tabelle mit einer gefragten Zeile), geregelt in `study/useCardTap.ts` und über `tapReveals` im Kartentyp. Wo man auswählt, schreibt oder einzeln aufdeckt, bleibt die Karte stehen, sonst verrät ein Tipp daneben die Lösung. Links, Begriffe, offene Fenster und markierter Text behalten ihren Tipp.
* Antwort steigt auf (`ka-reveal`), das Häkchen daran springt auf, richtige Auswahl und aufgedeckte Lücke federn kurz.
* Optionen einer Zeile klappen mit `Unfold` (`a11y/Unfold.tsx`, 220 ms) auf und zu. Danach rollt die Seite so weit, dass sie ganz zu sehen sind.
* Listen bauen sich gestaffelt auf (`ka-list-in` mit `--ka-i`), Balken wachsen (`ka-bar-in`), Zahlen zählen hoch (`rewards/CountUp.tsx`, Vorleser bekommen sofort den Endwert).
* Ab drei gewussten Karten in Folge steht die Serie neben dem Fortschritt (`apps/web/src/study/streak.ts`). Sie lebt nur in der laufenden Sitzung und wird nicht gespeichert. Ein Fehler beendet sie ohne Kommentar, „Rückgängig“ nimmt den letzten Schritt zurück.
* Konfetti gibt es nur, wenn wirklich gelernt wurde. War nichts fällig, heißt es „Alles erledigt“ mit dem Angebot, den ganzen Stapel zu üben.
* In JavaScript entscheidet `motionAllowed()` (`theme/motionAllowed.ts`).
* Aus bei `prefers-reduced-motion` und über Einstellungen, „Aussehen“, „Animationen“ (`kartei.motion`, `data-motion="off"` am Wurzelelement). Die Systemeinstellung gewinnt immer.

## Belohnungen

Grundlage ist ADR 0024. Bananen, Level und Abzeichen werden aus den Lernprotokollen berechnet (`packages/stats/src/rewards.ts`) und gehen nie verloren.

* Startseite: eine Pille mit den Bananen von heute, sie führt zur Sammlung (`/sammlung`). Mehr steht dort nicht, damit die Seite ruhig bleibt.
* Sitzungsende: gesammelte Bananen, Weg zum nächsten Level, neue Sterne und übertroffene Rekorde. Beim Levelaufstieg regnet es Bananen, dazu das neue Kleidungsstück.
* 1000 Level (`LEVEL_STEPS`), dazu 20 Ränge mit Namen und Satz. Jeder neue Rang bringt ein Kleidungsstück (`OUTFIT_LEVELS` in `packages/ui/src/outfits.ts`).
* Sammlung: Level mit einem kurzen Satz, Kleiderschrank, eigene Rekorde, die letzten sieben Tage und sechs Abzeichen mit Sternen.
* Farbe ist Gelb (`banana`, `banana.soft`, `banana.ink`, `banana.dark`) und nur für Belohnungen und lange Serien da.
* Texte loben und erinnern nie an Versäumtes. Pausen werden ausdrücklich gutgeheißen.
* Abschaltbar unter Einstellungen, „Aussehen“, „Belohnungen anzeigen“ (`kartei.rewards`, nur auf diesem Gerät).

## Einstellungen

Die Übersicht (`/einstellungen`) besteht aus Konto, Abgleich und drei Listen. Jede Zeile hat Symbol, Name und eine Zeile Erklärung oder den aktuellen Wert. Eingestellt wird auf der Unterseite.

* **Lernen:** Lernvorlagen (`/presets`), Lerntag und Lernzeit (`/einstellungen/lerntag`), Verknüpfungsarten (`/einstellungen/verknuepfungsarten`), Kartentypen mit Beispielen (`/einstellungen/kartentypen`).
* **App und Daten:** Aussehen (`/einstellungen/aussehen`), Sicherung (`/einstellungen/sicherung`), Import und Export (`/daten`).
* **Hilfe und Rechtliches:** Fehlerbericht, Impressum, Datenschutzerklärung, darunter die Version.

Regeln:

* In die Einstellungen gehört, was man selten ändert und was überall gilt. Inhalte wie Glossar, Quellen und Kartennetz stehen auf der Stapelseite unter „Nachschlagen“, der Kalender unter „Planung“.
* Unterseiten benutzen `SettingsShell` (Rückweg, Titel, ein Satz Zweck) und die Bausteine aus `settings/rows.tsx` (`NavRow`, `RowGroup`, `SwitchRow`, `SettingsCard`) und `settings/Segments.tsx`. Stile: `ka-list`, `ka-row`, `ka-icon-tile`, `ka-switch`, `ka-segments`, `ka-stepper`.
* Schalter und Segmente sind echte Kontrollkästchen und Radioknöpfe, Tastatur und Vorlesen funktionieren ohne Zusatz.
* Beschriftungen sagen, was passiert, nicht wie es technisch heißt. Technische Schlüssel fragt die App nie ab (`links/newKindKey.ts` bildet sie aus der Bezeichnung).
* Die Tab-Leiste markiert den Bereich auch auf Seiten, deren Pfad woanders liegt (`router.tsx`).

### Kartentypen mit Beispielen

Die Liste zeigt jeden registrierten Kartentyp, die Unterseite (`/einstellungen/kartentypen/<Typ>`) erklärt ihn und lässt ihn ausprobieren. `demo/DemoCard.tsx` benutzt dieselben `Review`-Ansichten wie die Lernansicht, Änderungen dort erscheinen also von selbst. Es gibt keine Sitzung und keine Bewertung, in die Datenbank wird nichts geschrieben. „Karte anlegen“ öffnet den Editor mit `?typ=<Typ>`.

## Stapelseite und Lerneinstellungen

* Kopf mit Name, Zahlen und den Aktionen Lernen, Neue Karte, Teilen. Darunter zwei Ansichten, „Karten“ (Standard) und „Lerneinstellungen“ (`?tab=einstellungen`, bleibt beim Neuladen).
* Was man regelmäßig ändert, steht offen oben (Gruppe `main` in `presets/settingsMeta.ts`): neue Karten pro Tag, welche Karten drankommen, nicht gewusste Karten, Bewertungsknöpfe. Alles andere liegt unter „Weitere Einstellungen“ in einer Liste zugeklappter Zeilen (`MORE_GROUPS`), die Vorlage zuerst, „Für Fortgeschrittene“ zuletzt. Jede zugeklappte Zeile zeigt ihre aktuellen Werte. In die offene Gruppe kommt nur, was wirklich oft gebraucht wird. Stapel und Vorlage benutzen dieselbe Komponente `SettingGroups`.
* Reihenfolge und Unterstapel für ganze Durchgänge stehen unter „Reihenfolge und Umfang“, wenn sie zur gewählten Auswahl gehören. Bei „Fällige Karten“ rücken sie nach „Für Fortgeschrittene“ (`groupOf`), damit nur eine Reihenfolge zu sehen ist.
* Zahlen haben Minus und Plus (`step` im Feld), Ja/Nein ist ein Schalter, empfohlene Optionen sind in der Liste markiert (`recommended`). Kartentypen im Filter werden angekreuzt, nicht getippt.
* Jedes Feld ist direkt änderbar. Eine Änderung am Stapel wird zur eigenen Einstellung (`overrides`) und lässt sich einzeln zurücksetzen. Die Herkunft steht nur da, wenn der Wert nicht der eingebaute Standard ist.
* Neue Felder brauchen `presets.field.<key>.hint` oder je Option `presets.optionHint.<key>.<option>`. Der Text sagt, was beim Lernen passiert, ohne Fachwörter wie FSRS.
* In der Oberfläche heißt ein Preset „Vorlage“ oder „Lernvorlage“. Code und Datenmodell bleiben bei `preset`.

## Kopf einer Seite

* Der Rückweg ist auf jeder Unterseite ein Pfeil in einer Zeile mit „Kartei-Äffchen“. Seiten setzen ihn mit `HeaderBack`, der Name des Ziels steht im `aria-label` und als Hinweis beim Darüberfahren. Am Ende der Zeile steht die Lupe (`browser/SearchButton.tsx`). Sie fehlt beim Lernen, Ansehen und Bearbeiten, in der Probeklausur und in der Suche selbst.
* Auf der Stapelseite öffnet das Stapelsymbol den Dialog für Name, Farbe und Symbol, ein kleiner Stift zeigt das an. Sortieren ist ein Symbol neben den Reitern.
* Symbole ohne Text haben immer `aria-label` und `title`.

## Kartenliste eines Stapels

* Ein Klick auf die Zeile klappt ihre Optionen auf, ein zweiter wieder zu, die Leertaste ebenso (`ka-open-row`, `decks/NoteOptions.tsx`): Tags, Ansehen, Bearbeiten, Verschieben und Löschen. Es ist immer nur eine Karte aufgeklappt. Rechts steht nur der Play-Knopf, er lernt genau diese Karte.
* Tags zeigt `notes/TagList.tsx` klein, damit die Frage der wichtigste Text bleibt: als Pfad („BPR › Instabile Tachykardie“), eine Zeile je Kategorie, bündig mit den Aktionen. Tags der Kategorie `Kartenart` sagen, was für eine Karte es ist, und nicht, worum es geht. Sie stehen als Etikett rechts daneben, ohne das Wort „Kartenart“. Gespeichert und eingetippt wird weiter `Kategorie::Tag` wie in Anki. In reinem Text steht `tagText()` („Kardio › ACS“), nie das `::`.
* Vor dem Titel steht der Kartentyp nur als Symbol (`CardTypeLabel` mit `iconOnly`, der Name wird vorgelesen und beim Darüberfahren gezeigt), genauso in „Alle Karten“. In der Ansicht und in der Vorschau steht der Name dabei. Der Titel ist die eigentliche Frage. Wiederholte Überschriften werden übersprungen (ADR 0031).
* Unter dem Stapelnamen steht die Gesamtzahl, in `decks/DeckToday.tsx`, was heute dran ist und was wegen des Tageslimits wartet. Bringt „Lernen“ ohnehin alle Karten des Stapels, entfällt diese Zeile.
* Die Ansicht (`study/CardViewPage.tsx`) sagt immer, dass sich der Lernstand nicht ändert. Leertaste deckt auf und blättert weiter, die Pfeiltasten blättern.

## Formulare und Aktionslisten

* Zuerst die Angaben, die jeder braucht. Seltenes kommt in eine `Disclosure` (`settings/Disclosure.tsx`), deren Zeile zeigt, was gerade gilt. Ein Fehler darin klappt sie auf (`openFor`). Beispiele sind Prüfung und Quelle.
* Angelegt und bearbeitet wird immer im selben Blatt, siehe „Bearbeiten im Blatt“.
* Mehr als zwei Aktionen zu einer Sache sind keine Reihe von Symbolknöpfen, sondern eine Liste mit Symbol und Text (`ka-action`, in Menüs `ka-menu__item`). Häufiges oben, Löschen unten in Rot.
* Kontrollkästchen und Auswahlpunkte sehen überall gleich aus, ohne Klasse (`components.css`, Regel für `input[type=checkbox]` und `input[type=radio]`): 22 px, abgerundet, gewählt in Primärfarbe mit Häkchen oder Punkt. Es bleiben echte Felder. Ja/Nein-Einstellungen sind weiter Schalter (`ka-switch`).
* Farben wählt man aus Kreisen (`ka-swatch`), eine eigene Farbe über den Farbwähler des Geräts. Hex-Werte tippt niemand.

## Listen

Eine Liste ist eine einzige Fläche mit dünnen Linien (`ka-card ka-list`), nie eine Reihe einzelner Kästen.

* Eine Zeile (`ka-line`, bei Einstellungen `ka-row`) zeigt einen Titel und höchstens eine kurze Angabe darunter. Alles Weitere steht dort, wohin der Tipp führt.
* Ein Tipp auf die Zeile öffnet oder bearbeitet (`ka-open-row`). In der Kartenliste klappt er die Optionen auf. Führt er zum Inhalt (Glossar), steht rechts ein Stift zum Bearbeiten. Mehr als zwei Symbole rechts hat keine Zeile, Seltenes liegt hinter „…“ oder im Blatt.
* Aktionen in Zeilen und neben Überschriften sind leise Symbole ohne Rahmen (`QuietAction` in `PageTitle.tsx`, Stil `ka-btn--quiet`). Sie schrumpfen nie, der Text daneben bricht um.
* Neues entsteht über das Plus neben dem Seitentitel (`PageTitle`), nicht über einen gefüllten Knopf.
* Auswahlkästchen und Sammelaktionen erscheinen erst nach „Auswählen“. Filter liegen in einer `Disclosure`, die nennt, was gerade gilt.

## Bearbeiten im Blatt

`EditSheet` (`apps/web/src/a11y/EditSheet.tsx`) ist der einzige Rahmen, um etwas anzulegen oder zu bearbeiten (Stapel, Quelle, Prüfung, Glossar, Eintrag, Vorlage, Verknüpfungsart). Nur Karten haben ihren eigenen Editor mit derselben Kopfzeile.

* Links Schließen, in der Mitte, was bearbeitet wird, rechts „Speichern“. Löschen steht ganz unten in Rot und fragt nach. Die Frage liegt über dem Blatt, beim Abbrechen bleibt das Eingetippte erhalten.
* Auf dem Handy kommt das Blatt von unten, sonst liegt es in der Mitte.
* Schließen und Escape fragen nach, sobald etwas geändert wurde (`DiscardQuestion`). Was keine Eingabe in ein Feld ist, etwa Farbe oder Symbol, meldet die Seite über `changed`. Dieselbe Frage kommt, wenn jemand die Seite verlässt, auch mit der Zurück-Geste (`LeaveQuestion`).
* Felder benutzen `ka-field` mit kleiner Beschriftung (`ka-field__name`). Fehler stehen im Blatt, nach dem Speichern rollt es dorthin. Etwas Neues beginnt im ersten Feld.
* Nie ein Formular in die Liste oder unter sie klappen. Auch Import und Export öffnen über der Seite.

## Dialoge

Modale Dialoge liegen in `ModalScrim` (`apps/web/src/a11y/ModalScrim.tsx`): abgedunkelter Hintergrund, Fokus bleibt im Dialog und kehrt danach zurück, Escape schließt. Import, Export und Wiederherstellen schließt nur ihr eigener Knopf, damit kein laufender Vorgang verschwindet. Ein Tipp daneben schließt nicht, damit nichts Eingetipptes verloren geht.

## Karten-Editor

Der Editor sieht aus wie die Karte beim Lernen (ADR 0036). Oben stehen nur Schließen, Kartentyp und „Speichern“, unten eine ruhige Zeile „Mehr“.

* **Texte** kommen aus `CardText` (`card-types/writing/`): in Ruhe der fertige Text, beim Schreiben der Quelltext mit blassen Zeichen. Größen `question`, `answer`, `strong` und `small`, `plain` für Texte ohne Formatierung. Kein Rahmen, keine sichtbare Beschriftung, der Name steht als Platzhalter im leeren Feld und im `aria-label`.
* **Werkzeuge** erscheinen erst beim Schreiben, an der Stelle von „Mehr“. Sie sind nur Symbole, der volle Name steht im `aria-label` und als Hinweis beim Darüberfahren. Auf dem Handy bleiben sie über der Bildschirmtastatur. Mit der Tastatur führt Alt+F10 vom Text zu ihnen und Esc zurück, Strg+B macht fett.
* **Zeilen** (Antworten, Schritte, Paare, Merkmale) kommen aus `RowList`. Verschieben und Löschen zeigt nur die Zeile, an der gerade gearbeitet wird.
* **„Mehr“** öffnet ein Blatt (`a11y/Sheet.tsx`, auf dem Handy von unten): zuerst die Optionen des Kartentyps (`EditorOptions`), dann Tags und Ebene, Zusatzinfo, Belege und Verknüpfungen als zugeklappte Zeilen, zuletzt Kartenzahl und Vorschau. Die Zeile „Mehr“ nennt, was eingetragen ist.
* Nach dem Speichern geht es dorthin zurück, wo der Editor geöffnet wurde. Vorher fragt jeder andere Weg nach, wenn etwas ungespeichert ist (`LeaveQuestion`).

## Schrift und Lizenz

Lexend wird lokal aus dem npm-Paket `@fontsource-variable/lexend` eingebunden, nur die Teilmenge Latin (deckt deutsche Umlaute ab). Es wird nichts von einem Schriftdienst geladen. Lexend steht unter der SIL Open Font License 1.1, der Lizenztext liegt im Paket (`@fontsource-variable/lexend/LICENSE`) und wird mit ausgeliefert, sofern das Paket verteilt wird. Der `@font-face` steht in `apps/web/src/styles.css`.

Die Ablauf-Karte nutzt in der Ansicht „Wie im Original“ Carlito (`@fontsource/carlito`, ebenfalls SIL Open Font License 1.1, Lizenztext im Paket), weil es dieselben Maße wie Calibri hat. Nur dort, sonst bleibt es bei Lexend. Der `@font-face` steht in `card-types/flow/flow.css`.

## Weißraum und Ruhe

Regeln, damit keine Ansicht überladen wirkt:

* Abstände nur aus dem 4/8-Raster. Zwischen Abschnitten mindestens 24 bis 32 px, seitlicher Rand auf dem Handy mindestens 24 px.
* Pro Ansicht höchstens eine gefüllte Hauptaktion (Stapel: „Lernen“; Lernansicht: Aufdecken bzw. die Bewertung; Blatt: „Speichern“). Alles andere ist ein leises Symbol oder steht hinter „…“. Listenseiten wie Startseite, Quellen oder Glossar kommen ohne gefüllten Knopf aus.
* Was nichts sagt, steht nicht da. Ohne Zeitgrenze gibt es keine Zeile zum Tag, ohne Fälliges keine Null.
* Keine doppelten Texte: Der App-Name steht einmal im Kopf; der Untertitel erscheint nur im leeren Startzustand.
* Titel im Browser-Tab: „Seite | Kartei-Äffchen“, in der Regel mit der Überschrift der Seite, bei Stapel, Glossar und Lernvorlage mit deren Namen. Jede Seite setzt ihn mit `usePageTitle` (`apps/web/src/pageTitle.ts`), `SettingsShell` und `AccountShell` erledigen das für ihre Seiten. Eine neue Route braucht einen Eintrag in `pageTitle.test.tsx`.
* Höchstens zwei Schriftgrößen-Ebenen pro Bereich, Sekundärtext in `text-secondary` bzw. `text-muted`.
* Lernansicht: nur Zurück, Stapelname, Auswahlmenü (Icon `sliders`), Fortschritt, Karte und Bewertungsleiste. Das Äffchen ist klein (32 px) und läuft über dem Fortschritt. Tastenkappen und der Verweis auf die Tastenkürzel erscheinen erst ab Desktop-Breite. Unter der Karte steht ein Platzhalter in Höhe der Leiste, damit nichts verdeckt wird.
* Inhaltsbreite höchstens 640 px, zentriert.

PWA: Das Manifest hat `id`, Symbole 192 und 512 (auch maskable) und `display: standalone`. Im normalen iOS-Browser-Tab erscheint oben ein dezenter, schließbarer Hinweis „Zum Home-Bildschirm hinzufügen“ (Icon `close`). Einstellungen, „Sicherung“ zeigt den Speicherstatus (`navigator.storage.persist()`, wird nach dem ersten Stapel angefragt). Ein wartendes Update wird erst angeboten, wenn keine Lernsitzung läuft.

## Lesen: Schriftgröße und Zeilenabstand

Konzept 4.10. Einstellungen, „Aussehen“, Kasten „Schrift auf den Karten“: Schriftgröße (Klein, Normal, Groß, Sehr groß) und Zeilenabstand (Normal, Weit, Sehr weit) mit Beispielkarte. Die Wahl liegt nur lokal (`localStorage`, `kartei.textSize` und `kartei.lineSpacing`, Logik in `packages/ui/src/reading.ts`).

* Werte stehen in `tokens.ts` (`reading`). Am Wurzelelement setzen `data-text-size` und `data-line-spacing` die Variablen `--ka-reading-scale` und `--ka-reading-line-height`; „Normal“ setzt kein Attribut und ändert nichts.
* Die Regeln greifen nur auf `.markdown` innerhalb von `.ka-reading` (Lernansicht, Vorschauen, Beispielkarte). Die übrige Oberfläche bleibt unverändert. Die Schriftgröße ist ein Faktor auf die Größe der Umgebung, deshalb gehören Größenklassen an ein Elternelement, nicht an das `.markdown`-Element selbst.

## Netzansicht und Lastschätzung

* Netz (`/verknuepfungen`): Notiz als Kreis, Stapel als abgerundetes Quadrat, Tag als Raute (die Form sagt es, die Farbe hilft nur). Antippbare Knoten sind `.ka-graph-node` mit Fokusring; unter dem Bild stehen dieselben Verbindungen als Liste.
* „So viel kommt auf dich zu“ nutzt `StackedBars`. Der Hinweis auf der Planungsseite ist ein ruhiger `.ka-notice` mit `role="status"`, keine Warnfarbe.

## Stapelsymbole

Ein Stapel trägt ein Symbol aus drei mitgelieferten Paketen (Health Icons, Phosphor Duotone, Fluent Emoji Flat), ein eigenes Emoji bzw. einen kurzen Text oder das Standardsymbol. Gewählt wird im Dialog `IconPicker` (`apps/web/src/icons/`), angezeigt überall über `DeckIcon`. Format, Suche und Aktualisierung stehen in ADR 0023. Für Bedienelemente der App bleibt es bei Lucide über `Icon`.

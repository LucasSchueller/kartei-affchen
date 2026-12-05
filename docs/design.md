# Designsprache „B · Wolkenleicht“

Entwurf und Begründung: [Design-Canvas](https://claude.ai/artifact/VujLb3N8wG1zWwhLGdNcHP). Diese Seite beschreibt, wie die Sprache im Code umgesetzt ist.

## Tokens

* Einzige Quelle: `packages/ui/src/tokens.ts` (Farben, Abstände, Radien, Schatten, Glas, Schrift).
* `packages/ui/src/theme.css` wird daraus erzeugt (`pnpm --filter @kartei/ui gen:css`), nicht von Hand ändern. Die Variablen heißen `--ka-*`.
* `apps/web/src/styles.css` bindet `theme.css` und `components.css` ein und bildet die Tokens für Tailwind ab. Werte werden nirgends sonst dupliziert.

## Dunkelmodus

* Beide Paletten stehen in `tokens.ts` (`colors.light`, `colors.dark`).
* Standard ist „Automatisch“ (Systemeinstellung). Der Umschalter in der Kopfzeile wechselt Automatisch, Hell, Dunkel und setzt `data-theme` am Wurzelelement; die Wahl liegt nur lokal (`localStorage`, Schlüssel `kartei.theme`, Logik in `packages/ui/src/theme.ts`).
* Bei `prefers-reduced-transparency` und ohne `backdrop-filter` fallen Glasflächen auf die deckende Variante zurück.

## Stapelfarben-Regel

Stapelfarben sind Nutzerdaten. Die volle Farbe erscheint nur dort, wo kein Text darauf steht (Punkt, Kachel, Balken). Für Text gibt es eine getönte Fläche (16 % Farbanteil hell, 24 % dunkel) mit berechneter Schriftfarbe, Kontrast mindestens 4,5:1. Erreicht die volle Farbe gegenüber der Fläche keine 3:1, bekommen Kacheln einen 1,5 px Rand in der Textfarbe. Umsetzung: `packages/ui/src/deckColor.ts`, in Komponenten über `deckStyleVars`.

## Komponenten

In `packages/ui/src/components/`, Stile in `components.css`: Button (primary, secondary, glass, danger), Notice, Pill, DeckDot, PillTabs, TabBar, RatingGroup mit RatingButtonView, Progress, Dialog und das Äffchen. Fokusring und Tastaturbedienung sind in `components.css` zentral geregelt.

Die schwebende Tab-Leiste (`TabBar`) sitzt in der App-Shell (`apps/web/src/router.tsx`, Wurzelroute) mit den Zielen Stapel, Presets und Fehlerbericht. Sie ist ein `nav` mit Beschriftung, der aktive Eintrag trägt `aria-current="page"`.

## Bewertungsstufen

Die fünfstufige Skala heißt: Nochmal, Schwer, Unsicher, Gut, Leicht (Texte in `apps/web/src/i18n/de.json`, Schlüssel `study.rating`). Bei vier Stufen entfällt „Unsicher“, bei zwei heißt es Nochmal und Gewusst. Die Farbtöne ordnet `ratingTones` zu.

## Das Äffchen

* Statische Grafik ohne Animation (`Aeffchen`, Stimmungen joy, encourage, focus, rest, celebrate, curious). Sie ist sicher unter `prefers-reduced-motion`.
* Es erscheint auf der Stapelseite im leeren Zustand, in der Lernansicht beim Warten auf die nächste Karte (rest), am Ende einer Sitzung (celebrate) und klein (24 px, focus) neben dem Stapelnamen während einer Karte. Entscheidung Lucas: auch klein in der Lernansicht, aber nie animiert, solange eine Karte offen ist.
* Einstellung „Äffchen anzeigen“ (Kopfzeile, Kontrollkästchen), Standard an, lokal gespeichert (`kartei.mascot`, `packages/ui/src/mascot.ts`). Im Web immer `Mascot` aus `apps/web/src/theme/mascot.tsx` verwenden, nicht `Aeffchen` direkt, damit die Einstellung überall gilt.

## Schrift und Lizenz

Lexend wird lokal aus dem npm-Paket `@fontsource-variable/lexend` eingebunden, nur die Teilmenge Latin (deckt deutsche Umlaute ab). Es wird nichts von einem Schriftdienst geladen. Lexend steht unter der SIL Open Font License 1.1, der Lizenztext liegt im Paket (`@fontsource-variable/lexend/LICENSE`) und wird mit ausgeliefert, sofern das Paket verteilt wird. Der `@font-face` steht in `apps/web/src/styles.css`.

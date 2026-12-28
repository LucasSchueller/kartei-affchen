# ADR 0040: Farben für Symbole, Stapel und Tabs

Status: angenommen, 28.12.2026

## Kontext

Die ruhigere Gestaltung (ADR 0039) kam gut an, wirkte aber sehr blau. Lucas wünscht sich etwas mehr Farbe im ganzen Design. Die Ruhe soll bleiben, es kommen also keine neuen Flächen, Linien oder Texte dazu.

## Entscheidung

1. **Hintergrund und Bedienfarbe bleiben überall blau.** Farbe kommt nur in kleinen Flächen dazu.
2. **Sieben Farbtöne für Symbole.** Dasselbe Symbol hat überall denselben Ton (`iconHue`).
3. **Der aktive Tab trägt die Farbe seines Bereichs.** Stapel blau, Planung violett, Statistik türkis, Einstellungen orange.
4. **Stapel ohne gewählte Farbe bekommen einen zarten Ton**, der fest aus ihrer Kennung folgt (`hueOf`). Eine gewählte Farbe bleibt kräftig. Gespeichert wird nichts.
5. **Diagramme haben feste Bedeutungen:** neue Karten grün, Wiederholungen blau.

Farbe trägt nie allein eine Bedeutung. Schrift und Symbole erreichen auf ihren Farbflächen 4,5:1, das prüft ein Test in Hell und Dunkel.

## Alternativen

* Hintergrund, Hauptknopf und Browserleiste je Bereich färben: umgesetzt und Lucas in Bildern gezeigt, die Wahl fiel auf die dezentere Fassung.
* Automatische Farben beim Anlegen speichern: bestehende Stapel blieben grau, und gewählte ließen sich nicht mehr von automatischen unterscheiden.

## Folgen

Ein neues Symbol, das nicht blau sein soll, gehört in `packages/ui/src/hues.ts`.

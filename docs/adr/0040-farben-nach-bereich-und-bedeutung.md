# ADR 0040: Farben nach Bereich und Bedeutung

Status: angenommen, 28.12.2026

## Kontext

Die ruhigere Gestaltung (ADR 0039) kam gut an, wirkte aber sehr blau. Lucas wünscht sich mehr Farbe im ganzen Design. Die Ruhe soll bleiben, es kommen also keine neuen Flächen, Linien oder Texte dazu.

## Entscheidung

1. **Jeder Bereich der Tab-Leiste hat eine Farbe.** Stapel blau, Planung violett, Statistik türkis, Einstellungen orange. Hintergrund, Hauptknopf, Links und Fokusring wechseln mit, Text und Flächen bleiben gleich. Die Lernansicht behält das Blau der Stapel, die Probeklausur gehört zur Planung.
2. **Sieben Farbtöne für Symbole.** Dasselbe Symbol hat überall denselben Ton (`iconHue`).
3. **Stapel ohne gewählte Farbe bekommen einen zarten Ton**, der fest aus ihrer Kennung folgt (`hueOf`). Eine gewählte Farbe bleibt kräftig. Gespeichert wird nichts.
4. **Diagramme haben feste Bedeutungen**, unabhängig vom Bereich: neue Karten grün, Wiederholungen blau.

Farbe trägt nie allein eine Bedeutung. Alle Paare aus Schrift und Hintergrund erreichen 4,5:1, das prüft ein Test für jeden Bereich in Hell und Dunkel.

## Alternativen

* Eine zweite Akzentfarbe für die ganze App: weniger Orientierung, und jede Ansicht bekäme mehr konkurrierende Flächen.
* Automatische Farben beim Anlegen speichern: bestehende Stapel blieben grau, und gewählte ließen sich nicht mehr von automatischen unterscheiden.

## Folgen

Komponenten nutzen für Akzente `--ka-primary` und folgen damit dem Bereich. Was überall gleich aussehen muss, nutzt `--ka-hue-*`. Eine neue Route gehört in `AREAS` (`theme/transitions.ts`), sonst ist sie blau.

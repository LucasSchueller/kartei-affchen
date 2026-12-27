# 0030 · Karten markieren

- Status: angenommen
- Datum: 2026-12-27

## Kontext

Lucas möchte Karten markieren können, um sie wiederzufinden und gezielt zu lernen. An der Karte gibt es schon `flags` mit dem Wert `review-needed` („zu prüfen“, gesetzt bei einer neuen Quellenversion). Der Anki-Import legt dort Fähnchen als `anki:<Farbe>` ab, sie waren bisher unsichtbar. Farbige Markierungen im Text (ADR 0026) sind etwas anderes.

## Entscheidung

- **Eine Markierung, an oder aus.** Sie steht als `marked` in `card.flags` und gilt für die einzelne Karte, nicht für die Notiz. Nur der Mensch setzt und entfernt sie.
- **Anki-Fähnchen gelten als Markierung.** `isMarked` erkennt `marked` und jeden Wert `anki:…`. Auch früher importierte Karten sind damit sofort markiert, ohne neuen Import und ohne Migration. Die Farbe bleibt gespeichert, wird aber nicht gezeigt. Entfernen nimmt auch das Anki-Fähnchen weg.
- **„Zu prüfen“ bleibt getrennt.** Eigener Wert, eigener Filter, eigene Knöpfe. Keine der beiden Aktionen ändert die andere.
- **Markierte lernen** ist eine Kartenliste (`/study/<Stapel>?list=marked`) über Stapel und Unterstapel, auch wenn die Karten nicht fällig sind. Ausgesetzte Karten fehlen, ebenso Karten einer Ebene, die der Stapel ausblendet (`showTier`). Ob die Bewertungen für die Planung zählen, regelt wie bei jedem Lernen außer der Reihe `offScheduleRunsAffectFsrs`. Die unterbrochene Sitzung hat einen eigenen Speicherplatz (`cardListKind`), damit sie nicht bei einer Prüfung angeboten wird.
- **Der Lernstand bleibt unberührt.** Markieren schreibt nur `flags`, kein Protokoll.

## Alternativen

- Mehrere Farben wie in Anki. Zurückgestellt, bis jemand sie braucht. Die gespeicherten Farben lassen es offen.
- Ein Tag. Verworfen, weil Tags an der Notiz hängen und mit einem geteilten Stapel weitergegeben werden.
- Neue Auswahl `marked` in den Presets. Verworfen, weil ältere App-Versionen den unbekannten Wert nach dem Abgleich nicht lesen könnten.

## Folgen

- Eine unterbrochene Sitzung mit markierten Karten wird mit ihrem alten Umfang angeboten. „Neu beginnen“ nimmt die aktuellen Markierungen.
- `flags` wird beim Abgleich als ganzes Feld zusammengeführt. Setzen zwei Geräte offline an derselben Karte verschiedene Kennzeichen, gewinnt die spätere Änderung.
- Ankis eigenes „Markieren“ ist dort das Tag `marked` an der Notiz. Es bleibt ein Tag (`tag:marked`).
- Der Anki-Export schreibt weiterhin keine Fähnchen.

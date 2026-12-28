# ADR 0039: Ruhige Listen und ein Blatt zum Bearbeiten

**Status:** angenommen · 2026-12-28

## Kontext

Lucas fand die Oberfläche zu voll und zu uneinheitlich. Ein Vergleich aller Ansichten zeigte Formulare in vier Bauarten (im Dialog, über der Liste, unter der Liste, Kasten im Kasten), Listen aus einzelnen Kästen mit bis zu fünf Angaben je Zeile und oft mehrere gefüllte Knöpfe auf einer Seite. Lucas hat den Entwurf mit Vorher- und Nachher-Bildern gesehen und am 28.12.2026 „Überall so umsetzen“ gewählt.

## Entscheidung

1. Eine Liste ist eine Fläche mit dünnen Linien. Eine Zeile zeigt Titel und höchstens eine kurze Angabe.
2. Angelegt und bearbeitet wird nur in `EditSheet`. Karten behalten ihren Editor (ADR 0036), dessen Kopfzeile das Vorbild ist.
3. Höchstens ein gefüllter Knopf je Ansicht, sonst leise Symbole mit `aria-label` und `title`.
4. „Alle Karten“ hat keinen eigenen Link mehr, die Lupe führt dorthin. Eine einzelne Karte lernt man über „…“.
5. Das Blatt fragt vor dem Schließen nach, wenn etwas geändert wurde.

Die Regeln stehen in `docs/design.md` unter „Listen“ und „Bearbeiten im Blatt“.

## Nachtrag vom 28.12.2026

Auf Wunsch von Lucas klappt ein Klick auf eine Karte in der Liste ihre Optionen auf und wieder zu, mit Animation. Statt „…“ steht rechts ein Play-Knopf, der die einzelne Karte lernt. Die Ansicht der Karte liegt als „Ansehen“ in den Optionen. In „Alle Karten“ öffnet der Klick weiter die Ansicht. Punkt 4 gilt damit für einzelne Karten nicht mehr.

## Folgen

* Löschen und einzelne Karten lernen brauchen einen Tipp mehr.
* Neue Seiten bauen auf `PageTitle`, `QuietAction`, `ka-line` und `EditSheet` auf, eigene Rahmen sind nicht nötig.
* Beschriftungen einiger Knöpfe haben sich geändert, die Tests in `e2e/` sind angepasst.

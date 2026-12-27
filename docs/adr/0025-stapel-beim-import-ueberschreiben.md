# 0025 · Stapel beim Import überschreiben

Status: angenommen
Datum: 2026-12-27
Betrifft: `packages/format`, `packages/core` (`ImportWriter`), `apps/web`, Konzept 4.12, ergänzt ADR 0015 Abschnitt 9 und ADR 0016 Abschnitt 5

## Kontext

Ein Import ergänzt und aktualisiert, er entfernt nie etwas. Wer eine neue Fassung eines Stapels bekommt, behält deshalb gestrichene Karten, und eine Datei mit anderem Stapel landet daneben. Lucas wünscht sich als Auswahl, einen Stapel zu überschreiben.

## Entscheidung

- **Auswahl im Dialog**, Standard bleibt „Hinzufügen“. Beim Überschreiben gewinnt immer die Datei (`always`), „Lokale Änderungen behalten“ und der Elternstapel entfallen. Ausnahme bleibt ADR 0021: Kopien, die unser eigener Anki-Export vereinfacht hat, ersetzen nie das Original.
- **Stapel zuordnen** (`planReplace`): Enthält die Datei den Zielstapel, ersetzt sie nur dessen Teilbaum, der Rest wird normal importiert. Sonst wird ihr einziger oberster Stapel auf das Ziel gelegt, mehrere werden Unterstapel. Unterstapel werden über die ID, dann über den Namen unter demselben Elternstapel erkannt. Gibt es einen Stapel der Datei schon an anderer Stelle, bekommt das Ziel eine eigene Kopie mit abgeleiteter ID (UUIDv5 aus ID und Ziel), der andere bleibt.
- **Einstellungen vorhandener Stapel** (Wunsch von Lucas): Weichen Name, Farbe, Symbol, Beschreibung, Preset oder eigene Werte von der Datei ab (`deckDifferences`), fragt der Dialog einmal für den ganzen Teilbaum. Vorgabe ist behalten, dann bleiben auch vorhandene Presets unberührt. „Neue übernehmen“ setzt nur, was die Datei angibt. Ändert sie ein Preset, das auch andere Stapel nutzen, bekommt der überschriebene Teilbaum eine eigene Kopie. Beim Teilen mitgegebene geerbte Werte zählen nicht als Abweichung.
- **Notizen** werden wie bisher über `externalId`, dann `id` erkannt und behalten Karten und Lernstand. Anders als beim normalen Import wandern sie in den Stapel der Datei, und lokal gelöschte kommen mit Lernstand und Verknüpfungen zurück. Sonst ließe sich eine frühere Fassung nicht wieder einspielen.
- **Entfernen** heißt weich löschen (Notizen, Karten, ausgehende Verknüpfungen, übrige Unterstapel) und kommt zuletzt. Ein abgebrochener Lauf entfernt nichts oder nur einen Teil des ohnehin zu Entfernenden, ein neuer Lauf setzt fort. Bringt die Datei keine brauchbare Notiz in den Stapel, wird nichts entfernt.
- **Vorschau** (`previewReplace`): Die Analyse gibt IDs und Stapelnamen der Datei an den Hauptthread, der daraus gegen die Datenbank zählt. Sie werden weder gespeichert noch protokolliert.
- **Sicherungen** (`kind: 'backup'`) können keinen Stapel ersetzen, sie werden weiter zusammengeführt (ADR 0016).
- `ImportWriter` bekommt `listNotesByDecks` und `softDeleteNotes`. Kein neues Schema, keine Migration, der Sync überträgt die Löschungen wie jede andere.

## Alternativen

- **Stapel löschen und neu importieren:** Der normale Import lässt gelöschte Notizen gelöscht, der Stapel bliebe leer.
- **Erkennen über den Fragetext:** findet auch Karten ohne stabile ID, ordnet aber bei ähnlichen Fragen falsch zu. Der Dialog warnt stattdessen, wenn nichts erkannt wird.
- **Notizen in anderen Stapeln lassen:** Der überschriebene Stapel wäre dann leer, wenn die neue Fassung schon einmal daneben importiert wurde.

## Folgen

- Überschreiben gilt für alle Geräte des Kontos. Entfernte Notizen kommen zurück, wenn eine Datei sie wieder enthält, sonst nur über die Sicherung.

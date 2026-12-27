# 0032 · Gelöschtes beim Import zurückholen

Status: angenommen
Datum: 2026-12-27
Betrifft: `packages/format`, `packages/core` (`ImportWriter`), `apps/web`, Konzept 4.12, ergänzt ADR 0015 Abschnitt 9, ADR 0016 Abschnitt 5 und ADR 0027

## Kontext

Lokal Gelöschtes bleibt beim normalen Import gelöscht. Das ist richtig für eine einzelne aussortierte Karte, aber überraschend für einen ganzen Stapel. Wer ein Paket löscht und eine neue Fassung importiert, bekam nur die neuen Stapel zu sehen, und diese landeten ohne ihren gelöschten Elternstapel auf oberster Ebene. Erst der Bericht nannte die übersprungenen Notizen. Beim Wiederherstellen einer Sicherung war es genauso.

## Entscheidung

- **Vorher zeigen:** `previewDeleted` zählt vor dem Start, was wegen früheren Löschens fehlen würde, und nennt die Stapel. Der Dialog fragt nur, wenn es etwas gibt. Das gilt für Lernpakete, Anki-Dateien und Sicherungen.
- **Drei Möglichkeiten** (Wunsch von Lucas): mit altem Lernstand zurückholen, zurückholen und neu anfangen, gelöscht lassen. Gibt es keinen Lernstand, entfällt die mittlere. Vor dem Neuanfang steht da, wie viele Karten ihren Lernstand verlieren.
- **Vorgabe:** Ist ein ganzer Stapel betroffen, ist Zurückholen mit Lernstand vorgewählt. Sind nur einzelne Notizen gelöscht, bleibt Gelöschtes gelöscht, denn die hat jemand bewusst aussortiert.
- **Zurückholen** (`ApplyImportOptions.restore`): Notizen behalten ihre Karten, Protokolle und die Verknüpfungen, die mit ihnen gelöscht wurden, auch selbst angelegte. Den Inhalt bestimmt die übliche Regel (`always`, `ifNewer`, `ifSourceChanged`). Stapel kommen dorthin zurück, wo sie zuletzt lagen, sofern es den Platz noch gibt, sonst dorthin, wo die Datei sie hat. Es kommen nur Stapel zurück, die gebraucht werden.
- **Neu anfangen** schreibt je Karte mit Lernstand ein `reset`-Protokoll (ADR 0007) und hebt ein Aussetzen auf. Nur den Kartenstand zu leeren reicht nicht, weil der Sync ihn aus den Protokollen neu berechnet. Statistik und Belohnungen behalten die alten Bewertungen. Karten, die nicht gelöscht waren, behalten ihren Lernstand.
- **Neue Stapel behalten ihren Platz:** Auch ohne Zurückholen kommen gelöschte Elternstapel eines neuen Stapels als Ordner zurück. Der Dialog sagt das dazu.
- **Zeit der letzten Bearbeitung:** Löschen überschreibt `updatedAt`. Damit ein Import erkennt, ob eine gelöschte Notiz hier bearbeitet war, merkt sie sich den alten Wert in `updatedBeforeDelete` (optionales Feld im JSON der Notiz, wird wie `deletedAt` abgeglichen). Fehlt es, weil eine ältere App gelöscht hat, bleibt im Zweifel der lokale Text und der Bericht zählt einen Konflikt. Ohne „Lokale Änderungen behalten“ gewinnt immer die Datei.
- `ImportWriter` bekommt `listLinksByNotes`. Keine Migration.

## Alternativen

- **Immer zurückholen:** Eine Korrekturfassung würde jede bewusst gelöschte Karte wieder einschleppen.
- **Neue Stapel an den nächsten lebenden Elternstapel hängen:** lässt sie weiter an unerwarteter Stelle auftauchen.
- **Protokolle beim Neuanfang löschen:** Protokolle sind unveränderlich (ADR 0007), andere Geräte brächten sie zurück.

## Folgen

- Der Server entfernt Gelöschtes nach 90 Tagen endgültig (ADR 0017). Danach gibt es nichts zurückzuholen, der Import legt die Notizen neu an. **Offen:** Der Server ignoriert Änderungen an endgültig entfernten IDs (`apps/server/src/sync/service.ts`). So neu angelegte Notizen mit gleicher ID bleiben deshalb auf dem Gerät und erreichen andere Geräte nicht. Das bestand schon vorher und braucht eine eigene Lösung im Sync.
- Gelöschte Glossare, Glossareinträge und Quellen bleiben gelöscht. Der Bericht zählt übersprungene Glossareinträge wie bisher.
- Beim Überschreiben kommen gelöschte Elternstapel neuer Stapel außerhalb des Ziels ebenfalls zurück, der Bericht zählt sie.
- Der CSV-Import hat die Auswahl nicht.

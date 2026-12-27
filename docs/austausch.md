# Austausch: CSV, Anki und CrowdAnki

Alles unter Einstellungen, „Import und Export“ (`/daten`), ohne Server. Sicherung und Wiederherstellen haben eine eigene Seite (`/einstellungen/sicherung`). Die Gründe für die Regeln stehen in ADR 0021, der Anki-Import in `anki-import.md`, das Lernpaket in ADR 0016.

## CSV importieren

1. „CSV importieren“, Datei wählen. Es wird noch nichts gespeichert.
2. Prüfen: Kopfzeile ja oder nein, Spalten zuordnen, Zielstapel wählen (vorhanden oder neu).
3. Importieren. Der Bericht nennt neue, aktualisierte und unveränderte Karten sowie fehlerhafte Zeilen mit Nummer.

| Feld | Bedeutung | Spaltenname (automatisch erkannt) |
| --- | --- | --- |
| Vorderseite | Pflicht | Vorderseite, Front, Frage, Begriff |
| Rückseite | | Rückseite, Back, Antwort, Erklärung, Definition |
| Tags | durch Leerzeichen getrennt, oder durch Komma bzw. Semikolon | Tags, Tag, Schlagwörter |
| Zusatzinfo | | Zusatzinfo, Zusatz, Extra |
| Ebene | `Kern` oder `Vertiefung` | Ebene, Tier |
| Externe ID | stabile Kennung der Zeile | ID, Externe ID |

- **Format:** Trennzeichen `;`, `,` oder Tab. Felder mit Trennzeichen, Anführungszeichen oder Zeilenumbruch stehen in `"…"`, ein `"` darin wird verdoppelt. UTF-8 (mit oder ohne BOM), sonst Windows-1252. Höchstens 5 MB.
- **Erneuter Import:** Mit ID-Spalte wird die Karte über Zielstapel und ID erkannt, ohne sie über Zielstapel und Vorderseite. Zwei Listen mit denselben IDs in verschiedenen Stapeln berühren sich nicht. Geänderte Werte werden aktualisiert, der Lernstand bleibt. Nicht zugeordnete Spalten überschreiben nichts. In der App gelöschte Karten bleiben gelöscht.

## Für Anki exportieren

- **Umfang:** alle Stapel oder ein Stapel mit Unterstapeln.
- **Anki-Paket (`.apkg`):** wahlweise mit Lernstand. In Anki beim Import „Lernfortschritt mit einschließen“ anhaken, sonst sind alle Karten neu. Für die FSRS-Werte muss FSRS in Anki eingeschaltet sein.
- **Erneuter Export:** Anki erkennt die Notizen wieder und aktualisiert sie, statt sie doppelt anzulegen.
- **Andere Kartentypen** (Auswahl, Freitext, Erklären) werden einfache Karten mit beiden Seiten. Die automatische Bewertung gibt es in Anki nicht.
- **Bildverdeckung** braucht Anki ab Version 23.10.
- **Lizenzhinweis:** Haben Notizen, Quellen oder Medien eine Lizenzangabe, fragt die App vorher nach.

Zur Datensicherung dient weiter das Lernpaket. Nur es enthält alles.

## CrowdAnki

- **Export:** ZIP mit `<Stapel>/deck.json` und `<Stapel>/media/`. Entpackt ist das ein CrowdAnki-Ordner, den man in einem Git-Repository pflegen kann. Ohne Lernstand.
- **Import:** den Ordner als ZIP packen und über „Datei importieren“ wählen. Es gelten die Regeln des Anki-Imports (`anki-import.md`). Lernstand vorhandener Karten bleibt.

## Beispielstapel

Liegen auf dem Server Pakete im Ordner aus `EXAMPLES_DIR`, bietet die Import-Seite sie angemeldeten Nutzern an. Ein Klick lädt die Datei und öffnet den normalen Import mit Prüfung und Vorschau. Von selbst wird nichts angelegt, neue Konten bleiben leer. Ohne Verbindung oder ohne Anmeldung fehlt das Angebot, alles andere geht wie gewohnt.

- `GET /api/examples` liefert `{ "examples": [{ "file", "name", "size" }] }`.
- `GET /api/examples/<file>` liefert das Paket. Beide antworten ohne Anmeldung mit 401, ein unbekannter Name mit 404.

Zum Austauschen genügt es, die Datei zu ersetzen. Bleiben die IDs im Paket gleich, behalten Nutzer beim erneuten Import ihren Lernstand. Begründung in [ADR 0025](adr/0025-beispielstapel.md).

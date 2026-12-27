# Austausch: CSV, Anki und CrowdAnki

Alles unter Einstellungen, „Import und Export“ (`/daten`), ohne Server. Sicherung und Wiederherstellen haben eine eigene Seite (`/einstellungen/sicherung`). Die Gründe für die Regeln stehen in ADR 0021, der Anki-Import in `anki-import.md`, das Lernpaket in ADR 0016.

## Einen Stapel beim Import überschreiben

„Datei importieren“, Datei wählen, dann „Einen Stapel überschreiben“ und den Stapel aussuchen. Standard bleibt „Hinzufügen“.

- **Wiedererkannte Notizen** (gleiche externe ID oder ID) bekommen den Inhalt der Datei und behalten ihren Lernstand. Liegen sie in einem anderen Stapel, kommen sie von dort hierher. Waren sie gelöscht, kommen sie zurück.
- **Notizen, die in der Datei fehlen,** werden aus dem Stapel und seinen Unterstapeln entfernt, ebenso Unterstapel, die es in der Datei nicht gibt. Alle anderen Stapel bleiben. Steht eine Notiz in der Datei, aber das Bild einer Bildkarte ist unbrauchbar, bleibt die vorhandene Fassung unverändert.
- **Aufbau:** Hat die Datei einen obersten Stapel, wird er auf den gewählten gelegt. Hat sie mehrere, werden sie Unterstapel. Enthält die Datei den gewählten Stapel selbst und noch weitere, ersetzt sie nur diesen und fügt die weiteren wie gewohnt hinzu.
- **Einstellungen:** Unterscheiden sich Name, Farbe, Symbol, Beschreibung oder Lerneinstellungen, fragt der Dialog, ob die bisherigen bleiben (Vorgabe) oder die neuen aus der Datei gelten. Was die Datei nicht angibt, bleibt immer. Nutzen andere Stapel dasselbe Preset, bekommt der überschriebene Stapel eine eigene Kopie, die anderen behalten ihre Lerneinstellungen.
- **Vor dem Start** nennt der Dialog die Zahlen und bietet die Sicherung an. Wird nichts wiedererkannt, warnt er, dass der Lernstand des Stapels verloren geht.
- Sicherungen lassen sich so nicht einspielen, sie werden immer zusammengeführt. Der CSV-Import hat diese Auswahl nicht.

## Früher Gelöschtes beim Import

Hast du etwas aus der Datei früher gelöscht, sagt der Dialog das vor dem Start und nennt die Stapel. Gründe stehen in ADR 0032.

- **Mit altem Lernstand zurückholen:** Stapel, Notizen und Verknüpfungen kommen zurück, die Karten machen weiter wie vor dem Löschen. Ist „Lokale Änderungen behalten“ an und unklar, ob du eine Notiz vor dem Löschen bearbeitet hattest, bleibt dein Text und der Bericht zählt einen Konflikt. Das ist vorgewählt, wenn ganze Stapel fehlen würden.
- **Zurückholen und neu anfangen:** Die gelöschten Karten kommen als neue Karten zurück. Ihr alter Lernstand ist danach weg. Nicht gelöschte Karten behalten ihren.
- **Gelöscht lassen:** Es kommt nur Neues dazu. Das ist vorgewählt, wenn nur einzelne Notizen gelöscht wurden. Liegt ein neuer Stapel unter einem gelöschten, kommt der gelöschte ohne seine Karten zurück, damit der neue seinen Platz behält.

Gleicht das Gerät ab, wird Gelöschtes nach 90 Tagen endgültig entfernt. Danach gibt es keinen alten Lernstand mehr. Das gilt auch beim Wiederherstellen einer Sicherung, der CSV-Import hat diese Auswahl nicht.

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

## Mit Claude erstellen

„Skill herunterladen“ liefert `lernpaket-erstellen.zip` für Claude. Der Skill schreibt aus einem Thema, Text oder Skript ein `.lernpaket`, das über „Datei importieren“ in die App kommt. Die App spricht dabei nicht mit Claude, jeder nutzt sein eigenes Konto. Die Schritte zum Einrichten stehen in der App und folgen der [Claude-Hilfe](https://support.claude.com/de/articles/12512180-use-skills-in-claude).

- **Eine Quelle:** Format und Bauskript kommen beim Bauen der App aus `format/stapel-erstellen.md`. Wer die Anleitung ändert, ändert damit auch den Skill. Nur der kurze Ablauf steht eigens in `apps/web/src/skill/SKILL.md`.
- **Fassung:** Nach dem Herunterladen nennt die App die Fassung der Anleitung. Ein Skill, der schon in Claude liegt, aktualisiert sich nicht von selbst. Eine Änderung nur an der Anleitung löst keinen Release aus (`paths-ignore`), sie kommt mit dem nächsten Release in die App.
- **Offline:** Das ZIP entsteht im Browser, der Server wird nicht gebraucht.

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

## Neue Fassung eines Lernpakets

Wer ein geteiltes Lernpaket noch einmal importiert, sieht vorher den Abgleich mit dem eigenen Stapel. Oben stehen beide Fassungen, darunter die Gruppen mit je einer Entscheidung.

| Gruppe | Vorgabe | Alternative |
| --- | --- | --- |
| Neue Notizen | übernehmen | auslassen |
| Geänderte Notizen | neue Fassung | bisherige behalten |
| Auf beiden Seiten geändert | eigene Fassung behalten | Fassung aus der Datei |
| In der Datei nicht mehr enthalten | behalten | aus dem Stapel entfernen |
| Früher gelöscht | siehe [ADR 0032](adr/0032-geloeschtes-beim-import-zurueckholen.md) | |

- Jede Notiz lässt sich aufklappen und zeigt alt gegen neu, geänderte Wörter sind farbig. Neue Bilder sind erst nach dem Import zu sehen.
- Lernstand, Anmerkungen und Markierungen bleiben, solange es die Karte gibt. Streicht der Autor zum Beispiel eine Lücke, fällt deren Karte mit der neuen Fassung weg. Hast du sie schon gelernt, sagt der Dialog das vorher. Bei entfallenen Notizen nennt er, welche du selbst bearbeitet hast. Ist eine Notiz ohnehin ein Konflikt, bleibt mit deiner Fassung auch die gelernte Karte. Selbst angelegte Notizen zählen nie als entfallen.
- Ausgelassene Änderungen bietet der nächste Import wieder an. Wer bei einem Konflikt die eigene Fassung behält, wird erst wieder gefragt, wenn der Autor dieselbe Stelle noch einmal ändert.
- Ist die Datei älter als der eigene Stand, warnt der Dialog und wählt überall vor, dass alles bleibt.
- Bei Stapeln, die vor dieser Funktion importiert wurden, ist die Fassung unbekannt. Der Abgleich läuft trotzdem. Ist nicht sicher, wer eine Notiz geändert hat, fragt die App nach.
- Wurde das Paket auf einen eigenen Stapel gelegt, folgt der Abgleich dorthin.

Regeln und Begründung in [ADR 0037](adr/0037-stapel-aktualisieren.md).

## Beispielstapel

Liegen auf dem Server Pakete im Ordner aus `EXAMPLES_DIR`, bietet die Import-Seite sie angemeldeten Nutzern an. Ein Klick lädt die Datei und öffnet den normalen Import mit Prüfung und Vorschau. Von selbst wird nichts angelegt, neue Konten bleiben leer. Ohne Verbindung oder ohne Anmeldung fehlt das Angebot, alles andere geht wie gewohnt.

- `GET /api/examples` liefert `{ "examples": [{ "file", "name", "size", "packageKey", "rootDeckIds", "version", "createdAt" }] }`. Die letzten vier nennen Paket und Fassung (ADR 0037). Sie fehlen, wenn der Server sie nicht lesen kann.
- `GET /api/examples/<file>` liefert das Paket. Beide antworten ohne Anmeldung mit 401, ein unbekannter Name mit 404.

Zum Austauschen genügt es, die Datei zu ersetzen. Bleiben die IDs im Paket gleich, behalten Nutzer beim erneuten Import ihren Lernstand. Wer den Stapel schon hat, sieht auf der Startseite und auf der Import-Seite, dass es eine neue Fassung gibt. Übernommen wird sie nur auf Klick. Dafür muss `packageVersion` oder `createdAt` im Manifest steigen. Begründung in [ADR 0025](adr/0025-beispielstapel.md).

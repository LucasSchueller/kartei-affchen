# 0023 · Stapelsymbole aus mitgelieferten Icon-Paketen

- Status: angenommen
- Datum: 2026-12-27
- Betrifft: `packages/icons`, `apps/web/src/icons`, Konzept Abschnitt „Stapel“ (Farbe und Symbol)

## Kontext

Das Symbol eines Stapels war ein Textfeld mit höchstens acht Zeichen. Lucas möchte eine Auswahl mit Suche, die auf Deutsch und mit vielen Synonymen eher zu viel als zu wenig findet. Alles muss offline laufen.

## Entscheidung

- **Pakete.** Health Icons (Umriss, CC0), Phosphor (Duotone, MIT) und Fluent Emoji (Flat, MIT, ohne Hauttonvarianten), zusammen 3.878 Symbole. Lizenztexte liegen unter `/icon-lizenzen.txt` und sind im Dialog verlinkt.
- **Speicherformat.** `icon` bleibt ein freier Text. Paketsymbole heißen `<Paket>:<Name>` mit den Paketen `hi`, `ph` und `fe`, zum Beispiel `hi:lungs`. Jeder andere Text wird wie bisher angezeigt. Es gibt keine Migration, Sync und Lernpaket ändern sich nicht.
- **Daten im Repo.** `pnpm --filter @kartei/icons generate` erzeugt `packages/icons/data/` aus fest eingetragenen npm-Versionen. Die Zeichnungen sind auf 40 Dateien verteilt, damit eine Stapelkachel nur etwa 45 KB (komprimiert) lädt. Der Service Worker legt alle Dateien vorab ab.
- **Suche.** Wortlisten in `packages/icons/synonyms/` übersetzen Namensteile und ordnen Bilder Themen zu. Für Emojis kommen deutsche Namen und Stichwörter aus Unicode CLDR dazu. Gefunden wird über ganze Wörter, Wortanfänge, Wortstämme, Teile zusammengesetzter Wörter, Tippfehler und Themen. Direkte Treffer stehen oben, entfernte darunter unter „Weitere ähnliche Symbole“.
- **Sicherheit.** Gezeichnet wird nur, was aus den mitgelieferten Dateien stammt. Der gespeicherte Text ist nur Schlüssel, nie Markup.

## Alternativen

- Icons zur Laufzeit von einer Schnittstelle laden. Verworfen, weil es offline nicht geht und Anfragen nach außen schickt.
- npm-Pakete beim Bauen einlesen. Verworfen, weil gespeicherte Namen bei einem Paket-Update verschwinden könnten und der Build langsamer würde.
- Zeichnung im Stapel speichern. Verworfen, weil fremdes SVG aus Importen dann geprüft werden müsste.

## Folgen

- Der Precache wächst um gut 5 MB (etwa 2 MB übertragen).
- App-Versionen vor dieser Änderung zeigen bei neuen Symbolen bis zum Update den Text, zum Beispiel `hi:lungs`.
- Namen sind Nutzerdaten. Beim Aktualisieren eines Pakets darf kein Name wegfallen. Ein unbekannter Name zeigt das Standardsymbol.
- Neue Suchwörter kommen in die Wortlisten, danach `generate` ausführen.

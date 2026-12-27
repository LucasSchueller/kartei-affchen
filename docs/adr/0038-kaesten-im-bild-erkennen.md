# 0038 · Kästen im Bild auf dem Gerät erkennen

Status: angenommen
Datum: 2026-12-27
Betrifft: `packages/card-types` (`image-occlusion`), `packages/search`, `apps/web` (Bildverdeckung, Kartenbrowser), ergänzt ADR 0010

## Kontext

Die häufigste Bildverdeckung ist ein Behandlungspfad: ein hochkantes Ablaufdiagramm mit rund 20 farbigen Kästen, oft als Foto. Zwanzig Felder von Hand zu ziehen ist mühsam, und Abdeckungen in einer Einheitsfarbe verstecken die Bedeutung, die Form und Farbe im Pfad haben. Lucas wählte aus zwei Entwürfen den, bei dem Felder als Sticker auf dem Bild liegen.

## Entscheidung

- **Erkennung ohne Modell und ohne Netz.** `findBoxes` zerlegt das Bild in Flächen langsam wechselnder Farbe und behält gefüllte Vierecke, Vielecke und Ellipsen. Das läuft offline in einem Worker, meist in unter einer halben Sekunde, braucht kein zusätzliches Paket und verträgt Farbstich, ungleiches Licht und leichte Schräglage.
- **Der Mensch entscheidet.** Ein Tipp auf einen Kasten macht ihn zum Feld, ein Knopf nimmt alle. Von selbst wird nichts angelegt.
- **Das Datenmodell bleibt.** Gespeichert werden normale Masken. Die Farbe wird nicht gespeichert, sondern beim Anzeigen aus dem Bild genommen, solange Maske und Notiz keine eigene haben. Dadurch sehen vorhandene und importierte Karten ohne Umwandlung neu aus.
- **Reihenfolge ist die der Masken.** Vorgeschlagen wird sie von oben nach unten, bei Verzweigungen zuerst geradeaus. Ändern geht durch Antippen in der gewünschten Folge.
- **Suchtexte nennt der Kartentyp** (`searchTexts`), damit IDs und Einstellungen nicht gefunden werden. Die Trefferliste zeigt die Fundstelle, wenn der Titel das Wort nicht enthält.

## Alternativen

- **Texterkennung (OCR):** Sie würde auch die Antworten füllen, bringt aber mehrere Megabyte Modell mit und liest kleine Schrift auf Fotos unsicher. Das Konzept führt sie unter „später“.
- **Erkennung auf dem Server oder durch ein Sprachmodell:** widerspricht „offline zuerst“.
- **Farbe beim Anlegen speichern:** hätte vorhandene Karten nicht erreicht.

## Folgen

- Kästen ohne Füllung auf weißem Grund werden nur gefunden, wenn ihr Rand geschlossen ist und Schrift darin steht. Der Rest geht weiter von Hand.
- Ein Bild wird beim ersten Anzeigen einmal untersucht. Bis dahin bleibt es verborgen, damit keine Antwort aufblitzt.
- Erkannte Felder haben keinen Antworttext. Beim Lernen genügt die Schrift im Bild. Einen eingetragenen Text ersetzt sie nur auf einem erkannten Kasten, denn sonst könnte unter der Maske auch nur eine Ziffer stehen. Für die Suche muss er eingetragen sein.

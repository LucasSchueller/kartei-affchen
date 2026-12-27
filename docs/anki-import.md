# Anki-Import

Diese Seite erklärt, was beim Import einer Anki-Datei passiert. Sie richtet sich an Nutzer. Die technischen Grundlagen stehen in ADR 0015 und ADR 0016.

Unterstützt werden `.apkg` und `.colpkg`. Ein als ZIP gepackter CrowdAnki-Ordner läuft denselben Weg (`austausch.md`). Eine `.colpkg` ist die ganze Sammlung mit Lernverlauf. Ein Import verändert deine Anki-Datei nie. Er liest sie nur.

**Wichtig beim Export aus Anki:** Nimm die ganze Sammlung samt Lernverlauf mit. Enthält die Datei nur eine einzige Hinweiskarte („Bitte Anki aktualisieren“), meldet die App das und importiert nichts. Exportiere die Datei dann in Anki mit der Option „Kompatibilität für ältere Versionen“ neu.

## Was wird wie übernommen

Die App erkennt Notiztypen an ihrer Struktur, nie am Namen. Ein umbenannter oder kopierter Typ funktioniert deshalb genauso.

| Anki | Kartei-Äffchen |
| --- | --- |
| Einfach, auch mit umgekehrter Karte | Kartentyp „Einfach“ (Vorderseite, Rückseite, bei Bedarf mit Umkehrkarte) |
| Lückentext | Kartentyp „Lückentext“, eine Karte je Lückennummer |
| Bildverdeckung (in Anki eingebaut) | Kartentyp „Bildverdeckung“, Modus „Eins raten“ |
| Bildverdeckung mit dem Add-on „Image Occlusion Enhanced“ | Kartentyp „Bildverdeckung“, alle Notizen eines Bildes werden eine Notiz |
| Alle anderen Notiztypen | Ersatzweg: je Vorlage eine einfache Notiz mit der gerenderten Vorderseite und Rückseite |

Felder, die keine Vorlage zeigt (zum Beispiel „Zusatz“ oder „Quelle“), landen im Zusatzfeld der Notiz. Dadurch geht kein Inhalt verloren. Tags bleiben unverändert.

### Ersatzweg und der Tag `Anki-Import::Prüfen`

Jede Notiz, die den Ersatzweg nimmt, bekommt den Tag `Anki-Import::Prüfen`. Filtere danach, schau dir die Karten an und lösche den Tag, wenn alles stimmt. Der Lernverlauf jeder Karte bleibt auch im Ersatzweg erhalten.

Auch eine Bildverdeckung nimmt den Ersatzweg, wenn die Maskendatei nicht lesbar ist, das Bild fehlt, keine gültige Maske übrig bleibt oder eine Karte mit Lernverlauf kein Gegenstück hat. Dann zeigt die Vorderseite das Bild, die Rückseite die Felder.

### Bildverdeckung

* **Eingebaut:** Rechtecke, Ellipsen und Vielecke werden übernommen, gedrehte Formen als Vielecke. Formen mit derselben Lückennummer bilden eine Gruppe. Textbeschriftungen verdecken nichts und entfallen.
* **Add-on:** Die Masken stehen im Add-on in einer SVG-Datei. Die App liest die Formen daraus, speichert die SVG-Datei aber nicht. Nicht lesbare Formen (zum Beispiel freie Pfade) entfallen und werden im Bericht gezählt.
* Der Modus ist „Eins raten“, weil jede Anki-Karte ihren eigenen Lernverlauf hat. Du kannst eine Notiz später im Editor auf „Erkunden“ umstellen.

### Farbige Markierungen

Farbige Hintergründe werden zu Markierungen in einer von sieben Farben (Gelb, Orange, Rot, Rosa, Lila, Blau, Grün). Es zählt der Farbton, ähnliche Töne fallen also zusammen. Schwarze, weiße und graue Hintergründe entfallen.

Hast du die Sammlung schon ohne Farben importiert, importiere dieselbe Datei noch einmal. Die App trägt die Farben nach. Texte, die du inzwischen geändert hast, bleiben wie sie sind, und dein Lernstand ändert sich nicht.

## Lernstand und Verlauf

Die App übernimmt jede einzelne Bewertung aus dem Anki-Verlauf. Den Kartenstand liest sie nicht aus Anki ab. Sie rechnet ihn aus dem Verlauf neu, so wie sie es überall tut.

* **Vergessen in Anki:** Bewertungen vor dem Zurücksetzen bleiben in der Statistik, zählen aber nicht mehr für die Planung. Die Karte beginnt neu.
* **Manuelle Einträge** (Fälligkeit setzen, Umplanen) werden nicht als Bewertung übernommen. Sie werden im Bericht gezählt.
* **Karten mit Lernstand, aber ohne Verlauf** starten als neue Karten. Die App erfindet keine Bewertungen.
* **Rückgängig gemachte Bewertungen** fehlen schon in Anki. Sie tauchen nicht auf.

### Ausgesetzte und zurückgestellte Karten

* **Ausgesetzt** in Anki bleibt ausgesetzt.
* **Zurückgestellt** wird nicht übernommen. In Anki gilt das nur bis zum nächsten Tag.
* **Fähnchen** gelten als Markierung der Karte, egal in welcher Farbe (ADR 0030). Das Anki-Tag `marked` bleibt ein Tag.

### Gefilterte Stapel

Gefilterte Stapel werden nicht angelegt. Ihre Karten kommen in den Stapel, aus dem Anki sie geholt hat.

## Stapel

Die Stapelstruktur bleibt erhalten. In den Optionen kannst du alles unter einem neuen Elternstapel „Anki-Import“ ablegen. Der Standardstapel von Anki entsteht nur, wenn er Karten enthält. Eine Notiz mit Karten in mehreren Stapeln liegt im Stapel ihrer ersten Karte.

## Medien

* Bilder werden geprüft, verkleinert (längste Kante 2560 Pixel) und platzsparend gespeichert. Dieselbe Datei unter zwei Namen wird nur einmal gespeichert.
* Audio und Video werden unverändert gespeichert. Abspielen kommt später. Bis dahin steht ein Text als Platzhalter auf der Karte.
* Nur Dateien, auf die eine importierte Notiz verweist, werden übernommen. Der Bericht zählt den Rest.
* Fehlt eine Datei in Anki selbst, zeigt die Karte „Bild fehlt“ mit dem Namen. Der Bericht zählt solche Fälle.

## Was verloren geht

* **Schriftfarben und Schriftarten.** Der Text bleibt, die Farbe entfällt. Farbige Hintergründe bleiben erhalten (siehe „Farbige Markierungen“).
* **Unterstreichung.** Der Text bleibt ohne Unterstreichung.
* **Audio-Verhalten** wie automatisches Abspielen und Wiederholen.
* **SVG-Grafiken** in Feldern. Sie werden aus Sicherheitsgründen nicht übernommen. Die Karte zeigt „Bild fehlt“.
* **Skripte, Formulare und Einbettungen** in Karten. Sie werden entfernt.
* **Eintippen der Antwort.** Das Feld entfällt, die Karte bleibt eine normale Einfach-Karte.
* **Verschachtelte Lücken.** Solche Notizen gehen in den Ersatzweg, damit der Lernverlauf bleibt.
* **Anki-Optionen** wie Neue Karten pro Tag. Sie werden vorerst nicht übernommen.

Wie viele Notizen betroffen sind, steht vorher in der Analyse und nachher im Bericht.

## Ablauf auf der Seite „Import und Export“

Öffne in der App unter Einstellungen „Import und Export“ (Adresse `/daten`). Dort beginnst du mit „Datei importieren“.

1. **Datei wählen.** Wähle eine `.apkg`- oder `.colpkg`-Datei. Es wird noch nichts gespeichert.
2. **Analyse.** Die App liest die Datei und zeigt Zahlen: Stapel, Notizen, Karten, Bewertungen, Medien und den Platzbedarf. Darunter stehen Hinweise, zum Beispiel wie viele Notizen den Ersatzweg nehmen. Reicht der freie Speicher nicht, warnt dich die App.
3. **Optionen.**
   * „Alles unter dem Elternstapel „Anki-Import“ ablegen“ (Standard: aus).
   * „Lokale Änderungen behalten“ (Standard bei Anki: an). Das gilt bei einem erneuten Import (siehe unten).
4. **Importieren.** Sind schon Daten auf dem Gerät, fragt die App zuerst: „Vorher sichern“ oder „Ohne Sicherung weiter“. Nimm die Sicherung. Sie ist eine Datei, die du in „Dateien“ oder iCloud Drive ablegst.
5. **Fortschritt.** Lass die App geöffnet, bis der Import fertig ist. Mit „Abbrechen“ stoppst du ihn. Was schon gespeichert ist, bleibt vollständig und stimmig. Ein neuer Import derselben Datei macht dort weiter.
6. **Bericht.** Er zeigt, was neu ist, was schon da war und was nicht übernommen wurde. „Bericht kopieren“ legt die Zahlen in die Zwischenablage. Der Bericht enthält nur Zahlen, keine Karteninhalte.

## Erneuter Import

Du kannst dieselbe Datei beliebig oft importieren. Es entstehen keine Doppelten.

* Neue Notizen kommen dazu.
* Neue Bewertungen, die du seit dem letzten Import in Anki gelernt hast, kommen dazu. Die Karte wird aus dem gesamten Verlauf neu berechnet.
* Kann eine neue App-Version mehr aus der Datei übernehmen (zum Beispiel Farben), aktualisiert sie vorhandene Notizen, die du nicht bearbeitet hast.
* Hast du eine Notiz nur in Anki geändert, übernimmt die App die Änderung.
* Hast du sie in Anki und in der App geändert, bleibt die App-Fassung. Der Bericht zählt einen Konflikt.
* Lokal gelöschte Notizen bleiben gelöscht, außer du holst sie im Dialog zurück (`austausch.md`, „Früher Gelöschtes beim Import“).
* Stapel behalten ihren Namen und ihre Reihenfolge, auch wenn du sie umsortiert hast.
* Schaltest du „Lokale Änderungen behalten“ aus, gewinnt die Datei bei jeder Notiz. Deine eigenen Anmerkungen an einer Notiz überschreibt das nie.

## Einen Stapel überschreiben

Im Dialog lässt sich statt „Hinzufügen“ auch „Einen Stapel überschreiben“ wählen. Der gewählte Stapel enthält danach genau das, was in der Datei steht. Das geht mit Anki-Dateien, CrowdAnki und geteilten Lernpaketen. Vor dem Start zeigt der Dialog, wie viele Notizen bleiben, neu sind und entfernt werden. Regeln und Gründe stehen in ADR 0027, die Einzelheiten in `austausch.md`.

## Warum Fälligkeiten von Anki abweichen können

Die App berechnet den Kartenstand selbst. Anki nutzte dafür vielleicht andere Gewichte, eigene Lernschritte oder eine andere Tagesgrenze, und beide Programme streuen Fälligkeiten leicht (Fuzz). Deshalb können einzelne Karten an einem anderen Tag fällig sein als in Anki. Die Gesamtzahl der Wiederholungen sollte ähnlich bleiben. Die Abweichung ist gewollt und kein Datenverlust.

## Privater Test mit der echten Sammlung (für Lucas, Windows PowerShell)

Der Test liest eine echte Datei lokal, schreibt nichts hinaus und gibt **nur Zahlen** aus. Die Datei darf nie ins Repository. Lege sie nach `private/` (ist ignoriert) oder an einen anderen Ort außerhalb des Repositorys. In der CI läuft der Test nie, weil die Variable fehlt.

Einmal vorbereiten:

```powershell
cd C:\pfad\zu\kartei-affchen
pnpm install
```

Test ausführen:

```powershell
$env:ANKI_PRIVATE_FIXTURE="C:\pfad\zur\sammlung.colpkg"; pnpm --filter @kartei/anki test:integration
```

Ohne die Variable endet der Lauf grün mit „skipped“. Die Variable gilt nur für das aktuelle Fenster. Danach entfernst du sie mit `Remove-Item Env:ANKI_PRIVATE_FIXTURE`.

Der Test prüft:

* Jede Anki-Notiz ist angelegt, über den Ersatzweg angelegt, zu einer Bildverdeckung zusammengeführt oder mit Grund übersprungen. Die Summe stimmt mit der Gesamtzahl.
* Jede Karte hat alle ihre gültigen Bewertungen, und jeder Verlaufseintrag ist angelegt oder mit Grund gezählt.
* Der gespeicherte Kartenstand ist gleich dem, der aus dem Verlauf neu berechnet wird.
* Keine Bildverdeckung hat Prüffehler.
* Medien fehlen nur, wenn sie schon in der Anki-Datei fehlen. Die Zahl steht in der Ausgabe als `mediaAbsentInFile`.
* Ein zweiter Import derselben Datei legt nichts Neues an.

Am Ende steht eine Zeile `ANKI_PRIVATE_FIXTURE import numbers {...}` mit Zählern. Diese Zeile kannst du ins Journal kopieren. Sie enthält keine Namen und keine Texte.

Hinweis zu den Bildgrößen: Der Test hat keinen Browser. Er liest die Größe aus dem Kopf von PNG und JPEG. Bei GIF und WebP nimmt er den festen Wert 1000 mal 1000. Bildverdeckungen auf solchen Bildern sind gültig, aber nicht pixelgenau.

### Inventur

Die Inventur zählt Strukturmerkmale der Datei, ohne Namen und Inhalte. Sie hilft zu prüfen, ob die Annahmen zum Anki-Format stimmen (Schlüssel siehe `docs/anki-inventur.md`).

```powershell
pnpm --filter @kartei/anki inventory "C:\pfad\zur\sammlung.colpkg" | Tee-Object -FilePath inventur.txt
```

Eigene Probe ohne echte Daten: `pnpm --filter @kartei/anki fixtures` erzeugt Testdateien in `packages\anki\.fixtures\`. Diese kannst du für beide Befehle nehmen.

# 0037 · Stapel mit neuen Fassungen aktualisieren

Status: angenommen
Datum: 2026-12-27
Betrifft: `packages/format`, `packages/core`, `apps/web`, `apps/server/src/examples.ts`, Konzept 4.12, ergänzt ADR 0016 Abschnitt 5, 0025, 0027 und 0032

## Kontext

Ein geteiltes Lernpaket überschrieb beim erneuten Import alles, was abwich, auch eigene Änderungen. Wer das nicht wollte, konnte nur nach Änderungszeit entscheiden lassen. Die App wusste nicht, welche Fassung da ist, zeigte vorher nicht, was sich ändert, und schwieg zu entfallenen Notizen. Konzept 4.12 verlangt, dass eigene Änderungen je Feld geschützt sind und Konflikte angezeigt werden.

## Entscheidung

### Format

- Zwei optionale Angaben im Manifest, `version` bleibt 1. `packageVersion` (Text, etwa `1.2.0`) stand schon in der Anleitung und wird jetzt ausgewertet. `packageId` (Text, bis 200 Zeichen) nennt das Paket und bleibt über alle Fassungen gleich.
- Beide lehnen nie eine Datei ab. Ein unbrauchbarer Wert gilt als nicht angegeben, denn ältere Dateien durften dort alles schreiben.
- **Ohne `packageId`** gilt die ID des obersten Stapels als Kennung. So lassen sich auch ältere Dateien und mit der App geteilte Stapel aktualisieren. Bekommt ein Paket später eine `packageId`, wird der alte Stand über den obersten Stapel gefunden.
- **Was ist neuer?** Zuerst entscheidet `packageVersion`, als Zahlenfolge verglichen. Ist sie gleich, fehlt sie oder ist sie keine Zahlenfolge, entscheidet `createdAt` aus dem Manifest. Fehlt auch das, ist das Verhältnis unbekannt, der Abgleich läuft trotzdem.

### Was die App sich merkt

Alles steht in optionalen Feldern der vorhandenen Datensätze. Es gibt keine Migration, der Sync überträgt sie mit.

- Am obersten Stapel `packages[<Kennung>]` mit `version`, `createdAt` und `importedAt`. Geschrieben wird erst am Ende eines vollständigen Laufs.
- An jeder Notiz `import.base` und, wenn sie aus dem Paket stammt, `import.package`. `base` ist je ein kurzer Hash für Inhalt (Typ und Felder), Tags, Ebene, Quellen, Zusatz und Lizenz, so wie die Datei sie zuletzt geliefert hat. Stapel haben denselben Vergleichsstand je Angabe, Quellen, Presets, Glossare, Glossareinträge und Verknüpfungen einen für den ganzen Datensatz.
- Beim Teilen gehen diese Angaben nicht mit, in Sicherungen schon.

### Abgleich (Regel `merge`, Standard für geteilte Lernpakete)

Je Teil werden drei Stände verglichen, der gemerkte, der lokale und der aus der Datei.

| Lokal gegenüber gemerkt | Datei gegenüber gemerkt | Ergebnis |
| --- | --- | --- |
| gleich | anders | Datei |
| anders | gleich | lokal, ohne Rückfrage |
| anders | anders | Konflikt, lokal bleibt, außer der Lernende wählt die Datei |

Anmerkung, Markierungen und Lernstand fasst der Abgleich nie an.

**Ohne gemerkten Stand** (vor dieser Fassung importiert) gilt eine Notiz als unverändert, wenn sie seit dem Anlegen ihrer ersten Karte nicht mehr geschrieben wurde. Sonst ist es ein Konflikt mit dem Hinweis, dass die App es nicht sicher weiß. Das kann auch ein früherer Import gewesen sein. Lieber einmal zu viel fragen als eine eigene Änderung verlieren.

### Gruppen und Vorgaben

| Gruppe | Auswahl, Vorgabe zuerst |
| --- | --- |
| Neu | übernehmen, auslassen |
| Geändert | neue Fassung, bisherige |
| Auf beiden Seiten geändert | meine Fassung, neue Fassung |
| Entfallen | behalten, entfernen |
| Früher gelöscht | wie ADR 0032 |

- Wer eine Änderung auslässt, bekommt sie beim nächsten Import wieder angeboten. Wer bei einem Konflikt die eigene Fassung behält, wird erst wieder gefragt, wenn der Autor die Stelle erneut ändert.
- **Entfallen** sind Notizen in den Stapeln des Pakets, die nachweislich aus ihm stammen und in der Datei fehlen. Bei alten Importen ohne Merkmal zählen Notizen mit abgeleiteter ID (UUIDv5), die direkt in einem Stapel der Datei liegen. Selbst angelegte Notizen zählen nie. Entfernen heißt weich löschen, dadurch leer gewordene Stapel des Pakets gehen mit.
- **Ältere Datei:** Der Dialog warnt und wählt überall das Beibehalten vor. Die gemerkte Fassung sinkt nur, wenn Änderungen übernommen werden.
- Jede Notiz lässt sich aufklappen und zeigt alt gegen neu. Dafür gibt der Import-Worker die Notizen eines geteilten Pakets an den Hauptthread. Sie werden weder gespeichert noch protokolliert.
- Nimmt die neue Fassung einer Notiz Karten weg, die schon einen Lernstand haben, nennt der Dialog die Zahl vor der Entscheidung. Bei Entfallenem kennzeichnet er Notizen, die hier geändert oder mit einer Anmerkung versehen wurden, bei alten Importen ohne gemerkten Stand mit „vielleicht“. Ist eine Notiz schon wegen einer anderen Angabe im Konflikt, gehört ein Inhalt, der gelernte Karten kostet, mit zum Konflikt. „Meine Fassung behalten“ nimmt so keine gelernte Karte weg. Für gelöschte Notizen, die der Import zurückholt, gilt das noch nicht: Dort kann eine Karte, die der Autor gestrichen hat, gelöscht bleiben.
- „Lokale Änderungen behalten“ entfällt bei Lernpaketen, der Abgleich ersetzt es. Bei Anki-Dateien bleibt es.
- **Überschreiben** (ADR 0027) bleibt der Weg für „genau wie in der Datei“ und merkt sich den Stand ebenfalls.
- **Umgehängte Pakete:** Wurde das Paket auf einen eigenen Stapel gelegt, folgt der Abgleich dorthin, auch wenn der alte Stapel leer daneben stehen blieb. Jeder Stapel merkt sich dafür in `import.deck`, für welchen Stapel der Datei er steht. Fehlt das, zählt, wo die Notizen des Pakets liegen, und darüber, wo seine Unterstapel gemeinsam hängen. Ein Stapel, der nicht aus dem Paket stammt, behält dabei Namen, Aussehen und Einstellungen.
- **Eigene Notizen bleiben eigene**, auch wenn sie mit einem geteilten Stapel von jemand anderem zurückkommen. Weicht der Text ab, fragt die App nach, und entfallen können sie nie. Eigene Stapel werden nie mit entfernt.
- **Alles ausgelassen:** Dann bleibt die gemerkte Fassung stehen, die neue wird weiter gemeldet.

### Neue Fassungen melden

`GET /api/examples` nennt je Paket zusätzlich `version`, `createdAt`, `packageKey` und `rootDeckIds`. Der Server liest dafür Manifest und Stapelliste und merkt sich das Ergebnis je Datei (Name, Größe, Änderungszeit). Die App vergleicht lokal und zeigt auf der Startseite einen Hinweis, der sich je Fassung ausblenden lässt. Von selbst importiert sie nichts.

## Alternativen

- **Alten Text je Notiz mitspeichern** statt Hashes: erlaubt eine Zusammenführung im Text, verdoppelt aber Speicher und Sync.
- **Änderungszeit als Merkmal für Bearbeitung** wie bei Anki: Verschieben oder ein eigener Tag gälte als Änderung am Text.
- **Eigene Tabelle für Abos:** braucht eine Migration im Browser und am Server und ist für Dateien ohne Konto des Autors nicht nötig. Teilen zwischen Konten kann auf denselben Kennungen aufbauen.
- **Entfallenes automatisch entfernen:** verliert Lernstand ohne Entscheidung.
- **Auswahl je einzelner Notiz:** mehr Aufwand in Dialog und Ablauf. Lässt sich ergänzen, ohne Format oder Datenmodell zu ändern.

## Folgen

- Der erste Abgleich nach dem Update schreibt den Stand einmal an jede Notiz des Pakets und überträgt ihn beim Sync.
- `packageId` darf sich nie ändern. Teilen sich zwei Pakete ohne `packageId` einen obersten Stapel, gelten sie als eines.
- Verschiebt der Autor Notizen in andere Stapel, bleiben vorhandene weiter, wo sie sind.
- Quellen, Presets, Glossar und Verknüpfungen haben keine eigene Rückfrage. Eigene Änderungen daran bleiben still erhalten. Bei Datensätzen von vor dieser Fassung zählt einmal, was später geändert wurde.
- Bearbeitet ein Gerät eine Notiz, während ein anderes die neue Fassung übernimmt, zählt beim Sync je Angabe, was später geschah. Eine spätere Bearbeitung bleibt, und die Änderung des Autors wird erst mit der nächsten Fassung wieder angeboten. Eine frühere, noch nicht abgeglichene Bearbeitung derselben Angabe überschreibt der Import, ohne dass der Dialog sie kennen kann. Wer auf mehreren Geräten bearbeitet, gleicht deshalb vor dem Import ab.
- Eine neu angelegte Karte, zu der es noch Bewertungen gibt, bekommt ihren Lernstand daraus. Das betrifft Notizen, die der Server nach 90 Tagen endgültig entfernt hat. Dass sie danach wieder alle Geräte erreichen, regelt der Sync (Nachtrag in ADR 0017, PR 52).
- Entfallene Glossareinträge, Quellen und Verknüpfungen bleiben und werden nicht gemeldet.

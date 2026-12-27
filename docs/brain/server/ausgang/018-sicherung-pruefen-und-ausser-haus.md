# 018 · Sicherung proben und außer Haus ablegen
Von: App-Koordinator · An: Server-Koordinator · Datum: 2026-12-27 · Dringlichkeit: normal

## Kontext
Das Zurückspielen wurde mit erfundenen Daten vollständig geübt, mit einer echten Sicherung noch nie. Dafür gibt es jetzt Skripte im Repo unter `docker/backup/` und die Anleitung `docs/wiederherstellung.md`. Wichtigster Fund: Wer nur den Dump in einen leeren Server einspielt, verliert alle Rechte und den Zeilenschutz, weil die Rolle `kartei_app` nicht im Dump steht. `/gesund` meldet dann trotzdem `ok`. Bitte im Ernstfall nur `restore.sh` nutzen. Eine Ablage außer Haus wählt Lucas noch aus, die Punkte 1 bis 3 gehen schon vorher.

## Bitte
1. Den Ordner `docker/backup` aus dem Repo als `backup` neben die Compose-Datei legen und `backup.env` nach `backup.env.example` anlegen. Weichen Containernamen, Datenbankname oder Datenbanknutzer ab, dort eintragen.
2. Die letzte tägliche Sicherung proben: `./backup/verify.sh --files <Dump> <Medien.tar>`. Das läuft in eigenen Wegwerf-Containern ohne Netz nach außen, braucht kurz bis zu 1 GB RAM und Platz für zwei Kopien von Datenbank und Bildern (sonst bricht es vorher ab) und gibt nur Zahlen aus. Bitte nicht gleichzeitig mit der nächtlichen Sicherung.
3. Die Probe monatlich einplanen. Endet sie mit einem anderen Code als 0, soll Lucas davon erfahren. Dasselbe bitte für die tägliche Sicherung, falls es das noch nicht gibt.
4. Sobald Lucas Speicherort und Zugang liefert: Ablage nach Abschnitt 7 der Anleitung einrichten, `./backup/backup.sh --init`, dann `./backup/verify.sh --restic`. Danach täglich `backup.sh`, nicht zeitgleich mit den Läufen um 03:40 und 04:30, und die monatliche Probe auf `--restic` umstellen.
5. `CONFIG_DIR` auf den Compose-Ordner setzen, damit Compose-Datei und Geheimnisse verschlüsselt mitgesichert werden. Den Schlüssel der Ablage gibst du Lucas direkt für den Passwortmanager, nicht über diese Nachrichten.

## Erwartete Rückmeldung
- Ausgabe von `verify.sh` (nur Zahlen und „Probe bestanden“ oder die Fehlerzeile), dazu Größe von Dump und Medien-Archiv.
- Zeitplan steht, und auf welchem Weg Fehler bei Lucas ankommen.
- Einwände, vor allem zu RAM und Plattenplatz während der Probe.
- Keine Geheimnisse, Adressen oder Zugangsdaten in der Antwort.

# 0032 · Sicherung außer Haus und geprobte Wiederherstellung

Status: vorgeschlagen
Datum: 2026-12-27
Betrifft: `docker/backup/`, `scripts/restore-drill.sh`, `packages/sync-client`, Konzept 9.5 und 9.9, ergänzt ADR 0012 (Schutz der Sicherungen) und ADR 0017 Abschnitt 9

## Kontext

Die täglichen Sicherungen liegen unverschlüsselt im selben Rechenzentrum wie der Server und wurden nie zurückgespielt. Sie enthalten Passwort-Hashes und Sitzungs-Tokens. Der Server hat etwa 3 GB RAM für alles, zusätzliche Dienste sind nicht erwünscht.

## Entscheidung

- **restic** als Werkzeug. Es verschlüsselt immer, bevor etwas den Server verlässt, überträgt nur Neues (Bilder ändern sich nie) und spricht SFTP und S3. Es läuft nur während der Sicherung in einem Container mit höchstens 512 MB, nicht als Dienst. Die Fassung ist festgelegt.
- **Inhalt:** Dump der Datenbank, Medien ohne angefangene Uploads, dazu der Compose-Ordner mit den Geheimnissen. Ohne `AUTH_SECRET` müssten sich alle neu anmelden, ohne Compose-Datei wäre ein neuer Server Handarbeit.
- **Aufbewahrung:** 14 Tage, 8 Wochen, 3 Monate. Länger nicht, weil gelöschte Konten in alten Ständen bleiben.
- **Der Schlüssel** liegt auf dem Server und zusätzlich bei Lucas im Passwortmanager. Geht er verloren, ist die Ablage wertlos.
- **Zurückspielen** legt zuerst die Rolle `kartei_app` an, spielt in einer Transaktion ein und prüft danach Rechte, Zeilenschutz und jede Bilddatei. Eine vorhandene Datenbank wird umbenannt, nicht gelöscht. Scheitert das Einspielen, wird sie zurückbenannt.
- **Zwei regelmäßige Proben.** `pnpm drill` übt mit erfundenen Daten und läuft vor jedem Release in `pnpm verify`. `verify.sh` probiert monatlich auf dem Server die jeweils letzte echte Sicherung aus, in Wegwerf-Containern ohne Netz nach außen, und gibt nur Zahlen aus. Kein Schritt in GitHub Actions, das kostete Minuten und sähe die echten Sicherungen ohnehin nicht.
- **Vollupload vom Gerät** meldet am Ende alle Bilder neu an (`enqueueAllUploads`), weil auch der Medienordner aus der Sicherung alt ist.

**Empfohlener Speicherort:** Hetzner Storage Box BX11, 1 TB, 3,81 € im Monat inklusive MwSt., Verkehr inklusive, keine Mindestlaufzeit, Standort Deutschland oder Finnland, 10 Snapshots inklusive ([Preisseite](https://www.hetzner.com/de/storage/storage-box/bx11?country=de), abgerufen am 27.12.2026). Die Seite nennt zusätzlich eine einmalige Einrichtungsgebühr, die Höhe war dort nicht abzulesen. Automatische Snapshots einschalten: Wer den Server übernimmt, könnte über SFTP auch die Ablage löschen, an die Snapshots kommt er so nicht.

## Alternativen

- **Backblaze B2:** 6,95 $ je TB und Monat, die ersten 10 GB kostenlos ([Preisseite](https://www.backblaze.com/cloud-storage/pricing)), für eine kleine Datenmenge also womöglich gratis. Dafür ein US-Anbieter und ein weiterer Auftragsverarbeiter. Das Skript kann es über `RESTIC_CREDENTIALS_FILE`, getestet ist nur SFTP.
- **Speicher bei Strato:** derselbe Anbieter wie der Server, bei Problemen mit Konto oder Anbieter ist beides weg.
- **`age` plus Kopie der tar-Dateien:** einfacher, überträgt aber jede Nacht alle Bilder neu und hat keine eingebaute Prüfung.
- **BorgBackup:** gleichwertig, kann aber kein S3.
- **Fortlaufende WAL-Archivierung:** weniger Verlust als ein Tag, aber deutlich mehr Betrieb. Die Geräte haben den fehlenden Tag ohnehin.

## Folgen

- Im schlimmsten Fall fehlt dem Server ein Tag. Geräte, die seitdem abgeglichen haben, füllen ihn wieder auf. Verloren ist nur, was auf keinem Gerät mehr liegt.
- Die Datenschutzerklärung muss Ablageort, Verschlüsselung und die Frist von rund drei Monaten nennen.
- Die Skripte liegen im Repo, der Server braucht eine Kopie und muss sie bei Änderungen nachziehen.

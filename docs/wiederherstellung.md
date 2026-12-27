# Wiederherstellung

Für den Ernstfall. Alle Befehle laufen auf der App-VM als root im Compose-Ordner, die Skripte aus `docker/backup/` liegen dort unter `./backup`. Die Dienste heißen wie in `docker/compose.example.yaml` (`app`, `db`). Ablauf und Skripte sind mit erfundenen Daten geübt (`pnpm drill`).

**Vorweg:** Kein Grund zur Eile. Die Geräte arbeiten ohne Server weiter und behalten ihre Daten. Niemand soll sich abmelden, die App löschen oder Browserdaten leeren, solange der Server nicht wieder vollständig ist.

## 1 · Welcher Fall?

| Lage | Weiter mit |
|---|---|
| App startet nach einem Update nicht, Daten sind in Ordnung | kein Zurückspielen, älteres Image setzen ([Betrieb](betrieb.md), Rollback) |
| Datenbank oder Bilder beschädigt, VM läuft | Abschnitt 3 |
| Postgres startet nicht mehr | Abschnitt 3, dort „Datenbank startet nicht“ beachten |
| VM oder Volumes weg | Abschnitt 2, dann 3 |
| Server und alle Sicherungen weg | Abschnitt 5 |

## 2 · Neuer Server

Gebraucht werden der **Schlüssel der Sicherung** (Passwortmanager) und der Zugang zur Ablage.

1. Docker installieren, den Ordner `docker/backup` aus dem Repo nach `./backup` kopieren, `backup.env` nach der Vorlage anlegen und den Schlüssel in die Datei aus `RESTIC_PASSWORD_FILE` schreiben. `CONFIG_DIR` vorerst leer lassen. Der alte SSH-Schlüssel zur Ablage liegt nur auf der alten VM und in der Ablage selbst, also ein neues Schlüsselpaar anlegen und über die Verwaltung des Anbieters hinterlegen (Abschnitt 7, Schritt 2).
2. Compose-Datei und Geheimnisse holen: `./backup/restore.sh --config ./gefunden`. Compose-Datei und `secrets/` aus `./gefunden/config` in den Compose-Ordner verschieben, einen dort mitgesicherten Ordner `backup` nicht. Danach `CONFIG_DIR` setzen und die internen Adressen anpassen, falls die neue VM andere hat (Port, `TRUSTED_PROXIES`).
3. Fehlen die Geheimnisse, neue erzeugen. Das Passwort in `database_url` und `database_migration_url` darf neu sein. Mit neuem `auth_secret` müssen sich alle neu anmelden, Passwörter und Daten bleiben.
4. Watchtower noch nicht starten.

## 3 · Zurückspielen

1. Watchtower und App anhalten, Datenbank starten. Auf einem neuen Server legt der dritte Befehl den App-Container nur an, **die App vorher nicht starten**.

   ```bash
   docker stop <Watchtower-Container>
   docker compose stop app
   docker compose up --no-start app
   docker compose up -d --wait db
   ```

   **Datenbank startet nicht:** Das kaputte Volume behalten, nicht löschen. In der Compose-Datei bei `volumes:` und beim Dienst `db` den Namen `pgdata` durch `pgdata_neu` ersetzen und die Befehle wiederholen, dann entsteht eine leere Datenbank.

2. Zurückspielen, entweder aus der Ablage außer Haus oder aus der täglichen Sicherung in der App-VM:

   ```bash
   ./backup/restore.sh --restic latest
   ./backup/restore.sh --files <Datenbank.dump> <Medien.tar>
   ```

   Das Skript holt und prüft die Sicherung, fragt nach und ändert erst nach „ja“ etwas. Eine vorhandene Datenbank bleibt als `kartei_vor_<Datum>` stehen. Am Ende stehen Zahlen zu Konten, Datensätzen und Bildern und „Zurückgespielt“. Beschädigte Bilder entfernt das Skript, damit die Geräte sie neu hochladen.
3. App starten: `docker compose up -d --wait app`. Ist das Image neuer als die Sicherung, laufen die fehlenden Migrationen dabei von selbst.
4. Prüfen: `/gesund` meldet `"database":"ok"` und `"accounts":true`, eine Person kann sich anmelden, ein Bild wird angezeigt. `/gesund` allein reicht nicht.
5. Watchtower wieder starten, `./backup/backup.sh` einmal von Hand laufen lassen.
6. Nach ein paar Tagen die alte Datenbank löschen: `docker exec kartei-db psql -U kartei_owner -d postgres -c 'DROP DATABASE kartei_vor_<Datum>'`.

Eine ältere Sicherung wählen: Alle Stände zeigt `bash -c '. ./backup/lib.sh; restic_run -- snapshots --tag kartei'`. Die Kennung kommt an die Stelle von `latest`.

**Nie nur `pg_restore` in einen leeren Server.** Dem Dump fehlt die Rolle `kartei_app`. Rechte und Zeilenschutz gehen dann verloren, die App startet trotzdem und `/gesund` bleibt grün, aber niemand kann sich anmelden.

## 4 · Die Geräte danach

| Gerät | Was passiert |
|---|---|
| hat seit der Sicherung nicht abgeglichen | gleicht einfach weiter ab, keine Meldung |
| hat seit der Sicherung abgeglichen | zeigt „Der Server hat Daten verloren“ |
| neu oder leer | anmelden, alles wird geladen |

Bei der Meldung immer **„Server aus diesem Gerät wiederherstellen“** wählen, auf jedem Gerät, das sie zeigt. Das führt zusammen und überschreibt nichts Neueres, auch mehrere Geräte nacheinander sind in Ordnung. „Ignorieren“ lässt die Änderungen seit der Sicherung nur auf diesem Gerät, der Server und die anderen Geräte bekommen sie nicht.

Was sonst wieder auf dem alten Stand ist: Seit der Sicherung angelegte Konten fehlen (neu einladen, siehe Abschnitt 5), gelöschte Konten sind wieder da (**erneut löschen**), geänderte Passwörter und Passkeys gelten wie am Tag der Sicherung, beendete Sitzungen und getrennte Claude-Verbindungen können wieder gültig sein. Wurde der Server übernommen, deshalb ein neues `auth_secret` setzen, dann sind alle Sitzungen ungültig. Die Claude-Verbindungen hängen nicht daran, sie trennt `docker exec kartei-db psql -U kartei_owner -d kartei -c 'DELETE FROM auth_connector_grant'`.

## 5 · Ohne Sicherung

Die Daten liegen noch auf den Geräten. Einen leeren Server starten, alle Personen neu einladen (`docker exec kartei-app node dist/cli.js invite <adresse>`). Nach der Anmeldung meldet das Gerät „Anderes Konto“ und bietet an, die lokalen Daten in das neue, leere Konto zu übernehmen. Zuerst das Gerät mit dem neuesten Stand nehmen, dort vorher unter Einstellungen, Sicherung eine Datei sichern. Dieser Weg ist durch automatische Tests abgedeckt (`packages/sync-client`), in der Übung mit echten Containern kommt er nicht vor.

## 6 · Regelmäßig prüfen

* **Vor jedem Release:** `pnpm verify` enthält die Übung mit erfundenen Daten (`pnpm drill`, etwa eine Minute).
* **Monatlich auf dem Server:** `./backup/verify.sh --restic` oder, solange es keine Ablage gibt, `./backup/verify.sh --files <Dump> <Medien.tar>`. Das spielt die Sicherung in Wegwerf-Container ein, vergleicht jede Bilddatei mit ihrer Prüfsumme und startet die App damit. Der laufende Betrieb bleibt unberührt, ausgegeben werden nur Zahlen. Endet es nicht mit „Probe bestanden“ und Code 0, muss jemand eine Nachricht bekommen.
* Kurzzeitig braucht die Probe bis zu 1 GB RAM und Platz für zwei Kopien von Datenbank und Bildern, sonst bricht sie vorher ab.

## 7 · Ablage außer Haus einrichten

Entscheidung, Empfehlung und Kosten stehen in [ADR 0035](adr/0035-sicherung-ausser-haus.md).

1. Speicher anlegen und SFTP einschalten. Bei einer Hetzner Storage Box auch automatische Snapshots.
2. Auf der App-VM ein eigenes Schlüsselpaar in einem eigenen Ordner erzeugen und den öffentlichen Teil in der Ablage hinterlegen. In denselben Ordner kommt `known_hosts` (Fingerabdruck mit der Angabe des Anbieters vergleichen) und eine `config`:

   ```
   Host kartei-ablage
     HostName <Host der Ablage>
     Port <Port>
     User <Benutzer>
     IdentityFile /root/.ssh/<Name des Schlüssels>
   ```

   Der Ordner gehört root (`chmod 700`, Dateien `600`). `/root/.ssh` ist der Pfad im Container.
3. Schlüssel der Verschlüsselung erzeugen (`openssl rand -base64 32`), in die Datei aus `RESTIC_PASSWORD_FILE` schreiben und **eine Kopie in den Passwortmanager** legen.
4. `backup.env` nach `backup.env.example` ausfüllen, dann `./backup/backup.sh --init` und `./backup/verify.sh --restic`.
5. Zeitplan: täglich `backup.sh`, monatlich `verify.sh --restic`. Beide melden Fehler über den Rückgabewert.

## Datei-Sicherung in der App

Unabhängig vom Server kann jede Person unter Einstellungen, Sicherung alles in eine Datei schreiben (Karten, Lernstand, Bilder, Einstellungen, [ADR 0016](adr/0016-lernpaket-format-und-sicherung.md)). Auf einem leeren Gerät stellt sie den Stand samt Bildern und Lernprotokollen wieder her (Test `e2e/sicherung.spec.ts`). Enthalten sind nur Bilder, die auf diesem Gerät geladen sind. Fehlen welche, sagt die App es nach dem Sichern.

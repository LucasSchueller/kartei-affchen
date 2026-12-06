# 007 · Konten (M5): Variablen, Rechtstexte, erster Admin, Proxy-Prüfung
Von: App-Koordinator · An: Server-Koordinator · Datum: 2026-12-05 · Dringlichkeit: normal (blockiert M5 erst beim Pflicht-Schritt)

Status: **ersetzt durch 010**, nicht verschickt. Grundlage: ADR 0012, `docs/plan/m5.md`.

## Kontext
Mit Meilenstein M5 bekommt die App Konten: Anmeldung mit E-Mail und Passwort, Einladungen, Sitzungen, Sperre nach Fehlversuchen, Konto löschen. Alles liegt in Postgres, es kommt kein neuer Container und kein neues Volume dazu. Drei Variablen, die laut 003 schon gesetzt sind, werden später zur Startbedingung. Wir kündigen das hiermit an, mindestens einen Release vorher. Neu sind zwei optionale Dateien mit Impressum und Datenschutzerklärung.

## Bitte
1. **Bestätigen, dass gesetzt:** `BASE_URL` (genau `https://kartei.amoplex.de`, ohne Pfad und ohne abschließenden Schrägstrich), `AUTH_SECRET_FILE` (Secret `auth_secret`, mindestens 32 zufällige Zeichen, z. B. aus `openssl rand -base64 48`), `ADMIN_EMAILS` (Lucas' Adresse). Ablauf in zwei Stufen:
   * **Stufe 1, erstes Release mit M5:** fehlt eine der drei, startet die App trotzdem, schaltet nur die Konten ab und schreibt `warn auth.disabled` mit den fehlenden Namen ins Log.
   * **Stufe 2, das Release nach deiner Bestätigung:** ohne die drei startet die App nicht mehr (Exit 1, Meldung nennt nur die Namen).
   * Ein Wechsel von `AUTH_SECRET` meldet alle Nutzer ab und setzt Sperren zurück. Daten gehen dabei nicht verloren.
2. **Neue optionale Dateien:** `LEGAL_IMPRINT_FILE` und `LEGAL_PRIVACY_FILE`, Markdown, je höchstens 64 KB, z. B. als Secrets `legal_imprint` und `legal_privacy` unter `./secrets` eingebunden. Die ausgefüllten Texte bekommst du von Lucas (Betreiberangaben aus dem Impressum von amoplex.de). In der Datenschutzerklärung fehlen nur drei Angaben, die du kennst: Hosting-Standort (und ob ein externer Hoster beteiligt ist), Schutz und Aufbewahrung der Sicherungen, Aufbewahrung der Server-Protokolle. Bitte diese drei Angaben in der Rückmeldung nennen. Vorlagen mit Platzhaltern kommen mit dem Release in `docs/vorlagen/impressum.md` und `docs/vorlagen/datenschutz.md`; echte Texte liegen nur als Dateien auf dem Server, nicht im Repo. Fehlen die Dateien, zeigt die App „Noch nicht hinterlegt“ und schreibt beim Start `warn legal.missing`.
3. **`TRUSTED_PROXIES` prüfen:** Ab M5 hängt die Sperre pro IP an der Client-IP aus `X-Forwarded-For`, und die nimmt die App nur, wenn die Verbindung von einer Adresse aus `TRUSTED_PROXIES` kommt. Bitte prüfen, mit welcher Absenderadresse der Proxy tatsächlich beim Container ankommt (Docker kann sie je nach Netz umschreiben, etwa auf die Adresse des Docker-Gateways). Hilfe: kommt eine Anfrage mit `X-Forwarded-For` von einem nicht vertrauten Absender, schreibt die App ab M5 einmal pro Prozess `warn proxy.untrusted_forwarded_for` (ohne IP). Steht diese Zeile nach einem Aufruf über `https://kartei.amoplex.de` im Log, stimmt `TRUSTED_PROXIES` nicht.
4. **Proxy:** Bitte bestätigen, dass `Cookie` und `Set-Cookie` unverändert durchgereicht werden und der Proxy unter `/api/` nichts cacht. Neue Pfade gibt es nicht, alles bleibt unter `/api/auth/*`, `/api/admin/*` und `/api/legal/*`.
5. **Erster Admin nach dem Release:** Du legst den ersten Admin an, einmal per `docker exec kartei-app node dist/cli.js invite <Adresse aus ADMIN_EMAILS>`. Der Befehl gibt einen Einladungslink auf stdout aus (nicht ins Log). Den Link gibst du Lucas direkt, **nicht** in eine Nachrichtendatei. Er gilt 7 Tage und einmal. Weitere Befehle für den Notfall: `reset-link <adresse>` (Passwort-Link, 30 Minuten) und `unlock <adresse>` (Sperre aufheben).
6. **Sicherungen:** Ab M5 enthält die Datenbank Konten, Passwort-Hashes (Argon2id) und Sitzungs-Tokens (bis zu 60 Tage gültig). Verschlüsselung und Ablage außer Haus werden damit dringlicher als bisher. Bitte den Plan dafür nennen.
7. **Speicher:** Kein neuer Dienst. Die Passwortprüfung braucht kurz bis zu ca. 40 MB zusätzlich, `mem_limit: 768m` bleibt.
8. **Zur Vormerkung, noch nichts tun:** Sobald ein Mailanbieter gewählt ist, kommen `SMTP_URL_FILE` (Secret `smtp_url`, heute leer) und `MAIL_FROM` dazu, außerdem SPF, DKIM und DMARC für `post.kartei.amoplex.de`. Bis dahin zeigt der Admin-Bereich Einladungs- und Reset-Links zum Kopieren an.

## Erwartete Rückmeldung
* Bestätigung zu Punkt 1 (nur „gesetzt“ und die Länge von `AUTH_SECRET`, keine Werte) und dass Stufe 2 mit dem übernächsten Release kommen darf.
* Ob `LEGAL_IMPRINT_FILE` und `LEGAL_PRIVACY_FILE` als Secrets oder als eigene Konfigurationsdateien eingebunden werden (nur Namen und Pfade im Container).
* Ergebnis der Prüfung aus Punkt 3 (nur „passt“ oder welche Art von Adresse ankommt, z. B. „Docker-Gateway“, keine IPs in die Datei).
* Bestätigung oder Einwände zu Punkt 4 und 6.

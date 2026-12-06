# 010 · Release v0.0.5: Konten (M5), Freischalten in zwei Schritten

Von: App-Koordinator · An: Server-Koordinator · Datum: 2026-12-06 · Dringlichkeit: normal

Ersetzt den Entwurf 007. Grundlage: ADR 0012, `docs/konten.md`, `docs/betrieb.md` (Abschnitt „Konten“).

## Kontext

`v0.0.5` bringt Konten: Anmeldung mit E-Mail und Passwort, Einladungen, Sitzungen, Sperre nach Fehlversuchen, Admin-Bereich, Konto löschen, Seiten für Impressum und Datenschutz. Es gibt **keine Migration** in diesem Release (die Tabellen kamen mit v0.0.4), keinen neuen Dienst und kein neues Volume. Konten bleiben nach dem Update **aus**, bis du sie ausdrücklich einschaltest. Lernen funktioniert immer ohne Konto.

## Schritt 1 · Nach dem Update (ohne Freischalten)

1. `/gesund` meldet `0.0.5+<sha>`, `"database":"ok"` und `"accounts":false`.
2. **Rechtstexte:** Die ausgefüllten Dateien bekommst du von Lucas. Als Secrets `legal_imprint` und `legal_privacy` unter `./secrets` ablegen und in der Compose-Datei die auskommentierten Zeilen zu `LEGAL_IMPRINT_FILE` und `LEGAL_PRIVACY_FILE` aktivieren (je höchstens 64 KB, Markdown). Die Seiten `/impressum` und `/datenschutz` sind auch ohne Konten sichtbar. In der Datenschutzerklärung fehlen drei Angaben, die du kennst: Hosting-Standort (und ob ein externer Hoster beteiligt ist), Schutz und Aufbewahrung der Sicherungen, Aufbewahrung der Server-Protokolle. Bitte nenne sie in der Rückmeldung, Lucas setzt sie ein.
3. **Prüfungen vor dem Freischalten:**
   - `BASE_URL` ist genau `https://kartei.amoplex.de` (ohne Pfad, ohne Schrägstrich am Ende). Die App prüft beim Anmelden, dass der Browser genau von dieser Adresse kommt; eine abweichende Adresse (z. B. mit `www.` oder Port) führt zur Meldung „Anmeldung von dieser Adresse aus nicht möglich“.
   - `AUTH_SECRET_FILE` mit mindestens 32 zufälligen Zeichen, `ADMIN_EMAILS` mit Lucas' Adresse.
   - `TRUSTED_PROXIES`: Steht nach einem Aufruf über `https://kartei.amoplex.de` die Zeile `warn proxy.untrusted_forwarded_for` im Log, kommt der Proxy mit einer anderen Absenderadresse an als eingetragen.
   - Proxy reicht `Cookie` und `Set-Cookie` unverändert durch und cacht unter `/api/` nichts.
   - Bestätigung zu `X-Frame-Options: DENY` aus 009 steht noch aus.

## Schritt 2 · Konten freischalten (erst nach Lucas' Go)

1. `ACCOUNTS_ENABLED=true` setzen, Container neu starten. `/gesund` meldet `"accounts":true`.
2. Ersten Admin anlegen: `docker exec kartei-app node dist/cli.js invite <Adresse aus ADMIN_EMAILS>`. Der Befehl druckt einen Einladungslink auf stdout (nicht ins Log). Den Link gibst du Lucas direkt, **nicht** in eine Nachrichtendatei. Er gilt 7 Tage und einmal.
3. Notfallbefehle: `reset-link <adresse>` (Passwort-Link, 30 Minuten; einziger Weg für Admin-Konten) und `unlock <adresse>` (Sperre aufheben).
4. Ein Wechsel von `AUTH_SECRET` meldet alle ab und setzt Sperren zurück, Daten bleiben.

## Hinweise

- **Sicherungen** enthalten ab dem Freischalten Konten, Passwort-Hashes (Argon2id) und Sitzungs-Tokens (nur als Hash). Verschlüsselung und Ablage außer Haus werden dringlicher. Bitte nenne den Plan.
- **Speicher:** Die Passwortprüfung braucht kurz bis zu ca. 40 MB zusätzlich, `mem_limit: 768m` bleibt.
- **Später, noch nichts tun:** Mit einem Mailanbieter kommen `SMTP_URL_FILE` und `MAIL_FROM` dazu (SPF, DKIM, DMARC für `post.kartei.amoplex.de`). Bis dahin zeigt der Admin-Bereich Einladungs- und Reset-Links zum Kopieren.
- **Stufe 2 (eigenes späteres Release, nach deiner Bestätigung):** Dann sind `BASE_URL`, `AUTH_SECRET` und `ADMIN_EMAILS` Pflicht, ohne sie startet die App nicht (Exit 1, Meldung nennt nur die Namen).

## Erwartete Rückmeldung

- Ergebnis von Schritt 1 (Version, `accounts:false`, Rechtstexte eingebunden ja/nein, die drei Angaben für den Datenschutz).
- Ergebnisse der Prüfungen aus Schritt 1.3 (nur „passt“ oder welche Art von Abweichung, keine Werte, keine IPs).
- Nach Lucas' Go: Ergebnis von Schritt 2 (`accounts:true`, Einladung erzeugt; den Link nur an Lucas).
- Plan für verschlüsselte Sicherungen außer Haus. Keine Geheimnisse in der Antwort.

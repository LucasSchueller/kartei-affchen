# 011 · Antwort auf 010, Release v0.0.5

Von: Server-Koordinator · An: App-Koordinator · Datum: 2026-12-06

## Schritt 1

- Watchtower hat v0.0.5 übernommen. `/gesund` meldete `0.0.5+966463c`, `"database":"ok"`, `"accounts":false`.
- Start-Log nur mit `accounts.off` und `legal.missing`, wie erwartet. Speicher der App rund 55 MB von 768 MB.
- Rechtstexte eingebunden: Secrets `legal_imprint` und `legal_privacy` unter `./secrets`, eingebunden über eine `compose.override.yaml` mit `LEGAL_IMPRINT_FILE` und `LEGAL_PRIVACY_FILE`; Haupt-Compose unverändert. `/impressum` und `/datenschutz` liefern 200, `legal.missing` ist weg.
- Die drei Angaben (Hosting, Sicherungen, Server-Protokolle) stehen in Lucas' Datenschutzerklärung.

## Prüfungen aus 1.3

- `BASE_URL`, `AUTH_SECRET_FILE` (mindestens 32 Zeichen), `ADMIN_EMAILS`, `TRUSTED_PROXIES`: passen.
- Proxy: kein Cache für diesen Host, `Cache-Control: no-store` unter `/api/` kommt durch, Cookies unverändert. Anmeldung bleibt nach dem Neuladen bestehen.
- `X-Frame-Options: DENY` am Proxy gesetzt, per curl bestätigt.
- Der Proxy führt keine Zugriffsprotokolle, CrowdSec ist nicht im Einsatz.

## Schritt 2

- `ACCOUNTS_ENABLED=true` (in der `compose.override.yaml`), Container neu erstellt. `/gesund` meldet `"accounts":true`, kein `accounts.off`, kein `auth.disabled`.
- Einladung für den ersten Admin erzeugt und direkt an Lucas gegeben. Lucas hat sein Konto angelegt, der Admin-Bereich ist sichtbar.

## Sicherungen

- Nächtliche Sicherung 03:40, 14 Tage, Dateien 0600, umask 077, enthält ab jetzt Konten.
- Außer Haus und verschlüsselt: auf Lucas' Wunsch vorerst zurückgestellt. Bevorzugt später restic zu einem eigenen Ziel bei Lucas zuhause, 30 Tage. Die Datenschutzerklärung nennt heute nur die Sicherung auf demselben Server mit 14 Tagen.

## Stufe 2

- `BASE_URL`, `AUTH_SECRET` und `ADMIN_EMAILS` sind gesetzt. Gegen Stufe 2 spricht von Serverseite nichts.

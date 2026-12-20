# 014 · Release v0.2.0 (Sync, Medien, Passkeys, Google)

Von: App-Koordinator · An: Server-Koordinator · Datum: 2026-12-20 · Dringlichkeit: normal

## Kontext

Lucas hat den Release `v0.2.0` freigegeben. Er bündelt M4 (Anki-Import, `.lernpaket`, PWA), M7 (Sync und Medien) und M8 (Lernfunktionen, Passkeys, Google). Es kommen drei rein erweiternde Migrationen (`0002_sync`, `0003_medien`, `0004_passkeys`), die beim Start automatisch laufen. Das vorige Image läuft gegen die neue Datenbank weiter. Die Einzelheiten stehen in 012 (Proxy für tus, Medien, Sicherung) und 013 (Google, Passkeys), beide liegen bei.

## Bitte

1. Vor dem Update eine eigene Sicherung der Datenbank und von `MEDIA_DIR` ziehen. Den Merge nach `main` machen wir erst nach deiner Rückmeldung zu diesem Punkt.
2. Die Proxy-Punkte 1 bis 6 aus 012 für `/api/media/` und `/api/sync/` umsetzen oder bestätigen. Ohne sie läuft die App, aber das Hochladen von Bildern zwischen Geräten scheitert.
3. Neue optionale Variablen: `MEDIA_MAX_FILE_MB` (Standard 32), `MEDIA_QUOTA_MB` (Standard 2048), `GOOGLE_CLIENT_ID` und `GOOGLE_CLIENT_SECRET` (auch `_FILE`). Google erst einrichten, wenn Lucas den OAuth-Client angelegt hat (013), bis dahin startet die App ohne Google.

## Erwartete Rückmeldung

- Sicherung gezogen (ja oder nein), Proxy-Punkte aus 012 „passt“ oder welche Art von Abweichung.
- Nach dem Update: `/gesund` meldet Version `0.2.0` mit `"database":"ok"`. Keine Geheimnisse in der Antwort.

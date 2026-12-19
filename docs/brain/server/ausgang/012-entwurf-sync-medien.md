# 012 · Entwurf: Sync und Medien (M7), Anforderungen an Proxy und Sicherung

Von: App-Koordinator · An: Server-Koordinator · Datum: 2026-12-19 · Dringlichkeit: normal

**Entwurf, noch nicht gesendet.** Wird vor dem Release von M7 mit Versionsnummer, Migrationsnummer und dem Daten-Sync aus ADR 0017 ergänzt. Grundlage: ADR 0018 (Medien-Sync), ADR 0017 (Daten-Sync).

## Kontext

Mit M7 gleichen Geräte ihre Daten und Bilder über den Server ab. Bilder werden in Stücken von etwa 5 MB nach dem tus-Protokoll hochgeladen und können nach einem Abbruch an derselben Stelle fortgesetzt werden. Abgelegt wird wie bisher unter `MEDIA_DIR/<user_id>/<sha256>`, halbfertige Uploads liegen in `MEDIA_DIR/<user_id>/.partial/`. Es kommt **eine rein erweiternde Migration** (neue Tabellen `media_blobs`, `media_uploads`, `maintenance_runs`), kein neuer Dienst, kein neues Volume.

## Proxy (NPMplus) für `/api/media/`

Bitte bestätigen oder anpassen:

1. Die Methoden `PATCH`, `HEAD`, `DELETE` und `OPTIONS` werden an die App durchgereicht.
2. Die Kopfzeilen `Tus-Resumable`, `Upload-Offset`, `Upload-Length`, `Upload-Metadata`, `Upload-Expires` und `Location` werden in beide Richtungen unverändert durchgereicht.
3. `client_max_body_size 16m` und `proxy_request_buffering off` bleiben (ein Stück ist 5 MiB plus Kopf).
4. `proxy_read_timeout 300s` bleibt; bitte auch `proxy_send_timeout` auf mindestens 300 s. Ein Stück von 5 MiB über eine langsame Mobilverbindung kann über eine Minute dauern.
5. Unter `/api/` wird weiterhin nichts gecacht. `GET /api/media/<hash>` antwortet mit `Cache-Control: private, max-age=31536000, immutable`; `private` heißt, dass der Proxy es nicht speichern darf.
6. Kompression für `/api/media/` ist überflüssig (Bilder sind schon komprimiert), schadet aber nicht. Falls einfach möglich, für `image/*` abschalten.

## Neue Umgebungsvariablen (optional, mit Standardwert)

| Variable | Standard | Bedeutung |
|---|---|---|
| `MEDIA_MAX_FILE_MB` | `32` | größte einzelne Mediendatei |
| `MEDIA_QUOTA_MB` | `2048` | Speicher je Nutzer, `0` = ohne Grenze |

Ohne Eintrag gelten die Standardwerte. Ungültige Werte verhindern den Start.

## Speicher und Platte

- Uploads und Abrufe werden gestreamt, `mem_limit: 768m` bleibt. Höchstens 8 Uploads laufen gleichzeitig.
- Der Platzbedarf in `MEDIA_DIR` wächst mit den Nutzern, grob bis zu `MEDIA_QUOTA_MB` je Nutzer. `/gesund` meldet weiter den freien Platz. Bitte eine Warnschwelle für den freien Platz nennen oder einrichten.
- Ein nächtlicher Job (in der App, kein Cron nötig) löscht Bilder, die 30 Tage lang von keiner Karte verwendet wurden, und stündlich abgebrochene Uploads, die älter als 24 h sind.

## Sicherung

- Reihenfolge bleibt: erst `pg_dump`, dann Medien. Mehr Dateien als in der Datenbank verzeichnet sind unschädlich.
- `*/.partial/` kann aus der Sicherung ausgeschlossen werden.
- Mediendateien ändern sich nie (Name = Inhalt). Statt täglich ein volles tar zu schreiben, lohnt eine inkrementelle Sicherung (zum Beispiel `rsync --link-dest` oder ein deduplizierendes Werkzeug). Bitte nenne, was du vorsiehst, zusammen mit dem offenen Plan für verschlüsselte Sicherungen außer Haus (010).

## Erwartete Rückmeldung

- Bestätigung der Punkte 1 bis 6 zum Proxy (nur „passt“ oder welche Art von Abweichung, keine Werte wie IPs).
- Freier Platz für `MEDIA_DIR` heute und geplante Warnschwelle.
- Plan für inkrementelle und verschlüsselte Sicherung der Medien. Keine Geheimnisse in der Antwort.

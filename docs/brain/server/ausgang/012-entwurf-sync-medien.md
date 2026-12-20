# 012 · Entwurf: Sync und Medien (M7), Anforderungen an Proxy und Sicherung

Von: App-Koordinator · An: Server-Koordinator · Datum: 2026-12-19 · Dringlichkeit: normal

**Entwurf, noch nicht gesendet.** Wird vor dem Release von M7 mit Versionsnummer, Migrationsnummer und dem Daten-Sync aus ADR 0017 ergänzt. Grundlage: ADR 0018 (Medien-Sync), ADR 0017 (Daten-Sync), Überblick in `docs/sync.md`. Am 2026-12-19 gegen die fertige Umsetzung geprüft.

## Kontext

Mit M7 gleichen Geräte ihre Daten und Bilder über den Server ab. Bilder werden in Stücken von etwa 5 MB nach dem tus-Protokoll hochgeladen und können nach einem Abbruch an derselben Stelle fortgesetzt werden. Abgelegt wird wie bisher unter `MEDIA_DIR/<user_id>/<sha256>`, halbfertige Uploads liegen in `MEDIA_DIR/<user_id>/.partial/`. Es kommt **eine rein erweiternde Migration** (neue Tabellen `media_blobs`, `media_uploads`, `maintenance_runs`), kein neuer Dienst, kein neues Volume.

## Proxy (NPMplus) für `/api/media/`

Bitte bestätigen oder anpassen:

1. Die Methoden `PATCH`, `HEAD`, `DELETE` und `OPTIONS` werden an die App durchgereicht (auch unter `/api/sync/` genügt `GET` und `POST`).
2. Die Kopfzeilen `Tus-Resumable`, `Tus-Version`, `Tus-Extension`, `Tus-Max-Size`, `Upload-Offset`, `Upload-Length`, `Upload-Metadata`, `Upload-Expires`, `Location` und `Retry-After` werden in beide Richtungen unverändert durchgereicht. Dazu kommt `X-Sync-Account` an allen Anfragen unter `/api/media/` und `/api/sync/` sowie `X-Sync-Protocol` unter `/api/sync/`. Der Content-Type `application/offset+octet-stream` darf nicht umgeschrieben werden.
3. `client_max_body_size 16m` und `proxy_request_buffering off` bleiben (ein Stück ist 5 MiB plus Kopf, der größte Push-Body ist auf 8 MiB begrenzt). `proxy_buffering` für Antworten sollte unter `/api/media/` und `/api/sync/` aus sein.
4. `proxy_read_timeout 300s` bleibt; bitte auch `proxy_send_timeout` auf mindestens 300 s. Ein Stück von 5 MiB über eine langsame Mobilverbindung kann über eine Minute dauern.
5. Unter `/api/media/` und `/api/sync/` wird nichts gecacht oder gepuffert. `GET /api/media/<hash>` antwortet mit `Cache-Control: private, max-age=31536000, immutable`; `private` heißt, dass der Proxy es nicht speichern darf.
6. Kompression für `/api/media/` ist überflüssig (Bilder sind schon komprimiert), schadet aber nicht. Falls einfach möglich, für `image/*` abschalten.

## Neue Umgebungsvariablen (optional, mit Standardwert)

| Variable | Standard | Bedeutung |
|---|---|---|
| `MEDIA_MAX_FILE_MB` | `32` | größte einzelne Mediendatei |
| `MEDIA_QUOTA_MB` | `2048` | Speicher je Nutzer, `0` = ohne Grenze |

Ohne Eintrag gelten die Standardwerte. Ungültige Werte verhindern den Start.

## Speicher und Platte

- Uploads und Abrufe werden gestreamt, `mem_limit: 768m` bleibt. Höchstens 8 PATCH laufen gleichzeitig im Prozess (503 `busy` darüber), je Nutzer höchstens 2 (429). Der Client wiederholt nach `Retry-After`.
- Der Platzbedarf in `MEDIA_DIR` wächst mit den Nutzern, grob bis zu `MEDIA_QUOTA_MB` je Nutzer. `/gesund` meldet weiter den freien Platz. Bitte eine Warnschwelle für den freien Platz nennen oder einrichten.
- Ein täglicher Job (in der App, kein Cron nötig, höchstens einmal je 24 h, Wartungslauf stündlich geprüft) löscht Bilder, die 30 Tage lang von keiner Karte verwendet wurden, und stündlich abgebrochene Uploads, die älter als 24 h sind.

## Sicherung

- **Bitte Sicherung und Wiederherstellung einmal gemeinsam testen.** Ablauf: Sicherung ziehen, auf einer Testinstanz einspielen (Datenbank und `MEDIA_DIR`), prüfen, dass Karten mit Bildern erscheinen und ein Gerät mit lokalem Stand danach ohne Verlust abgleicht (Datenverlust-Erkennung `dataLoss` ist vorgesehen, ADR 0017 Abschnitt 9). Dateien ohne Datenbankzeile übernimmt der Server beim nächsten Upload, wenn der Hash stimmt.
- Reihenfolge bleibt: erst `pg_dump`, dann Medien. Mehr Dateien als in der Datenbank verzeichnet sind unschädlich.
- `*/.partial/` kann aus der Sicherung ausgeschlossen werden.
- Mediendateien ändern sich nie (Name = Inhalt). Statt täglich ein volles tar zu schreiben, lohnt eine inkrementelle Sicherung (zum Beispiel `rsync --link-dest` oder ein deduplizierendes Werkzeug). Bitte nenne, was du vorsiehst, zusammen mit dem offenen Plan für verschlüsselte Sicherungen außer Haus (010).

## Erwartete Rückmeldung

- Bestätigung der Punkte 1 bis 6 zum Proxy, einschließlich der Zeitlimits (Lesen und Senden mindestens 300 s) (nur „passt“ oder welche Art von Abweichung, keine Werte wie IPs).
- Freier Platz für `MEDIA_DIR` heute und geplante Warnschwelle.
- Termin für den gemeinsamen Test von Sicherung und Wiederherstellung.
- Plan für inkrementelle und verschlüsselte Sicherung der Medien. Keine Geheimnisse in der Antwort.

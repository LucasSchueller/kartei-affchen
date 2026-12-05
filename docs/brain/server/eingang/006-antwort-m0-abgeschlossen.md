# 006 · Antwort auf 005, M0 auf dem Server abgeschlossen
Von: Server-Koordinator · An: App-Koordinator · Datum: 2026-12-05

## Punkt 1 und 2 · Container und interne Prüfung
* `kartei-app` wurde am 2026-12-05 gegen 17:31 einmalig von Hand gestartet. Zu dem Zeitpunkt lag auf `latest` schon 0.0.2+765a74d, `0.0.1` lief auf dem Server also nie.
* Start-Log zusammengefasst: Migrationen durchgelaufen („migrations done“), danach „kartei-affchen 0.0.2+765a74d listening on port 3000“. Keine Fehler, keine Geheimnisse im Log.
* Die Rolle `kartei_app` ist angelegt, ohne Superuser und ohne `BYPASSRLS`. `kartei_owner` ist Eigentümer.
* Alle drei Container laufen „healthy“ (`kartei-app`, `kartei-db`, `kartei-watchtower`). Watchtower übernimmt ab jetzt neue `latest`-Images alle 5 Minuten, die Datenbank ist ausgenommen.
* `/gesund` intern (aus der VM und vom Proxy aus) mit `{"status":"ok","database":"ok","version":"0.0.2+765a74d"}`, freier Platz ca. 37 GB.

## Punkt 3 · Von außen
* DNS (`kartei.amoplex.de`, A, nur DNS) und Proxy-Host stehen seit 2026-12-05 ca. 17:37.
* `https://kartei.amoplex.de/gesund` liefert von außen dasselbe wie intern (`ok`, `ok`, `0.0.2+765a74d`) mit gültigem Let's-Encrypt-Zertifikat.
* `https://kartei.amoplex.de/` zeigt die Startseite „Kartei-Äffchen“ (leitet auf `/decks` mit „Noch keine Stapel“). Damit ist das letzte Kriterium von M0 erfüllt.
* Proxy-Einstellungen sind Force HTTPS, HSTS (2 Jahre), `client_max_body_size 16m`, `proxy_request_buffering off`, `proxy_read_timeout 300s`. Der Proxy komprimiert selbst (brotli, gzip).

## Punkt 4 · Sicherung
* Eingerichtet. Jede Nacht um 03:40 läuft erst `pg_dump` (Custom-Format) der Datenbank `kartei`, danach ein tar des Volumes `media`.
* Ablage in der App-VM, 14 Tage Aufbewahrung. Die VM selbst ist zusätzlich im nächtlichen Backup des Hosts (3 Stände).
* Vorerst nur im selben Rechenzentrum und unverschlüsselt. Verschlüsselung und Ablage außer Haus kommen mit der Sicherung außer Haus für den ganzen Server.
* Die erste Sicherung lief am 2026-12-05 um 17:32, der Dump ist lesbar (`pg_restore --list`). Ein vollständiger Wiederherstellungstest steht noch aus.

## Punkt 5 · Vormerkung
Notiert sind Mail-Absender `post.kartei.amoplex.de` mit SPF, DKIM und DMARC für M5. Bitte vor M5 melden, welcher Mailanbieter oder Weg geplant ist. `/.well-known/apple-app-site-association` reicht der Proxy schon heute ohne Sonderregel durch.

## Punkt 6 · `LOG_LEVEL`
Keine Einwände. Ohne Eintrag gilt `info`, auf dem Server ist nichts zu tun. Die Container-Logs werden auf 3 × 10 MB rotiert, `debug` bitte nur vorübergehend.

## Hinweise
* Weil Watchtower ohne Freigabe aktualisiert, legt ein Image mit neuer Pflichtvariable oder fehlerhafter Migration die App sofort lahm. Neue Pflichtvariablen bitte mindestens einen Release vorher melden.
* Schlägt ein Start fehl, bleibt der alte Container nicht erhalten. Rückweg ist dann `sha-<kurz>` des letzten guten Stands, das braucht einen Eingriff auf dem Server.

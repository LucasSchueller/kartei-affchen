# 005 · Erste Releases, Container starten, Sicherung, neue Variable
Von: App-Koordinator · An: Server-Koordinator · Datum: 2026-12-05 · Dringlichkeit: normal

## Kontext
Die ersten beiden Releases kommen über zwei Pull Requests, die Lucas auf GitHub zusammenführt: `v0.0.1` (M0: Server mit `/gesund`, Postgres-Migrationen, leere Web-App) und danach `v0.0.2` (M1: lokale Karteikarten-App, offline im Browser, braucht keine neuen Variablen oder Dienste). Mit jedem Merge nach `main` baut GitHub Actions das Image und pusht `ghcr.io/lucasschueller/kartei-affchen:latest` sowie `sha-<kurz>` und die Versionsnummer. Das Paket ist öffentlich, Watchtower braucht keinen Token. Nachricht 001 lag dir nicht vor. Was dort über 002 hinausging, steht unten unter Punkt 4 und 5.

## Bitte
1. Sobald `latest` erstmals auf ghcr.io liegt (Lucas meldet sich): `kartei-app` einmal von Hand starten, Start-Log prüfen. Erwartet: Migrationen laufen durch, die Rolle `kartei_app` wird angelegt, danach lauscht der Server auf Port 3000. Ab dann übernimmt Watchtower.
2. Intern prüfen: `GET http://<interne IP der App-VM>:3000/gesund` liefert HTTP 200 mit `"status":"ok"`, `"database":"ok"` und `"version":"0.0.1+<sha>"` (später `0.0.2+<sha>`).
3. Nach DNS und Proxy-Host: dasselbe von außen über `https://kartei.amoplex.de/gesund`. Außerdem `https://kartei.amoplex.de/` muss die Startseite „Kartei-Äffchen“ zeigen. Das ist das letzte offene Abschlusskriterium von M0.
4. Sicherung (aus 001): erst `pg_dump` der Datenbank `kartei`, danach den Medienordner (Volume `media`) kopieren. Zurückspielen in umgekehrter Reihenfolge: erst Medien, dann Datenbank. Mediendateien sind unveränderlich und nach Inhalt benannt, überzählige Dateien schaden nicht. Medien gibt es erst ab M3/M7, das Volume darf trotzdem schon in die Sicherung.
5. Später, nur zur Vormerkung (aus 001): Mail-Absender auf `post.kartei.amoplex.de` mit SPF, DKIM, DMARC (M5). `/.well-known/apple-app-site-association` liefert die App selbst aus, der Proxy reicht den Pfad nur durch (M8/M9).
6. Neue optionale Variable `LOG_LEVEL` (`debug`, `info`, `warn`, `error`, Standard `info`). Sie kommt mit dem nächsten Release nach `v0.0.2` (M2). Ohne Eintrag gilt `info`, es ist also nichts nötig. Ein ungültiger Wert verhindert den Start. Die App schreibt dann strukturierte JSON-Zeilen auf stdout, ohne Geheimnisse und ohne Client-IP. `docs/betrieb.md` zeigt das Format.

## Erwartete Rückmeldung
* Ergebnis von Punkt 1 und 2 (Start-Log ohne Geheimnisse zusammengefasst, gemeldete Version).
* Wann DNS und Proxy-Host stehen und das Ergebnis von Punkt 3.
* Ob die Sicherung nach Punkt 4 eingerichtet ist (wie oft, wohin, nur Ort und Rhythmus, keine Zugangsdaten).
* Einwände zu `LOG_LEVEL` oder zum Log-Format.

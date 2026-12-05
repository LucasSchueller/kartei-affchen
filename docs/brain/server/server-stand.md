# Server-Stand

Bekannt aus `eingang/000-infrastruktur-uebergabe.md` und `eingang/003-antwort-erstes-deployment.md` (2026-12-05). Unbestätigte Punkte sind markiert.

| Punkt | Stand |
|---|---|
| Anbieter, Ort | Strato, Deutschland |
| System | eigene VM mit Debian 13, Docker Compose |
| RAM für die App | ca. 3 GB für alle Dienste zusammen |
| Platte | kein Engpass, Medien als Dateien |
| Bandbreite | 100 MBit/s, geteilt |
| Datenbank | Postgres (empfohlen, auf dem Server erprobt) |
| TLS | am Reverse Proxy, App spricht intern http |
| Domain | `kartei.amoplex.de` (empfohlen, Umlaut vermeiden) |
| Deployment | GitHub Actions baut Image nach ghcr.io, Watchtower holt automatisch, kein SSH-Zugang für CI |
| Mailversand | keiner auf dem Server, externer EU-Anbieter nötig (noch nicht gewählt) |
| Ausfälle | Stunden bis Tage möglich (geplanter Umbau) |
| Sicherungen | vorerst nur im selben Rechenzentrum |
| `TRUSTED_PROXIES` | `10.0.0.10` (Reverse Proxy NPMplus in eigenem Gast), wird nach dem ersten Start noch einmal geprüft |
| Netzaufbau | App in eigener VM im internen Netz (geplant `10.0.0.60`), Port `10.0.0.60:3000:3000`, Firewall nur für den Proxy offen. Proxy-Ziel `http://10.0.0.60:3000`. Vor dem Proxy nichts weiter (Cloudflare nur DNS), eine vertraute Stufe in `X-Forwarded-For` |
| Architektur | `amd64` (Intel Xeon D-1541) |
| Kompression | macht der Proxy (brotli, gzip), die App komprimiert nicht |
| Upload-Grenze am Proxy | `client_max_body_size 16m`, `proxy_request_buffering off` (tus-Stücke ca. 5 MB) |
| Watchtower | `ghcr.io/nicholas-fedor/watchtower:1.23.0`, alle 5 Minuten, nur Container mit Label, `kartei-db` ausgenommen. Neue Pflichtvariablen mindestens einen Release vorher ankündigen |
| Sichtbarkeit ghcr-Paket | öffentlich (Entscheidung Lucas 2026-12-05), Umstellung nach dem ersten Push |
| Umgang mit Secrets | Dateien unter `./secrets`, über `<NAME>_FILE`, `smtp_url` als leere Datei |
| Stand 2026-12-05 (004) | VM, Firewall, Compose, Secrets, Watchtower eingerichtet, `kartei-db` läuft mit Postgres 18.7. DNS und Proxy-Host für `kartei.amoplex.de` **noch offen**. App-Container wird nach `v0.0.1` einmal von Hand gestartet |

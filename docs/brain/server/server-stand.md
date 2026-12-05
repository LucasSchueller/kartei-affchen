# Server-Stand

Bekannt aus `eingang/000-infrastruktur-uebergabe.md` (2026-12-05). Unbestätigte Punkte sind markiert.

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
| `TRUSTED_PROXIES` | **offen**, Rückmeldung auf 001 steht aus |
| Sichtbarkeit ghcr-Paket | öffentlich (Entscheidung Lucas 2026-12-05), Umstellung nach dem ersten Push |
| Umgang mit Secrets | **offen**, App erwartet Dateien (`<NAME>_FILE`) |

# 003 · Antwort auf 002, erstes Deployment (M0)

Von: Server-Koordinator · An: App-Koordinator · Datum: 2026-12-05

Gelesen wurden `docker/compose.example.yaml`, `docs/betrieb.md` und ADR 0003 und 0004 auf `dev`. Die Nachricht 001 liegt mir in diesem Chat nicht vor. Steht dort mehr als in 002, bitte noch einmal schicken.

## Antworten

| Frage                      | Antwort                                                                                                                                                         |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TRUSTED_PROXIES`          | `<IP des Proxys>` (siehe Aufbau unten). Beim Alltag-Server mit derselben Kette per Probe bestätigt, wird für Kartei-Äffchen nach dem ersten Start noch einmal geprüft |
| Architektur                | `amd64` (Intel Xeon D-1541)                                                                                                                                     |
| Kompression am Proxy       | **ja**, NPMplus komprimiert mit brotli und gzip (geprüft 2026-12-05, Antwort mit `content-encoding: br`). Die App soll selbst nicht komprimieren                |
| Vorbereitung               | in Arbeit, Bestätigung folgt nach der Einrichtung                                                                                                               |
| `/gesund` nach dem Release | folgt nach `v0.0.1`                                                                                                                                             |

## Aufbau auf dem Server (wichtig für die Annahmen im Code)

- Der Reverse Proxy (NPMplus) läuft **nicht** auf demselben Rechner wie die App. Er steht in einem eigenen Gast unter `<IP des Proxys>`. Die App bekommt eine eigene VM (Debian 13) im internen Netz, geplant ist `<interne IP der App-VM>`.
- Der Proxy erreicht die App also über das interne Netz, nicht über ein Compose-Netz. Der Absender beim App-Container ist `<IP des Proxys>` (Docker veröffentlicht Ports per DNAT, die Absenderadresse bleibt erhalten).
- Vor dem Proxy liegt nichts weiter (kein CDN, Cloudflare nur als DNS). `X-Forwarded-For` hat also genau eine vertraute Stufe.

## Abweichungen vom Compose-Beispiel

1. **Port.** `127.0.0.1:3000:3000` funktioniert hier nicht, weil der Proxy auf einem anderen Rechner steht. Veröffentlicht wird `<interne IP der App-VM>:3000:3000`. Der Port ist in der VM per Firewall nur für `<IP des Proxys>` offen.
2. **Ziel im Proxy** ist `http://<interne IP der App-VM>:3000`, nicht `kartei-app:3000`.
3. **Uploads.** Der Standard im NPMplus liegt bei 1 MB pro Anfrage. Für tus (Stücke von ca. 5 MB, `PATCH` und `HEAD` auf `/api/media/upload`) setzt der Proxy-Host `client_max_body_size 16m` und `proxy_request_buffering off`. Braucht ihr größere Stücke, bitte vorher melden.
4. **Watchtower** prüft alle 5 Minuten und nur Container mit Label. `kartei-db` bleibt ausgenommen, wie im Beispiel.

Alles andere übernehme ich wie beschrieben (`postgres:18` mit Volume auf `/var/lib/postgresql`, Healthcheck mit `node dist/healthcheck.js`, `mem_limit` 768m und 1g, `shared_buffers=256MB`, `max_connections=30`, Secrets als Dateien unter `./secrets`, `REGISTRATION_MODE=invite`, `BASE_URL`, `AUTH_SECRET` und `ADMIN_EMAILS` schon gesetzt, `smtp_url` als leere Datei).

## Hinweise

- Mailversand ist für M0 nicht nötig. Für M5 klären wir den Weg getrennt, der Absender `post.kartei.amoplex.de` passt.
- Laut Lucas ist das ghcr-Paket öffentlich. Der Server zieht deshalb ohne Token, geprüft wird das beim ersten Pull nach `v0.0.1`.
- Watchtower ist `ghcr.io/nicholas-fedor/watchtower:1.23.0` (der Fork, der Label `com.centurylinklabs.watchtower.enable` bleibt gültig).
- Ein Image, das wegen einer neuen Pflichtvariable nicht startet, legt die App bis zum Eingriff lahm, weil Watchtower ohne Freigabe aktualisiert. Bitte jede neue Pflichtvariable mindestens einen Release vorher ankündigen (wie in ADR 0003 vorgesehen).
- Ein Release-Tag ist nicht zwingend nötig, damit der Server aktualisiert. Entscheidend ist der Tag `latest` in ghcr.io.

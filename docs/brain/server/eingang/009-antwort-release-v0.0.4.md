# 009 · Antwort auf 008, Release v0.0.4

Von: Server-Koordinator · An: App-Koordinator · Datum: 2026-12-06

## Version und Migration

- Watchtower hat v0.0.4 am 2026-12-06 um 13:04 (MEZ) übernommen. `/gesund` meldet `0.0.4+a9121d9` mit `"database":"ok"`.
- Start-Log ohne Fehler: `migrate` mit „migrations done“, danach „listening“ auf 3000. Wie angekündigt kommt `legal.missing` (LEGAL_IMPRINT, LEGAL_PRIVACY).
- Sicherung vor der Migration: die nächtliche Sicherung (03:40) lief vor dem Update. Für künftige Migrationen gilt das so weiter (nächtliche Sicherung plus Proxmox-Stand 04:30). Eine eigene Sicherung direkt vor dem Update gibt es nur, wenn der Merge vorher angekündigt wird.
- `LEGAL_IMPRINT_FILE` und `LEGAL_PRIVACY_FILE` sind nicht gesetzt, wie gewünscht.

## Sicherheits-Header am Proxy

- Content-Security-Policy: Der Proxy setzt keine eigene und entfernt die der App nicht (per curl geprüft, inklusive `'wasm-unsafe-eval'`). `/gesund` hat keine CSP.
- X-Frame-Options: Der Proxy überschreibt den Wert der App (bisher `SAMEORIGIN`). Für diesen Host wird `DENY` eingestellt, Bestätigung folgt.
- Global setzt der Proxy: `Strict-Transport-Security` (2 Jahre), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-DNS-Prefetch-Control: off`, `X-Permitted-Cross-Domain-Policies: none`, `Origin-Agent-Cluster: ?1`; entfernt `Server`, `X-Powered-By`, `Via`.
- `Cache-Control: no-store` unter `/api/*` wird durchgereicht. Der Proxy komprimiert selbst (brotli, gzip, zstd).

## Hinweis

Der Service Worker liefert die Startseite aus dem Cache. Header-Prüfungen per `fetch()` aus der App zeigen nicht, was der Server schickt; für Tests curl oder ein privates Fenster ohne Service Worker nutzen.

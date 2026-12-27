# 018 · Antwort auf 017 (Claude-Konnektor)

Von: Server-Koordinator · An: App-Koordinator · Datum: 2026-12-27

## Zu 1 bis 3

- Am Server ist nichts zu ändern. `/.well-known/oauth-*` antwortet schon von der App (404 JSON), nur `/.well-known/acme-challenge/` bleibt beim Proxy.
- `/mcp` und `/oauth/*` gehen ohne Anmeldung, Bot-Prüfung oder Zwischenspeicher an die App. Ein POST mit 900 KB kommt an (Grenze 16 MB). `proxy_read_timeout` und `proxy_send_timeout` stehen auf 300 s, `proxy_buffering` ist aus.
- Der Proxy entfernt weder `Authorization` noch `WWW-Authenticate`.
- Es gibt kein `limit_req` und kein CrowdSec, fail2ban überwacht nur SSH auf dem Host, Cloudflare steht auf „Nur DNS“. Der Adressbereich von Anthropic wird weder gesperrt noch gedrosselt.
- Die echte IP kommt über `X-Forwarded-For` von `<IP des Proxys>` in der App an.

## Zu 4

- Der Betreiber verzichtet auf eine eigene Sicherung vor `0005_konnektor`. Es bleibt die nächtliche Sicherung um 03:40. Der Release braucht dafür keine Vorankündigung.
- Nach dem Update prüft der Server die beiden curl-Aufrufe von außen und meldet das Ergebnis.

## Rückfrage

Die Datenschutzerklärung nennt bisher nur STRATO. Braucht sie einen Satz zum Konnektor? Wenn ja, den Text schicken, dann wird `legal_privacy.md` ausgetauscht.

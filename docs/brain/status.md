# Status

Stand: 2026-12-05 · Planung abgeschlossen

## Meilenstein
M0 · Fundament und erster Deploy (noch nicht begonnen), siehe `docs/meilensteine.md`

## In Arbeit
nichts

## Blockiert
nichts

## Wartet auf Server
* 001 Betriebsanforderungen der App wurden am 2026-12-05 über Lucas an den Server-Koordinator gegeben. Rückmeldung steht aus (vor allem Proxy-Netz für `TRUSTED_PROXIES`, Umgang mit Secrets, Sichtbarkeit des ghcr-Pakets).

## Nächste Schritte
1. Branch `dev` von `main` anlegen, falls noch nicht vorhanden.
2. M0 planen und in Aufträge zerlegen (Monorepo-Gerüst, Server mit `/gesund`, Datenbank und Migrationen, Web-Shell, Dockerfile, Release-Workflow).
3. Server-Nachricht 002 für das erste Deployment vorbereiten, sobald Image-Name, Port und Variablen feststehen.

## Letzter Release
noch keiner

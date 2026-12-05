# Status

Stand: 2026-12-05 · M0 in Arbeit

## Meilenstein
M0 · Fundament und erster Deploy (in Arbeit), siehe `docs/meilensteine.md`

## In Arbeit
Plan M0 (Phasen, Aufträge A1 bis A7):
* Phase 1 erledigt: A1 Monorepo-Gerüst (`chore/monorepo`), A2 ADRs zu Werkzeugen, Migrationen, Konfiguration, CI (`docs/adr-m0`)
* Phase 2 erledigt: A3 `packages/db`, A4 `apps/web`, A5 `apps/server`
* Phase 3 läuft: A6 Verdrahtung, Dockerfile, compose.dev, `pnpm verify`; A7 Release-Workflow, betrieb.md
* Phase 4: komplette Prüfung, Opus-Review, Release `v0.0.1`, Test mit absichtlich rotem Test

## Blockiert
nichts

## Wartet auf Server
* 004: VM, Firewall, Compose, Secrets, Watchtower bereit, `kartei-db` läuft (Postgres 18.7). Release `v0.0.1` freigegeben, App-Container wird danach einmal von Hand gestartet. Offen: DNS und Proxy-Host für `kartei.amoplex.de`, `/gesund` von außen.
* 001 lag dem Server-Koordinator nicht vor, die Fragen daraus sind über 002/003 beantwortet. Sicherung (Punkt 8) und spätere Punkte (9) in der nächsten Nachricht noch einmal nennen.

## Nächste Schritte
1. Phase 1 abschließen und nach `dev` zusammenführen.
2. Server-Nachricht 002 für das erste Deployment vorbereiten, sobald Image-Name, Port und Variablen feststehen.

## Letzter Release
noch keiner

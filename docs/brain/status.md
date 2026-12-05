# Status

Stand: 2026-12-05 · M0 in Arbeit

## Meilenstein
M0 · Fundament und erster Deploy (in Arbeit), siehe `docs/meilensteine.md`

## In Arbeit
Plan M0 (Phasen, Aufträge A1 bis A7):
* Phase 1 erledigt: A1 Monorepo-Gerüst (`chore/monorepo`), A2 ADRs zu Werkzeugen, Migrationen, Konfiguration, CI (`docs/adr-m0`)
* Phase 2: A3 `packages/db`, A4 `apps/web`, A5 `apps/server`
* Phase 3: A6 Verdrahtung, Dockerfile, compose.dev, `pnpm verify`; A7 Release-Workflow, betrieb.md
* Phase 4: komplette Prüfung, Opus-Review, Release `v0.0.1`, Test mit absichtlich rotem Test

## Blockiert
nichts

## Wartet auf Server
* 002 Erstes Deployment (Compose, Secrets, Proxy, Watchtower) am 2026-12-05 an Lucas übergeben. Rückmeldung blockiert den Release `v0.0.1`.
* 001 Betriebsanforderungen der App wurden am 2026-12-05 über Lucas an den Server-Koordinator gegeben. Rückmeldung steht aus (vor allem Proxy-Netz für `TRUSTED_PROXIES`, Umgang mit Secrets, Sichtbarkeit des ghcr-Pakets).

## Nächste Schritte
1. Phase 1 abschließen und nach `dev` zusammenführen.
2. Server-Nachricht 002 für das erste Deployment vorbereiten, sobald Image-Name, Port und Variablen feststehen.

## Letzter Release
noch keiner

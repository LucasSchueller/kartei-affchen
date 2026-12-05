# Status

Stand: 2026-12-05 · M0 wartet auf Release und Server, M1 begonnen

## Meilenstein
M0 · Fundament und erster Deploy (Code fertig, wartet auf Release durch Lucas und DNS/Proxy)
M1 · Lokaler Kern (in Arbeit, Plan `docs/plan/m1.md`, ADR 0005 bis 0007). Phase 1 bis 3 auf `dev`: core (Schemas, Baum, Presets, Repository, Vertragstests), content, card-types, scheduler (FSRS-6, Neuberechnung, Lerntag, Limits), storage-dexie. Phase 4 läuft: A8 Web-Stapelbaum. Danach A9/A10 parallel, dann A11 und Opus-Review M1

## In Arbeit
Plan M0 (Phasen, Aufträge A1 bis A7):
* Phase 1 erledigt: A1 Monorepo-Gerüst (`chore/monorepo`), A2 ADRs zu Werkzeugen, Migrationen, Konfiguration, CI (`docs/adr-m0`)
* Phase 2 erledigt: A3 `packages/db`, A4 `apps/web`, A5 `apps/server`
* Phase 3 erledigt: A6 Verdrahtung, Dockerfile, compose.dev, `pnpm verify`; A7 Release-Workflow, betrieb.md
* Phase 4: komplette Prüfung, Opus-Review, Release `v0.0.1`, Test mit absichtlich rotem Test

## Blockiert
* Release `v0.0.1`: `dev` (Stand e67401a) ist komplett geprüft (`pnpm verify` grün inkl. Docker und Smoke), Opus-Review freigegeben. Der Push nach `main` wird in der Cloud-Sitzung des Koordinators mit HTTP 403 abgewiesen, nur `dev` ist schreibbar. Lucas führt `dev` nach `main` zusammen und setzt den annotierten Tag `v0.0.1`.

## Wartet auf Server
* 004: VM, Firewall, Compose, Secrets, Watchtower bereit, `kartei-db` läuft (Postgres 18.7). Release `v0.0.1` freigegeben, App-Container wird danach einmal von Hand gestartet. Offen: DNS und Proxy-Host für `kartei.amoplex.de`, `/gesund` von außen.
* 001 lag dem Server-Koordinator nicht vor, die Fragen daraus sind über 002/003 beantwortet. Sicherung (Punkt 8) und spätere Punkte (9) in der nächsten Nachricht noch einmal nennen.

## Nächste Schritte
1. Lucas: `dev` nach `main` (Merge-Commit) und Tag `v0.0.1` pushen.
2. Workflow-Lauf beobachten, danach ghcr-Paket auf öffentlich stellen (einmalig).
3. Server-Nachricht 005: Release ist draußen, App-Container starten, Sicherung (001 Punkt 8) und spätere Punkte (001 Punkt 9) nachreichen.
4. Abschlusskriterium roter Test: Branch `test/ci-red-check` ist gepusht (roter Test in `packages/core`). Nach dem Release startet Lucas den Workflow `release` manuell auf diesem Branch (geht erst, wenn der Workflow auf `main` liegt). Erwartet: Abbruch bei Unit-Tests, kein Image. Danach Branch löschen.
5. Nach DNS und Proxy-Host: `https://kartei.amoplex.de/gesund` von außen prüfen, dann M0 abschließen.

## Letzter Release
noch keiner

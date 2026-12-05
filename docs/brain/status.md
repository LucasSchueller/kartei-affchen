# Status

Stand: 2026-12-05 · M1 lokal fertig, Releases `v0.0.1` und `v0.0.2` warten auf Lucas

## Meilenstein

- M0 · Fundament und erster Deploy: Code fertig und geprüft. Offen: Release `v0.0.1` (Push nach `main` durch Lucas), roter Testlauf, `/gesund` von außen nach DNS und Proxy.
- M1 · Lokaler Kern: lokal fertig. Alle Aufträge A1 bis A11 aus `docs/plan/m1.md` auf `dev`, Opus-Review M1 freigegeben, `pnpm verify` mit Docker und Smoke grün (Stand bc372af), ADR 0005 bis 0007 angenommen. Version 0.0.2 und `CHANGELOG.md` vorbereitet.
- Nächster: M2 · Sitzungs-Engine.

## In Arbeit

nichts

## Blockiert

- Push nach `main` ist aus der Cloud-Sitzung des Koordinators nicht möglich (HTTP 403), nur `dev` und Feature-Branches. Releases pusht Lucas.

## Wartet auf Server

- 004: VM, Firewall, Compose, Secrets, Watchtower bereit, `kartei-db` läuft. Offen: DNS und Proxy-Host für `kartei.amoplex.de`, App-Container nach `v0.0.1` einmal von Hand starten, `/gesund` von außen.
- Nächste Nachricht (005) nach dem Release: Release ist draußen, Sicherungsreihenfolge (001 Punkt 8) und spätere Punkte (001 Punkt 9) nachreichen.

## Nächste Schritte

1. Lucas: PR #2 (`release/v0.0.1`, M0) mit Merge-Commit zusammenführen, Workflow abwarten, ghcr-Paket öffentlich stellen. Koordinator setzt danach Tag `v0.0.1` auf den Merge-Commit (falls erlaubt, sonst Lucas).
2. Lucas: danach PR #3 (`release/v0.0.2`, M1) zusammenführen, Tag `v0.0.2`. Merge über die API ist dem Koordinator nicht erlaubt (Sicherheitsprüfung), PRs anlegen schon.
3. Lucas: Workflow `release` manuell auf `test/ci-red-check` starten (muss bei Unit-Tests abbrechen, kein Image), danach Branch löschen.
4. Koordinator: Server-Nachricht 005 schreiben, sobald `v0.0.1` gebaut ist.
5. M2 planen: Architekt (Opus) für Sitzungs-Engine nach Konzept 4.2 und Abnahmeszenarien 1 bis 5 aus Konzept 12. Dabei aus dem M1-Review übernehmen:
   - Fachlogik aus `apps/web/src/study/queue.ts`, `studyStore.ts` und `apps/web/src/decks/treeMoves.ts` nach `packages/session` bzw. `packages/core` verlagern.
   - `apps/web/src/study/cardFaces.ts` über die Plugin-Schnittstelle statt fester Basis-Felder (spätestens M3).
   - `deckCounts` wird bei vielen Stapeln und Karten teuer (vor M4/M6 optimieren).
   - `reviews.record` wirft bei inzwischen gelöschter Karte, Lernansicht bleibt im Fehlerzustand (vor M7 klären).
   - Bewertungsschemata `binary` und `confidence5` sind in M1 nur Platzhalter.

## Letzter Release

noch keiner (`v0.0.1` und `v0.0.2` vorbereitet)

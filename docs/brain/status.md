# Status

Stand: 2026-12-05 · M1 lokal fertig, Releases `v0.0.1` und `v0.0.2` warten auf Lucas

## Meilenstein
* M0 · Fundament und erster Deploy: Code fertig und geprüft. Offen: Release `v0.0.1` (Push nach `main` durch Lucas), roter Testlauf, `/gesund` von außen nach DNS und Proxy.
* M1 · Lokaler Kern: lokal fertig. Alle Aufträge A1 bis A11 aus `docs/plan/m1.md` auf `dev`, Opus-Review M1 freigegeben, `pnpm verify` mit Docker und Smoke grün (Stand bc372af), ADR 0005 bis 0007 angenommen. Version 0.0.2 und `CHANGELOG.md` vorbereitet.
* Nächster: M2 · Sitzungs-Engine.

## In Arbeit
nichts

## Blockiert
* Cloud-Sitzung: Push nach `main`, Tags und Release-Anlage werden vom Netzwerk-Proxy abgewiesen (HTTP 403). PR-Merges über die API sind per `.claude/settings.json` erlaubt, ob der Proxy sie durchlässt, zeigt der nächste Release. Tags setzt bis auf Weiteres Lucas.

## Wartet auf Server
* 004: VM, Firewall, Compose, Secrets, Watchtower bereit, `kartei-db` läuft. Offen: DNS und Proxy-Host für `kartei.amoplex.de`, App-Container nach `v0.0.1` einmal von Hand starten, `/gesund` von außen.
* 005 (Releases, Container starten, Sicherung, `LOG_LEVEL`) am 2026-12-05 an Lucas übergeben. Rückmeldung steht aus.

## Nächste Schritte
1. Lucas: ghcr-Paket öffentlich stellen, Tags `v0.0.1` (e4b27bc) und `v0.0.2` (765a74d) setzen, Workflow `release` manuell auf `test/ci-red-check` starten, Nachricht 005 an den Server.
2. M2 Welle 3 bis 5: B6 abschließen, B11 Nachbesserung mergen, dann B8 Controller mit Abnahmeszenarien 1 bis 5, dann B9 Lernansicht, Opus-Review M2.
3. Hinweise für B8: `pending`-Protokoll beim erneuten Speichern mit gleicher log.id halten; „unterbrochen“ vs. „abgebrochen“ für failedEver klären; Test für loadStudyContext unter Dexie-live mit rootDeckId/mistakesDays; Fortschritt in Fehlerrunden mit Runde anzeigen (B9).

## Letzter Release
`v0.0.2` (M0 und M1), Workflow am 2026-12-05 grün, Image `ghcr.io/lucasschueller/kartei-affchen:latest`. Der Lauf für `v0.0.1` wurde durch den direkt folgenden Merge abgebrochen (kein eigenes Image 0.0.1).

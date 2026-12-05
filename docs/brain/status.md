# Status

Stand: 2026-12-05 · M1 lokal fertig, Releases `v0.0.1` und `v0.0.2` warten auf Lucas

## Meilenstein
* M0 · Fundament und erster Deploy: **abgeschlossen** am 2026-12-05. App läuft unter `https://kartei.amoplex.de` (`0.0.2+765a74d`), roter Testlauf per `workflow_dispatch` brach wie erwartet bei den Unit-Tests ab (kein Image), `docs/betrieb.md` an das Server-Setup angeglichen.
* M1 · Lokaler Kern: lokal fertig. Alle Aufträge A1 bis A11 aus `docs/plan/m1.md` auf `dev`, Opus-Review M1 freigegeben, `pnpm verify` mit Docker und Smoke grün (Stand bc372af), ADR 0005 bis 0007 angenommen. Version 0.0.2 und `CHANGELOG.md` vorbereitet.
* Nächster: M2 · Sitzungs-Engine.

## In Arbeit
* Pause bis 2026-12-05 21:00 (Lucas). Danach: Designsprache B in `packages/ui` (Branch `feat/ui-design-b`, Implementer unterbrochen), dann M3 planen.

## Blockiert
* Cloud-Sitzung: Push nach `main`, Tags und Release-Anlage werden vom Netzwerk-Proxy abgewiesen (HTTP 403). PR-Merges über die API sind per `.claude/settings.json` erlaubt, ob der Proxy sie durchlässt, zeigt der nächste Release. Tags setzt bis auf Weiteres Lucas.

## Wartet auf Server
* 006 erhalten: alles erledigt. Offen beim Server: Wiederherstellungstest der Sicherung, Sicherung außer Haus. Vor M5 Mailanbieter melden.

## Nächste Schritte
1. Lucas: Branch `test/ci-red-check` löschen (aus der Cloud-Sitzung nicht möglich).
2. M2 Welle 3 bis 5: B6 abschließen, B11 Nachbesserung mergen, dann B8 Controller mit Abnahmeszenarien 1 bis 5, dann B9 Lernansicht, Opus-Review M2.
3. Hinweise für B8: `pending`-Protokoll beim erneuten Speichern mit gleicher log.id halten; „unterbrochen“ vs. „abgebrochen“ für failedEver klären; Test für loadStudyContext unter Dexie-live mit rootDeckId/mistakesDays; Fortschritt in Fehlerrunden mit Runde anzeigen (B9).

## Letzter Release
`v0.0.3` (M2 Sitzungs-Engine), PR #4 vom Koordinator nach Freigabe durch Lucas zusammengeführt, Workflow am 2026-12-05 grün. Tag `v0.0.3` von Lucas gesetzt (01826bf). Watchtower zieht `latest` automatisch.

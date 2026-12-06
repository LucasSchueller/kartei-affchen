# Status

Stand: 2026-12-05 · M3 Kartentypen in Arbeit (Welle 1), M4 Teilstände in Arbeit, M5-Plan läuft. Branch `dev`, noch kein neuer Release.

## Meilensteine
* M0 · Fundament und erster Deploy: **abgeschlossen**. App live unter `https://kartei.amoplex.de`, roter Testlauf ok.
* M1 · Lokaler Kern: **abgeschlossen**, released als `v0.0.2`.
* M2 · Sitzungs-Engine: **abgeschlossen**, released als `v0.0.3` (Commit `01826bf`).
* M3 · Kartentypen: **in Arbeit**. Plan `docs/plan/m3.md`, ADR 0010. Welle 1 (C1 plugin-api, C2 content, C3 core-media-sources, C4 ui-icons) läuft parallel. Lucas hat die Fragen 7 bis 10 entschieden (ja).
* M4 · Anki und PWA: **in Arbeit**. PWA-Teil in `dev` gemergt (Commit `8dae2bd`); Speicher-Anfrage läuft automatisch nur einmal pro Gerät (`94de9e7`). Anki-Leser in Nachbesserung nach Review (Zip-Bomben-Schutz, Fehlercodes). ADR 0011.
* M5 · Plan läuft (Architekt). ADRs ab 0012.

## Designsprache
* B „Wolkenleicht“ abgeschlossen, Merge `dffd0a3` nach `dev`, noch nicht released.
* Tests: web 77, ui 45, e2e 12/12 (Stand Merge).

## Release
* Nächster Release `v0.0.4` wartet auf das Ende von M3 (Lucas' Wunsch). Enthält Design B, M3 und den PWA-Teil von M4.
* Letzter Release: `v0.0.3`.

## Blockiert
* Cloud-Sitzung kann nicht direkt nach `main` pushen, keine Tags setzen, keine Remote-Branches löschen (Proxy 403).
* PR anlegen und per API mergen funktioniert, nur nach ausdrücklicher Freigabe durch Lucas.
* Tags und Branch-Löschen macht Lucas per PowerShell.

## Wartet auf Server
* 006 erhalten, offen beim Server: Wiederherstellungstest der Sicherung, Sicherung außer Haus.
* Vor M5: Mailanbieter melden.

## Offene Fragen
* Siehe `offene-fragen.md`. Melli (über Lucas, 2026-12-05): 14 Antworten übertragen, Folgen vermerkt. Offen: Umfang „Nur Fehler“ (Recherche), Auswahlfragen bewerten (a), „Nur Kern lernen“ (b). Lucas: Mailanbieter, Apple-Konto.

## Hinweise für M3 aus Reviews
* `cardFaces.ts` über die Plugin-Schnittstelle führen statt über feste Basis-Felder.
* `deckCounts`-Performance vor M4 und M6 im Blick behalten.
* Sync (M7) muss `effectiveLogs` nutzen.

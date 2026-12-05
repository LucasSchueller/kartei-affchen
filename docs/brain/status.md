# Status

Stand: 2026-12-05 abends · M2 abgeschlossen und released (`v0.0.3`), Designsprache B auf `dev` gemergt (noch nicht released), nächster Meilenstein M3 Kartentypen

## Meilensteine
* M0 · Fundament und erster Deploy: **abgeschlossen**. App live unter `https://kartei.amoplex.de`, roter Testlauf ok, `docs/betrieb.md` abgeglichen.
* M1 · Lokaler Kern: **abgeschlossen**, released als `v0.0.2`.
* M2 · Sitzungs-Engine: **abgeschlossen**, released als `v0.0.3` (PR #4, Workflow grün, Tag von Lucas gesetzt, Opus-Review freigegeben). Abnahmeszenarien 1 bis 5 als Tests. `/gesund` meldet `0.0.3` im Betrieb (von Lucas bestätigt).
* Nächster: M3 · Kartentypen.

## Designsprache
* B „Wolkenleicht“ abgeschlossen, Merge `dffd0a3` (Branch `feat/ui-design-b-finish`) nach `dev`.
* Inhalt: Tokens und `packages/ui`, Lexend selbst gehostet, Icons über lucide-react, Weißraum-Regeln in `docs/design.md`, Einstellungsseite mit Theme und Äffchen-Schalter, Lernansicht als Fokusmodus mit fester Bewertungsleiste, kompakte Stapelzeilen mit Bearbeitungsmodus, Bewertungsnamen Nochmal/Schwer/Unsicher/Gut/Leicht.
* Tests: web 77, ui 45, e2e 12/12.

## In Arbeit
* M3 Kartentypen wird geplant (Architekt Opus, Branch `docs/plan-m3`).
* Nächster Release-Kandidat enthält Design B (noch nicht released).

## Blockiert
* Cloud-Sitzung kann nicht direkt nach `main` pushen, keine Tags setzen, keine Remote-Branches löschen (Proxy 403).
* PR anlegen und per API mergen funktioniert (seit `v0.0.3`), nur nach ausdrücklicher Freigabe durch Lucas.
* Tags und Branch-Löschen macht Lucas per PowerShell.

## Wartet auf Server
* 006 erhalten, offen beim Server: Wiederherstellungstest der Sicherung, Sicherung außer Haus.
* Vor M5: Mailanbieter melden.

## Offene Fragen
* Siehe `offene-fragen.md`, u. a. Melli: Lernschritte in derselben Sitzung, Tagesbeginn 4 Uhr, Wiederholungen außer der Reihe für FSRS.

## Hinweise für M3 aus Reviews
* `cardFaces.ts` über die Plugin-Schnittstelle führen statt über feste Basis-Felder.
* `deckCounts`-Performance vor M4 und M6 im Blick behalten.
* Sync (M7) muss `effectiveLogs` nutzen.

## Letzter Release
`v0.0.3` (Commit `01826bf`, M2 Sitzungs-Engine).

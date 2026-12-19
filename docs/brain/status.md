# Status

Stand: 2026-12-19 · M5 released als `v0.0.5`. M4 bis auf Abnahme mit echten Daten fertig, Integrationsstand auf Branch `claude/project-thread-9iak3b` (noch nicht auf `dev`).

## Meilensteine
* M0 · Fundament und erster Deploy: **abgeschlossen**. App live unter `https://kartei.amoplex.de`.
* M1 · Lokaler Kern: **abgeschlossen**, released als `v0.0.2`.
* M2 · Sitzungs-Engine: **abgeschlossen**, released als `v0.0.3`.
* M3 · Kartentypen: **abgeschlossen**, released als `v0.0.4`.
* M4 · Anki und PWA: **fertig bis auf Abnahme mit Mellis Datei**. F1 bis F12 und F14 (ohne privaten Lauf) auf `claude/project-thread-9iak3b`, Opus-Review freigegeben, Nacharbeiten erledigt. F13 wartet auf Melli.
* M5 · Konten: **abgeschlossen**, released als `v0.0.5`. Server hat Konten freigeschaltet (011), Lucas hat Admin-Konto, Rechtstexte eingebunden.

## Als Nächstes (M4)
1. Lucas gibt frei: PRs 7, 8, 9 und den Integrationsstand nach `dev` zusammenführen.
2. Lucas: Inventur (F1) und privaten Test (F14) mit Mellis Datei lokal, Zahlen ins Journal.
3. Melli: Fragen in `offene-fragen.md`, danach ggf. F13.
4. Release `v0.0.6` (Sicherung, Export, Anki-Import) nach Freigabe.

## Release
* `v0.0.5`: Merge `966463c`, PR LucasSchueller/kartei-affchen#6, Workflow grün inkl. Previous-Image-Schritt, Tag von Lucas gesetzt. `dev` auf `main` vorgespult.
* Davor: `v0.0.4` (`a9121d9`).

## Offene Merker
* Release-Merges dem Server-Koordinator vorher ankündigen. Eigene Sicherung direkt vor Migration nur bei Ankündigung (009). Regel in `docs/arbeitsweise.md`, Abschnitt 4.
* X-Frame-Options `DENY` bestätigt (011).
* Ältere Clients lehnen Adapter-2-Logs ab. Vor M7 lösen (ADR 0014).
* Lexend-Schrift ist im Precache (`8e4a7ff`).

## Blockiert
* Cloud-Sitzung kann nicht direkt nach `main` pushen und keine Tags setzen (Proxy 403). Releases laufen über Freigabe durch Lucas (`docs/arbeitsweise.md`, Abschnitt 4).

## Wartet auf Server
* Wiederherstellungstest der Sicherung (offen).
* Sicherung außer Haus (restic): zurückgestellt.

## Offene Fragen
* Lucas: F1-Inventur lokal ausführen und Ausgabe schicken; Sicherung außer Haus vor M7 (Vorschlag nein); Tag `Anki-Import::Prüfen` für unbekannte Typen; Zeitpunkt Apple-Entwicklerkonto (spätestens M9).
* Melli: Bildverdeckung als „Eins raten“ mit Verlauf; Farben/Unterstreichungen/Audio/Formeln wichtig?; Anki-Einstellungen übernehmen?; FSRS in Anki an?

## Hinweise
* Sync (M7) muss `effectiveLogs` nutzen.
* `deckCounts`-Performance vor M4 und M6 im Blick behalten.

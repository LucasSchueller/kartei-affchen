# Status

Stand: 2026-12-19 · M5 released als `v0.0.5`. M7 Sync umgesetzt auf Branch `claude/project-thread-rk5u9s` (baut auf dem M4-Integrationsstand auf, PR #10 nach `dev`). Alle Aufträge S1 bis S7 und M1 bis M9 fertig, lokal grün (Lint, Typen, Unit, Integration gegen Postgres 16, 36 Playwright-E2E). Opus-Reviews je Welle und am Meilensteinende, gefundene Blocker behoben.

## Meilensteine
* M0 · Fundament und erster Deploy: **abgeschlossen**. App live unter `https://kartei.amoplex.de`.
* M1 · Lokaler Kern: **abgeschlossen**, released als `v0.0.2`.
* M2 · Sitzungs-Engine: **abgeschlossen**, released als `v0.0.3`.
* M3 · Kartentypen: **abgeschlossen**, released als `v0.0.4`.
* M4 · Anki und PWA: **fertig bis auf Abnahme mit Mellis Datei**. F1 bis F12 und F14 (ohne privaten Lauf) auf `claude/project-thread-9iak3b`, Opus-Review freigegeben, Nacharbeiten erledigt. F13 wartet auf Melli.
* M5 · Konten: **abgeschlossen**, released als `v0.0.5`. Server hat Konten freigeschaltet (011), Lucas hat Admin-Konto, Rechtstexte eingebunden.
* M7 · Sync: **umgesetzt, lokal grün**, Branch `claude/project-thread-rk5u9s`, noch nicht gemergt. Manueller Test mit zwei Geräten steht aus.

## Als Nächstes (M7)
1. Lucas: manueller Test mit zwei Geräten und Flugmodus, Ablauf in `docs/plan/m7.md` Abschnitt 8.
2. Server-Nachricht 012 an den Server-Koordinator senden.
3. Release `v0.2` erst nach dem M4-Release `v0.0.6` und Freigabe durch Lucas.
4. PR für M7 erst nach Freigabe durch Lucas.

## Release
* `v0.0.5`: Merge `966463c`, PR LucasSchueller/kartei-affchen#6, Workflow grün inkl. Previous-Image-Schritt, Tag von Lucas gesetzt. `dev` auf `main` vorgespult.
* Davor: `v0.0.4` (`a9121d9`).

## Offene Merker
* Release-Merges dem Server-Koordinator vorher ankündigen. Eigene Sicherung direkt vor Migration nur bei Ankündigung (009). Regel in `docs/arbeitsweise.md`, Abschnitt 4.
* X-Frame-Options `DENY` bestätigt (011).
* Lexend-Schrift ist im Precache (`8e4a7ff`).

## Blockiert
* Cloud-Sitzung kann nicht direkt nach `main` pushen und keine Tags setzen (Proxy 403). Releases laufen über Freigabe durch Lucas (`docs/arbeitsweise.md`, Abschnitt 4).
* GitHub-Action-Minuten sind aufgebraucht. Es wurde nichts ausgelöst, Workflows laufen erst wieder nach Auffüllen.

## Wartet auf Server
* Wiederherstellungstest der Sicherung (offen).
* Sicherung außer Haus (restic): zurückgestellt.

## Offene Fragen
* Lucas: F1-Inventur lokal ausführen und Ausgabe schicken; Sicherung außer Haus vor M7 (Vorschlag nein); Tag `Anki-Import::Prüfen` für unbekannte Typen; Zeitpunkt Apple-Entwicklerkonto (spätestens M9).
* Lucas, M7: Sechs Fragen zu Sync-Details in `offene-fragen.md` (Zusammenführung, Serverzeit, Grabsteine, Bilder, Grenzen, Test).
* Melli: Bildverdeckung als „Eins raten“ mit Verlauf; Farben/Unterstreichungen/Audio/Formeln wichtig?; Anki-Einstellungen übernehmen?; FSRS in Anki an?

## Hinweise
* `deckCounts`-Performance vor M4 und M6 im Blick behalten.

# Status

Stand: 2026-12-20 · M8 (Lernfunktionen v0.2) umgesetzt auf `claude/project-thread-2aiwqg`, baut auf dem M7-Branch auf. Lokal grün: Lint, Typen, Unit, Integration, 42 Playwright-E2E. Opus-Reviews je Teil. Release `v0.2.0` erst nach M4-/M7-Freigabe und aufgefüllten Action-Minuten.

## Meilensteine
* M0 · Fundament und erster Deploy: **abgeschlossen**. App live unter `https://kartei.amoplex.de`.
* M1 · Lokaler Kern: **abgeschlossen**, released als `v0.0.2`.
* M2 · Sitzungs-Engine: **abgeschlossen**, released als `v0.0.3`.
* M3 · Kartentypen: **abgeschlossen**, released als `v0.0.4`.
* M4 · Anki und PWA: **fertig bis auf Abnahme mit Mellis Datei**. F1 bis F12 und F14 (ohne privaten Lauf) auf `claude/project-thread-9iak3b`, Opus-Review freigegeben, Nacharbeiten erledigt. F13 wartet auf Melli.
* M5 · Konten: **abgeschlossen**, released als `v0.0.5`. Server hat Konten freigeschaltet (011), Lucas hat Admin-Konto, Rechtstexte eingebunden.
* M8 · Lernfunktionen: **umgesetzt, lokal grün**, Branch `claude/project-thread-2aiwqg`, noch nicht gemergt. Abnahme: `docs/plan/m8.md` (Manueller Test), Doku `docs/lernfunktionen.md`.
* M7 · Sync: **umgesetzt, lokal grün**, Branch `claude/project-thread-rk5u9s`, noch nicht gemergt. Manueller Test mit zwei Geräten steht aus.

## Als Nächstes
0. M8: Fragen in `offene-fragen.md` beantworten lassen, manueller Test nach Release (`docs/plan/m8.md`).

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
* Nachricht 013 (Google-Secrets, Redirect-URI, Migration `0004`): Entwurf, erst mit Release v0.2.0 senden.
* Wiederherstellungstest der Sicherung (offen).
* Sicherung außer Haus (restic): zurückgestellt.

## Offene Fragen
* Lucas: F1-Inventur lokal ausführen und Ausgabe schicken; Sicherung außer Haus vor M7 (Vorschlag nein); Tag `Anki-Import::Prüfen` für unbekannte Typen; Zeitpunkt Apple-Entwicklerkonto (spätestens M9).
* Lucas, M7: Sechs Fragen zu Sync-Details in `offene-fragen.md` (Zusammenführung, Serverzeit, Grabsteine, Bilder, Grenzen, Test).
* Melli: Bildverdeckung als „Eins raten“ mit Verlauf; Farben/Unterstreichungen/Audio/Formeln wichtig?; Anki-Einstellungen übernehmen?; FSRS in Anki an?

## Hinweise
* `deckCounts`-Performance vor M4 und M6 im Blick behalten.

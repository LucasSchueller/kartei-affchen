# Status

Stand: 2026-12-06 · M5 abgeschlossen, released als `v0.0.5`. M4 in Arbeit (Welle 1). Branch `dev`.

## Meilensteine
* M0 · Fundament und erster Deploy: **abgeschlossen**. App live unter `https://kartei.amoplex.de`.
* M1 · Lokaler Kern: **abgeschlossen**, released als `v0.0.2`.
* M2 · Sitzungs-Engine: **abgeschlossen**, released als `v0.0.3`.
* M3 · Kartentypen: **abgeschlossen**, released als `v0.0.4`.
* M4 · Anki und PWA: **in Arbeit**. PWA-Teil released. Plan `docs/plan/m4.md`, ADR 0015 (Anki-Abbildung), ADR 0016 (.lernpaket, Sicherung). Welle 0 (F1, F2, F3, F4, F8) auf `dev` (`479032b`). Welle 1 läuft: F6 Export und „Jetzt sichern“, F5 Import-Kern, F7a Anki-Abbildung, F9 Medien im Worker.
* M5 · Konten: **abgeschlossen**, released als `v0.0.5`. Server hat Konten freigeschaltet (011), Lucas hat Admin-Konto, Rechtstexte eingebunden.

## Als Nächstes (M4)
1. Welle 1 fertig. F7b (Bildverdeckung aus Anki) liegt fertig auf `claude/project-thread-ykzdz7` (baut auf F7a, PR 8), PR erst nach Freigabe durch Lucas.
2. Welle 2: F10 Wiederherstellen, F11 Import-Worker.
3. Welle 3: F12 Datenseite, F13 Vorlagen.
4. Welle 4: F14 Abnahme, Opus-Review. Ziel `v0.0.6` (Sicherung, Export, Anki-Import).
5. Optional: K9b (Auth-Variablen Pflicht), Server hat nichts dagegen.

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

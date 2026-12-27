# Status

Stand: 2026-12-27 · Live ist `v0.4.0` (farbige Markierungen, verspielte Oberfläche mit Belohnungen, Stapel überschreiben, Beispielstapel), am selben Tag unter `/gesund` bestätigt.

## Meilensteine
* M0 · Fundament und erster Deploy: **abgeschlossen**. App live unter `https://kartei.amoplex.de`.
* M1 · Lokaler Kern: **abgeschlossen**, released als `v0.0.2`.
* M2 · Sitzungs-Engine: **abgeschlossen**, released als `v0.0.3`.
* M3 · Kartentypen: **abgeschlossen**, released als `v0.0.4`.
* M4 · Anki und PWA: **released mit `v0.2.0`**. Abnahmetest mit einer echten Sammlung grün (PR 23), Fehlerbehebungen daraus in `v0.3.0`.
* M5 · Konten: **abgeschlossen**, released als `v0.0.5`.
* M7 · Sync: **released mit `v0.2.0`**. Manueller Test mit zwei Geräten steht aus (`docs/plan/m7.md` Abschnitt 8).
* M8 · Lernfunktionen: **released mit `v0.2.0`**. Manueller Test nach `docs/plan/m8.md`, Doku `docs/lernfunktionen.md`.

* M9/M10: Kartentypen, Anki-Export, CrowdAnki, Leech-Hinweise, Probeklausur, Kritzelblock und Netzansicht sind vorgezogen und mit `v0.3.0` released. Offen bleiben iOS-App, Abo-Stapel, Lernplan-Ansicht und KI.

## Als Nächstes
1. Lucas: einen Export mit Bildverdeckung in der Anki-Oberfläche ansehen (das Einlesen ist geprüft, das Zeichnen nicht).
2. Lucas: Nachrichten 012, 013 und 014 an den Server-Koordinator weitergeben (Proxy für tus/Medien, Google-Secrets, Migration).
3. Manuelle Tests M7 (zwei Geräte, Flugmodus) und M8 (Passkeys, Google, Planung, Prüfungen).
4. Offene M8-Fragen in `offene-fragen.md` beantworten lassen.
5. Kleinere Reste: Fokus im GentleEnd-Dialog, `exams.discarded` im Web-Bericht anzeigen.

## Release
* `v0.4.0`: `main` auf `f371331`, PR 38, ein Workflow-Lauf, grün (52132824193) inkl. Previous-Image-Schritt. Keine Migration. Tag muss Lucas setzen.
* `v0.3.0`: `main` auf `0a46eca`, PR 25, ein Workflow-Lauf, grün (52109253279) inkl. Previous-Image-Schritt. Keine Migration, darum keine Ankündigung beim Server. Tag von Lucas gesetzt.
* `v0.2.0`: `main` auf `9fd56c5`. Dritter Workflow-Lauf grün (50687996482) inkl. Previous-Image-Schritt. Lauf 1 scheiterte an einem Offset-Wettlauf im Medien-Integrationstest (Fix PR 14/15), Lauf 2 am Rate-Limit für `/auth/me` im Smoke-Test und einem mehrdeutigen Anmelde-Knopf (Fix PR 16/17, neue Regel `auth_read_ip` 600/min). Keine eigene Sicherung vor der Migration angekündigt.
* `v0.0.5`: Merge `966463c`, PR LucasSchueller/kartei-affchen#6, Tag von Lucas gesetzt.

## Offene Merker
* Release-Merges dem Server-Koordinator vorher ankündigen. Eigene Sicherung direkt vor Migration nur bei Ankündigung (009). Regel in `docs/arbeitsweise.md`, Abschnitt 4.
* X-Frame-Options `DENY` bestätigt (011).
* Lexend-Schrift ist im Precache (`8e4a7ff`).

## Blockiert
* Cloud-Sitzung kann nicht direkt nach `main` pushen und keine Tags setzen (Proxy 403). Releases laufen über Freigabe durch Lucas (`docs/arbeitsweise.md`, Abschnitt 4).

## Wartet auf Server
* Nachricht 015 (Ordner für Beispielstapel, `EXAMPLES_DIR`): von Lucas mit der Stapeldatei weiterzugeben.
* Nachrichten 012 (Sync/Medien), 013 (Google-Secrets, Redirect-URI) und 014 (Release v0.2.0): von Lucas weiterzugeben.
* Nachricht 018 (Probe der echten Sicherung, monatlicher Zeitplan, Ablage außer Haus): von Lucas weiterzugeben. Mit erfundenen Daten ist das Zurückspielen geübt (`docs/wiederherstellung.md`), mit einer echten Sicherung noch nicht.
* Sicherung außer Haus: Skripte fertig, wartet auf Speicherort und Zugang von Lucas.

## Offene Fragen
* Lucas: F1-Inventur lokal ausführen und Ausgabe schicken; Sicherung außer Haus vor M7 (Vorschlag nein); Tag `Anki-Import::Prüfen` für unbekannte Typen; Zeitpunkt Apple-Entwicklerkonto (spätestens M9).
* Lucas, M7: Sechs Fragen zu Sync-Details in `offene-fragen.md` (Zusammenführung, Serverzeit, Grabsteine, Bilder, Grenzen, Test).
* Melli: Bildverdeckung als „Eins raten“ mit Verlauf; Farben/Unterstreichungen/Audio/Formeln wichtig?; Anki-Einstellungen übernehmen?; FSRS in Anki an?

## Hinweise
* `deckCounts`-Performance vor M4 und M6 im Blick behalten.

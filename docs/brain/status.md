# Status

Stand: 2026-12-06 · M3 abgeschlossen, released als `v0.0.4`. M4 in Arbeit. M5 Grundlagen inaktiv. Branch `dev`.

## Meilensteine
* M0 · Fundament und erster Deploy: **abgeschlossen**. App live unter `https://kartei.amoplex.de`.
* M1 · Lokaler Kern: **abgeschlossen**, released als `v0.0.2`.
* M2 · Sitzungs-Engine: **abgeschlossen**, released als `v0.0.3` (`01826bf`).
* M3 · Kartentypen: **abgeschlossen**, released als `v0.0.4`. Plan `docs/plan/m3.md`, ADR 0010, C1–C18. Mellis Antworten eingearbeitet, ADR 0013 Lernablauf, ADR 0014 Lerntag.
* M4 · Anki und PWA: **in Arbeit**. PWA-Teil released. Anki-Leser (ADR 0011) ohne UI.
* M5 · Konten: **Grundlagen inaktiv**. K1 Schema, K2 Hasher/Limits, K3a Anmeldedienst, K4 Sicherheit/CSP, K11 Vorlagen. K7 Login-UI ausgeblendet, solange `/gesund` `accounts:false` meldet.

## Als Nächstes (M5)
1. K3b Einladungen, Mail, Konto löschen.
2. K5 Server-Routen (setzt `accounts:true`).
3. K8 Konto-Einstellungen und Admin.
4. K6, K9.
5. Opus-Review M5.

## Release
* `v0.0.4`: Merge `a9121d9`, PR LucasSchueller/kartei-affchen#5, Workflow grün, Tag von Lucas gesetzt. `/gesund` meldet `0.0.4+a9121d9` (Server 009).
* Letzter Release vor `v0.0.4`: `v0.0.3`.

## Offene Merker
* Release-Merges dem Server-Koordinator vorher ankündigen. Eigene Sicherung direkt vor Migration nur bei Ankündigung (009). Regel in `docs/arbeitsweise.md`, Abschnitt 4.
* X-Frame-Options am Proxy auf `DENY` gesetzt, Bestätigung des Servers folgt (009).
* Ältere Clients lehnen Adapter-2-Logs ab. Vor M7 lösen (ADR 0014).
* Lexend-Schrift ist im Precache (`8e4a7ff`, auf `dev`).

## Blockiert
* Cloud-Sitzung kann nicht direkt nach `main` pushen und keine Tags setzen (Proxy 403). Releases laufen über Freigabe durch Lucas (`docs/arbeitsweise.md`, Abschnitt 4).

## Wartet auf Server
* Wiederherstellungstest der Sicherung und Sicherung außer Haus (006, offen).
* X-Frame-Options-Bestätigung (009).

## Offene Fragen
* Lucas: Mailanbieter (vor M5 melden), Zeitpunkt Apple-Entwicklerkonto (spätestens M9). Siehe `offene-fragen.md`.

## Hinweise
* Sync (M7) muss `effectiveLogs` nutzen.
* `deckCounts`-Performance vor M4 und M6 im Blick behalten.

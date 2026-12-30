# Status

Stand: 2026-12-30 · Live ist `v0.7.0` (Kartenart „Ablauf“ mit Ansicht wie im Original, Farbwelten, 1000 Level, Quellen mit Link), am selben Tag unter `/gesund` bestätigt.

## Meilensteine
* M0 · Fundament und erster Deploy: **abgeschlossen**. App live unter `https://kartei.amoplex.de`.
* M1 · Lokaler Kern: **abgeschlossen**, released als `v0.0.2`.
* M2 · Sitzungs-Engine: **abgeschlossen**, released als `v0.0.3`.
* M3 · Kartentypen: **abgeschlossen**, released als `v0.0.4`.
* M4 · Anki und PWA: **released mit `v0.2.0`**. Abnahmetest mit einer echten Sammlung grün (PR 23), Fehlerbehebungen daraus in `v0.3.0`.
* M5 · Konten: **abgeschlossen**, released als `v0.0.5`.
* M7 · Sync: **released mit `v0.2.0`**. Manueller Test mit zwei Geräten steht aus (`docs/plan/m7.md` Abschnitt 8).
* M8 · Lernfunktionen: **released mit `v0.2.0`**. Manueller Test nach `docs/plan/m8.md`, Doku `docs/lernfunktionen.md`.

* M9/M10: Kartentypen, Anki-Export, CrowdAnki, Leech-Hinweise, Probeklausur, Kritzelblock und Netzansicht sind vorgezogen und mit `v0.3.0` released. Android-App und iOS-Projekt sind vorbereitet (ADR 0028, 0033), für iOS fehlt das Apple-Konto. Offen bleiben „Mit Apple anmelden“, Abo-Stapel und KI. Die Lernplan-Ansicht kommt mit `v0.5.0` (ADR 0034).

## Release 0.5.0
PR 35, 40 bis 60, 63 und 65, Freigabe von Lucas am 27.12.2026. Seit dem Update offen:
* Server tauscht `legal_privacy.md`, erstellt den Container neu und prüft `/datenschutz` und die Aufrufe aus 017.
* Tag `v0.5.0` setzt Lucas.
* Skill `lernpaket-erstellen` in Lucas' Konto auf Fassung 1.4 der Anleitung bringen.
* Android-App auf einem echten Gerät testen, auch die Anmeldung über den Browser.
* Konnektor mit dem echten Claude verbinden, das ging vorher nicht.

## Release 0.6.0
PR 61, 62, 64, 68, 69 und 70, Freigabe von Lucas am 28.12.2026. Keine Migration, keine neue Umgebungsvariable. Danach offen:
* Neue Gestaltung auf einem iPhone (Safari) ansehen, geprüft ist sie nur in Chromium.

## Release 0.7.0
PR 73 bis 79, Freigabe von Lucas am 29.12.2026. Keine Migration, keine neue Umgebungsvariable. Enthalten und danach offen:
* Zurück-Geste und Zurück-Taste fragen im Bearbeiten-Blatt nach, bevor Eingaben verloren gehen (`LeaveQuestion.tsx`). In Chromium und WebKitGTK geprüft, die echte Wischgeste auf dem iPhone noch nicht.
* Kartenmenü per Klick und Leertaste (PR 76): Play-Knopf statt „…“, Tags als Pfad, `Kartenart::…` als Etikett, Pfeil für Unterstapel vorn. In Safari noch nicht angesehen.
* Rückmeldungen von Melli vom 29.12.: Die Antwortblase der Bildverdeckung schließt per Tippen und von selbst, 1000 Level (ADR 0024, Nachtrag), Farbwelten (ADR 0041), Kartenart „Ablauf“ (ADR 0042). Keine Migration, keine neue Umgebungsvariable. In Safari noch nicht angesehen.
* „Ablauf“ mit Ansicht wie im Original (ADR 0042, Nachtrag), Claude-Verbindung mit Abläufen, Quellen und Hintergrund (ADR 0029, Nachtrag).
* Den Skill `lernpaket-erstellen` in Lucas' Konto auf Fassung 1.7 der Anleitung bringen, erst dann gibt es Karten vom Typ `flow`.

## In dev, noch nicht live
* Die Android-App holt sich neue Versionen selbst (ADR 0043). Keine Migration, keine neue Umgebungsvariable. Nach dem Release einmal eine neue APK bauen und verteilen, ältere APKs aktualisieren sich nicht. Danach auf einem echten Handy prüfen (`docs/android-app.md`, Punkt 7), das geht erst mit dem übernächsten Release.

## Als Nächstes
1. Lucas: einen Export mit Bildverdeckung in der Anki-Oberfläche ansehen (das Einlesen ist geprüft, das Zeichnen nicht).
2. Lucas: OAuth-Client für Google anlegen und ID und Secret direkt an den Server-Koordinator geben (013).
3. Manuelle Tests M7 (zwei Geräte, Flugmodus) und M8 (Passkeys, Google, Planung, Prüfungen).
4. Offene M8-Fragen in `offene-fragen.md` beantworten lassen.
5. Kleinere Reste: Fokus im GentleEnd-Dialog, `exams.discarded` im Web-Bericht anzeigen.

## Release
* `v0.7.0`: `main` auf `b08a9be`, PR 80, ein Workflow-Lauf, grün (52542267030) inkl. Previous-Image-Schritt. Keine Migration. Tag muss Lucas setzen.
* `v0.6.0`: `main` auf `e874493`, PR 72, ein Workflow-Lauf, grün (52356314017) inkl. Previous-Image-Schritt. Keine Migration. Tag muss Lucas setzen.
* `v0.5.0`: `main` auf `6e32168`, PR 67, ein Workflow-Lauf, grün (52186842361) inkl. Previous-Image-Schritt. Migration `0005_konnektor`. `/mcp` antwortet von außen mit 401 und Metadaten. Tag muss Lucas setzen.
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
* 012, 014 und 015 sind erledigt (016). Von 013 fehlt der OAuth-Client für Google.
* 017, 019 und 022 (Konnektor, Datenschutztext) sind erledigt (023), der Konnektor antwortet von außen richtig.
* Nachricht 024 (Datenschutzerklärung, Abschnitte 2 bis 4 seit dem Sync falsch): von Lucas am 2026-12-28 freigegeben, wartet auf den Austausch und die Rückmeldung des Servers.
* Nachricht 020 (Probe der echten Sicherung, monatlicher Zeitplan, Ablage außer Haus): von Lucas weiterzugeben. Mit erfundenen Daten ist das Zurückspielen geübt (`docs/wiederherstellung.md`), mit einer echten Sicherung noch nicht.
* Sicherung außer Haus: Skripte fertig, wartet auf Speicherort und Zugang von Lucas.
* Noch keine echten Lerndaten (Lucas, 2026-12-27), deshalb vor dem nächsten Update keine eigene Sicherung, nur die nächtliche. Bevor Melli richtig zu lernen beginnt, müssen eine Sicherung vor jedem Update und die Ablage außer Haus stehen.

## Offene Fragen
* Lucas: F1-Inventur lokal ausführen und Ausgabe schicken; Sicherung außer Haus vor M7 (Vorschlag nein); Tag `Anki-Import::Prüfen` für unbekannte Typen; Zeitpunkt Apple-Entwicklerkonto (spätestens M9).
* Lucas, M7: Serverzeit für `ReviewLog.at` (Empfehlung nein) und der Test mit zwei Geräten, siehe `offene-fragen.md`. Die übrigen vier Fragen sind beantwortet.
* Melli: Bildverdeckung als „Eins raten“ mit Verlauf; Farben/Unterstreichungen/Audio/Formeln wichtig?; Anki-Einstellungen übernehmen?; FSRS in Anki an?

## Hinweise
* `deckCounts`-Performance vor M4 und M6 im Blick behalten.

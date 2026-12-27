# Meilensteine

Feinplanung der Ausbaustufen aus `docs/konzept.md` Abschnitt 11. Jeder Meilenstein endet mit einem Stand, der live laufen kann. Abschlusskriterien sind verbindlich, die Aufgabenlisten sind Vorschläge, die der Koordinator in Aufträge zerlegt.

Spalte „Server“ nennt, was der Server-Koordinator liefern muss (Nachricht nach `docs/arbeitsweise.md` Abschnitt 6 rechtzeitig vorher schicken). Spalte „Opus“ nennt Teile, die nach `docs/arbeitsweise.md` Abschnitt 2 an `architect` oder einen Opus-Review gehen.

## Übersicht

| Nr. | Name                        | Ausbaustufe | Kern                                                                                 |
| --- | --------------------------- | ----------- | ------------------------------------------------------------------------------------ |
| M0  | Fundament und erster Deploy | v0.1        | Monorepo, CI, Image, `/gesund`, Postgres, live auf `kartei.amoplex.de`               |
| M1  | Lokaler Kern                | v0.1        | Datenmodell, lokale Datenbank, Stapelbaum, Presets, Basis-Karte, FSRS                |
| M2  | Sitzungs-Engine             | v0.1        | drei Achsen, Fehlerrunden, Wiederaufnahme, Bewertungsschemata                        |
| M3  | Kartentypen                 | v0.1        | Lückentext, Bildverdeckung, Single/Multiple Choice, Quellen, Kern/Vertiefung         |
| M4  | Formate und Offline         | v0.1        | `.lernpaket`, Anki-Import, PWA installierbar, lokales Backup                         |
| M5  | Konten                      | v0.1        | Login, Einladungen, Sitzungen, Schutz gegen Passwort-Raten, Konto löschen            |
| M6  | Pilot v0.1                  | v0.1        | Melli lernt eine Woche mit der App, ihre Anki-Sammlung ist importiert                |
| M7  | Sync                        | v0.2        | Protokoll, Medien-Upload, Wiederherstellung vom Gerät                                |
| M8  | Lernfunktionen v0.2         | v0.2        | Passkeys, Google, Glossar, Verknüpfungen, Freitext, Statistik, Prüfungen, Dienstplan |
| M9  | iOS-App                     | v0.3        | Capacitor, TestFlight, Erinnerungen, Pencil, weitere Kartentypen, Anki-Export        |
| M10 | Teilen und Ausbau           | v1.0        | Abo-Stapel, CrowdAnki, Probeklausur, Lernplan, KI optional                           |

---

## M0 · Fundament und erster Deploy

**Ziel:** Jeder weitere Schritt kann sicher live gehen.

Aufgaben

- pnpm-Workspaces, Turborepo, TypeScript strict, ESLint, Prettier, Vitest, Playwright
- Paketgerüst nach Konzept Abschnitt 10 (leere Pakete mit Build und Test)
- `apps/server` mit Hono: liefert die gebaute Web-App aus, `/gesund`, Konfiguration aus Umgebung mit `_FILE`-Unterstützung, Vertrauen in `X-Forwarded-For` nur von `TRUSTED_PROXIES`
- `packages/db`: Drizzle, Migrationen beim Start mit Advisory-Lock, Anlage der Laufzeit-Rolle `kartei_app`, RLS-Grundgerüst
- `apps/web`: React-Shell mit i18n (Deutsch), Startseite „Kartei-Äffchen“, Service Worker
- Dockerfile (mehrstufig, kleines Laufzeit-Image), `docker/compose.dev.yaml` mit Postgres und Mailpit
- GitHub-Actions-Workflow nach Konzept 9.8: ein Job, nur bei Push auf `main` und manuell, `paths-ignore` für Doku, Caches, Tests, Migrationstest, Image bauen, Smoke-Test, Push nach ghcr.io nur bei Grün und nur auf `main`
- Branch `dev` anlegen, lokales Skript `pnpm verify` für die komplette Prüfung vor einem Release (Lint, Typprüfung, alle Tests, Migrationstest, optional Docker-Build und Smoke-Test)
- ADR-Vorlage nutzen für Entscheidungen zu Werkzeugen

Server

- Nachricht 002: Container nach `docker/compose.example.yaml` anlegen, Proxy für `kartei.amoplex.de`, Secrets, Watchtower, Sichtbarkeit des ghcr-Pakets. Rückmeldung: `TRUSTED_PROXIES`-Wert, ob `/gesund` von außen erreichbar ist.

Opus

- Review des Workflows und der Migrations-Mechanik vor dem ersten Merge nach `main`

Abschlusskriterien

- Push auf `main` erzeugt nach grünen Tests ein Image, der Server zieht es, `https://kartei.amoplex.de/gesund` meldet Datenbank erreichbar
- ein absichtlich roter Test verhindert das Image (einmal per manuellem Lauf auf einem Test-Branch geprüft, ohne Push des Images)
- Release `v0.0.1` über `dev` → `main` nach dem Ablauf in `docs/arbeitsweise.md` Abschnitt 4
- `docs/betrieb.md` stimmt mit dem tatsächlichen Setup überein

## M1 · Lokaler Kern

**Ziel:** Stapel und Basis-Karten lokal anlegen und mit FSRS lernen, ganz ohne Server.

Aufgaben

- `packages/core`: Zod-Schemas für alle Entitäten aus Konzept Abschnitt 5, UUIDv7, Preset-Vererbung
- `packages/storage-dexie`: Repository-Schnittstelle und Umsetzung, Migrationen der lokalen Datenbank
- `packages/scheduler`: Adapter für `ts-fsrs`, deterministische Intervallstreuung, Neuberechnung aus Protokollen, Tageslimits
- `packages/card-types`: Plugin-Registry und Kartentyp „Basis“
- `packages/content`: Markdown-Erweiterungen und Renderer (Grundgerüst)
- Oberfläche: Stapelbaum mit Farben und Ziehen zum Sortieren, Kartenliste, Editor für Basis-Karten, einfache Lernansicht

Opus

- Plan für Datenmodell und Neuberechnung des FSRS-Zustands aus Protokollen (wird in M7 entscheidend)

Abschlusskriterien

- Stapel anlegen, verschachteln, Karten anlegen, lernen, App schließen, Daten sind nach Neustart da
- Kartenzustand aus Protokollen neu berechnet ergibt denselben Zustand wie beim Lernen (Test)

## M2 · Sitzungs-Engine

**Ziel:** Mellis wichtigster Wunsch, Lernsitzungen nach Konzept 4.2.

Aufgaben

- `packages/session`: Auswahl, Reihenfolge (fest, zufällig, verschachtelt, nach Fälligkeit), Unterstapel nacheinander oder gemischt, Umgang mit Fehlern (Ende des Durchgangs, nach N Karten, Lernschritte, gar nicht), Höchstzahl Runden, Wiederaufnahme, „zählt für FSRS“
- Bewertungsschemata 2 Tasten, 4 Tasten, 5 Stufen Sicherheit
- Einstellungsoberfläche für Presets mit Vererbung und Überschreiben pro Stapel
- Rückgängig für die letzte Bewertung

Opus

- Review der Session-Engine gegen alle Randfälle

Abschlusskriterien

- Abnahmeszenarien 1 bis 5 aus Konzept Abschnitt 12 laufen als Tests

## M3 · Kartentypen

**Ziel:** Die Kartentypen für v0.1.

Aufgaben

- Lückentext (eine Karte pro Lücke oder alle in einer)
- Bildverdeckung mit Konva: Editor (Rechteck, Ellipse, Vieleck, Gruppen, Antworttext), Modi „Erkunden“, „Eins raten, alle verdeckt“, „Eins raten, Rest sichtbar“, Markierung einzelner Felder, Zoom und Touch
- Single und Multiple Choice mit Verneinung, Erklärung pro Option, Mischen
- Quellen und Belege, Ebene Kern/Vertiefung, Anzeige nach dem Aufdecken
- Medienablage lokal mit WebP-Verkleinerung und SHA-256-Namen

Abschlusskriterien

- Abnahmeszenario 6 läuft als Test
- Bildverdeckung auf iPad-Viewport per Playwright geprüft

## M4 · Formate und Offline

**Ziel:** Daten rein und raus, App offline installierbar.

Aufgaben

- `packages/format`: Zod-Schema des `.lernpaket`, JSON-Schema-Export, Import idempotent über `id` und `externalId`, Export mit und ohne Lernstand, Migrationen des Formats
- `packages/anki`: Import im Web Worker für `collection.anki21b` (zstd, Attrappe `collection.anki2` erkennen), `collection.anki21`, `collection.anki2`, Medienliste JSON und Protobuf, `.colpkg`, Abbildung von Notiztypen und Bildverdeckung, Erhalt der Lernhistorie
- Skript, das Anki-Testpakete aller Varianten aus selbst geschriebenen Inhalten erzeugt (keine echten Daten im Repo)
- PWA: Installierbarkeit, Hinweis bei Nutzung im Safari-Tab, `navigator.storage.persist()`, Update erst nach der laufenden Sitzung
- Lokales Backup und Export als Datei

Opus

- Plan für das Anki-Mapping (Notiztypen, Bildverdeckung, Historie)

Abschlusskriterien

- Abnahmeszenario 7 läuft als Test
- alle erzeugten Anki-Varianten importieren fehlerfrei
- lokal mit `ANKI_PRIVATE_FIXTURE` geprüft: Mellis Sammlung importiert vollständig (Ergebnis nur als Zahlen im Journal, keine Inhalte)

## M5 · Konten

**Ziel:** Melli und die Freundesgruppe melden sich am eigenen Server an.

Aufgaben

- `packages/auth` mit Better Auth: E-Mail und Passwort, Argon2id, Sitzungen in Postgres, Abmelden auf allen Geräten
- Einladungen (gebunden an Mailadresse, 7 Tage, einmalig), Admin-Bereich mit kopierbaren Einladungs- und Reset-Links, solange `SMTP_URL` leer ist
- Rate Limits pro IP und Konto, Sperrzeit mit wachsender Dauer
- Konto löschen inklusive Medien, Datenschutzerklärung und Impressum als Seiten
- Login-Oberfläche, Einstellungen „Konto“

Server

- Nachricht: neue Umgebungsvariablen und Secrets, Bestätigung `TRUSTED_PROXIES`

Opus

- Architekt plant Auth-Integration, Opus-Review vor dem Merge

Abschlusskriterien

- Abnahmeszenario 13 läuft als Test
- Lucas kann Melli einladen, Melli kann sich auf iPhone und iPad anmelden

## M6 · Pilot v0.1

**Ziel:** Melli lernt eine Woche ausschließlich mit der App.

Aufgaben

- Mellis Anki-Sammlung auf ihrem Gerät importieren (lokal, ohne Upload ins Repo)
- Fehler aus dem Pilot beheben, Rückmeldungen in `offene-fragen.md` und als Aufgaben erfassen
- Opus-Review des gesamten v0.1-Stands, Tag `v0.1.0`

Abschlusskriterien

- eine Woche Nutzung ohne Datenverlust
- Rückmeldung von Melli im Journal (Zusammenfassung, keine Lerninhalte)

## M7 · Sync

**Ziel:** Mehrere Geräte pro Konto, robust gegen Ausfälle.

Aufgaben

- `packages/sync-protocol`: HLC, Zusammenführung pro Feld, Nachrichtenformate, Protokollversion
- Server: `/api/sync/push`, `/api/sync/pull`, `server_seq`, `instance_id`, RLS für alle Tabellen
- `packages/sync-client`: Ausgangswarteschlange, Abgleich-Auslöser, Wiederholung mit wachsender Wartezeit, Wiederherstellung vom Gerät
- Medien: `/api/media/missing`, tus-Upload, Abruf mit Cache, Aufräumjob

Server

- Nachricht: Proxy-Einstellungen für tus (PATCH, HEAD, Größe, Timeouts), Sicherung und Rückspielen einmal gemeinsam testen

Opus

- Architekt entwirft Protokoll und Datenbankschema als ADR vor der Umsetzung, Opus-Review jedes Sync-Merges

Abschlusskriterien

- Abnahmeszenarien 8 bis 12 laufen als Tests
- ein echter Test mit zwei Geräten und Flugmodus

## M8 · Lernfunktionen v0.2

Aufgaben: Passkeys, Login mit Google (Einladungspflicht beachten), Glossar mit Popups und Auto-Verlinkung, Verknüpfungen mit Rückverweisen, Freitext- und Erklärkarten, Statistik, Prüfungstermine, Dienstplan-Budget, Pomodoro.

Server: `apple-app-site-association` durchreichen, Google-Secrets. Abschluss: Tag `v0.2.0`.

Plan und Aufträge: [`docs/plan/m8.md`](plan/m8.md). Nutzerdoku: [`docs/lernfunktionen.md`](lernfunktionen.md).

**Abschlusskriterien (manueller Test, Lucas, nach Release):**

- Mit Passkey auf Laptop und iPhone anmelden, Google verknüpfen und damit anmelden.
- Ein Glossar mit drei Begriffen anlegen, Auto-Verlinkung „erstes Vorkommen“ einschalten, eine Karte lernen und das Popup öffnen.
- Zwei Notizen verknüpfen, eine nicht wissen, die andere kommt in der Fehlerrunde.
- Eine Prüfung in 7 Tagen anlegen, Tag „Wenig Zeit“ setzen, Sitzung starten.

## M9 · iOS-App (v0.3)

Vorgezogen (2026-12-25): Pfeilketten- und Steckbrief-Karten, Kritzelblock, Anki-Export, Leech-Hinweise.

Voraussetzung: Apple-Entwicklerkonto (Lucas).

Aufgaben: Capacitor-Hülle, natives SQLite hinter der Repository-Schnittstelle, lokale Erinnerungen, Passkeys mit Associated Domains, Kritzelblock mit Pencil, Pfeilketten- und Steckbrief-Karten, Sprachaufnahme, Anki-Export, Leech-Hinweise, „Mit Apple anmelden“, Verteilung über TestFlight.

## M10 · Teilen und Ausbau (v1.0)

Vorgezogen (2026-12-25): CrowdAnki, Probeklausur, Netzansicht der Verknüpfungen, einzelne Stapel als Datei teilen. Der Abgleich neuer Fassungen mit eigenen Änderungen ist umgesetzt (ADR 0036), er ist die Grundlage für Abo-Stapel.

Aufgaben: Abo-Stapel (Veröffentlichen und Einladen), CrowdAnki-Import und -Export, Probeklausur, Lernplan-Ansicht, Netzansicht der Verknüpfungen, optionale KI-Module.

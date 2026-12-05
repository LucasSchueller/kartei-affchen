# Changelog

Alle nennenswerten Änderungen, gegliedert nach Versionen (SemVer). Einträge entstehen aus den Conventional Commits.

## 0.0.2 · 2026-12-05

Meilenstein M1 (Lokaler Kern): Stapel und Basis-Karten lokal anlegen und mit FSRS lernen, ganz ohne Server.

### Features

- `packages/core`: Zod-Schemas aller Entitäten, UUIDv7 und deterministische Karten-IDs (UUIDv5), Stapelbaum mit fraktionalen Positionen, Preset-Vererbung, Repository-Schnittstellen mit Vertragstests.
- `packages/scheduler`: FSRS-6 über `ts-fsrs`, deterministische Neuberechnung des Kartenzustands aus Protokollen, Lerntag mit Zeitzone und Tagesbeginn, Tageslimits pro Teilbaum.
- `packages/storage-dexie`: lokale Datenbank (IndexedDB) mit Migrationen, Transaktionen und Live-Abfragen.
- `packages/card-types`: Plugin-Registry und Kartentyp „Basis“ mit optionaler Umkehrkarte.
- `packages/content`: Markdown-Renderer mit Kästen, Medienverweisen und XSS-Bereinigung.
- Web-App: Stapelbaum mit Farben, Verschachteln und Sortieren per Ziehen und Tastatur, Kartenliste mit Editor, Lernansicht mit Bewertung, Anzeige fällig/neu.

### Qualität

- Protokolle gehen nie verloren, auch bei zwei offenen Tabs.
- E2E-Test: Daten und Lernstand überstehen das Schließen und Neuöffnen des Browsers.
- Lint-Regeln gegen fest eingetragene Oberflächentexte und für React-Hooks.

## 0.0.1 · 2026-12-05

Erster Release, Meilenstein M0 (Fundament und erster Deploy).

### Features

- Monorepo mit pnpm-Workspaces, Turborepo, TypeScript strict, ESLint, Prettier, Vitest und Playwright, Paketgerüst nach Konzept Abschnitt 10.
- `packages/db`: Drizzle mit `pg`, Migrationen beim Start mit Advisory-Lock, Anlage der Laufzeit-Rolle `kartei_app`, RLS-Grundgerüst.
- `apps/server`: Hono-Server mit Konfiguration aus Umgebung (`_FILE`), `TRUSTED_PROXIES`, `/gesund`, Auslieferung der Web-App mit SPA-Fallback und Cache-Headern.
- `apps/web`: React-Shell mit i18n (Deutsch), Startseite und Service Worker.

### Betrieb

- Mehrstufiges Dockerfile (`node:26-trixie-slim`, `USER node`, Healthcheck), `docker/compose.dev.yaml`, `docker/compose.ci.yaml`.
- `pnpm verify` und `pnpm smoke` für die lokale Prüfung vor einem Release.
- Release-Workflow für GitHub Actions: Tests, Image, Smoke-Test, Push nach `ghcr.io/lucasschueller/kartei-affchen` nur auf `main`.

### Dokumentation

- ADR 0001 bis 0004 (Werkzeuge, Migrationen, Server-Konfiguration, CI und Release).

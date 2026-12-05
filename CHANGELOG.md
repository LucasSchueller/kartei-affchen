# Changelog

Alle nennenswerten Änderungen, gegliedert nach Versionen (SemVer). Einträge entstehen aus den Conventional Commits.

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

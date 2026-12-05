# Kartei-Äffchen

Modulare, stark konfigurierbare Karteikarten-App als Alternative zu Anki. Läuft offline als Web-App auf Laptop, iPhone und iPad, gleicht über ein eigenes Backend zwischen Geräten ab und liest Anki-Stapel ein.

- Spezifikation: [`docs/konzept.md`](docs/konzept.md)
- Betrieb: [`docs/betrieb.md`](docs/betrieb.md)
- Anweisungen für Coding-Agenten: [`CLAUDE.md`](CLAUDE.md), [`docs/arbeitsweise.md`](docs/arbeitsweise.md)
- Meilensteine: [`docs/meilensteine.md`](docs/meilensteine.md)
- Projektgedächtnis: [`docs/brain/`](docs/brain/README.md)

Status: Planung abgeschlossen, Umsetzung von v0.1 startet.

## Entwicklung

Voraussetzungen: Node.js 22 (`.nvmrc`) und pnpm 10 (`corepack enable`).

```sh
pnpm install          # Abhängigkeiten installieren
pnpm build            # alle Pakete bauen (Turborepo)
pnpm lint             # ESLint
pnpm typecheck        # TypeScript strict
pnpm test             # Unit-Tests (Vitest)
pnpm test:integration # Integrationstests, brauchen Postgres über DATABASE_URL / DATABASE_MIGRATION_URL
pnpm test:e2e         # Playwright (Chromium)
pnpm format           # Prettier schreiben
pnpm format:check     # Prettier prüfen
```

Struktur: `apps/` (web, server) und `packages/` (Fachlogik, siehe Konzept Abschnitt 10).

Hinweis: Die Pakete teilen `tsconfig.base.json` (Node, ohne DOM). `apps/web` bekommt später eine eigene `tsconfig` mit DOM, JSX und Bundler-Auflösung.

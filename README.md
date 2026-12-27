# Kartei-Äffchen

Modulare, stark konfigurierbare Karteikarten-App als Alternative zu Anki. Läuft offline als Web-App auf Laptop, iPhone und iPad, gleicht über ein eigenes Backend zwischen Geräten ab und liest Anki-Stapel ein.

- Spezifikation: [`docs/konzept.md`](docs/konzept.md)
- Betrieb: [`docs/betrieb.md`](docs/betrieb.md)
- Anweisungen für Coding-Agenten: [`CLAUDE.md`](CLAUDE.md), [`docs/arbeitsweise.md`](docs/arbeitsweise.md)
- Lernstapel erzeugen (Anleitung für Agenten): [`docs/format/stapel-erstellen.md`](docs/format/stapel-erstellen.md)
- Meilensteine: [`docs/meilensteine.md`](docs/meilensteine.md)
- Projektgedächtnis: [`docs/brain/`](docs/brain/README.md)

Status: Die App ist live, Änderungen je Version stehen im [`CHANGELOG.md`](CHANGELOG.md), der aktuelle Stand in [`docs/brain/status.md`](docs/brain/status.md).

## Entwicklung

Voraussetzungen: Node.js 26 (`.nvmrc`, lokal genügt 22 ab 22.22.2) und pnpm 10 (Version in `package.json` unter `packageManager`; Corepack gehört seit Node 25 nicht mehr zu Node, dann `npm install -g pnpm@10`).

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

Lokale Datenbank und Prüfung (Docker nötig):

```sh
docker compose -f docker/compose.dev.yaml up -d --wait   # Postgres 18 (127.0.0.1:54329) und Mailpit (Web 127.0.0.1:8025)
export TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:54329/postgres
pnpm test:integration
pnpm verify           # alles wie im Release: Lint bis E2E, Image bauen, Smoke-Test gegen das Image
pnpm verify --no-docker   # ohne Image und Smoke-Test (meldet das am Ende deutlich)
pnpm smoke            # nur Image bauen und Smoke-Test
```

Struktur: `apps/` (web, server) und `packages/` (Fachlogik, siehe Konzept Abschnitt 10).

Hinweis: Die Pakete teilen `tsconfig.base.json` (Node, ohne DOM). `apps/web` hat eine eigene `tsconfig.json`.

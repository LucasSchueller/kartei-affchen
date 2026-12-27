# 0004 · CI, Release, lokale Prüfung und Ablage der Betriebsdateien

Status: angenommen
Datum: 2026-12-05
Betrifft: `.github/workflows/`, `docker/`, `scripts/`, `e2e/`, Konzept 9.8, `docs/arbeitsweise.md` Abschnitt 4

## Kontext

Ein einziger Workflow (für die iPhone-App kommt mit ADR 0033 ein zweiter dazu, der nur von Hand startet), nur bei Push auf `main` und manuell, ein Job, Caches, Push des Images nur bei Grün auf `main`. Lokal muss dieselbe Prüfung mit einem Befehl laufen. In M0 gibt es noch keine Login-Seite.

## Entscheidung

**Dateien.**

| Datei                           | Zweck                                                                                                                                                                                                                              |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.nvmrc`                        | `26` (0001)                                                                                                                                                                                                                        |
| `docker/Dockerfile`             | mehrstufig: `deps` (`pnpm fetch`), `build`, `runtime`                                                                                                                                                                              |
| `.dockerignore`                 | `node_modules`, `**/dist`, `.git`, `.turbo`, `docs`, `private`, `secrets`, Test-Ausgaben                                                                                                                                           |
| `docker/compose.dev.yaml`       | `db` (`postgres:18`, `127.0.0.1:54329`, DB `kartei_dev`, Benutzer `postgres`/`postgres`, Volume auf `/var/lib/postgresql`) und `mailpit` (`127.0.0.1:8025`, SMTP `1025`), kein App-Container                                       |
| `docker/compose.ci.yaml`        | `app` (Image aus `${APP_IMAGE:-kartei-affchen:local}`, `127.0.0.1:3000`) und `db` (`postgres:18`, `tmpfs` auf `/var/lib/postgresql`). Secrets über Compose-`secrets` mit Quelle `environment`, damit der `_FILE`-Weg getestet wird |
| `docker/compose.example.yaml`   | Beispiel für den Server (bleibt)                                                                                                                                                                                                   |
| `apps/server/.env.example`      | Werte für `pnpm dev` gegen `compose.dev.yaml`, geladen mit `node --env-file-if-exists=.env`                                                                                                                                        |
| `scripts/verify.sh`             | komplette lokale Prüfung (`pnpm verify`)                                                                                                                                                                                           |
| `scripts/smoke.sh`              | Image bauen oder übernehmen, Compose starten, E2E, aufräumen (`pnpm smoke`)                                                                                                                                                        |
| `e2e/smoke.spec.ts`             | Playwright-Smoke-Test (Wurzel-`playwright.config.ts`, nur Chromium, `baseURL` aus `E2E_BASE_URL`, Standard `http://127.0.0.1:3000`)                                                                                                |
| `.github/workflows/release.yml` | der einzige Workflow                                                                                                                                                                                                               |

**Dockerfile.** `deps`: `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` kopieren, pnpm installieren, `pnpm fetch` mit `--mount=type=cache,target=/pnpm/store`. `build`: Quellen kopieren, `pnpm install --offline --frozen-lockfile`, Build, `pnpm deploy` nach `/out`, Web-App nach `/out/public`. `runtime`: `node:26-trixie-slim`, `/data/media` anlegen und `node` gehören lassen (neue benannte Volumes übernehmen das), `COPY --chown=node:node /out /app`, `USER node`, `EXPOSE 3000`, `HEALTHCHECK CMD ["node","dist/healthcheck.js"]`, zuletzt `ARG APP_VERSION`/`APP_REVISION`, `ENV`, Labels, `CMD ["node","dist/index.js"]`.

**`scripts/smoke.sh [--image <ref>]`.** Ohne `--image` baut es `kartei-affchen:local` mit `APP_VERSION=<version>+<sha7>`. Erzeugt zufällige Passwörter (`openssl rand -hex 16`) als Umgebungsvariablen, startet `docker compose -p kartei-smoke -f docker/compose.ci.yaml up -d --wait --wait-timeout 120`, führt `pnpm test:e2e` mit `E2E_BASE_URL` und `E2E_EXPECT_VERSION` aus, startet danach `app` einmal neu (zweiter Migrationslauf muss gelingen) und prüft `/gesund` erneut. Bei Fehler `docker compose logs`, immer `down -v` per `trap`.

**Smoke-Test (`e2e/smoke.spec.ts`).** `/gesund` liefert 200, `status` und `database` sind `"ok"`, `version` gleich `E2E_EXPECT_VERSION` (falls gesetzt). Startseite: `<html lang="de">`, Überschrift „Kartei-Äffchen“, keine Konsolenfehler, Service Worker wird aktiv (`navigator.serviceWorker.ready` innerhalb 10 s). `/irgendein/pfad` liefert die Startseite, `/assets/fehlt.js` liefert 404, `/api/fehlt` liefert 404 JSON, Cache-Header von `index.html` und einer Datei unter `/assets/` nach 0003. Ab M5 kommt die Login-Seite dazu.

**`pnpm verify` (`scripts/verify.sh [--no-docker]`),** bricht beim ersten Fehler ab:

1. `pnpm install --frozen-lockfile`
2. `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`
3. Postgres: ist `TEST_DATABASE_URL` nicht gesetzt, `docker compose -f docker/compose.dev.yaml up -d --wait db`
4. `pnpm test:integration` (enthält die Migrationstests aus 0002)
5. `pnpm build`
6. `scripts/smoke.sh`. Mit `--no-docker` entfällt der Schritt, am Ende steht dann deutlich „Smoke-Test NICHT gelaufen“. Fehlt Docker ohne diesen Schalter, endet `verify` mit Fehler.

**Workflow `release.yml`.**

```yaml
on:
  push: { branches: [main], paths-ignore: ['docs/**', '**/*.md', '.claude/**'] }
  workflow_dispatch:
concurrency: { group: release-${{ github.ref }}, cancel-in-progress: true }
permissions: { contents: read, packages: write }
```

Ein Job `release` auf `ubuntu-24.04`, `timeout-minutes: 30`, Service `postgres:18` (Port 5432, Passwort `postgres`, Health-Optionen mit `pg_isready`), `TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/postgres`. Schritte:

1. `actions/checkout` mit `fetch-depth: 0` (Tags für den Migrationstest).
2. `pnpm/action-setup` (Version aus `packageManager`), `actions/setup-node` mit `node-version-file: .nvmrc` und `cache: pnpm`.
3. `pnpm install --frozen-lockfile`.
4. Version ermitteln: `VERSION` aus `package.json`, `SHA7`. Nur bei Push auf `main`: zeigt ein Tag `v$VERSION` auf einen anderen Commit als `HEAD`, schlägt der Lauf fehl (Version nicht erhöht).
5. `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:integration`, je ein eigener Schritt.
6. `docker/setup-buildx-action`, `docker/build-push-action` mit `file: docker/Dockerfile`, `load: true`, `push: false`, Tag `kartei-affchen:ci`, Build-Args `APP_VERSION=$VERSION+$SHA7`, `APP_REVISION=$GITHUB_SHA`, `cache-from/to: type=gha,mode=max`.
7. Playwright: `~/.cache/ms-playwright` per `actions/cache` (Schlüssel: Playwright-Version), `pnpm exec playwright install --with-deps chromium`.
8. `scripts/smoke.sh --image kartei-affchen:ci`.
9. Nur wenn `github.event_name == 'push' && github.ref == 'refs/heads/main'`: `docker/login-action` für `ghcr.io` mit `GITHUB_TOKEN`, dann `docker tag` und `docker push` für `sha-$SHA7`, `$VERSION` und zuletzt `latest` (Watchtower sieht das neue Image erst, wenn alle Tags da sind). Gepusht wird genau das getestete Image.

`workflow_dispatch` läuft auf jedem gewählten Branch bis Schritt 8 und pusht nie, auch nicht auf `main`. Turbo-Remote-Cache gibt es nicht.

## Alternativen

- Mehrere Jobs (Test, Build, Push): doppeltes Setup und mehr Actions-Zeit.
- Image nach dem Smoke-Test neu bauen und pushen: wäre aus dem Cache schnell, aber nicht bitgleich mit dem getesteten Image.
- Versions-Tag aus dem Git-Tag statt aus `package.json`: hängt davon ab, dass der Tag vor dem Workflow-Start auf GitHub liegt.
- E2E gegen `vite preview` statt gegen das Image: prüft weder Server noch Migrationen.

## Folgen

- Release-Ablauf: `version` in `package.json` setzen, `CHANGELOG.md`, Merge nach `main`, Tag `vX.Y.Z`, `git push --follow-tags`. Ein Push auf `main` ohne Versionssprung scheitert, sobald der alte Tag existiert.
- `/gesund` zeigt nach dem Deploy `X.Y.Z+<sha7>`, damit lässt sich Schritt 5 des Release-Ablaufs prüfen.
- Das ghcr-Paket wird über das Label `org.opencontainers.image.source` mit dem Repo verknüpft. Sichtbarkeit setzt Lucas nach dem ersten Push.

## Nachtrag 2026-12-06 (M5, K9): Rückwärtsprüfung und Konten im Smoke-Test

- `scripts/smoke.sh --previous-image <ref>` startet nach dem Lauf mit dem neuen Image das vorige Image gegen dieselbe Datenbank (nur `APP_IMAGE` wechselt, Compose erstellt `app` neu) und verlangt `/gesund` mit `"database":"ok"` (Konzept Abschnitt 12, Szenario 14). Das Release mit der Migration muss also für den Rollback taugen, bevor es live geht.
- Im Workflow ergänzt ein Schritt „Vorige Version ermitteln“ die Variable `PREVIOUS_IMAGE`: der höchste Tag `v*` außer dem der aktuellen Version, Image `ghcr.io/lucasschueller/kartei-affchen:<Version>`. Das Paket ist öffentlich, der Pull braucht keine Anmeldung. Gibt es keinen früheren Tag, entfällt die Prüfung. Scheitert der Pull, scheitert der Lauf (kein stilles Überspringen).
- Der Smoke-Test läuft mit `ACCOUNTS_ENABLED=true`, `BASE_URL=http://localhost:3000` und `ADMIN_EMAILS=admin@example.test` und wird gegen `http://localhost:3000` gefahren (Origin muss zu `BASE_URL` passen). Den ersten Admin legt der Test wie der Betreiber per `docker exec … cli.js invite` an; `e2e/konten.spec.ts` spielt den Kontenablauf im Browser durch.
- Der frühere Smoke-Check „ohne `ACCOUNTS_ENABLED` antwortet `/api/auth/me` mit 503“ entfällt im Image-Lauf, weil das Image mit eingeschalteten Konten läuft. Der Schalter bleibt durch die Server-Tests abgedeckt (`apps/server`).
- Lokal ohne ghcr-Zugang: das vorige Image aus dem Tag bauen (`git worktree add <ordner> v0.0.4`, `docker build -f docker/Dockerfile …`) und als `--previous-image` übergeben.

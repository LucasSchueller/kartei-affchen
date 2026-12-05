# 0001 · Werkzeuge und Laufzeit

Status: angenommen
Datum: 2026-12-05
Betrifft: Repo-Wurzel, `docker/`, `packages/db`, `apps/server`, Konzept 8, 9.8

## Kontext

Konzept 8 nennt „Node.js (aktuelle LTS)“, Postgres mit Drizzle und Integrationstests gegen echtes Postgres, ohne Versionen, Treiber oder Image festzulegen. Lokal läuft Node 22, CI und Image sollen die aktuelle LTS nutzen. Geprüft am 2026-12-05: Node 26 ist seit 2026-10-28 Active LTS (26.14.0), Node 22 ist Maintenance bis 2027-04-30. Das Image `node:26-trixie-slim` enthält weder Corepack (ab Node 25 nicht mehr gebündelt) noch `wget` oder `curl`. `postgres:18` speichert Daten unter `/var/lib/postgresql/18/docker` und startet nicht, wenn ein Volume auf `/var/lib/postgresql/data` liegt (ausprobiert).

## Entscheidung

**Node.** Image und CI nutzen Node 26 (`.nvmrc`: `26`, CI liest die Datei). `engines.node` bleibt `>=22.12`, `@types/node` bleibt auf `^22`, damit die Typprüfung APIs ablehnt, die es lokal nicht gibt. Lokal (22) und CI (26) prüfen so beide Versionen ohne Matrix. pnpm kommt über das Feld `packageManager`, im Image per `npm install -g pnpm@<version aus packageManager>`.

**Laufzeit-Image.** `node:26-trixie-slim` (glibc, damit spätere native Module wie Argon2 vorgefertigte Binärdateien finden), Benutzer `node` (uid 1000), `NODE_ENV=production`, `NODE_OPTIONS=--max-old-space-size=512` (Grenze 768 MB). Kein Shell-Werkzeug nachinstallieren: der Healthcheck ist ein Node-Skript (`node dist/healthcheck.js`, siehe 0003). Nur `linux/amd64`.

**Build.** Pakete bauen wie im Gerüst mit `tsc` nach `dist/`. Das Image entsteht mehrstufig (Details in 0004): `pnpm fetch` mit Cache-Mount, `pnpm install --offline --frozen-lockfile`, `turbo run build --filter=@kartei/server... --filter=@kartei/web`, dann `pnpm --filter @kartei/server deploy --prod --legacy /out` (ausprobiert: pnpm 10 verlangt sonst `inject-workspace-packages`). Workspace-Pakete, die der Server zur Laufzeit braucht, stehen dort als `dependencies` und haben `files: ["dist"]` (bei `@kartei/db` zusätzlich `migrations`). Die gebaute Web-App liegt im Image unter `/app/public`.

**Postgres-Treiber.** `pg` (node-postgres) mit `drizzle-orm/node-postgres`. Gründe: ausgereift, von Drizzle, drizzle-kit und Better Auth gleich gut unterstützt, eindeutige Trennung von Pool und Einzelverbindung (für Advisory-Lock und `set_config` pro Transaktion). Laufzeit-Pool höchstens 10 Verbindungen (`max_connections` 30), fest im Code.

**Postgres-Version.** `postgres:18` überall (Server, `compose.dev.yaml`, `compose.ci.yaml`, CI-Service). Volume immer auf `/var/lib/postgresql`, nie auf `/var/lib/postgresql/data`.

**Integrationstests.** Dateien `*.integration.test.ts`, Befehl `pnpm test:integration`. Verbindung über `TEST_DATABASE_URL` (Superuser, Wartungsdatenbank), Standard `postgres://postgres:postgres@127.0.0.1:54329/postgres` (= `docker/compose.dev.yaml`). Bewusst nicht `DATABASE_URL`, damit Tests nie versehentlich eine echte Datenbank treffen. Ein Helfer in `packages/db/src/testing.ts` verweigert Hosts außer `127.0.0.1`, `localhost`, `::1`, legt pro Testdatei eine Datenbank `kartei_test_<zufall>` an, migriert sie mit `runMigrations` (0002) und löscht sie danach. Ist Postgres nicht erreichbar, schlägt der Lauf mit klarer Meldung fehl (kein Überspringen). CI nutzt einen Postgres-18-Service-Container mit derselben Variable. Turbo reicht `TEST_DATABASE_URL` durch.

**Version im Image.** Quelle ist `version` in der Wurzel-`package.json` (wird im Release gesetzt). CI und `scripts/smoke.sh` übergeben `--build-arg APP_VERSION=<version>+<sha7>`, das Dockerfile setzt `ENV APP_VERSION` (Standard `0.0.0-dev`) und die OCI-Labels `org.opencontainers.image.version`, `.revision`, `.source=https://github.com/LucasSchueller/kartei-affchen`. `/gesund` liest `APP_VERSION`. Die ARG-Zeile steht am Ende des Dockerfiles, damit sie den Layer-Cache nicht bricht.

## Alternativen

- Node 24 (Maintenance seit 2026-10-20) oder Node 22 im Image: ältere Linie ohne Vorteil, lokal ist 22 ohnehin über `@types/node` abgesichert.
- Alpine (musl) oder Distroless: kleiner, aber musl-Probleme bei nativen Modulen bzw. keine Shell zur Fehlersuche. Der Größenunterschied spielt bei einem Container keine Rolle.
- postgres.js: schneller und schlanker, aber Reservieren einer Verbindung und Pool-Semantik weniger vertraut, Better-Auth-Beispiele nutzen meist `pg`.
- Testcontainers: startet Postgres selbst, kostet aber eine weitere Abhängigkeit und Startzeit pro Lauf. Compose lokal und Service-Container in CI reichen.
- Bündeln des Servers mit esbuild: kleineres Image, aber zweite Build-Kette neben `tsc` und Sonderfälle für native Module ab M5.

## Folgen

- `.nvmrc` mit `26` ist Pflicht, sonst nutzt CI eine falsche Version.
- Wer lokal Node 26 installiert, verliert die Absicherung für 22 nicht, weil `@types/node` sie trägt.
- Die Volume-Zeile in `docker/compose.example.yaml` wurde korrigiert, der Server-Koordinator muss sie übernehmen (Postgres startet sonst nicht).
- Wechsel auf die nächste LTS (Node 28, Oktober 2028) als eigenes ADR.

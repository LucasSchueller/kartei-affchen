# @kartei/db

Datenbankzugriff, Migrationen und RLS-Grundgerüst. Verbindlich: `docs/adr/0002-migrationen-rollen-rls.md`.

## API

- `runMigrations({ migrationUrl, appUrl, logger })`: Startmigration mit Advisory-Lock (`pg_try_advisory_lock` mit Warteschleife), legt die Rolle `kartei_app` aus dem Passwort in `appUrl` an oder aktualisiert sie, wendet offene Migrationen an und prüft die Laufzeit-Rolle. Wirft einen `MigrationError` (nur Schritt und Postgres-Code, nie URLs oder Passwörter).
- `createDb(appUrl)` liefert `{ pool, db }` (Pool höchstens 10 Verbindungen).
- `withUser(db, userId, tx => …)`: Transaktion mit gesetztem `app.user_id`. Nur so sieht `kartei_app` Zeilen.
- Das Passwort in `appUrl` darf nur druckbares ASCII enthalten (SASLprep ist nicht umgesetzt), sonst bricht `runMigrations` ab.
- `checkDatabase(pool, timeoutMs = 2000)` liefert `{ ok }` für `/gesund`.
- `ownedByUser(tabellenname)` und `RLS_EXEMPT` (`src/rls.ts`) für das RLS-Muster.
- `schema` (`authUser`, `authSession`, `authAccount`, `authVerification`, `authInvitation`, `authRateLimit`, `authLockout`, `authDeletedUser`, `authSchema` für den Better-Auth-Drizzle-Adapter): Konten-Tabellen aus ADR 0012, Migration `0001_konten`. Alle stehen mit Begründung in `RLS_EXEMPT` (Zugriff nur aus `packages/auth`). Künftige Nutzertabellen verweisen mit `user_id uuid NOT NULL REFERENCES auth_user(id) ON DELETE CASCADE` auf `auth_user` und bekommen `ownedByUser()`; ein Konto zu löschen kaskadiert auch über RLS hinweg, ohne `app.user_id`.
- `@kartei/db/testing`: `createTestDatabase()` für Integrationstests.

## Migrationen erzeugen

Schema in `src/schema/*.ts` ändern (und in `src/schema/index.ts` exportieren), dann:

```sh
pnpm --filter @kartei/db db:generate          # aus dem Schema
pnpm --filter @kartei/db db:custom --name=x   # leere Datei für eigenes SQL (Funktionen, Grants, Daten)
```

Regeln:

- Tabellen mit `user_id` bekommen `ownedByUser('tabelle')` als Policy: `pgTable('t', {...}, () => [ownedByUser('t')])`. Tabellen ohne Nutzerbezug kommen mit Begründung in `RLS_EXEMPT`.
- Freigegebene Migrationsdateien nie ändern. Konflikte im Journal löst der spätere Branch durch Neugenerieren auf aktuellem `dev`.
- Erweitern, dann aufräumen: neue Spalten nullable oder mit Default. `DROP COLUMN`, `DROP TABLE`, `RENAME` oder Typänderung nur mit dem Kommentar `-- aufräumen: <was> ungenutzt seit vX.Y.Z`.
- Kein `CREATE INDEX CONCURRENTLY` (Migrationen laufen in einer Transaktion).

## Tests

Unit-Tests: `pnpm --filter @kartei/db test`.

Integrationstests brauchen ein echtes Postgres 18 mit Superuser (`TEST_DATABASE_URL`, nur `127.0.0.1`, `localhost` oder `::1`, ohne Query-Parameter wie `host=`). Standard ist `postgres://postgres:postgres@127.0.0.1:54329/postgres` (`docker/compose.dev.yaml`). Jede Testdatei legt eine eigene Datenbank `kartei_test_<zufall>` an und löscht sie wieder.

```sh
docker run -d --name kartei-db-test -e POSTGRES_PASSWORD=postgres -p 55433:5432 postgres:18
export TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55433/postgres
pnpm test:integration
docker rm -f kartei-db-test
```

Der Test `release-compat.integration.test.ts` migriert zuerst mit dem Migrationsordner des letzten Release-Tags (höchster `v*`-Tag, der von `HEAD` erreichbar ist, aber nicht darauf zeigt), dann mit dem aktuellen. Ohne Tag oder ohne Migrationsordner im Tag ist die Basis leer; der Testname nennt die verwendete Basis. In CI braucht das `fetch-depth: 0`. Außerdem prüft er, dass freigegebene Dateien unverändert sind, die Journal-Zeitstempel steigen und zerstörerische Statements den Aufräum-Kommentar tragen.

# Sync-Umsetzung (M7): Stolperfallen und Lösungen

Erkenntnisse aus M7 auf Branch `claude/project-thread-rk5u9s`.

## Werkzeuge

* `pnpm --filter X run a b c` reicht weitere Namen an eslint durch. Skripte deshalb einzeln aufrufen, also `pnpm --filter X run lint` und danach die anderen Skripte je für sich.
* `@kartei/db` nach jeder Schemaänderung neu bauen, sonst sehen Abhängigkeiten den alten Typ.

## Server und Routen

* Hono leitet HEAD über GET-Routen.

## Tests

* Der Test `no-hardcoded-text` meldet einen Rückgabetyp `Promise<void>` im Komponentenrumpf.
* Integrationstests in Cloud-Sitzungen mit lokalem Postgres 16: `initdb` mit `--auth=scram-sha-256`, Passwort `postgres`, Port 5432, `TEST_DATABASE_URL` setzen. Bei `trust` scheitert der Rollenpasswort-Test.

## Subagenten

* Worktree-Isolation für Subagenten ist in Cloud-Sitzungen gesperrt. Deshalb je Auftrag `git worktree add` verwenden.

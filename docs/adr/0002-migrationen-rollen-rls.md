# 0002 · Migrationen, Datenbank-Rollen und RLS-Grundgerüst

Status: angenommen
Datum: 2026-12-05
Betrifft: `packages/db`, `apps/server` (Start), Konzept 9.7, 9.8, `docs/betrieb.md`

## Kontext

Migrationen laufen beim Start automatisch, das vorige Image muss gegen die neue Datenbank weiterlaufen (CLAUDE.md Regel 4). Auf dem Server existiert nur `kartei_owner`, angelegt über `POSTGRES_USER` des Postgres-Images und damit **Superuser** (geprüft). Die Laufzeit-Rolle `kartei_app` legt die App selbst an, ihr Passwort steht nur in `DATABASE_URL`.

## Entscheidung

**Dateien.** Schema in `packages/db/src/schema/*.ts`, Migrationen von `drizzle-kit generate` in `packages/db/migrations/` (im Repo, im Image über `files`). Eigenes SQL (Funktionen, Grants, Datenmigrationen) mit `drizzle-kit generate --custom --name=<name>`. Freigegebene Migrationsdateien werden nie geändert. `@kartei/db` exportiert `migrationsFolder` (relativ zu `import.meta.url`).

**Ablauf beim Start** (`runMigrations({ migrationUrl, appUrl, logger })` in `@kartei/db`, aufgerufen vor dem Start des HTTP-Servers):

1. Eine einzelne Verbindung (`pg.Client`) mit `DATABASE_MIGRATION_URL` öffnen, bei Verbindungsfehler bis 60 s mit Pause wiederholen.
2. `pg_try_advisory_lock(727100001)` jede Sekunde versuchen, höchstens 120 s.
3. Rolle sicherstellen (eigene Transaktion): Name und Passwort aus `DATABASE_URL` (`new URL`, Passwort URL-dekodiert, nur druckbares ASCII, weil SASLprep nicht umgesetzt ist; sonst Abbruch ohne Wert in der Meldung). Der Benutzername muss `kartei_app` sein und das Passwort darf nicht leer sein. Die App berechnet einen SCRAM-SHA-256-Verifier (RFC 7677, 4096 Iterationen, zufälliges Salz, `node:crypto`) und führt `CREATE ROLE kartei_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '<verifier>'` aus, wenn die Rolle fehlt, sonst `ALTER ROLE kartei_app WITH …` mit denselben Attributen. Das Klartext-Passwort erreicht Postgres nie (auch nicht in Fehlerlogs), der Verifier wird vor dem Einsetzen gegen `^SCRAM-SHA-256\$\d+:[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$` geprüft. Passwortwechsel heißt also: Secret ändern, Container neu starten. Bei Fehler `42710`, `23505` oder `XX000` (gleichzeitige Anlage aus einer anderen Datenbank desselben Clusters, nur in parallelen Tests) bis zu dreimal wiederholen.
4. `migrate(drizzle(client), { migrationsFolder })`. Drizzle führt alle offenen Migrationen in einer Transaktion aus und protokolliert sie in `drizzle.__drizzle_migrations`.
5. Prüfung der Laufzeit-Rolle: Verbindung mit `DATABASE_URL`, `current_user` muss `kartei_app` sein, `rolsuper` und `rolbypassrls` müssen falsch sein.
6. Lock freigeben, Verbindung schließen. Erst dann startet der HTTP-Server mit dem Pool auf `DATABASE_URL`.

**Fehler.** Jede Ausnahme in 1 bis 5 beendet den Prozess mit Code 1, geloggt werden Schritt und Postgres-Fehlercode, nie URLs oder Passwörter. Durch die Transaktion bleibt keine halbe Migration zurück. Der Container startet dann neu (`unless-stopped`) und `/gesund` ist nicht erreichbar. Zurückrollen auf das vorige `sha-…`-Image ist dank „erweitern, dann aufräumen“ möglich.

**Erste Migration `0000_grundlage` (custom).**

```sql
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO kartei_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO kartei_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO kartei_app;
CREATE FUNCTION app_current_user_id() RETURNS uuid LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;
```

`NULLIF` ist nötig, weil `current_setting` nach einem `SET LOCAL` in derselben Sitzung `''` statt `NULL` liefert (geprüft). Default-Privileges gelten für Objekte, die die Migrationsrolle anlegt, deshalb laufen Migrationen immer als `kartei_owner`. `kartei_app` bekommt kein `TRUNCATE`, keine DDL, keinen Zugriff auf das Schema `drizzle`.

**RLS-Muster** für jede Tabelle mit `user_id`, in Drizzle deklariert (`pgRole('kartei_app').existing()`, `.enableRLS()`, `pgPolicy`), über einen Helfer `ownedByUser()` in `packages/db/src/rls.ts`:

```sql
ALTER TABLE t ENABLE ROW LEVEL SECURITY;
CREATE POLICY t_owner ON t TO kartei_app
  USING (user_id = app_current_user_id()) WITH CHECK (user_id = app_current_user_id());
```

Kein `FORCE`: Eigentümer und Superuser umgehen RLS ohnehin, Datenmigrationen sollen alle Zeilen sehen. Zugriff zur Laufzeit nur über `withUser(db, userId, tx => …)`, das eine Transaktion öffnet und `SELECT set_config('app.user_id', $1, true)` ausführt (`SET LOCAL` kann keine Parameter). Ohne gesetzte Variable sieht `kartei_app` nichts. Tabellen ohne Nutzerbezug (ab M5 z. B. Sitzungen, Rate Limits) stehen mit Begründung in `RLS_EXEMPT` in `rls.ts`.

**Tests** (`packages/db/src/*.integration.test.ts`, Teil von `pnpm test:integration`):

- _Leere Datenbank:_ `runMigrations` auf frischer DB, danach ein zweites Mal (muss nichts tun). Rollenattribute prüfen. Schema-Prüfung: jede Tabelle in `public` hat RLS, eine Policy für `kartei_app` und die vier Rechte, oder steht in `RLS_EXEMPT`. In M0 legt der Test dafür eine Probe-Tabelle mit `ownedByUser()` an und zeigt: ohne `app.user_id` 0 Zeilen, mit fremder ID 0 Zeilen, Schreiben fremder `user_id` scheitert.
- _Stand des letzten Releases:_ Basis ist der höchste Tag `v*`, der von `HEAD` erreichbar ist, aber nicht auf `HEAD` zeigt (`git tag --merged HEAD --no-contains HEAD --list 'v*' --sort=-v:refname`). Der Test holt `packages/db/migrations` dieses Tags per `git archive` in ein Temp-Verzeichnis, migriert damit eine frische DB, legt Beispielzeilen an und migriert dann mit dem aktuellen Ordner. Zusätzlich: jede Migrationsdatei des Tags ist im aktuellen Stand unverändert. Gibt es keinen Tag (vor `v0.0.1`) oder enthält er noch keinen Migrationsordner, ist die Basis leer und der Fall gleicht dem ersten. Die Meldung nennt die verwendete Basis. CI braucht dafür `fetch-depth: 0`.
- _Reihenfolge:_ Zeitstempel im Drizzle-Journal steigen streng (Drizzle überspringt sonst Migrationen mit älterem Zeitstempel still).
- _Aufräum-Schutz:_ Neue Migrationen seit der Basis mit `DROP COLUMN`, `DROP TABLE`, `RENAME` oder `ALTER COLUMN … TYPE` brauchen den Kommentar `-- aufräumen: <was> ungenutzt seit vX.Y.Z`. Der Reviewer prüft, dass das genannte Release diese Stelle wirklich nicht mehr nutzt.

**„Erweitern, dann aufräumen“.** Neue Spalten nullable oder mit Default, neue Tabellen jederzeit. Umbenennen nur als neue Spalte plus Doppelschreiben, Lesen umstellen im nächsten Release, Löschen frühestens im übernächsten.

## Alternativen

- Rolle per Init-Skript auf dem Server anlegen: ein Handgriff mehr für den Server-Chat, Passwort an zwei Stellen.
- Grants an eine feste Gruppenrolle und frei wählbarer Login-Name: flexibler, aber dynamisches SQL in Migrationen. Fester Name `kartei_app` reicht.
- Klartext-Passwort per `format('%L')`: einfacher, landet aber bei Fehlern im Postgres-Log.
- Laufender Gegentest mit dem vorigen Image gegen die neue DB: bester Nachweis der Rückwärtsverträglichkeit, lohnt erst mit echten Nutzertabellen (prüfen in M5).

## Folgen

- `kartei_owner` braucht Superuser oder `CREATEROLE`. Mit dem offiziellen Postgres-Image ist das gegeben.
- Drizzle-Migrationen laufen in einer Transaktion, also kein `CREATE INDEX CONCURRENTLY`. Bei unseren Datenmengen unkritisch.
- Konflikte im Drizzle-Journal zwischen zwei Feature-Branches löst der zweite Branch durch neues Generieren auf aktuellem `dev`.

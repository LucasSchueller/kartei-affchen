# Drizzle verpackt Postgres-Fehler

Drizzle (`drizzle-orm/node-postgres`) wirft bei fehlgeschlagenen Abfragen einen `Error` mit der Meldung `Failed query: <SQL> params: …`. Der ursprüngliche `pg`-Fehler mit `code` (z. B. `42501` bei RLS-Verletzung) und Originalmeldung steht in `err.cause`.

- Tests prüfen daher `err.cause` (`toMatchObject({ code: '42501' })`), nicht die Meldung.
- Fehlerbehandlung im Server, die auf Postgres-Codes reagiert, muss `cause` auswerten.
- Die Meldung enthält SQL und Parameter: nicht ungefiltert loggen oder an Clients geben.
- `runMigrations` nutzt `pg.Client` direkt und `migrate()`; `MigrationError` enthält bewusst nur Schritt und Code.

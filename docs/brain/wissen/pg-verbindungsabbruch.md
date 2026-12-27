# Abgebrochene Postgres-Verbindung beendet den Prozess

`pool.on('error')` von `pg` fängt nur Fehler **ruhender** Verbindungen. Wird eine gerade ausgeliehene Verbindung beendet (Neustart von Postgres, `pg_terminate_backend`, Code `57P01`), sendet der `Client` selbst ein `error`-Ereignis. Ohne Listener beendet Node den Prozess.

- `createDb` hängt deshalb über `pool.on('connect')` an jede Verbindung einen Listener. Test: `packages/db/src/client.integration.test.ts`.
- Wer `pg.Client` oder einen eigenen Pool nutzt, braucht dasselbe.
- `connectionTimeoutMillis` ist ohne Angabe unbegrenzt, Anfragen hängen dann bei einem Ausfall. Wir setzen 10 Sekunden.
- Integrationstests nicht mit der normalen Vitest-Konfiguration starten. Sie teilen sich Rollen und müssen nacheinander laufen (`vitest.config.integration.ts`).

# Wiederherstellung: Rollen, Bilder, Bash-Fallen

Anleitung für den Ernstfall: `docs/wiederherstellung.md`. Hier nur, was beim Bauen überrascht hat.

- `pg_dump` enthält keine Rollen. Fehlt `kartei_app` beim Einspielen, scheitern `GRANT`, `CREATE POLICY` und `ALTER DEFAULT PRIVILEGES` (27 Fehler), `pg_restore` macht ohne `--exit-on-error` aber weiter. Die App legt die Rolle beim Start an, holt Rechte und Regeln jedoch nicht nach, weil die Migrationen als erledigt gelten. `/gesund` prüft nur die Verbindung und bleibt grün.
- Der Uploader gleicht alle Bilder nur beim Start und einmal am Tag ab. Wer Serverdaten außer der Reihe erneuert, muss `enqueueAllUploads()` rufen (der Vollupload der Engine tut es).
- In `if ! funktion` und `funktion || …` gilt `set -e` in der Funktion nicht. Jeder Schritt braucht dort `|| return 1`, sonst gilt ein gescheitertes `pg_restore` als Erfolg.
- `docker run -i` liest stdin leer. Danach bekommt ein `read` im Skript nichts mehr. Deshalb gibt es `in_work` und `in_work_stdin`.
- Beim ersten Start lauscht `postgres` kurz nur auf dem Socket und startet dann neu. Mit `pg_isready -h 127.0.0.1` warten.

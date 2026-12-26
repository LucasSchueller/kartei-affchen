# Subagenten: Turn-Limit bei UI-Arbeit

* **Turn-Limit 60:** Bei UI-Arbeit (viele Dateien, Tests, Screenshots) hat ein Subagent das Limit von 60 Turns erreicht, bevor er fertig war.
* **Regel:** Bei größeren UI-Aufträgen den Subagenten Zwischenstände committen lassen (kleine Schritte, je ein Commit), damit ein Abbruch keine Arbeit verliert.
* Quelle: Journal `journal/2026-12-05.md`, Abschnitt „Design B abgeschlossen“.

# Subagenten im selben Verzeichnis

* **Eigene Worktrees nötig:** `isolation: worktree` griff nicht, mehrere Agenten wechselten Branches im Hauptverzeichnis und störten sich gegenseitig.
* **Regel:** Jeder Auftrag legt selbst ein Worktree an (`git worktree add <pfad> -b <branch> <basis>`) und arbeitet nur dort. Im Hauptverzeichnis nie Branches wechseln.

## Parallele Agenten (2026-12-25)

* Jeder schreibende Agent bekommt einen eigenen Worktree neben dem Repo. Im gemeinsamen Checkout wechselten sich Agenten gegenseitig die Branches weg.
* Browsertests parallel nur mit eigenem Port über `E2E_BASE_URL`. In der Cloud `PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium` setzen.
* Die Konten-Tests laufen auch ohne Docker: lokales Postgres mit Passwort-Anmeldung (`trust` lässt einen Migrationstest scheitern), `node apps/server/dist/main.js` und Einladungen über `dist/cli.js invite`.

# Kartei-Äffchen · Anweisungen für Claude Code

Kartei-Äffchen ist eine modulare, stark konfigurierbare Karteikarten-App (Alternative zu Anki) mit Offline-Betrieb, eigenem Backend und Sync. **Die vollständige Spezifikation steht in `docs/konzept.md`.** Lies vor jeder größeren Aufgabe nur die betroffenen Abschnitte. Bei Widersprüchen gilt das Konzept. Beantwortet das Konzept eine Frage nicht, triff eine begründete Entscheidung, halte sie als ADR in `docs/adr/` fest und mach weiter.

## Rollen

* **Hauptsitzung = Koordinator.** Plant, verteilt Arbeit an Subagenten, prüft, führt zusammen, dokumentiert und schreibt Nachrichten an den Server-Koordinator. Verbindlicher Leitfaden: `docs/arbeitsweise.md` (zu Beginn jeder Sitzung lesen, zusammen mit `docs/brain/status.md`). Planung: `docs/meilensteine.md`.
* **Subagenten** (`.claude/agents/`) erledigen genau ihren Auftrag und ignorieren den Koordinator-Leitfaden. Die harten Regeln unten gelten für alle.

## Harte Regeln

1. **Branches und Releases.**
   * Arbeit auf Feature-Branches (`feat/…`, `fix/…`, `chore/…`, `docs/…`), lokal getestet.
   * Zusammenführen in den Integrations-Branch `dev` erst, wenn lokal `pnpm lint`, `pnpm typecheck`, `pnpm test` und die betroffenen Integrationstests grün sind und der Review freigegeben hat.
   * **`main` ist der Release-Branch, jeder Push auf `main` geht live.** Nach `main` kommt nur ein gesammelter Release aus `dev` (Ablauf in `docs/arbeitsweise.md` Abschnitt 4). Dort laufen die Tests einmal in GitHub Actions, dann wird das Image gebaut und ausgeliefert.
   * Kein Workflow für Feature-Branches, `dev` oder Pull Requests anlegen. GitHub-Actions-Zeit wird nur für Releases verbraucht.
   * Nie Tests abschalten, überspringen oder abschwächen, um einen Merge möglich zu machen.
2. **Das Repo ist öffentlich.** Keine Geheimnisse, Tokens, Passwörter, `.env`-Dateien, öffentlichen Server-IPs oder echten Nutzerdaten committen. Geheimnisse nur als GitHub-Secrets oder auf dem Server.
3. **Mellis Daten gehören nie ins Repo.** Das betrifft vor allem `*.apkg`, `*.colpkg`, Bilder aus Büchern und Exporte. Echte Testdateien liegen lokal in `private/` (ignoriert, nicht lesen außer für den ausdrücklich beauftragten Import-Test). Test-Pakete für Anki-Formate erzeugt ein Skript aus selbst geschriebenen Inhalten. Tests mit echten Daten laufen nur, wenn `ANKI_PRIVATE_FIXTURE` gesetzt ist, in CI nie.
4. **Migrationen sind rückwärtsverträglich** („erweitern, dann aufräumen“). Spalten nie im selben Release umbenennen oder löschen, in dem der Code aufhört, sie zu nutzen. Das vorige Image muss gegen die neue Datenbank weiterlaufen. Migrationen laufen beim Start automatisch mit Advisory-Lock.
5. **Offline zuerst.** Keine Funktion der Lernoberfläche darf einen erreichbaren Server voraussetzen. Der Sync ist ein Zusatz (Konzept 9.5).
6. **Speicherbudget.** App-Container und Postgres zusammen bleiben deutlich unter 3 GB RAM. Keine zusätzlichen Dienste (Redis, Queue, S3) ohne ADR und Rücksprache mit Lucas.

## Konventionen

* TypeScript strict überall, pnpm-Workspaces plus Turborepo, Struktur nach Konzept Abschnitt 10.
* Code, Bezeichner, Kommentare und Commit-Messages auf Englisch (Conventional Commits). Oberflächentexte auf Deutsch, immer über i18n-Schlüssel, nie hart im Code. Dokumentation in `docs/` auf Deutsch.
* Fachliche Logik (Datenmodell, Scheduler, Session-Engine, Sync-Zusammenführung, Formate) liegt in `packages/*` ohne UI- und Framework-Abhängigkeit und ist mit Vitest abgedeckt.
* Schemas einmal mit Zod definieren und daraus Typen und JSON Schema ableiten.
* Kartentypen sind Plugins (Konzept 10, `CardTypePlugin`). Der Kern kennt keinen konkreten Kartentyp.
* Nichts fest auf Notfallsanitäter oder eine Person zuschneiden. Fachgebiete, Quellen und Farben sind Nutzerdaten.
* Konfiguration nur über Umgebungsvariablen, jedes Geheimnis auch als `<NAME>_FILE` lesbar (Konzept 9.9).

## Erledigt heißt

* Die Abnahmeszenarien aus Konzept Abschnitt 12, die die Änderung berühren, laufen als automatische Tests.
* Neue Umgebungsvariablen stehen in `docker/compose.example.yaml` und `docs/betrieb.md`, und der Server-Koordinator hat eine Nachricht dazu bekommen.
* Neue oder geänderte Schnittstellen und Formate sind in `docs/` beschrieben.
* Größere Entscheidungen haben ein ADR, Erkenntnisse stehen in `docs/brain/wissen/`.

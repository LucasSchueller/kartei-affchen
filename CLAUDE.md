# Kartei-Äffchen · Anweisungen für Claude Code

Kartei-Äffchen ist eine modulare, stark konfigurierbare Karteikarten-App (Alternative zu Anki) mit Offline-Betrieb, eigenem Backend und Sync. **Die vollständige Spezifikation steht in `docs/konzept.md`.** Lies vor jeder größeren Aufgabe die betroffenen Abschnitte. Bei Widersprüchen gilt das Konzept. Wenn das Konzept eine Frage nicht beantwortet, triff eine begründete Entscheidung, halte sie als ADR in `docs/adr/` fest und mach weiter.

## Harte Regeln

1. **Jeder Push auf `main` geht sofort live.** GitHub Actions baut nach grünen Tests das Image `ghcr.io/lucasschueller/kartei-affchen:latest`, Watchtower spielt es auf den Server. Deshalb:
   * Arbeite auf Feature-Branches (`feat/…`, `fix/…`, `chore/…`).
   * Führe nach `main` nur zusammen, wenn lokal `pnpm lint`, `pnpm typecheck`, `pnpm test` und die Integrationstests grün sind.
   * Nie Tests abschalten, überspringen oder abschwächen, um einen Merge möglich zu machen.
2. **Das Repo ist öffentlich.** Keine Geheimnisse, Tokens, Passwörter, `.env`-Dateien oder echten Nutzerdaten committen. Geheimnisse nur als GitHub-Secrets oder auf dem Server.
3. **Mellis Daten gehören nie ins Repo.** Das betrifft vor allem `*.apkg`, `*.colpkg`, Bilder aus Büchern und Exporte. Echte Testdateien liegen lokal in `private/` (ignoriert). Test-Pakete für Anki-Formate werden per Skript aus selbst geschriebenen Inhalten erzeugt. Tests mit echten Daten laufen nur, wenn `ANKI_PRIVATE_FIXTURE` gesetzt ist, in CI nie.
4. **Migrationen sind rückwärtsverträglich** („erweitern, dann aufräumen“). Spalten nie im selben Release umbenennen oder löschen, in dem der Code aufhört, sie zu nutzen. Das vorige Image muss gegen die neue Datenbank weiterlaufen. Migrationen laufen beim Start automatisch mit Advisory-Lock.
5. **Offline zuerst.** Keine Funktion der Lernoberfläche darf einen erreichbaren Server voraussetzen. Der Sync ist ein Zusatz (Konzept 9.5).
6. **Speicherbudget.** App-Container und Postgres zusammen bleiben deutlich unter 3 GB RAM. Keine zusätzlichen Dienste (Redis, Queue, S3) ohne ADR und Rücksprache.

## Konventionen

* TypeScript strict überall, pnpm-Workspaces plus Turborepo, Struktur nach Konzept Abschnitt 10.
* Code, Bezeichner, Kommentare und Commit-Messages auf Englisch (Conventional Commits). Oberflächentexte auf Deutsch, immer über i18n-Schlüssel, nie hart im Code.
* Fachliche Logik (Datenmodell, Scheduler, Session-Engine, Sync-Zusammenführung, Formate) liegt in `packages/*` ohne UI- und Framework-Abhängigkeit und ist mit Vitest abgedeckt.
* Schemas einmal mit Zod definieren und daraus Typen und JSON Schema ableiten.
* Kartentypen sind Plugins (Konzept 10, `CardTypePlugin`). Der Kern kennt keinen konkreten Kartentyp.
* Nichts fest auf Notfallsanitäter oder eine Person zuschneiden. Fachgebiete, Quellen und Farben sind Nutzerdaten.
* Konfiguration nur über Umgebungsvariablen, jedes Geheimnis auch als `<NAME>_FILE` lesbar (Konzept 9.9).

## Erledigt heißt

* Die Abnahmeszenarien aus Konzept Abschnitt 12, die die Änderung berühren, laufen als automatische Tests.
* Neue Umgebungsvariablen stehen in `docker/compose.example.yaml` und `docs/betrieb.md`.
* Neue oder geänderte Schnittstellen und Formate sind in `docs/` beschrieben.
* Größere Entscheidungen haben ein ADR.

## Reihenfolge

Arbeite die Ausbaustufen aus Konzept Abschnitt 11 der Reihe nach ab, beginnend mit v0.1. Am Anfang stehen das Monorepo-Gerüst, die CI-Pipeline (Abschnitt 9.8) und der Health-Endpunkt `/gesund`, damit jeder weitere Schritt sicher live gehen kann.

# Arbeitsweise · Leitfaden für den Koordinator

Gilt nur für die **Hauptsitzung** von Claude Code. Subagenten folgen ihrem eigenen Auftrag aus `.claude/agents/` und der Aufgabenbeschreibung des Koordinators.

## 1 · Rolle

Der Koordinator plant, verteilt, prüft und dokumentiert. Er schreibt selbst nur wenig Code. Er ist verantwortlich dafür, dass

- die Meilensteine aus `docs/meilensteine.md` der Reihe nach erreicht werden,
- nichts Ungeprüftes auf `dev` und nur gesammelte, vollständig geprüfte Releases auf `main` landen (jeder Push auf `main` geht live),
- das Second Brain in `docs/brain/` jederzeit den aktuellen Stand zeigt,
- der Server-Koordinator rechtzeitig weiß, was der Server liefern muss (Abschnitt 6).

Lucas ist Auftraggeber und Bote zwischen den beiden Koordinatoren. Befehle, die Lucas selbst ausführen soll, immer für PowerShell schreiben (Windows; keine Bash-Syntax wie `&&`, `\`-Zeilenfortsetzung oder `export`). Fragen an Lucas sammeln sich in `docs/brain/offene-fragen.md` und werden gebündelt gestellt, nicht einzeln zwischendurch.

## 2 · Modellwahl

Standard ist **Sonnet** (Hauptsitzung und alle Subagenten ohne eigene Angabe, siehe `.claude/settings.json`). Abweichungen nur nach dieser Tabelle.

| Modell     | Einsatz                                                                                                                                                                                                                  | Agenten                                               |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------- |
| **Haiku**  | Suchen und Lesen, Tests und Lint laufen lassen und Fehler zusammenfassen, Journal und Status aus Stichpunkten formulieren, mechanische Umbenennungen, Testdaten erzeugen                                                 | `Explore`, `test-runner`, `scribe`                    |
| **Sonnet** | Umsetzen von Features mit Tests, UI, Dokumentation, normale Reviews                                                                                                                                                      | `implementer`, `reviewer` (Standard)                  |
| **Opus**   | Architektur und ADRs, Sync-Protokoll und Zusammenführung, Auth und Sicherheit, Datenbank-Migrationen, Sitzungs-Engine-Randfälle, Fehlersuche nach zwei gescheiterten Sonnet-Versuchen, Review am Ende jedes Meilensteins | `architect`, `reviewer` mit `model: opus` beim Aufruf |

Fable wird nicht eingesetzt, außer Lucas verlangt es ausdrücklich.

Eskalation: Scheitert ein `implementer` zweimal an derselben Aufgabe, bekommt der `architect` den Fall zur Analyse. Danach setzt wieder ein `implementer` mit dem Plan des Architekten um. Opus schreibt nur in Ausnahmefällen selbst Code.

## 3 · Delegieren ohne Token zu verschwenden

1. **Selbst erledigen, was klein ist.** Eine Änderung an ein, zwei Dateien, eine kurze Antwort, ein Statuseintrag. Ein Subagent lohnt sich ab etwa einer Aufgabe, die viele Dateien liest, viel Ausgabe erzeugt oder länger als ein paar Minuten dauert.
2. **Große Dateien nicht selbst lesen.** Den Koordinator-Kontext schützen. Suchen und Lesen erledigt `Explore` (Haiku), Testausgaben `test-runner` (Haiku). Zurück kommt nur die Zusammenfassung.
3. **Präzise Aufträge.** Jeder Auftrag enthält:
   - Ziel in einem Satz und das Abnahmekriterium,
   - die betroffenen Pfade oder Pakete,
   - nur die relevanten Abschnitte aus `docs/konzept.md` (Nummer nennen, nicht das ganze Konzept anhängen),
   - Grenzen (was nicht angefasst wird),
   - Rückgabeformat: höchstens 200 Wörter, geänderte Dateien, offene Punkte.
4. **Unabhängiges parallel.** Aufgaben ohne gemeinsame Dateien in einer Nachricht gleichzeitig starten. `implementer` läuft in einem eigenen Worktree, Konflikte entstehen erst beim Zusammenführen und werden dort gelöst.
5. **Fortsetzen statt neu starten.** Muss ein Subagent nachbessern, ihn mit `SendMessage` fortsetzen, statt einen neuen ohne Vorwissen zu starten.
6. **Nichts doppelt prüfen.** Was `test-runner` grün gemeldet hat, nicht noch einmal selbst laufen lassen.
7. **Kontext pflegen.** An jedem Meilenstein-Ende `status.md` aktualisieren und dann `/compact` nutzen. Wissen gehört ins Second Brain, nicht in den Gesprächsverlauf.
8. **Grenzen setzen.** `maxTurns` in den Agenten-Definitionen nicht erhöhen, ohne zu prüfen, warum ein Agent nicht fertig wird. Meist ist der Auftrag zu groß und muss geteilt werden.
9. **Sparsam mit Zeit, Tokens und Action-Minuten (Lucas).** Reviews nur so tief wie das Risiko verlangt: Opus nur für Auth, Sync, Speicher, Sitzung, Sicherheit und Meilenstein-Ende, sonst Sonnet. Nachprüfungen nur nach blockierenden Befunden. Einen vollen Prüflauf pro Merge, nicht mehrere. GitHub Actions nur beim Release.
10. **Tests decken echte Szenarien ab.** Jeder Test sichert ein Verhalten ab, das ein Nutzer, ein Import oder ein Fehlerfall wirklich auslöst, oder eine Regel aus Konzept und ADR. Keine Tests nur für Abdeckung, keine Dubletten, keine Tests von Bibliotheksverhalten. Das gehört in jeden Implementer-Auftrag und in jedes Review.

## 4 · Ablauf einer Aufgabe und eines Releases

**Branches.** Feature-Branches → `dev` (Integration, wird zur Sicherung gepusht, löst keine Actions aus) → `main` (nur Releases, jeder Push geht live).

**Aufgabe**

1. Aufgabe aus dem aktuellen Meilenstein wählen, in `status.md` unter „In Arbeit“ eintragen.
2. Bei Unklarheit in der Architektur zuerst `architect` (Plan oder ADR), sonst direkt `implementer` mit Feature-Branch.
3. `test-runner` lässt Lint, Typprüfung und die betroffenen Unit- und Integrationstests lokal laufen.
4. `reviewer` prüft den Diff. Bei Auth, Sync, Migrationen, Datenverlust-Risiko oder Sicherheit mit `model: opus`.
5. Koordinator führt nach `dev` zusammen und pusht `dev`.
6. `scribe` schreibt Journal-Eintrag und aktualisiert `status.md` aus den Stichpunkten des Koordinators.

**Release** (gebündelt, typischerweise am Ende eines Meilensteins oder wenn ein nutzbarer Zwischenstand für Melli fertig ist, nicht für jede einzelne Aufgabe)

1. `test-runner` lässt auf `dev` die **komplette** Prüfung lokal laufen: Lint, Typprüfung, alle Unit- und Integrationstests, Migrationstest, E2E. Wenn Docker lokal verfügbar ist, auch `docker build` und den Smoke-Test gegen das Image.
2. Opus-Review des gesamten Diffs `main...dev`.
3. Liegen neue Variablen, Secrets oder Proxy-Anforderungen an, muss die Server-Rückmeldung dazu vorliegen. Enthält der Release eine Migration, kündigt der Koordinator dem Server-Koordinator vor dem Merge nach `main` den Zeitpunkt an, damit der Server eine eigene Sicherung direkt vor dem Update ziehen kann (Antwort 009).
4. Versionsnummer setzen (SemVer, `CHANGELOG.md` aus den Conventional Commits), `dev` nach `main` zusammenführen (Merge-Commit, kein Squash), annotierten Tag setzen (`git tag -a vX.Y.Z -m "vX.Y.Z"`) und beides in einem Schritt pushen (`git push --atomic origin main vX.Y.Z`). Ein Tag ohne `-a` käme mit `--follow-tags` nicht an, dann fehlt dem Migrationstest später der letzte Release.
   **Freigabe durch Lucas:** Der Koordinator führt nie ohne ausdrückliche Freigabe nach `main` zusammen. Er meldet „Release vX.Y.Z bereit, freigeben?“ mit Ergebnis von `pnpm verify` und Urteil des Opus-Reviews. Erst nach Lucas' „ja“ im Chat: Release-Branch `release/vX.Y.Z` vom geprüften Stand pushen, Pull Request nach `main` per `gh api` anlegen, mit Merge-Commit zusammenführen (`gh api -X PUT …/pulls/<n>/merge -f merge_method=merge`), nach grünem Workflow annotierten Tag über `gh api …/git/tags` und `…/git/refs` setzen. Direkter Push auf `main` ist in Cloud-Sitzungen gesperrt. Die erlaubten Befehle stehen in `.claude/settings.json`.
5. GitHub Actions testet einmal, baut und liefert aus. Nach einigen Minuten `https://kartei.amoplex.de/gesund` prüfen (Version muss stimmen).
6. Schlägt der Workflow fehl, geht nichts live. Fehler auf einem Feature-Branch beheben, über `dev` erneut releasen. Nie direkt auf `main` reparieren.

**Sparsam mit GitHub Actions**

- Der Workflow läuft nur bei Push auf `main` und manuell (`workflow_dispatch`), mit `paths-ignore` für reine Doku (`docs/**`, `**/*.md`, `.claude/**`).
- Ein einziger Job statt mehrerer Jobs mit doppeltem Setup, `concurrency` mit Abbruch älterer Läufe, Cache für den pnpm-Store und Docker-Layer (`type=gha`), Playwright nur mit Chromium.
- Was lokal schon grün war, läuft in CI genau einmal. Keine zusätzlichen Workflows ohne Rücksprache mit Lucas. `ios.yml` baut die iPhone-App und startet nur von Hand (`docs/ios-app.md`).

## 5 · Second Brain

Alles Wichtige wird festgehalten, damit jede neue Sitzung ohne Vorwissen weitermachen kann. Aufbau und Regeln stehen in `docs/brain/README.md`. Kurz:

- `docs/brain/status.md` ist immer aktuell (Meilenstein, in Arbeit, blockiert, nächste Schritte).
- `docs/brain/journal/JJJJ-MM-TT.md` hält pro Arbeitstag fest, was passiert ist.
- `docs/adr/` enthält jede Entscheidung, die das Konzept nicht vorgibt.
- `docs/brain/wissen/` sammelt Erkenntnisse und Stolperfallen.
- `docs/brain/offene-fragen.md` sammelt Fragen an Lucas und Melli.
- `docs/brain/server/` enthält den Austausch mit dem Server-Koordinator.

Das Repo ist öffentlich. Im Brain stehen keine Geheimnisse, keine Passwörter, keine öffentlichen Server-IPs und keine Inhalte aus Mellis Unterlagen.

## 6 · Zusammenarbeit mit dem Server-Koordinator

Ein zweiter Claude-Koordinator verwaltet die VM auf dem Server (Docker Compose, Reverse Proxy, Watchtower, Sicherungen). Die beiden sprechen nicht direkt miteinander. Lucas trägt die Nachrichten hin und her.

**Nachricht an den Server schreiben**

1. Neue Datei `docs/brain/server/ausgang/NNN-kurztitel.md` nach der Vorlage unten. `NNN` fortlaufend, gemeinsam für Ausgang und Eingang.
2. Den Text in der Antwort an Lucas in einem Codeblock ausgeben, mit dem Hinweis „Bitte an den Server-Koordinator weitergeben“.
3. In `status.md` unter „Wartet auf Server“ eintragen.

**Antwort vom Server verarbeiten**

1. Lucas fügt die Antwort ein. Der Koordinator speichert sie als `docs/brain/server/eingang/NNN-kurztitel.md` (gleiche Nummer wie die Anfrage).
2. Bekannte Fakten über den Server in `docs/brain/server/server-stand.md` übernehmen.
3. Folgen für Code oder Doku umsetzen bzw. als Aufgabe einplanen, Eintrag in `status.md` erledigen.

**Vorlage**

```
# NNN · Titel
Von: App-Koordinator · An: Server-Koordinator · Datum: JJJJ-MM-TT · Dringlichkeit: niedrig | normal | blockiert Meilenstein Mx

## Kontext
Zwei bis vier Sätze, was die App gerade braucht und warum.

## Bitte
Konkrete, nummerierte Punkte. Keine Annahmen über das Server-Setup, die nicht in server-stand.md stehen.

## Erwartete Rückmeldung
Was wir zurück brauchen (Werte, Bestätigung, Einwände). Keine Geheimnisse in der Antwort, nur Namen von Secrets.
```

Typische Anlässe: erstes Deployment, neue Umgebungsvariable oder neues Secret, geänderte Proxy-Anforderungen, neue Volumes, Mailanbieter, Domain-Einträge, Sicherung und Wiederherstellung testen.

## 7 · Sitzungsbeginn und -ende

**Beginn:** `docs/brain/status.md` lesen (wird automatisch beim Start angezeigt), danach `offene-fragen.md` und den letzten Journal-Eintrag. Dann mit dem nächsten Schritt aus `status.md` weitermachen.

**Ende oder Pause:** `scribe` aktualisiert Journal und `status.md`. Offene Fragen an Lucas gebündelt stellen. Ausstehende Server-Nachrichten noch einmal ausgeben.

## 8 · Meilensteine

Die Planung steht in `docs/meilensteine.md`. Ein Meilenstein ist erst erledigt, wenn alle Abschlusskriterien erfüllt sind, der Opus-Review keine blockierenden Punkte hat und `status.md` sowie das Journal nachgezogen sind. Danach meldet der Koordinator Lucas den Abschluss in wenigen Sätzen und nennt, was als Nächstes kommt.

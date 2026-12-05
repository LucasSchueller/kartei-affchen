# Second Brain

Gedächtnis des Projekts. Jede neue Claude-Code-Sitzung muss allein mit diesem Ordner, `docs/konzept.md` und `docs/meilensteine.md` weiterarbeiten können.

## Aufbau

| Pfad                    | Inhalt                                                                                                              | Pflege                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `status.md`             | aktueller Meilenstein, in Arbeit, blockiert, wartet auf Server, nächste Schritte, letzter Release                   | wird bei jeder Änderung **überschrieben**, nie länger als eine Bildschirmseite |
| `journal/JJJJ-MM-TT.md` | was an dem Tag passiert ist: erledigt, entschieden, gelernt, Probleme                                               | wird **angehängt**, ein Abschnitt pro Sitzung                                  |
| `wissen/`               | eine Notiz pro Thema mit Erkenntnissen, Stolperfallen und Lösungen (z. B. `safari-indexeddb.md`, `anki-anki21b.md`) | ergänzen, Index in `wissen/README.md`                                          |
| `offene-fragen.md`      | Fragen an Lucas oder Melli mit Datum, Antworten werden darunter vermerkt                                            | offen oben, beantwortet unten                                                  |
| `server/`               | Austausch mit dem Server-Koordinator, siehe `server/README.md`                                                      |                                                                                |
| `../adr/`               | Architekturentscheidungen, eine Datei pro Entscheidung                                                              | nie löschen, nur ersetzen durch neues ADR                                      |

## Regeln

- Knapp und sachlich, Deutsch. Fakten mit Quelle (Commit, Datei, Server-Nachricht).
- Nur aufschreiben, was passiert ist oder entschieden wurde. Vermutungen als solche kennzeichnen.
- Das Repo ist öffentlich: keine Geheimnisse, Passwörter, Tokens, öffentlichen IP-Adressen, persönlichen Daten der Nutzer oder Inhalte aus Mellis Lernunterlagen.
- Wissen, das für Subagenten wichtig ist, gehört nach `wissen/`, nicht nur ins Journal.

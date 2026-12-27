# Kartenbrowser

Unter `/karten` (Stapelseite, „Alle Karten“): alle Karten durchsuchen, filtern, auswählen und gemeinsam ändern (Konzept 4.1). Funktioniert vollständig offline. Ein Klick öffnet die Ansicht der Karte (ADR 0031), Bearbeiten ist ein eigener Knopf. Der Suchparameter `liste` merkt sich die Suche für den Rückweg.

## Suchsyntax

Alle Begriffe müssen zutreffen. Groß- und Kleinschreibung ist egal. Umsetzung: `packages/search`.

| Eingabe | Bedeutung |
| --- | --- |
| `herz klappe` | beide Wörter kommen vor (Felder, Zusatzinfo, Anmerkung, Tags; auch als Wortteil) |
| `"akutes Koronarsyndrom"` | genaue Wortfolge |
| `-wort`, `-tag:Kardio` | ausschließen |
| `tag:Kardio` | Tag samt Untertags (`Kardio::ACS`) |
| `ebene:kern`, `ebene:vertiefung` | Ebene |
| `typ:basis` | Kartentyp: `basis`, `lückentext`, `auswahl`, `freitext`, `erklärkarte`, `bildverdeckung` oder die Typ-ID |
| `stapel:Herz`, `stapel:"Innere Medizin::Herz"` | Stapel samt Unterstapeln (Name oder Pfad) |
| `quelle:NS` | Kürzel der Quelle |
| `fällig:heute` (`faellig:`) | im aktuellen Lerntag fällig oder überfällig; ohne neue, ausgesetzte und zurückgestellte Karten |
| `ist:neu`, `lernen`, `wiederholung` | Lernstand |
| `ist:ausgesetzt`, `zurückgestellt`, `problemkarte`, `prüfen`, `markiert` | ausgesetzt, zurückgestellt, mindestens 8-mal vergessen, „zu prüfen“, selbst markiert (auch Anki-Fähnchen) |

Durchsucht wird, was lesbar ist. Ein Kartentyp nennt seine Texte mit `searchTexts` (Bildverdeckung: Überschrift, Antworten, Hinweise), sonst zählt jeder Text in den Feldern. Zeilenumbrüche und Fettschrift trennen keine Wortfolge. Steht das gesuchte Wort nicht im Titel, zeigt die Trefferliste darunter die Fundstelle (`findSnippet`).

Fehlerhafte Begriffe werden gemeldet und nicht zum Filtern benutzt. Suchtext und Filter stehen in der URL (`q`, `stapel`, `typ`, `ebene`, `status`).

## Sammelaktionen

Aktionen wirken nur auf ausgewählte Karten, die zum aktuellen Ergebnis gehören.

* **Je Notiz** (also auch für deren übrige Karten): Verschieben, Tag hinzufügen/entfernen, Löschen (mit Rückfrage). Beim Verschieben und Taggen werden Notizen mit unbekanntem Typ, neuerer Typversion oder unlesbaren Feldern übersprungen, damit keine Karten verloren gehen.
* **Je Karte:** Aussetzen/Wieder aufnehmen, bis morgen zurückstellen, markieren/Markierung entfernen (auch über das Fähnchen an jeder Zeile), „zu prüfen“ setzen/entfernen (`card.flags`, Wert `review-needed`), Lernstand zurücksetzen (mit Rückfrage).

Bricht eine Aktion ab, bleiben die bereits gespeicherten Änderungen erhalten, die Meldung nennt ihre Zahl.

## Zurücksetzen

Zurücksetzen schreibt ein Protokoll `kind: 'reset'`. Die Neuberechnung (`recomputeSchedule`) wendet nur Bewertungen an, die nach dem neuesten Reset liegen (Reihenfolge Zeitpunkt, dann ID). Protokolle, die wegen einer vorgehenden Uhr auf einem anderen Gerät scheinbar nach dem Reset liegen, nennt er in `discards`. Sie zählen ebenfalls nicht mehr. Dadurch bleibt der Reset beim Abgleich zwischen Geräten erhalten. Statistik, Tageslimits und Fehlerlisten zählen das Protokoll nicht als Wiederholung; frühere Antworten bleiben in der Statistik.

Eine ältere App-Version kennt die Protokollart nicht und rechnet beim Abgleich den alten Stand aus, bis sie aktualisiert ist. Nach dem Update rechnet die App beim ersten Abgleich einmalig alle Karten mit einem Reset neu (`sync.resetsApplied` im lokalen Speicher).

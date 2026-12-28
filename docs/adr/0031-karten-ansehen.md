# 0031 · Karten ansehen, einzeln lernen und Zahlen im Stapel

Status: angenommen
Datum: 2026-12-27
Betrifft: `apps/web` (Stapelseite, Karten-Editor, Ansicht), `packages/session` (`deckOverview`, `cardListKind`), `packages/card-types` (`summary`), ergänzt ADR 0013

## Kontext

Ein Klick auf eine Karte in der Stapelliste öffnete den Editor. Einzelne Karten ließen sich weder ansehen noch lernen. Nach einem Import trugen fast alle Einträge dieselbe Überschrift, und „10 fällig · 0 neu“ sah aus, als hätte der Stapel nur zehn Karten.

## Entscheidung

- **Ansehen ist nicht Lernen.** `/decks/<id>/ansehen` zeigt Karten mit denselben Ansichten wie die Lernsitzung, bewertet aber nicht und schreibt nichts, weder Protokoll noch Lernstand noch Sitzungsstand. Die Seite sagt das auch. In der Vorschau des Editors fehlen die Verknüpfungen, weil sie von der Seite wegführen und Eingaben verloren gingen.
- **Eine einzelne Karte lernen zählt.** Der Knopf Lernen einer Zeile startet eine normale Sitzung über die Liste `note:<Notiz-ID>`. Sie bewertet und plant wie jede andere, nimmt alle Karten der Notiz und umgeht das Tageslimit. Wer „Freiwilliges Üben zählt mit“ (`offScheduleRunsAffectFsrs`) abschaltet, ändert damit auch hier den Zeitplan nicht.
- **Der Klick öffnet die Ansicht** (in der Kartenliste eines Stapels seit 28.12.2026 überholt, siehe ADR 0039), Bearbeiten ist überall ein eigener Knopf. Verschieben ändert nur `deckId` oder `position` der Notiz, der Lernstand bleibt.
- **Zahlen:** `deckOverview` liefert je Stapel samt Unterstapeln Gesamtzahl, heute fällig, heute neu und was wegen des Tageslimits wartet. Zeigt „Lernen“ mit den Einstellungen des Stapels etwas anderes (Auswahl „Alle Karten“), kommt die Größe dieser Sitzung dazu. `deckCounts` ist davon abgeleitet, damit beide nie auseinanderlaufen.
- **Archivierte Stapel:** Liste, Ansicht und Gesamtzahl benutzen dieselbe Stapelmenge (`shownDeckIds`), ohne archivierte Unterstapel. Auf der Seite eines archivierten Stapels stehen seine Karten, aber kein Lernen.
- **Kartentyp:** Jeder Typ hat ein eigenes Symbol. Symbol und Name kommen überall aus `CardTypeLabel`.
- **Listentitel:** `summary` überspringt eine Zeile, die nur aus einer Überschrift oder fettem Text besteht, wenn danach etwas kommt und sie keine Frage ist. Zusätzlich gibt die Stapelseite Titel mit, die mindestens dreimal vorkommen (`repeated`), und bekommt dann die nächste Zeile.

## Alternativen

- **Ansehen als Lernsitzung ohne Bewertung:** hätte Sitzungsstand und Protokolle berührt und Sonderfälle in die Engine gebracht.
- **Überschriften beim Import entfernen:** würde Inhalte ändern. Die Überschrift bleibt auf der Karte stehen.

## Folgen

- Ein neuer Kartentyp bekommt Ansicht und Vorschau ohne Zusatz.
- Senkt der Dienstplan das Budget für neue Karten, zeigen die Zahlen weiter das Limit des Stapels.
- „Alle Karten“ (Kartenbrowser) verhält sich gleich. Geblättert wird dort im Stapel der Karte, nicht in den Treffern.

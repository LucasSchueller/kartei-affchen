# 0026 · Farbige Markierungen im Kartentext

Status: angenommen
Datum: 2026-12-27
Betrifft: `packages/content`, `packages/format` (Import-Kern), `packages/anki`, `packages/ui`, `apps/web`, ADR 0015 (Abschnitte 3 und 9), Konzept 4.10 und 4.12

## Kontext

Der Anki-Import hat farbige Hintergründe bisher entfernt und nur gezählt. In einer echten Sammlung tragen sie Bedeutung (rund 290 Notizen, 40 Farbtöne). Lucas hat sich am 2026-12-27 für eine Markierung mit kleiner Farbpalette in Editor und Anzeige entschieden. Ein erneuter Import soll die Farben nachholen, der Lernstand bleibt.

## Entscheidung

### 1 · Schreibweise

`:rot[Text]`, dieselbe Direktiven-Syntax wie die Kästen `:::merke`. Namen: `gelb`, `orange`, `rot`, `rosa`, `lila`, `blau`, `gruen`. Sie stehen im gespeicherten Text und in Lernpaketen, werden also nie umbenannt, nur ergänzt. Fettschrift, Links, Bilder, Lücken und weitere Markierungen dürfen darin stehen. Eine Markierung reicht nie über einen Absatz oder Listenpunkt hinaus. Unbekannte Namen bleiben wörtlicher Text.

Ausgegeben wird `<mark class="ka-mark ka-mark-rot">`. Die Farbwerte sind Tokens (`mark.*`) für beide Themen mit mindestens 7:1 Kontrast zur Schrift. Listen, Zusammenfassungen und die Suche benutzen den Text ohne Syntax (`stripHighlights`).

Eine verdeckte Lücke bleibt verdeckt, auch wenn sich Markierung und Lücke überkreuzen.

### 2 · Anki

* Hintergrundfarben werden nach Farbton der nächsten Palettenfarbe zugeordnet. Schwarz, Weiß, Grau und durchsichtig sind keine Markierung (Reste kopierter Seiten). Berührende Stellen einer Farbe werden zusammengefasst.
* Der Hinweis einer Lücke ist reiner Text und bekommt keine Farbe. Reicht eine Farbe über das Ende einer Lücke hinaus, wird sie dort geteilt. In Code entfällt sie.
* Bunte Schriftfarben und Unterstreichungen gehen weiter verloren und werden gezählt. Schwarze, weiße und graue Schrift zählt nicht.
* Der Export schreibt Hintergrund und dunkle Schrift als `style`. Ein Import daraus ergibt wieder dieselben Farben.

### 3 · Nachholen bei vorhandenen Notizen

`note.import.converter` merkt sich die Fassung der Textumwandlung (fehlt = 1, jetzt 2, `CONVERTER_VERSION`). Ist die Quelle unverändert, die Umwandlung aber neuer, gilt bei gleichem Kartentyp:

| Lokale Notiz | Ergebnis |
| --- | --- |
| seit dem Import nicht bearbeitet | Inhalt aus der Datei |
| bearbeitet | nur Felder, deren Text bis auf die Markierungen gleich ist und die keine eigenen Markierungen haben, bekommen die Farben. Alles andere bleibt. |

Als gleich gilt ein Text nur, wenn er sich höchstens in den Maskierungen unterscheidet, die die Umwandlung rund um eine Markierung selbst ändert (etwa `\>` am Zeilenanfang). Hat jemand aus `\- Puls` eine Liste gemacht, ist das eine Bearbeitung.

Danach steht die neue Fassung an der Notiz. Wer Farben später entfernt, bekommt sie mit derselben Datei nicht zurück. Karten und Protokolle sind nicht betroffen, weil sich keine Schlüssel ändern.

## Alternativen

* `==Text==` ist verbreitet, kennt aber keine Farben und bräuchte einen eigenen Parser über Formatierungsgrenzen hinweg.
* HTML (`<mark style>`) würde freie Farben und Attribute in den Text holen, die Anzeige entfernt HTML bewusst.
* Die ursprünglichen Farbwerte behalten: 40 Töne sind im Hell- und Dunkelmodus nicht lesbar zu halten.
* Notizen neu anlegen statt aktualisieren: verliert den Lernstand.

## Folgen

* Ältere App-Versionen zeigen `:rot[Text]` wörtlich, es geht nichts verloren.
* Weitere Verbesserungen der Umwandlung erreichen vorhandene Notizen, wenn `CONVERTER_VERSION` steigt.
* Steht eine Markierung direkt hinter einem Doppelpunkt, schreibt der Import diesen als `&#58;`, weil `::` in Lücken den Hinweis einleitet. Der Editor setzt stattdessen ein Leerzeichen.
* Keine Migration, keine Umgebungsvariable.

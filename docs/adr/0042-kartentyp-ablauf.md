# ADR 0042: Kartentyp „Ablauf“

Status: angenommen, 29.12.2026 (Wunsch von Melli, Freigabe Lucas)

## Kontext

Behandlungspfade lernte Melli als Bildverdeckung über einem Foto. Die Schrift darin ist am Handy kaum lesbar. Gewünscht sind eigene Kästen in den Farben des Originals zum Umdrehen.

## Entscheidung

1. **Eigener Kartentyp `flow`.** Die Pfeilkette fragt die Reihenfolge ab und kennt keine Verzweigung, der Steckbrief weder Farben noch Wege.
2. **Keine Koordinaten.** Gespeichert werden Kästen und Wege, die Anordnung rechnet `layoutFlow`. So passt derselbe Ablauf auf Handy und Laptop, und wer Karten schreibt, muss nichts ausmessen.
3. **Ohne `next` geht es zum nächsten Kasten.** Gerade Abläufe sind damit eine einfache Liste.
4. **Verhalten wie „Erkunden“**, mit demselben Reducer, einer Karte je Notiz und markierbaren Kästen.
5. **Farben gelten in Hell und Dunkel unverändert**, weil sie im Original eine Bedeutung haben. Die Schrift darauf erreicht immer 4,5:1.

## Alternativen

* Bildverdeckung mit größerer Schrift: Das Foto bleibt unscharf.
* Pfeilkette erweitern: zwei Abfragearten in einem Typ, und alte Apps würden neue Felder still ignorieren.
* Freies Zeichnen mit Positionen: mehr Aufwand beim Anlegen, am Handy nicht lesbar.

## Folgen

Apps vor 0.7.0 zeigen „Unbekannter Kartentyp“ und behalten die Daten. Eine Bildverdeckung wird nicht umgewandelt, der neue Ablauf ist eine neue Notiz mit eigenem Lernstand. Formen des Originals kamen am selben Tag dazu, siehe Nachtrag.

## Nachtrag: Ansicht wie im Original (29.12.2026)

Lucas möchte Vorlagen genau nachbauen, mit Abständen, Formen, Farben und geknickten Pfeilen. Das ändert Punkt 2.

* **Zweite Ansicht statt Ersatz.** `original` und Plätze an den Kästen sind freiwillig. Die gerechnete Anordnung bleibt für jeden Ablauf und ist am Handy die lesbare Fassung. Umdrehen und Lernstand sind in beiden gleich.
* **Bausteine mit freiem Platz.** Solche Vorlagen bestehen aus wenigen festen Bausteinen. `kind` bringt ihr Aussehen mit, einzelne Felder ändern es. Die Bausteine sind nach ihrer Aufgabe benannt und an kein Fachgebiet gebunden.
* **Text bleibt Text.** Kein Bild und kein SVG im Paket, damit Suche, Vorlesen und Umdrehen weiter gehen und nichts Fremdes gezeichnet wird. Farben kommen nur als `#rrggbb` durch.
* **Schrift Carlito** (OFL), weil sie dieselben Maße wie Calibri hat. Zeilen brechen dadurch wie in der Vorlage um.
* Kein Zeichnen mit der Maus. Der Editor ändert Plätze als Zahlen, gebaut werden solche Karten meist als Paket oder über Claude.

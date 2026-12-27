# 0036 · Karten direkt auf der Karte schreiben

Status: angenommen
Datum: 2026-12-27
Betrifft: `apps/web` (`notes`, `card-types`, `browser`, Kopfzeile), ergänzt ADR 0010 und ADR 0031, weicht von der Editor-Wahl in Konzept Abschnitt 9 ab

## Kontext

Der Editor zeigte je Textfeld Beschriftung, Rahmen, Werkzeugleiste und Vorschau, darunter die übrigen Angaben. Schon eine einfache Karte füllte zwei Bildschirme. Lucas fand ihn auch nach dem Zusammenklappen seltener Angaben überladen und wählte aus drei Entwürfen den, bei dem man auf der Karte selbst schreibt.

## Entscheidung

- **Die Karte ist das Formular.** Texte stehen wie beim Lernen da. Ein Tipp darauf, und man schreibt an derselben Stelle (`CardText`). Beschriftungen gibt es nur als Platzhalter und für Screenreader.
- **Markdown bleibt das Format, das Feld bleibt ein `textarea`.** Es liegt durchsichtig über einer Kopie seines Textes. In Ruhe ist die Kopie der gerenderte Text, beim Schreiben der Quelltext mit blassen Zeichen (`syntax.ts`). Diktat, Autokorrektur, Rückgängig, Markieren und Screenreader arbeiten dadurch wie in jedem anderen Feld.
- **Werkzeuge nur beim Schreiben.** Sie stehen an der Stelle von „Mehr“, auf dem Handy über der Bildschirmtastatur. Ein Text gilt als aktiv, bis woandershin getippt wird. Ein Werkzeug oder Dateidialog beendet das Schreiben nicht (`useWriting`).
- **Alles Weitere liegt hinter „Mehr“:** Optionen des Kartentyps (`EditorOptions`), Tags und Ebene, Zusatzinfo, Belege, Verknüpfungen, Vorschau.
- **Der Kartentyp** steht oben und lässt sich bei neuen Karten dort wechseln. Texte des vorigen Typs bleiben bis zum Verlassen erhalten.
- **Ungespeichertes geht nicht still verloren.** Jeder Weg aus dem Editor fragt nach, solange sich etwas vom Stand beim Öffnen unterscheidet.
- **Die Suche steht in der Kopfzeile.** Von einer Stapelseite aus beginnt sie in diesem Stapel und lässt sich mit einem Tipp ausweiten. `/` hat dasselbe Ziel.

## Alternativen

- **TipTap (Konzept) oder `contenteditable`:** Fett wäre beim Schreiben wirklich fett. Dafür müsste jede Erweiterung (Lücke, Markierung, Beleg, Glossar) verlustfrei nach Markdown und zurück übersetzt werden, das Paket würde deutlich größer und die Bedienung auf Android ist fehleranfälliger. Später möglich, das Datenformat ändert sich dabei nicht.
- **Zwei Felder mit einer gemeinsamen Leiste** und **Schritt für Schritt** waren die beiden anderen Entwürfe.

## Folgen

- Beim Schreiben sind Zeichen wie `**` blass zu sehen, in Ruhe nicht.
- Kopie und Feld müssen gleich umbrechen. Wer `ka-write` ändert, ändert beide. Fett wird deshalb nur kräftiger gezeichnet, nicht in anderer Schriftstärke gesetzt. Ein Browsertest vergleicht die Höhen.
- Ein neuer Kartentyp nimmt `CardText` für seine Texte, `RowList` für Zeilen und `EditorOptions` für Einstellungen.

# 0022 · Karten-Zustand, neue Kartentypen und Lernmodi

- Status: angenommen
- Datum: 2026-12-25

## Kontext

Nach v0.2 fehlten Funktionen aus dem Konzept, die keine Entscheidung von Lucas brauchen: Kartenbrowser, Aussetzen, weitere Kartentypen, Probeklausur, Lernen zu zweit, Netzansicht. Dafür waren einige Festlegungen nötig.

## Entscheidung

- **Zustand liegt auf der Karte.** `suspended`, `buriedUntil` und `flags` sind Felder der Karte und gleichen sich über den vorhandenen Sync ab. Es gibt keine neue Tabelle und keine Datenbank-Migration.
- **Zurücksetzen ist ein Protokoll** (`kind: 'reset'`), siehe Nachtrag in ADR 0007. Nur so übersteht es die Neuberechnung nach einem Abgleich.
- **Kartentypen** Pfeilkette, Steckbrief, Zuordnen und Merkwort sind normale Plugins (ADR 0010). Der Kern kennt sie nicht. Ältere App-Versionen zeigen sie als nicht unterstützt und löschen nichts.
- **Probeklausur** schreibt ihre Protokolle einmal am Ende mit festen IDs, ein zweiter Versuch legt nichts doppelt an. Unbeantwortete Fragen zählen nicht.
- **Zu zweit** und der Kritzelblock speichern keinen Lernstand und keine Zeichnungen.
- **Geräteeinstellungen** wie Schriftgröße und Zeilenabstand bleiben auf dem Gerät und werden nicht abgeglichen.
- **`SYNC_PROTOCOL_VERSION` bleibt gleich.** Alle neuen Felder sind optional, der Server reicht unbekannte Felder durch.

## Alternativen

- Eigene Tabelle für den Kartenzustand. Verworfen, weil sie eine Migration und einen zweiten Abgleichsweg gebraucht hätte.
- Zurücksetzen durch Löschen der Protokolle. Verworfen, weil Protokolle nie gelöscht werden und die Statistik sonst Lücken bekäme.

## Folgen

- Ein Gerät mit alter App-Version rechnet einen Reset erst nach dem Update richtig.
- Nach dem Fortsetzen einer Sitzung holt Rückgängig mit zurückgestellte Geschwisterkarten nur auf der Karte zurück, nicht in die laufende Runde. Sie erscheinen in der nächsten Sitzung.

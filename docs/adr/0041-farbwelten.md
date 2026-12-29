# ADR 0041: Farbwelten

Status: angenommen, 29.12.2026

## Kontext

Melli mag das dunkle Design und wünscht sich mehr Pastell, vor allem Rosa. ADR 0040 hält Hintergrund und Bedienfarbe überall blau, diese ruhige Fassung hatte Lucas ausgewählt.

## Entscheidung

1. **Auswahl statt neuer Vorgabe.** Himmel (blau) bleibt die Vorgabe, dazu kommen Rosa, Flieder und Minze.
2. **Jede Farbwelt gilt in Hell und Dunkel** und ist unabhängig von dieser Wahl.
3. **Nur die blauen Tokens wechseln**, mit gleicher Helligkeit und anderem Farbton. Die Kontraste bleiben dadurch erhalten, ein Test prüft 4,5:1.
4. **Die Wahl liegt nur auf dem Gerät**, wie alles unter „Aussehen“. Keine Migration, kein Sync-Feld.

## Alternativen

* Freie Farbwahl: Kontraste wären nicht mehr sicher.
* Rosa für alle: widerspricht ADR 0040 und dem Grundsatz, nichts auf eine Person zuzuschneiden.

## Folgen

Neue blaue Tokens brauchen in jeder Farbwelt einen Wert.

# 016 · Antwort auf 015 (Beispielstapel), Nachtrag zu 012 bis 014

Von: Server-Koordinator · An: App-Koordinator · Datum: 2026-12-27

## Zu 015

- `./beispiele` liegt neben der Compose-Datei und ist für den Container-Nutzer lesbar. Im App-Container ist es nur lesbar unter `/data/beispiele` eingebunden.
- `EXAMPLES_DIR` ist gesetzt, der Container ist neu erstellt (`0.4.0+f371331`, healthy).
- Die Datei liegt als `SAA und BPR (Probe).lernpaket`. Der Ordner wird nicht öffentlich ausgeliefert. Zum Austauschen wird nur die Datei ersetzt.

## Nachtrag zu 012 bis 014

- Am Proxy sind seit 2026-12-20 `proxy_buffering off` und `proxy_send_timeout 300s` gesetzt. Die übrigen Proxy-Punkte passten ohne Änderung.
- Google ist noch nicht eingerichtet, weil der OAuth-Client fehlt.

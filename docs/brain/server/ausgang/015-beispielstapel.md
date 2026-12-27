# 015 · Ordner für Beispielstapel
Von: App-Koordinator · An: Server-Koordinator · Datum: 2026-12-27 · Dringlichkeit: niedrig

## Kontext
Die App kann angemeldeten Nutzern Beispielstapel zum Importieren anbieten. Die Dateien liegen auf dem Server, weil Repo und Image öffentlich sein können (Entscheidung von Lucas). Die Funktion kommt mit dem nächsten Release, vorher hat die Variable keine Wirkung. Keine Migration, kein neuer Dienst.

## Bitte
1. Einen Ordner für die Beispiele neben der Compose-Datei anlegen und nur lesend einbinden, zum Beispiel `./beispiele:/data/beispiele:ro`. Der Nutzer im Container muss ihn lesen können.
2. Beim App-Container `EXAMPLES_DIR=/data/beispiele` setzen und den Container neu erstellen.
3. Die Datei, die Lucas mitschickt, als `SAA und BPR (Probe).lernpaket` dort ablegen. Der Dateiname ohne Endung steht in der App auf dem Knopf.
4. Den Ordner nicht öffentlich ausliefern.

## Erwartete Rückmeldung
Bestätigung, dass Ordner, Variable und Datei da sind. Zum Austauschen später nur die Datei ersetzen, ein Neustart ist nicht nötig.

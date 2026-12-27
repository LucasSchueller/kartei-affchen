# 0025 · Beispielstapel vom Server

- Status: angenommen
- Datum: 2026-12-27
- Betrifft: `apps/server/src/examples.ts`, `apps/web/src/data`

## Kontext

Lucas möchte einen fertigen Stapel als Beispiel zum Importieren anbieten. Neue Konten sollen leer bleiben. Der Stapel enthält Texte und Schaubilder aus fremden Unterlagen, das Repo ist öffentlich.

## Entscheidung

- **Ablage auf dem Server.** Die Pakete liegen in einem Ordner auf dem Server (`EXAMPLES_DIR`), nicht im Repo und nicht im Image (Entscheidung von Lucas). Der Kern kennt keinen bestimmten Stapel.
- **Nur mit Anmeldung.** Liste und Datei brauchen eine gültige Sitzung.
- **Nur auf Klick.** Die Datei läuft durch den normalen Import mit Vorschau. Es gibt keinen zweiten Importweg.
- **Austausch ohne Release.** Der Ordner wird bei jeder Anfrage gelesen. Der Dateiname ohne Endung ist der angezeigte Name.

## Alternativen

- Paket im Repo oder in der Web-App. Verworfen, weil es damit dauerhaft öffentlich wäre und der Precache wächst.
- Hochladen im Admin-Bereich. Bequemer, aber für einen Stapel zu viel Aufwand. Lässt sich auf demselben Ordner nachrüsten.

## Folgen

- Ohne Konten auf dem Server oder ohne `EXAMPLES_DIR` erscheint kein Angebot.
- Beim ersten Import ist eine Verbindung nötig, danach liegt alles lokal.

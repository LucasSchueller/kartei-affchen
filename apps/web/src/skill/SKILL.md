---
name: lernpaket-erstellen
description: Erstellt oder aktualisiert Lernstapel für die Karteikarten-App Kartei-Äffchen als .lernpaket-Datei. Nutzen, wenn aus einem Thema, Text, Skript oder aus Bildern Karteikarten für Kartei-Äffchen werden sollen oder ein vorhandenes .lernpaket überarbeitet werden soll.
---

# Lernpaket für Kartei-Äffchen erstellen

In diesem Ordner liegen zwei weitere Dateien.

- `anleitung.md` beschreibt Format, Kartentypen, Textformate, Versionierung und gute Karten. Oben steht, für welche App-Version sie gilt.
- `lernpaket_bauen.py` prüft einen Ordner und packt ihn als `.lernpaket`. Es braucht nur Python ab 3.9.

## Ablauf

1. Kläre Thema, Umfang und erlaubte Quellen, soweit der Auftrag das offen lässt. Frage gebündelt und höchstens einmal.
2. Lies `anleitung.md` vollständig, bevor du Karten schreibst. Rate keine Felder, Werte oder Symbolnamen.
3. Soll ein Paket überarbeitet werden, lass dir die letzte ausgelieferte Datei geben. Behalte alle IDs und die `packageId` daraus, denn an ihnen erkennt die App Karten und Paket wieder. Erhöhe `packageVersion` und setze `createdAt` neu.
   Enthält sie Rückmeldungen (`feedback`), arbeite sie nach dem Abschnitt „Rückmeldungen einarbeiten“ ein.
4. Lege einen Arbeitsordner mit `manifest.json`, `content.json` und bei Bedarf `media/` an.
5. Baue die Datei mit dem Skript. Behebe Fehler und prüfe jede Warnung einzeln. Bei einer neuen Fassung gibst du die alte Datei mit `--vorher` an.
6. Übergib die `.lernpaket`-Datei zum Herunterladen, wie in der Anleitung unter „Übergabe“ beschrieben. Erkläre kurz, dass sie in der App unter Einstellungen, Import und Export, „Datei importieren“ eingelesen wird.

```text
python lernpaket_bauen.py mein-ordner thema-1.1.0.lernpaket --vorher thema-1.0.0.lernpaket
```

## Immer beachten

- Erfinde nie Fakten, Quellen oder Seitenzahlen. Nenne bei der Übergabe, was unsicher oder unbelegt ist.
- Übernimm keine Buchseiten wörtlich und keine Daten echter Personen.
- Schreibe die Karten in der Sprache des Auftrags.

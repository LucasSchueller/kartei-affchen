# Inventur einer Anki-Datei (nur Zahlen)

Das Skript liest eine `.apkg` oder `.colpkg` mit dem Leser aus `packages/anki` und gibt **nur Zahlen und Strukturmerkmale** aus. Es druckt nie Stapel-, Notiztyp-, Feld- oder Medien-Namen und nie Feldtexte. Nichts wird hochgeladen, die Datei bleibt lokal. Zweck: die Annahmen aus ADR 0015 an der echten Datei prüfen (Paket F1, Plan M4).

## Aufruf unter Windows (PowerShell)

Voraussetzung: Node und pnpm, Repository ausgecheckt, einmal `pnpm install`.

```powershell
cd C:\pfad\zu\kartei-affchen
pnpm install
pnpm --filter @kartei/anki inventory "C:\pfad\zur\sammlung.colpkg" | Tee-Object -FilePath inventur.txt
```

* Relative Pfade gelten ab dem Ordner, in dem `pnpm` gestartet wurde.
* Die Ausgabe (`schluessel = zahl`, alphabetisch) enthält keine Inhalte und kann in das Journal kopiert werden. Trotzdem vor dem Teilen kurz überfliegen.
* Fehler erscheinen nur als Code, z. B. `Inventory failed (BAD_DATABASE).`, Exit-Code 1.
* Eigene Probe ohne echte Daten: `pnpm --filter @kartei/anki fixtures`, dann die Dateien in `packages\anki\.fixtures\` verwenden.

## Bedeutung der Schlüssel

| Schlüssel | Inhalt |
| --- | --- |
| `package.*` | Variante (`anki21b`, `anki21`, `anki2`), Container, Schema, Dateigröße in Bytes |
| `decks`, `decks.filtered`, `decks.maxDepth` | Stapelzahl, gefilterte Stapel, tiefste Ebene |
| `notetype.class.<klasse>` | Notiztypen nach Struktur: `standard:f<Felder>:t<Vorlagen>`, `cloze:f<Felder>`, `io-native`, `io-addon` |
| `notes.class.*`, `cards.class.*` | Notizen und Karten je Strukturklasse |
| `html.notesWith.*` | Notizen mit sub, sup, Farbe, Tabelle, MathJax, `[sound:]`, SVG, Bild, Liste, Lücke |
| `io.native.*` | Bildverdeckung (eingebaut): Formen je Art, `oi`-Verteilung (`1`, `other`, `absent`), gedrehte Formen, Koordinaten > 1 |
| `io.addon.*` | Bildverdeckung (Add-on): Notizen je ID-Form `ao`/`oa`, Masken-SVG in Feldern |
| `media.*` | Anzahl, Bytes, größte Datei, je Endung Anzahl und Bytes |
| `revlog.*` | Einträge je Typ und `ease`, Karten mit Protokoll, Zeitspanne in Tagen, `forgetLike` (Heuristik für „Vergessen“: Typ 4, `ease` 0, Intervall 0), `type3.factor0` |
| `cards.queue.*`, `cards.type.*` | Karten je `queue` und `type` |
| `cards.stateWithoutRevlog`, `cards.inFilteredDeck`, `cards.flag.<n>` | Zustand ohne Protokoll, Karten in gefilterten Stapeln, Flaggen |
| `fsrs.*` | Karten mit FSRS-Gedächtniszustand in `data`, Vermutung `on`/`off` |

Grenzen: Presets (`presets.note`) liest der Leser noch nicht, das kommt mit F13. FSRS wird daran erkannt, ob Karten einen Gedächtniszustand tragen, nicht an der Einstellung.

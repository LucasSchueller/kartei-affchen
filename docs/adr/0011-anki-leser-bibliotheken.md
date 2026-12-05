# 0011 · Anki-Leser: Bibliotheken und Zwischendarstellung

Status: vorgeschlagen
Datum: 2026-12-05
Betrifft: `packages/anki`, Konzept 9.x (Anki-Interop), Meilenstein M4

## Kontext

Der Import von `.apkg` und `.colpkg` läuft im Browser-Worker und muss offline funktionieren. Die Formate unterscheiden sich stark: `collection.anki21b` (zstd, Schema 18 mit eigenen Tabellen und Protobuf-Blobs, daneben eine Attrappe `collection.anki2`), `collection.anki21` und `collection.anki2` (Schema 11 mit JSON-Spalten), Medienliste als JSON oder als zstd-Protobuf. Neuere Pakete komprimieren auch die Mediendateien einzeln mit zstd.

## Entscheidung

* **SQLite:** `sql.js` (WASM). Im Konzept vorgesehen, läuft im Worker und in Node, die `.wasm`-Datei wird über `locateFile` oder `wasmBinary` übergeben (`ReadOptions.sqlJs`). Die Datenbank wird im Speicher geöffnet, ein 100-MB-Paket braucht also etwa das Doppelte an RAM, unkritisch auf dem Gerät und nicht auf dem Server.
* **ZIP:** `fflate` statt JSZip (Konzept nennt JSZip). Gleiche Aufgabe, deutlich kleiner, synchron und mit `filter`, sodass nur die benötigte Datei entpackt wird. Mediendateien werden erst beim Abruf (`media.get`) entpackt, nicht alle auf einmal.
* **zstd:** `fzstd` (reines JS, nur Dekompression). Verarbeitet auch Frames ohne Größenangabe.
* **Protobuf:** kein `protobufjs`. Es sind nur drei winzige Nachrichten zu lesen (Medienliste, Notiztyp-, Feld-, Vorlagen-Konfiguration, Stapelart). Ein eigener Wire-Format-Parser (`protobuf.ts`, rund 80 Zeilen) spart Bundle-Größe. Unbekannte Felder werden übersprungen.
* **Variantenerkennung:** nach Dateinamen im ZIP (`anki21b` vor `anki21` vor `anki2`). Die Attrappe wird am Inhalt erkannt (eine Notiz mit „Please update to the latest Anki version“) und als `dummyDetected` gemeldet. Besteht ein Paket nur aus der Attrappe, wirft der Leser `AnkiError('DUMMY_ONLY')`, damit nie stillschweigend eine Hinweiskarte importiert wird.
* **Zwischendarstellung:** neutral und ohne Abbildung auf unsere Kartentypen (`AnkiCollection`: Stapel mit Pfad und Elternstapel, Notiztypen mit Feldern und Vorlagen, Notizen, Karten mit Planungsdaten, Revlog, Medien). IDs bleiben `number` (Anki-IDs sind Millisekunden-Zeitstempel und passen in 2^53). Bildverdeckung wird am `original_stock_kind = 6` erkannt, bei alten Sammlungen am Cloze-Typ mit den Feldern „Occlusion“ und „Image“.
* **Testpakete:** `src/testing/fixtures.ts` erzeugt alle Varianten zur Testlaufzeit aus selbst geschriebenen Inhalten (Zstd über `node:zlib`, nur in Tests und im Skript `pnpm --filter @kartei/anki fixtures`, nicht im Browser-Bundle). Es entstehen keine Dateien im Repo.

## Alternativen

* `wa-sqlite` mit OPFS: schneller bei großen Dateien, aber komplexer (asynchrone VFS, Worker-Pflicht) und für einen einmaligen Import unnötig.
* JSZip: größer, asynchron, kein Teilentpacken per Filter.
* `protobufjs`: mit `.proto`-Dateien und Laufzeit deutlich größer als der Nutzen.
* WASM-zstd (z. B. `zstddec`): schneller, aber zusätzlicher WASM-Ladeweg. `fzstd` genügt für Importgrößen. Bei Messungen mit Mellis Sammlung neu bewerten.

## Folgen

* Die Abbildung auf Kartentypen (M3-Kartenmodell) setzt auf `AnkiCollection` auf und liegt außerhalb dieses Pakets.
* Der Leser lädt das ganze Paket als `Uint8Array`. Für sehr große Pakete muss der Aufrufer (Worker) die Datei als `ArrayBuffer` aus `File` lesen, Streaming der ZIP-Datei ist nicht vorgesehen.
* Neue Anki-Schemaversionen (Spalten in `cards.data`, weitere Stapelarten) fallen erst bei Tests mit echten Dateien auf, daher der optionale Test mit `ANKI_PRIVATE_FIXTURE`.

## Härtung (Review)

* **Zip-Bomben:** `ReadOptions.limits` mit `maxEntryBytes` (Standard 256 MiB, gilt für jeden entpackten ZIP-Eintrag und jede zstd-Ausgabe) und `maxTotalBytes` (Standard 8 GiB, Summe der angegebenen Größen aller Einträge, nur Plausibilitätsgrenze gegen gefälschte Archive, kein Speicherschutz; Medien werden einzeln bei Bedarf entpackt, der Speicherschutz ist `maxEntryBytes`, die Datenbank liegt zusätzlich als Kopie in sql.js; auf Mobilgeräten senkt der Aufrufer die Grenzen). Geprüft wird vor dem Entpacken über `originalSize` im fflate-`filter`. zstd wird gestreamt, die Ausgabe gezählt und bei Überschreitung abgebrochen, dazu wird eine im Frame angegebene Größe vorab geprüft. Fehlercode `TOO_LARGE`.
* **Fehler:** Der Leser wirft nur `AnkiError` mit Code (`NOT_A_ZIP`, `BAD_ARCHIVE`, `NO_COLLECTION`, `DUMMY_ONLY`, `BAD_DATABASE`, `BAD_SCHEMA`, `BAD_PROTOBUF`, `BAD_MEDIA_LIST`, `BAD_COMPRESSION`, `TOO_LARGE`), die Ursache steht in `cause`. `DUMMY_ONLY` gilt auch, wenn die Attrappe in `collection.anki21` steckt.
* **Mediennamen** werden unverändert aus dem Paket übernommen und können `../`, absolute Pfade oder Trennzeichen enthalten. Die Importschicht muss sie bereinigen, bevor sie als Dateiname oder Schlüssel dienen.
* **sql.js-Instanz:** wird je Optionsobjekt (Identität) einmal initialisiert. Wer immer dasselbe Objekt übergibt, teilt eine Instanz.
* `media.get` entpackt pro Aufruf einen Eintrag. fflate liest dazu das Inhaltsverzeichnis neu (billig gegenüber dem Entpacken), ein eigener Index lohnt erst bei Messungen mit großen Sammlungen.

# Format `.lernpaket` (Version 1)

Verbindlich: ADR 0016, Konzept 6. Diese Seite beschreibt, was Werkzeuge (Projekt-Pipeline, andere Agenten) schreiben dürfen. Das JSON Schema steht in `lernpaket-v1.schema.json` und wird aus den Zod-Schemas in `packages/format/src/schema/` erzeugt (`pnpm --filter @kartei/format schema`). Ein Test stellt sicher, dass die eingecheckte Datei aktuell ist.

Wer Stapel erzeugen will, beginnt mit der [Anleitung für Agenten](stapel-erstellen.md). Sie enthält Beispiele für alle Kartentypen, Regeln zur Versionierung und ein Bauskript.

## Aufbau

ZIP mit `manifest.json` (zuerst gelesen), `content.json`, optional `progress/cards.jsonl` und `progress/logs-NNNN.jsonl` (nur mit Lernstand) und `media/<id>.<ext>`.

Die Reihenfolge der Einträge im ZIP ist nicht festgelegt. Leser finden die Einträge über das zentrale Verzeichnis. Die App schreibt `manifest.json` als letzten Eintrag, weil erst dann die Zahlen in `counts` feststehen (siehe Export).

* **Manifest:** `format: "lernpaket"`, `version: 1`, `kind` (`share`, Standard, oder `backup`), `includesProgress` (Standard `false`), optional `createdAt`, `createdBy`, `counts`, `cardTypes`, `packageId`, `packageVersion`. Die letzten beiden benennen Paket und Fassung (ADR 0036). Ein unbrauchbarer Wert gilt als nicht angegeben und macht die Datei nie ungültig.
* **Inhalt:** `sources`, `presets`, `decks`, `notes`, `media`, `glossaries`, `glossary` (Einträge), `links`, bei Sicherungen zusätzlich `exams`, `dayPlans` und `settings`. Alle Listen sind optional.
  * `glossaries`: `id`, `name`, optional `description`, `defaultSourceId`. `glossary`: `id`, `term`, optional `glossaryId`, `synonyms`, `latin`, `short`, `long`, `sources`, `image` (Medien-ID). Ein Eintrag ohne `glossaryId` oder mit unbekanntem Glossar kommt in ein Glossar „Import“ (feste ID, wird nur einmal angelegt).
  * `links`: `id`, `fromNoteId`, `to` (`noteId`, `deckId` oder `tag`), `kind`, optional `note`. Zusätzlich dürfen Notizen ein eigenes `links`-Feld ohne ID tragen, die ID wird dann aus Notiz, Art und Ziel abgeleitet.
  * `exams` (`id`, `name`, `date`, `scope`, `targetRetention`, `shortTerm`) und `dayPlans` (`date`, `kind`, `minutes`) stehen nur in Sicherungen, nie in geteilten Paketen. In einer geteilten Datei werden sie beim Import ignoriert und im Bericht gezählt.
* **Lernstand:** eine Karte beziehungsweise ein Protokoll je JSON-Zeile. `fsrsBefore` und `fsrsAfter` dürfen fehlen, sie werden beim Import neu berechnet.

## Regeln für Pipelines

* **IDs** sind beliebige nicht leere Zeichenketten bis 200 Zeichen (`d-pharma`). Eine UUID bleibt, jede andere wird beim Import deterministisch zu einer UUIDv5 (`localId`). Dieselbe Datei ergibt immer dieselben lokalen IDs.
* **Zeitstempel** sind optional. Fehlende Werte setzt der Import.
* **Standardwerte:** `tier` = `kern`, `tags` und `sources` leer, `parentId` = `null`, `archived` = `false`. Fehlende Felder eines Kartentyps (zum Beispiel `reverse` bei `basic`) nimmt der Import aus dem Standard des Typs.
* **`fields`** werden gegen das Schema des Kartentyps geprüft. Ein unbekannter Typ ist gültig, die Felder bleiben unverändert erhalten.
* **Medien:** kanonisch `![](media:<id>)` und `image: { mediaId, width, height }`. Beim Einlesen sind auch Pfade erlaubt (`![](media/herz.webp)`, `image: "media/herz.webp"`).
* **Unbekannte Felder** bleiben in allen Datensätzen erhalten (neue optionale Felder erhöhen die Version nicht).
* **Glossar und Verknüpfungen** werden importiert (ADR 0019 Abschnitt 9), idempotent über die ID und nach der Aktualisierungsregel der Datei (`ifNewer` bei Sicherungen, `merge` beim Hinzufügen und `always` beim Überschreiben eines geteilten Pakets). Lokal gelöschte Datensätze bleiben gelöscht, ein Eintrag eines lokal gelöschten Glossars wird übersprungen. Eine Verknüpfung, deren Quellnotiz nach dem Import nicht lokal existiert, wird verworfen und im Bericht gezählt. Ziele dürfen fehlen. Dienstplan: ein Datensatz je Datum, ein vorhandener lokaler Tag wird ersetzt statt verdoppelt.

## Versionen

`version` steigt nur bei inkompatiblen Änderungen. Eine Datei mit höherer Version als die App wird vollständig abgelehnt (`UNSUPPORTED_VERSION`, „Bitte die App aktualisieren“). Ältere Versionen laufen über reine Funktionen `migrations[n]` (n nach n+1) auf dem rohen JSON vor der Prüfung. Für jede Version liegt eine selbst geschriebene Beispieldatei in `packages/format/fixtures/v<n>/`, die für immer importierbar bleiben muss.

## Fehlercodes

`NOT_A_ZIP`, `NOT_A_LERNPAKET`, `UNSUPPORTED_VERSION`, `BAD_JSON`, `INVALID` (mit Pfad der ersten ungültigen Stelle, ohne Inhalt), `TOO_LARGE`.

## Export der App

`exportLernpaket(store, { kind, deckIds, includeProgress, includeMarkNotes, createdBy })` in `packages/format/src/export.ts` liefert die Datei als Folge von ZIP-Stücken (`AsyncGenerator<Uint8Array>`). Notizen und Protokolle werden seitenweise gelesen (höchstens 5.000 je Abruf) und sofort geschrieben, die App hält nie alle auf einmal. JSON wird mit `deflate` gepackt, Medien werden unverändert durchgereicht. MIME `application/vnd.kartei-affchen.lernpaket+zip` (`LERNPAKET_MIME`).

| | Teilen (`share`) | Sicherung (`backup`) |
| --- | --- | --- |
| Stapel | gewählte Stapel mit allen Unterstapeln, sonst alle lebenden. Ein gewählter Unterstapel wird im Paket zur Wurzel (`parentId: null`). | alle lebenden, archivierte eingeschlossen |
| Notizen | lebende Notizen dieser Stapel | alle lebenden Notizen |
| Karten und Protokolle | nur mit `includeProgress`: lebende Karten und deren Protokolle | immer: alle Karten lebender Notizen einschließlich weich gelöschter, alle Protokolle dieser Karten (alle Arten, `undo` eingeschlossen) |
| Notizen zu markierten Karten | nur mit `includeMarkNotes`, als `feedback` in `content.json` (`noteId`, `cardId`, `cardKey`, `text`), nie in `progress/cards.jsonl` | an der Karte (`markNote`) |
| Einstellungen | wirksam wie beim Absender, siehe unten | wörtlich wie gespeichert |
| Presets | die von den Stapeln genutzten, geerbte und das Standard-Preset eingeschlossen | alle lebenden |
| Glossar | bei gewählten Stapeln nur die Einträge, die deren Karten zeigen, und deren Glossare, bei allen Stapeln vollständig | vollständig |
| Quellen | die von den Notizen und den enthaltenen Glossaren genutzten | alle lebenden |
| Medien | die in den Notizen und den enthaltenen Glossar-Einträgen verwiesenen | alle lebenden |
| `settings` | nein | ja, ohne `updatedAt` |

Weitere Regeln:

* Datensätze werden wörtlich geschrieben, mit Zeitstempeln und unbekannten Feldern. Beim Stapel heißt `overrides` im Paket `settings`. Ein Verweis auf ein gelöschtes Preset wird zu `presetId: null`.
* **Geerbte Einstellungen beim Teilen:** Ein Stapel, dessen Oberstapel nicht im Paket ist, bekommt im Paket das Preset, das für ihn gilt (vom nächsten Oberstapel mit Preset, sonst das Standard-Preset des Absenders), und in `settings` die abweichenden Werte der Oberstapel bis zu diesem Preset. Eigene Werte des Stapels gehen vor. Unterstapel im Paket erben weiter und bleiben unverändert. Beim Import in einen schon vorhandenen Stapel gilt die Regel für Stapel: `settings` der Datei werden übernommen, die lokale Preset-Zuordnung bleibt. Gilt beim Absender gar kein Preset, trägt das Paket keines, und beim Empfänger greift dessen eigenes Standard-Preset.
* **Glossar beim Teilen gewählter Stapel:** Enthalten sind Einträge, auf die eine Notiz mit `[[g:…]]` verweist, und bei eingeschalteter Auto-Verlinkung die im Text gefundenen Begriffe, jeweils in den Glossaren, die für den Stapel eingestellt sind. Gesucht wird im gespeicherten Markdown. Deshalb kann ein Begriff aus einer Lücke, einer Überschrift oder Code mitgehen, obwohl die Lernansicht ihn dort nicht verlinkt.
* `progress/cards.jsonl` trägt `key`, sofern der Kartentyp den Schlüssel aus den heutigen Feldern ableiten kann. Eine weich gelöschte Karte, deren Schlüssel aus den Feldern verschwunden ist, hat keinen `key`. Beim Wiederherstellen in dieselbe Notiz zählt dann ihre Karten-ID.
* Ein Medium ohne gespeicherte Bytes fehlt in `content.media`, damit kein Eintrag auf eine fehlende Datei zeigt.
* Gelöschte Notizen, Stapel, Presets, Quellen und Medien, laufende Sitzungen, Fehlerprotokoll und Geräte-ID sind nie enthalten.

## Einlesen

`readLernpaket(bytes, { registry, limits?, update?, ingestPath?, signal?, now? })` in `packages/format/src/read.ts` liest die ganze Datei und prüft sie, **bevor** der Aufrufer irgendetwas schreibt. Ergebnis: ein `ImportBundle` (`origin: 'lernpaket'`, `kind` aus dem Manifest), dazu `media` und `manifest`. Der Aufrufer speichert zuerst `media.items` (je Medium `meta` für `store.media.put` und `bytes()`), dann ruft er `applyImport` auf. Jeder Fehler wird als `FormatError` mit Code und Pfad der ersten ungültigen Stelle geworfen, nie mit Karteninhalt in der Meldung.

Reihenfolge der Prüfungen:

1. **ZIP und Grenzen:** zentrales Verzeichnis lesen, doppelte Namen ablehnen. Je Eintrag höchstens 256 MiB, `content.json` höchstens 64 MiB, alle Einträge zusammen höchstens 4 GiB (Plausibilitätsgrenze gegen Zip-Bomben), höchstens 100.000 Einträge. Maßgeblich ist die im ZIP angegebene Größe, vor dem Entpacken geprüft. Gibt der Kopf weniger an, als wirklich drinsteckt, schneidet fflate bei der angegebenen Größe ab, der Speicher bleibt begrenzt, und der Rest scheitert an der JSON- oder Hash-Prüfung. Alle Grenzen sind über `limits` einstellbar.
2. **Manifest:** `manifest.json` fehlt oder `format` falsch → `NOT_A_LERNPAKET`. `version` höher als `CURRENT_VERSION` → `UNSUPPORTED_VERSION`, **bevor** etwas anderes gelesen wird. Ältere Versionen laufen über `migrateRaw`.
3. **JSON:** Manifest, `content.json` und jede Zeile der `progress/*.jsonl` müssen JSON sein, sonst `BAD_JSON` mit Pfad (bei Zeilen `progress/logs-0001.jsonl:12`). Die Meldung zitiert nie den Inhalt.
4. **Schemas:** Zod-Prüfung von Manifest, Inhalt, Karten und Protokollen (`INVALID` mit Pfad). Die Felder jeder Notiz werden gegen den Kartentyp geprüft (`content.notes[3].fields.front`). Notizen mit einer `typeVersion`, die neuer ist als der lokale Typ, und Notizen unbekannter Typen werden nicht geprüft, sondern unverändert übernommen. Stapel müssen einen Elternstapel in der Datei haben und dürfen keinen Kreis bilden.
5. **Medien** (siehe unten).
6. **Pfadverweise** über `ingestPath` (als letzter Schritt).

Umsetzung ins Bundle: Stapel werden Eltern vor Kindern sortiert, `position` fehlend wird nach Reihenfolge im Array vergeben, `settings` wird zu `overrides`. Notizen mit `deletedAt` werden nicht übernommen, sondern in `unsupported` gezählt (`deletedNotes`), ebenso Karten und Protokolle ohne zugehörige Notiz bzw. Karte (`orphanCards`, `orphanLogs`). Regel zum Aktualisieren: Sicherung `ifNewer`, Teilen `always`, mit `update` überschreibbar. Die Regel für Stapel, Presets und Quellen folgt (`ifNewer`, `always` und `merge` bleiben, `ifSourceChanged` wird `never`). Die App stellt geteilte Pakete beim Hinzufügen auf `merge` um. Bei geteilten Paketen steht in `package`, welches Paket und welche Fassung es ist.

### Medienregeln

* **Medien mit `id` und `hash`** (`content.media`): SHA-256 der Bytes im ZIP gegen `hash` (Hex, auch `sha256:`-Präfix). Der Typ wird an den ersten Bytes erkannt (PNG, JPEG, GIF, WebP, AVIF, MP3, AAC, M4A, OGG, WAV, WebM), nie SVG, und muss zur Familie des angegebenen `mime` (`image` oder `audio`) passen. Gespeichert wird `meta.mime` mit dem erkannten Typ. Ein Medium mit anderem Hash, falschem Typ oder fehlender Datei wird verworfen und in `media.counts` gezählt (`discardedHash`, `discardedType`, `discardedMissing`). Die Notizen bleiben.
* **Medien-IDs**, die keine UUID sind, werden wie alle IDs zu `localId('media', …)`; `media:<id>` in Feldern wird mitgezogen.
* **Pfadverweise** (`![](media/x.webp)`, `image: "media/x.webp"`) liefert `ingestPath(pfad, bytes)` an den Aufrufer, der sie wie einen Upload speichert (`ingestImage`) und `{ id, width, height }` oder `null` zurückgibt. Aufgerufen wird einmal je Pfad und nur für Rasterbilder, nie für SVG, unsichere Pfade (`..`, `\`, Steuerzeichen) oder fehlende Dateien. Verweise im Bundle werden auf `media:<id>` bzw. `{ mediaId, width, height }` umgeschrieben. Ohne Rückruf oder bei `null` ist der Pfad verworfen (`pathsDiscarded`): ein Bild im Markdown verschwindet aus dem Text, eine Notiz, deren `image`-Feld verworfen wurde, entfällt (`unsupported.notesWithoutImage`). Auch wer nur zählt und nichts speichert (die Import-Vorschau), muss deshalb `ingestPath` liefern, dort mit Platzhaltergröße. Die Kartenzahl einer Vorschau kommt aus `countBundleCards`, weil ein geteiltes Paket keine Karten enthält.
* **Speicher:** Die ZIP-Bytes liegen als Ganzes im Speicher. Medien werden einzeln entpackt, geprüft und wieder freigegeben; `bytes()` entpackt beim Speichern noch einmal. Lernstand wird vollständig geparst.

## Wiederherstellen und Teilen in der App

Beide Wege laufen auf der Seite „Daten“ (`/daten`) und benutzen denselben Import-Kern (`applyImport`). Bei jedem Import gilt: Nichts Lokales wird gelöscht, Protokolle werden vereinigt, Kartenstände werden aus den Protokollen neu berechnet. Was lokal gelöscht wurde, bleibt gelöscht, außer der Dialog soll es zurückholen (ADR 0032).

* **Wiederherstellen** nimmt nur Dateien mit `kind: "backup"`. Andere lehnt die App ab („Diese Datei ist keine Sicherung“). Die Regel ist `ifNewer`: Eine Notiz der Datei ersetzt die lokale nur, wenn sie neuer ist. Weich gelöschte Karten kommen mit ihrem Lernstand zurück. `settings` werden nur in eine leere Datenbank oder nach Zustimmung übernommen. In eine nicht leere Datenbank bietet die App zuerst „Vorher sichern“ an.
* **Teilen, neue Fassung abgleichen (ADR 0036):** Ein geteiltes `.lernpaket` (`kind: "share"`) wird mit der Regel `merge` hinzugefügt. Je Notiz und Teil (Inhalt, Tags, Ebene, Quellen, Zusatz, Lizenz) vergleicht die App, was die Datei beim letzten Mal enthielt, was hier steht und was die Datei jetzt enthält. Hat nur der Autor geändert, kommt die Datei, hat nur der Lernende geändert, bleibt seine Fassung. Haben beide geändert, ist es ein Konflikt, und die eigene Fassung bleibt, solange nichts anderes gewählt wird. Notizen werden über `externalId` oder `id` gefunden. Anmerkung (`annotation`), Markierungen samt Notiz (`markNote`) und Lernstand überschreibt der Import nie. `feedback` liest er nicht ein (ADR 0030).
* **Was die App sich dafür merkt:** am obersten Stapel `packages[<Kennung>]` (`version`, `createdAt`, `importedAt`), an Notizen `import.package` und `import.base`, an Stapeln, Quellen, Presets, Glossar und Verknüpfungen `import.base`. Beim Teilen lässt der Export diese Angaben weg, und der Leser übergeht sie in geteilten Dateien. Sicherungen enthalten sie.
* **Anki-Dateien** haben stattdessen die Option „Lokale Änderungen behalten“ (`ifSourceChanged`, standardmäßig an), siehe `docs/anki-import.md`.
* **Sicherungserinnerung:** Die Einstellung `backupReminderDays` (ganze Zahl 0 bis 365, Standard 3, 0 = aus) steuert den Hinweis auf der Startseite. Er erscheint, wenn es Bewertungen gibt, die noch in keiner Sicherung stehen, und die letzte Sicherung (oder bei noch keiner die älteste ungesicherte Bewertung) mindestens so viele Tage zurückliegt. Bearbeitungen von Notizen zählen nicht. Der Wert steht in den Einstellungen der Seite „Daten“ und in der Sicherung selbst (`settings`). Das Datum der letzten Sicherung (`lastBackupAt`) bleibt gerätelokal und steht nicht in der Datei.
* **Dateiname der Sicherung:** `kartei-affchen-sicherung-JJJJ-MM-TT.lernpaket`.

## Stand

Umgesetzt sind Schemas, JSON Schema, ID-Abbildung, Migrationsgerüst, Prüfung (`parsePackage`, `checkNoteFields`), Import-Kern (F5), Export (F6, „Jetzt sichern“ auf der Seite „Daten“), Einlesen mit Wiederherstellen (F10) sowie Worker, Importdialog und Erinnerung (F11, F12). Die Rundreise Sicherung → leere Datenbank ist als Test abgedeckt. Anki-Dateien beschreibt `docs/anki-import.md`.

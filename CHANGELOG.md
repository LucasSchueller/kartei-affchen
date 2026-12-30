# Changelog

Alle nennenswerten Änderungen, gegliedert nach Versionen (SemVer). Einträge entstehen aus den Conventional Commits.

## Unveröffentlicht

### Features

- Android-App: Neue Versionen holt sie sich selbst vom Server und bietet sie an, wenn gerade nicht gelernt wird. Startet eine neue Version nicht richtig, kehrt die App zur vorigen zurück. Eine neue APK braucht es nur noch, wenn sich am Android-Teil etwas ändert (ADR 0043).

## 0.7.0 · 2026-12-29

Neue Kartenart „Ablauf“, auch genau wie die Vorlage, dazu Farbwelten, 1000 Level und Quellen mit Link. Die Claude-Verbindung kennt den neuen Stand. Keine Datenbank-Migration, keine neue Umgebungsvariable.

### Features

- Quellen haben ein Feld „Link“. Belege unter der Karte, im Glossar und im Kartentext öffnen ihn in einem neuen Tab.
- Kartenliste: Ein Klick auf eine Karte klappt ihre Optionen auf und wieder zu, die Leertaste ebenso, jetzt mit Animation, genauso bei den Optionen eines Stapels. Rechts lernt ein Play-Knopf genau diese Karte, die Vorschau liegt unter „Ansehen“.
- Tags mit Kategorie (`Kardio::ACS`) stehen lesbar da: klein als Pfad („Kardio › ACS“), eine Zeile je Kategorie. Tags wie `Kartenart::Ablauf` erscheinen als Etikett rechts daneben. Geschrieben und gesucht wird wie bisher.
- Stapelliste: Der Pfeil zum Ein- und Ausklappen steht vorn.
- Neue Kartenart „Ablauf“: farbige Kästen mit Verzweigungen, die du einzeln umdrehst (ADR 0042).
- Abläufe lassen sich auch genau wie die Vorlage zeigen, mit gleichen Abständen, Formen, Farben und geknickten Pfeilen. Du schaltest zwischen „Wie im Original“ und „Gut lesbar“ um und kannst das Blatt vergrößern.
- Claude-Verbindung: Claude kann Abläufe vorschlagen, auch wie im Original, dazu Quellen mit Link und Hintergrundtext. Der Vorschlag zeigt beides vor dem Annehmen. Alle Werkzeuge und Felder sind genauer beschrieben.
- Farbwelten: Unter „Aussehen“ gibt es neben Blau jetzt Rosa, Flieder und Minze, in Hell und Dunkel (ADR 0041).
- 1000 Level statt zwölf, mit acht neuen Rängen und Kleidungsstücken. Niemand verliert ein Level.
- Mehr Farbe: Symbole sind bunter, der aktive Tab hat je Bereich eine eigene Farbe, und Stapel ohne gewählte Farbe bekommen automatisch einen zarten Ton (ADR 0040).

### Fixes

- Bildverdeckung: Ein Tipp auf den vergrößerten Text schließt ihn, statt das Feld dahinter aufzudecken. Nach etwa zwei Sekunden verschwindet er von selbst.
- Blätter zum Anlegen und Bearbeiten: Auch wer mit der Zurück-Geste oder der Zurück-Taste die Seite verlässt, wird bei ungespeicherten Eingaben gefragt. Vorher gingen sie verloren.

## 0.6.0 · 2026-12-28

Ruhigere Gestaltung in der ganzen App, Karten per Tipp aufdecken und genauere Hinweise beim Stapel-Update. Keine Datenbank-Migration, keine neue Umgebungsvariable.

### Features

- Ruhigere Gestaltung in der ganzen App: Listen sind eine Fläche mit einer kurzen Angabe je Zeile, angelegt und bearbeitet wird überall im gleichen Blatt, Seltenes liegt hinter „…“. „Alle Karten“ erreichst du über die Lupe. Schließt du ein Blatt mit Änderungen, fragt die App nach (ADR 0039). Kontrollkästchen und Auswahlpunkte haben eine eigene, größere Form.
- Lernen: Ein Tipp auf die Karte deckt sie auf, und sie dreht sich dabei um. Das gilt für Karten, auf denen es nichts auszuwählen oder auszufüllen gibt. Der Knopf und die Leertaste bleiben.
- Stapel-Update: Der Abgleich sagt vorher, wenn eine neue Fassung schon gelernte Karten wegnimmt, und kennzeichnet entfallene Notizen, die du selbst bearbeitet hast. Behältst du bei einem Konflikt deine Fassung, bleiben auch die gelernten Karten (ADR 0037).

### Fixes

- Konto und Verwaltung: Knöpfe neben langen Namen brechen auf dem Handy nicht mehr Buchstabe für Buchstabe um.
- Sync: Eine Notiz, die schon früher über 1 MB groß war, kommt nach dem Kürzen vollständig auf den anderen Geräten an.
- Karten-Editor: Direkt nach „Markieren“, „Fett“, „Liste“ oder „Lücke“ springt die Eingabe nicht mehr zurück und ersetzt dort keinen Text.
- Stapelsymbole: In der Auswahl bleibt kein Symbol mehr leer, wenn seine Datei in einem ungünstigen Moment fertig lädt.

## 0.5.0 · 2026-12-27

Neuer Karten-Editor, Karten markieren, Lernplan, Stapel-Updates, Konnektor für Claude und viele Korrekturen beim Abgleich. Eine Datenbank-Migration (`0005_konnektor`, nur neue Tabellen), eine neue optionale Umgebungsvariable (`CONNECTOR_ENABLED`, Vorgabe `true`).

### Features

- Konnektor für Claude: Claude schlägt Karten vor, die du in der App annimmst oder ablehnst, und liest auf Wunsch Karten und Lernstand. Einrichten unter Einstellungen, „Claude“ (ADR 0029, `docs/konnektor.md`). Migration `0005_konnektor`, neue Variable `CONNECTOR_ENABLED`.
- Karten markieren: Fähnchen beim Lernen (Taste M) und im Kartenbrowser, Filter „Markiert“ (`ist:markiert`) und eine Sitzung nur mit markierten Karten. Fähnchen aus Anki gelten als Markierung, auch bei schon importierten Karten (ADR 0030).
- Notiz zur Markierung: Frage oder Fehler an einer markierten Karte festhalten. Ein Lernpaket gibt die Notizen als Rückmeldung mit, im Dialog abwählbar. Die Anleitung für Agenten (Fassung 1.4) beschreibt das Einarbeiten.
- Einstellungen: „Kartentypen mit Beispielen“ erklärt jeden Kartentyp und lässt ihn ausprobieren, ohne Lernstand oder Statistik zu ändern. Von dort geht es direkt zu einer eigenen Karte dieses Typs.
- Lernplan unter „Planung“: was an welchem Tag ansteht, ob es bis zur Prüfung reicht und was sich ändert, wenn ein Tag ausfällt (ADR 0034). Die Prüfungsseite rechnet jetzt Wiederholungen mit ein.
- Import und Export: „Mit Claude erstellen“ bietet einen Claude-Skill zum Herunterladen an, der Lernpakete schreibt, mit Anleitung zum Einrichten.
- Karten im Stapel und in „Alle Karten“ ansehen: Ein Klick zeigt die Karte wie beim Lernen, mit Aufdecken und Durchblättern, ohne den Lernstand zu ändern. Einzelne Karten lassen sich direkt lernen, bearbeiten und in einen anderen Stapel verschieben (ADR 0031).
- Ruhigere Stapelansicht: Der Rückweg ist auf allen Unterseiten ein Pfeil neben dem App-Namen, ein Tipp auf das Stapelsymbol ändert Name, Farbe und Symbol, Sortieren ist ein Symbol neben den Reitern.
- Neuer Karten-Editor für alle Kartentypen: Du schreibst direkt auf der Karte. Werkzeuge erscheinen nur beim Schreiben, alles Weitere liegt hinter „Mehr“. Vor dem Verlassen fragt er nach, wenn etwas ungespeichert ist (ADR 0036).
- Bildverdeckung für Behandlungspfade: Felder liegen als Sticker in Form und Farbe des Kastens auf dem Bild, kleine Schrift erscheint vergrößert, dazu „Nächstes Feld“ und eine große Ansicht. Im Editor macht ein Tipp einen Kasten zum Feld, ein Knopf nimmt alle, Sammelkästen lassen sich in Zeilen teilen (ADR 0038). Vorhandene Karten sehen ohne neuen Import neu aus. Weicht eine eingetragene Antwort vom Text im Kasten ab, steht sie nach dem Antippen in einer Blase und nach dem Aufdecken unter dem Bild.
- Stapelübersicht: Stapel mit Unterstapeln lassen sich auf jeder Ebene ein- und ausklappen. Das Gerät merkt sich den Zustand.
- Kartensuche zeigt die Fundstelle, wenn der Titel das gesuchte Wort nicht enthält.
- Suche: Eine Lupe oben rechts öffnet die Kartensuche. In einem Stapel sucht sie zuerst dort und mit einem Tipp überall.
- Die Kartenliste zeigt die eigentliche Frage statt der wiederholten Überschrift. Der Kartentyp steht mit eigenem Symbol darüber, auch in „Alle Karten“, in der Ansicht und in der Vorschau.
- Stapel zeigen die Gesamtzahl der Karten, was heute dran ist und was wegen des Tageslimits noch wartet.
- Import: Der Dialog zeigt vorher, was wegen früheren Löschens fehlen würde, und holt es auf Wunsch zurück, mit altem Lernstand oder als neue Karten (ADR 0032).
- Android-App als Installationsdatei ohne Play Store, mit Anmeldung, Erinnerungen und Teilen (ADR 0028, `docs/android-app.md`).
- Anmeldung mit Google und Passkey in der App über den Browser des Geräts. Das iPhone-Projekt ist vorbereitet, aber noch nie gebaut (ADR 0033, `docs/ios-app.md`).
- Die Antwort ist bei allen Kartentypen klar in Grün hervorgehoben. Die App lässt sich ganz per Tastatur bedienen, `?` zeigt alle Kürzel.
- Zuordnen braucht nur noch einen Tipp je Paar, auch in der Probeklausur.
- Kleiderschrank fürs Äffchen, eigene Rekorde, mehr Sprüche und Animationen (ADR 0024).
- Linkvorschau mit Bild, neue App-Symbole mit dem Äffchen, die App bleibt aus Suchmaschinen heraus.
- Import: Eine neue Fassung eines Lernpakets wird mit dem eigenen Stapel abgeglichen. Der Dialog zeigt vorher, was neu, geändert, auf beiden Seiten geändert oder entfallen ist, jede Notiz alt gegen neu, mit einer Entscheidung je Gruppe. Eigene Änderungen bleiben (ADR 0037).
- Beispielstapel: Die App sagt auf der Startseite und auf der Import-Seite, wenn es eine neue Fassung gibt.
- Lernpaket: `packageId` und `packageVersion` im Manifest benennen Paket und Fassung. Ältere Dateien funktionieren weiter.
- Sicherung: Nach „Jetzt sichern“ sagt die App, wenn Bilder fehlen, weil sie noch nicht auf diesem Gerät geladen sind.
- Betrieb: Skripte für eine verschlüsselte Sicherung außer Haus, das Zurückspielen und eine regelmäßige Probe (`docker/backup/`, ADR 0035), Anleitung in `docs/wiederherstellung.md`.

### Fixes

- „Server aus diesem Gerät wiederherstellen“ lädt auch Bilder sofort wieder hoch. Bisher fehlten sie dem Server und anderen Geräten bis zu einem Tag oder bis zum Neustart der App.
- Import: „Sicherung wiederherstellen“ hing auf dem Entwicklungsstand vor dem Start fest, weil der Dialog endlos nach Gelöschtem suchte.
- Import: Ein neuer Stapel landet nicht mehr auf oberster Ebene, wenn sein Elternstapel früher gelöscht wurde.
- Sync: Beim Anmelden auf einem weiteren Gerät bleiben Tagesbeginn, Zeitzone und die übrigen Einstellungen des Kontos erhalten.
- Sync: Wird die App während des Abgleichs geschlossen, holt sie die Termine der Karten beim nächsten Mal nach. Betroffene Karten werden einmalig neu berechnet.
- Sync: Ein vor mehr als 90 Tagen gelöschter Stapel kommt nach einem neuen Import wieder auf allen Geräten an.
- Import: Auf einem noch nicht abgeglichenen Gerät überschreibt ein Import keine neueren Änderungen aus dem Konto mehr.
- Sync: Karten in einem Stapel, den ein anderes Gerät inzwischen gelöscht hat, bleiben erreichbar. Der Stapel kommt mit ihnen zurück.
- Sync: Notizen über 1 MB werden in den Einstellungen genannt und bleiben vorgemerkt. Gekürzt kommen sie vollständig auf den anderen Geräten an.
- Lernen: Eine Bewertung mit vorgehender Geräteuhr blockiert die Karte nicht mehr.
- Handy: Lange Wörter und breite Tabellen schieben keine Knöpfe mehr aus dem Bild, im Querformat bleibt mehr Platz für die Karte.
- Glossar: Vor dem Löschen eines Eintrags fragt die App nach.
- Barrierefreiheit: Nach einem Seitenwechsel steht der Fokus auf der Überschrift, das Aufdecken wird angesagt.
- Barrierefreiheit: Die Schrift folgt der Textgröße des Browsers. Felder einer Bildverdeckung lassen sich mit der Tastatur anlegen, verschieben und in der Größe ändern.
- Konto: Ein abgelaufener Link zum Zurücksetzen führt direkt zu einem neuen.

## 0.4.0 · 2026-12-27

Farbige Markierungen, verspieltere Oberfläche und ein besserer Import. Keine Datenbank-Migration, eine neue optionale Umgebungsvariable (`EXAMPLES_DIR`).

### Features

- Verspieltere Oberfläche: Seitenübergänge, Kartenwechsel mit Flug und ein Äffchen, das den Fortschritt entlangläuft. Animationen lassen sich abschalten.
- Belohnungen unter `/sammlung`: Bananen, zwölf Level und sechs Abzeichen, berechnet aus den Lernprotokollen. Nichts verfällt, abschaltbar (ADR 0024).
- Der Titel im Browser-Tab zeigt die aktuelle Seite.
- Import: Auf Wunsch überschreibt eine Datei einen vorhandenen Stapel. Wiedererkannte Karten behalten ihren Lernstand, der Dialog zeigt vorher, was entfernt wird (ADR 0027).
- Farbige Markierungen im Kartentext mit sieben Farben, Knopf „Markieren“ in den Textfeldern (ADR 0026).
- Der Anki-Import übernimmt farbige Hintergründe. Ein erneuter Import derselben Datei trägt sie bei vorhandenen Notizen nach, ohne Lernstand oder eigene Änderungen anzutasten. Der Anki-Export gibt sie wieder aus.
- Beispielstapel zum Importieren auf der Seite „Import und Export“, nur für angemeldete Nutzer und nur auf Klick. Neue optionale Umgebungsvariable `EXAMPLES_DIR` (ADR 0025).

### Fixes

- Import-Vorschau eines `.lernpaket`: Bilder, auf die Karten über den Pfad verweisen, gelten nicht mehr als verworfen, und Bildkarten werden mitgezählt. Die Kartenzahl stimmt jetzt mit dem Import überein. Dazu zeigt die Vorschau Quellen und Glossareinträge.

## 0.3.0 · 2026-12-27

Neue Kartentypen, Kartenbrowser, Austausch mit Anki und neu geordnete Einstellungen in einem Release. Keine Datenbank-Migration, keine neuen Umgebungsvariablen.

### Features

- Kartentypen Pfeilkette, Steckbrief, Zuordnen und Merkwort.
- Kartenbrowser mit Suche, Filtern und Sammelaktionen, Karten aussetzen, zurückstellen und zurücksetzen, Stapel archivieren.
- Austausch: CSV-Import, Export für Anki (`.apkg`), CrowdAnki lesen und schreiben, einzelne Stapel teilen.
- Lernmodi Probeklausur und „Zu zweit“, Kritzelblock, Leseeinstellungen für Schriftgröße und Zeilenabstand.
- Vorschau der kommenden Last, Netz der Verknüpfungen, Prüfhinweis nach neuer Auflage einer Quelle.
- Symbolauswahl für Stapel mit 3.878 Symbolen und deutscher Suche, auch offline (ADR 0023).
- Einstellungen mit Übersicht und Unterseiten, beschriftete Stapelmenüs, einstellbarer Beginn des Lerntags.
- Anleitung für Agenten, die Lernstapel erzeugen (`docs/format/stapel-erstellen.md`).

### Fixes

- Anki-Import: Lückentexte werden nicht mehr mit Bildverdeckungen verwechselt (auch bei CrowdAnki), versteckte Antworten bleiben versteckt, weitere Antwortfelder kommen auf die Rückseite.
- Fehler werden überall gemeldet, Netzabfragen haben Zeitgrenzen, der Server übersteht verlorene Datenbankverbindungen.
- Abgelehnte Datensätze halten den Sync nicht mehr auf.
- Sicherungen, Exporte und Fehlerberichte tragen die richtige App-Version.

### Bekannte Grenzen

- Wer betroffene Anki-Notizen schon mit 0.2.0 importiert hat, bekommt sie beim erneuten Import zusätzlich in der richtigen Form, die alten Karten bleiben daneben stehen. Vor dem Aufräumen sichern und nur Karten löschen, deren neue Fassung sichtbar vorhanden ist, nie alle Treffer des Tags `Anki-Import::Prüfen`. Gelöschte Notizen holt ein erneuter Import nicht zurück, und in der App erworbener Lernstand der alten Karten geht verloren.

## 0.2.0 · 2026-12-20

Meilensteine M4 (Anki-Import, `.lernpaket`, PWA), M7 (Sync) und M8 (Lernfunktionen) in einem Release. Drei rein erweiternde Migrationen (`0002_sync`, `0003_medien`, `0004_passkeys`).

### Features

- Anki-Import (`.apkg`, `.colpkg`, alle Sammlungsformate) im Web Worker mit Erhalt der Lernhistorie, Austauschformat `.lernpaket` mit Export, Import und „Jetzt sichern“, installierbare PWA mit Offline-Betrieb.
- Sync zwischen Geräten mit Zusammenführung pro Feld (HLC), Medien-Upload per tus mit Fortsetzen, Abruf mit Cache, Wiederherstellung des Servers vom Gerät, nächtliches Aufräumen unbenutzter Medien.
- Anmeldung mit Passkeys und mit Google (Einladungspflicht bleibt, keine Google-Tokens gespeichert), Anmeldewege in den Kontoeinstellungen.
- Glossar mit Popups, Auto-Verlinkung und „Als Karten lernen“; Verknüpfungen zwischen Notizen mit Rückverweisen und Vorschau, verknüpfte Karten in der Fehlerrunde.
- Kartentypen Freitext (Stichwortabgleich) und Erklärkarte (Aufnahme nur während der Karte).
- Planung: Dienstplan mit Tagesarten und Budget, sanftes Ende, Vorarbeiten, Prüfungstermine mit Bereitschaft und Kurzfrist-Modus, Pomodoro.
- Statistik: Heatmap, Wiederholungen, Behaltensquote, Prognose, Fortschritt, schwächste Karten und Felder.

### Betrieb

- Neue optionale Variablen `MEDIA_MAX_FILE_MB` (32), `MEDIA_QUOTA_MB` (2048), `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (auch `_FILE`). Ohne Google-Werte startet der Server ohne Google.
- Proxy-Anforderungen für tus unter `/api/media/` (Server-Nachricht 014).
- Migrationen `0002` bis `0004` laufen beim Start automatisch, das vorige Image läuft gegen die neue Datenbank weiter.

## 0.0.5 · 2026-12-06

Meilenstein M5 (Konten). Konten bleiben nach dem Update ausgeschaltet, bis der Betrieb `ACCOUNTS_ENABLED=true` setzt.

### Features

- Konten mit E-Mail und Passwort (Argon2id, Mindestlänge 7, Prüfung gegen häufige Passwörter), Sitzungen 60 Tage gleitend, Abmelden auf allen Geräten, Sitzungsliste.
- Einladungen an eine Adresse gebunden, 7 Tage, einmalig; Admin-Adressen nur per Einladung.
- Schutz gegen Passwort-Raten: Zähler pro IP und Konto, wachsende Sperre bis höchstens 60 Minuten.
- Konto löschen inklusive Medien auf dem Server; Daten auf dem Gerät bleiben, außer „Auch hier löschen“ ist angekreuzt.
- Admin-Bereich: Einladungen, Nutzerliste, Reset-Links, Sitzungen beenden, Entsperren; alle Admin-Aktionen werden protokolliert.
- Kommandozeile im Container: `node dist/cli.js invite|reset-link|unlock <adresse>`.
- Seiten für Impressum und Datenschutz aus `LEGAL_IMPRINT_FILE` und `LEGAL_PRIVACY_FILE`.
- Lernen bleibt ohne Konto vollständig nutzbar.

### Betrieb

- Neue optionale Variable `ACCOUNTS_ENABLED` (Standard aus). `/gesund` meldet `accounts`.
- Keine Migration in diesem Release.
- Release-Prüfung startet zusätzlich das vorige Image gegen die neue Datenbank (Abnahmeszenario 14).

### Behoben

- Zod löste im Browser eine CSP-Meldung aus (jetzt ohne `eval`).

## 0.0.4 · 2026-12-05

Meilenstein M3 (Kartentypen) plus Designsprache B, PWA-Verbesserungen und Lernablauf nach wissenschaftlicher Grundlage.

### Features

- Neue Kartentypen als Plugins: Lückentext (eine Karte pro Lücke oder alle in einer, Lücken einzeln aufdeckbar), Single und Multiple Choice (mit Verneinung, Erklärung pro Option, Mischen, Empfehlung statt Selbstbewertung), Bildverdeckung (Editor mit Rechteck, Ellipse, Vieleck, Gruppen, Zoom und Touch; Lernen mit Erkunden und Raten-Modi; markierte Felder empfehlen „Nicht gewusst“).
- Medien lokal: Bilder einfügen per Datei, Kamera oder Zwischenablage, verkleinert auf höchstens 2560 px als WebP, EXIF entfernt, SVG abgelehnt, offline angezeigt.
- Quellenverzeichnis und Belege, auch inline als `[KÜRZEL Seite]`; Ebenen Kern und Vertiefung.
- Designsprache B „Wolkenleicht“ mit Lucide-Icons, Einstellungsseite, Lernansicht als Fokusmodus.
- PWA: Hinweis zum Installieren auf iOS, dauerhafter Speicher, Updates erst nach der laufenden Lernsitzung.
- Lernablauf nach ADR 0013: Lernschritte kommen in derselben Sitzung zurück, Fehlerrunden bis alles gekonnt ist und jederzeit abbrechbar, Standard 2 Bewertungstasten, fällige Karten nach Fälligkeit gemischt. Für Presets ohne eigenen Wert gelten außerdem neue Standards: Durchgänge außer der Reihe zählen für FSRS, Fehlerkarten kommen nach 10 Karten wieder, Lernschritte dürfen bis 20 Minuten früher kommen.
- Lerntag statt UTC-Tag für die FSRS-Planung (ADR 0014, Grenze `dayStartHour`, Standard 4 Uhr).
- Grundlagen für Konten (M5) sind enthalten, aber noch nicht aktiv: Datenbanktabellen, Passwort-Hashing, Anmeldedienst. Ohne Server-Routen bleibt der Konto-Bereich in der App ausgeblendet.
- Anki-Leser (Grundlage für den Import in M4), noch ohne Oberfläche.

### Betrieb

- Server-Migration `0001_konten`: legt nur neue Tabellen an (rückwärtsverträglich).
- Neue optionale Variablen `LEGAL_IMPRINT(_FILE)` und `LEGAL_PRIVACY(_FILE)`, werden gelesen, aber erst mit M5 ausgeliefert (noch ohne Wirkung).
- Sicherheits-Header: `Content-Security-Policy`, `X-Frame-Options: DENY`, CSRF-Prüfung unter `/api/*`.

### Hinweis zum Zurückrollen

Das vorige Image läuft gegen die neue Datenbank weiter (geprüft). Lokale Daten: neue Felder sind optional; Karten der neuen Typen kann 0.0.3 nicht richtig anzeigen; Lerndaten bleiben erhalten. Eine laufende Lernsitzung mit den neuen Ereignissen (Lernschritt-Rückkehr, „Für heute raus“) verwirft 0.0.3 beim Fortsetzen.

## 0.0.3 · 2026-12-05

Meilenstein M2 (Sitzungs-Engine): Lernsitzungen nach Konzept 4.2.

### Features

- `packages/session`: Sitzungs-Engine mit Auswahl (fällig, neu, nur Fehler, Filter, außer der Reihe), Reihenfolge (fest, zufällig, verschachtelt, nach Fälligkeit), Unterstapel nacheinander oder gemischt, Fehlerrunden (Ende des Durchgangs, nach N Karten, Lernschritte, gar nicht), Höchstzahl Runden, „zählt für FSRS“.
- Sitzungen werden lokal gespeichert und lassen sich nach Unterbrechung oder Absturz fortsetzen, ohne dass eine Bewertung fehlt oder doppelt zählt.
- Rückgängig der letzten Bewertung, auch auf dem Abschlussbildschirm. Protokolle werden nie gelöscht, eine Rücknahme ist selbst ein Protokoll.
- Bewertungsschemata mit 2, 4 oder 5 Stufen.
- Einstellungen als Presets mit Vererbung im Stapelbaum und Überschreiben pro Stapel.
- Fehlerbehandlung: Fehlercodes, verständliche Meldungen mit „Erneut versuchen“, lokaler Fehlerbericht zum Kopieren oder Herunterladen ohne Lerninhalte.
- Logging: `@kartei/log`, strukturierte JSON-Logs auf dem Server mit Request-ID, neue optionale Variable `LOG_LEVEL` (Standard `info`).

### Qualität

- Abnahmeszenarien 1 bis 5 aus Konzept 12 laufen als Tests gegen beide Speicher, Szenario 1 zusätzlich im Browser.
- Lokale Datenbank Version 3 (nur neue Tabellen und Indizes).
- Integrationstests laufen nacheinander.

### Hinweis zum Zurückrollen

Ältere Versionen kennen Rücknahme-Protokolle (`kind: 'undo'`) nicht. Läuft nach einem Zurückrollen auf 0.0.2 eine Neuberechnung, kann eine zurückgenommene Bewertung wieder zählen. Der Server ist nicht betroffen (keine Server-Migration).

## 0.0.2 · 2026-12-05

Meilenstein M1 (Lokaler Kern): Stapel und Basis-Karten lokal anlegen und mit FSRS lernen, ganz ohne Server.

### Features

- `packages/core`: Zod-Schemas aller Entitäten, UUIDv7 und deterministische Karten-IDs (UUIDv5), Stapelbaum mit fraktionalen Positionen, Preset-Vererbung, Repository-Schnittstellen mit Vertragstests.
- `packages/scheduler`: FSRS-6 über `ts-fsrs`, deterministische Neuberechnung des Kartenzustands aus Protokollen, Lerntag mit Zeitzone und Tagesbeginn, Tageslimits pro Teilbaum.
- `packages/storage-dexie`: lokale Datenbank (IndexedDB) mit Migrationen, Transaktionen und Live-Abfragen.
- `packages/card-types`: Plugin-Registry und Kartentyp „Basis“ mit optionaler Umkehrkarte.
- `packages/content`: Markdown-Renderer mit Kästen, Medienverweisen und XSS-Bereinigung.
- Web-App: Stapelbaum mit Farben, Verschachteln und Sortieren per Ziehen und Tastatur, Kartenliste mit Editor, Lernansicht mit Bewertung, Anzeige fällig/neu.

### Qualität

- Protokolle gehen nie verloren, auch bei zwei offenen Tabs.
- E2E-Test: Daten und Lernstand überstehen das Schließen und Neuöffnen des Browsers.
- Lint-Regeln gegen fest eingetragene Oberflächentexte und für React-Hooks.

## 0.0.1 · 2026-12-05

Erster Release, Meilenstein M0 (Fundament und erster Deploy).

### Features

- Monorepo mit pnpm-Workspaces, Turborepo, TypeScript strict, ESLint, Prettier, Vitest und Playwright, Paketgerüst nach Konzept Abschnitt 10.
- `packages/db`: Drizzle mit `pg`, Migrationen beim Start mit Advisory-Lock, Anlage der Laufzeit-Rolle `kartei_app`, RLS-Grundgerüst.
- `apps/server`: Hono-Server mit Konfiguration aus Umgebung (`_FILE`), `TRUSTED_PROXIES`, `/gesund`, Auslieferung der Web-App mit SPA-Fallback und Cache-Headern.
- `apps/web`: React-Shell mit i18n (Deutsch), Startseite und Service Worker.

### Betrieb

- Mehrstufiges Dockerfile (`node:26-trixie-slim`, `USER node`, Healthcheck), `docker/compose.dev.yaml`, `docker/compose.ci.yaml`.
- `pnpm verify` und `pnpm smoke` für die lokale Prüfung vor einem Release.
- Release-Workflow für GitHub Actions: Tests, Image, Smoke-Test, Push nach `ghcr.io/lucasschueller/kartei-affchen` nur auf `main`.

### Dokumentation

- ADR 0001 bis 0004 (Werkzeuge, Migrationen, Server-Konfiguration, CI und Release).

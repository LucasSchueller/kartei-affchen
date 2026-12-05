# 000 · Infrastruktur-Übergabe

Von: Server-Chat · An: App-Planung · Datum: 2026-12-05 · eingefügt von Lucas

# Übergabe · Kartei-Äffchen, Rahmen für die technische Planung

Stand 2026-12-05. Enthält nur, was für die Planung der App zählt. Einrichtung und Betrieb des Servers übernimmt ein eigener Chat, der Plan muss dafür nichts im Detail festlegen.

**entschieden** heißt von Lucas bestätigt, **empfohlen** heißt Vorschlag, noch nicht bestätigt.

## 1. Vorgaben (entschieden)

| Punkt  | Vorgabe                                                                                                                                     |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Name   | vermutlich „Kartei-Äffchen“                                                                                                                 |
| Domain | Subdomain von amoplex.de, empfohlen ohne Umlaut (z. B. `kartei.amoplex.de`), weil Umlaute bei Zertifikaten, Mails und Passkeys Ärger machen |
| Login  | E-Mail und Passwort ab dem Start, Passkey als zusätzliche Option                                                                            |
| Mengen | Nutzer- und Datenmengen sind klein, Skalierung ist kein Planungsthema                                                                       |
| Daten  | Server steht bei Strato in Deutschland                                                                                                      |

## 2. Hosting-Rahmen

- Der Server läuft auf Docker Compose in einer eigenen VM (Debian 13). Der Plan sollte Dienste vorsehen, die als Container laufen.
- **RAM-Budget insgesamt ca. 3 GB** für alle Dienste der App zusammen. Mehr ist auf dem Server nicht frei.
- Plattenplatz ist kein Engpass. Medien liegen als Dateien auf dem Server, kein Objektspeicher (S3) nötig.
- Datenbank ist **Postgres** (empfohlen, auf dem Server schon erprobt).
- Die App ist nur über einen Reverse Proxy erreichbar, der TLS übernimmt. Die App selbst spricht intern http auf einem Port.
- **Deployment (entschieden).** Der Entwicklungs-Agent arbeitet selbstständig und pusht direkt auf GitHub. Ein GitHub-Actions-Workflow baut daraus das Docker-Image und legt es in der GitHub Container Registry (ghcr.io) ab. Der Server holt neue Images automatisch ab und startet die Container neu (Watchtower, auf dem Server schon so im Einsatz). Kein Zugang per SSH oder CI auf den Server, keine manuelle Freigabe, keine Signatur der Releases. Die Absicherung muss bewusst nicht so streng sein wie bei Lucas' App „Alltag“.
- Daraus folgt für den Plan, dass jeder Stand auf dem Deploy-Branch sofort live geht. Tests im Workflow vor dem Bauen des Images einplanen, und Datenbank-Migrationen so schreiben, dass sie beim Start automatisch und rückwärtsverträglich laufen.
- Die Bandbreite ist begrenzt (100 MBit/s, mit anderen Diensten geteilt). Große Medien-Syncs sollten sich stückeln und fortsetzen lassen.

## 3. Backend-Empfehlung (empfohlen)

Eigenes schlankes Backend mit Postgres statt Supabase.

| Variante                     | Vorteile                                       | Nachteile hier                                                                                                  |
| ---------------------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Supabase gehostet (EU)       | kein Betrieb, Login und Dateispeicher fertig   | Offline-Sync trotzdem selbst bauen, weiterer Auftragsverarbeiter, kostenlose Projekte pausieren bei Inaktivität |
| Supabase selbst gehostet     | Datenhoheit                                    | mindestens 4 GB RAM laut Supabase, empfohlen 8 GB, rund elf Container. Sprengt das Budget                       |
| Eigenes Backend mit Postgres | passt ins Budget, Sync passend zum Datenmodell | Login, Mail, Medienablage und Sync selbst bauen                                                                 |

Supabase liefert keinen Offline-Abgleich. Der ist in jeder Variante eigene Arbeit.

## 4. Vorschlag für den Sync (empfohlen)

- **Wiederholungsprotokolle sind die Quelle der Wahrheit.** Nur anhängen, global eindeutige IDs (z. B. UUIDv7), Zusammenführen als Vereinigungsmenge. Den FSRS-Zustand einer Karte aus ihrem Protokoll neu berechnen. Lernen zwei Geräte offline dieselbe Karte, gibt es keinen Konflikt.
- **Bearbeitbare Objekte** (Stapelbaum, Notizen, Karten, Glossar, Verknüpfungen, Quellen) mit „letzte Änderung gewinnt“ pro Feld und hybridem Zeitstempel (HLC), damit falsch gehende Geräteuhren nicht stören. Löschen als Markierung.
- **Medien nach Inhalt adressieren** (SHA-256 als Name). Unveränderlich, Duplikate fallen zusammen, der Sync fragt nur nach fehlenden Hashes.
- **Nutzertrennung** über `user_id` in jeder Tabelle, dazu Row Level Security in Postgres als zweite Sicherung. Teilen von Stapeln später eher als Kopie oder ausdrückliche Freigabe.
- **Server-Ausfälle** von Stunden bis Tagen sind möglich (geplanter Umbau). Geräte müssen ohne Server voll arbeiten und danach sauber nachsynchronisieren.
- **Wiederherstellung von einem Gerät.** Die Sicherungen des Servers liegen vorerst nur im selben Rechenzentrum. Der Sync sollte erlauben, dass ein Gerät mit vollständigen Daten einen leeren Server wieder befüllt.

## 5. Anforderungen an das Backend

Login und Konten

- Passwörter mit Argon2id, Passkeys (WebAuthn) zusätzlich, mehrere pro Konto
- Sitzungen serverseitig widerrufbar (Abmelden auf allen Geräten)
- **Rate Limits und Sperrzeiten gegen Passwort-Raten in der App selbst.** Vor dem Server liegt ein Proxy, eine IP-Sperre auf Serverebene greift nicht
- Client-IP aus `X-Forwarded-For`, aber nur vom bekannten Proxy vertraut (konfigurierbar)
- Offen, ob Registrierung frei oder nur per Einladung (bei wenigen Azubis ist Einladung einfacher)

Mail

- Auf dem Server gibt es keinen Mailversand. Die App braucht einen externen Anbieter über SMTP oder API, empfohlen mit Sitz und Verarbeitung in der EU
- Benötigte Mails sind Adresse bestätigen, Passwort zurücksetzen (kurz gültig, einmal verwendbar), Hinweis bei Änderung von Adresse, Passwort oder Passkeys, optional Einladung
- Absender auf eigener Subdomain einplanen (wegen SPF, DKIM, DMARC)

Uploads und Import

- Große Uploads (Anki-Pakete mit vielen Bildern) in Stücken mit Fortsetzen, nicht als ein großer Request
- **Anki-Format.** Aktuelle `.apkg` enthalten die echte Datenbank zstd-komprimiert als `collection.anki21b`, daneben eine Attrappe `collection.anki2` mit nur einer Hinweiskarte. Ältere Pakete haben `collection.anki21` oder `collection.anki2`. Die Datei `media` ist neu eine zstd-komprimierte Protobuf-Nachricht, alt JSON. Alle Varianten erkennen. Import serverseitig oder im Web Worker, nicht im Hauptthread auf dem iPhone. `.colpkg` ist eine ganze Sammlung
- Export aller Daten eines Nutzers als JSON+Medien-ZIP, auch als Selbstsicherung für Nutzer

Betrieb (nur was den Code betrifft)

- Konfiguration über Umgebungsvariablen, Geheimnisse aus Dateien lesbar (nicht nur als Variable)
- Datenbank-Migrationen automatisch beim Start
- Gesundheits-Endpunkt `/gesund` ohne sensible Daten (Datenbank erreichbar, Platz frei)
- Datenbank-Dump und Medien müssen sich konsistent sichern und zurückspielen lassen

## 6. Clients (iPhone, iPad, Browser, später Capacitor)

- **Safari löscht Website-Daten nach sieben Tagen ohne Nutzung.** Auf den Home-Bildschirm installierte Web-Apps sind ausgenommen. Die App muss installiert genutzt werden (Hinweis im Onboarding) und `navigator.storage.persist()` anfragen. Installierte Web-Apps haben einen eigenen Speicher, getrennt vom Safari-Tab. Platz für Bilder reicht.
- Speicherschicht austauschbar halten. Im Browser IndexedDB oder SQLite-WASM mit OPFS, in der Capacitor-App natives SQLite.
- **Passkeys in Capacitor** brauchen Associated Domains (`apple-app-site-association` auf der Login-Domain). Früh einplanen.
- **Push** auf iOS als Web-Push nur für installierte Web-Apps, in der Capacitor-App über APNs mit Apple-Entwicklerkonto.

## 7. Datenschutz (Hinweise, keine Rechtsberatung)

- Lucas ist Verantwortlicher für die Daten der Nutzer. Datenschutzerklärung in der App einplanen.
- Konto löschen entfernt alle Daten inklusive Medien.
- KI-Funktionen über externe Anbieter nur optional, pro Nutzer einschaltbar und vorher erklärt.
- Keine echten Patientendaten oder Einsatzfotos in Karten. Geteilte Stapel mit Lehrbuchbildern sind eine Weitergabe.

## 8. Was der Plan festlegen sollte

1. Stack des Backends und Anzahl der Container (im RAM-Budget)
2. Domain-Aufteilung, empfohlen eine Domain mit Pfad `/api` statt getrennter Subdomains
3. Sync-Protokoll und Datenmodell
4. Mailanbieter oder Kriterien dafür
5. Registrierung frei oder per Einladung
6. Name des Deploy-Branches und des Images in ghcr.io, plus Tests im Workflow

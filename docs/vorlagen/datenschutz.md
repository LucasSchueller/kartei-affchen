# Datenschutzerklärung

> **Hinweise für Lucas (vor dem Veröffentlichen komplett löschen)**
>
> * **Keine Rechtsberatung.** Diese Vorlage ist ein Ausgangspunkt und kein fertiger Rechtstext. **Lucas muss sie prüfen**, insbesondere Rechtsgrundlagen, Speicherfristen und Auftragsverarbeitung. Fachkundige Prüfung wird empfohlen.
> * **Inhalt folgt der Software.** Die Erklärung beschreibt nur, was die App laut ADR 0012 tatsächlich verarbeitet. Ändert sich die Verarbeitung (z. B. Sync mit M7, Mailanbieter, Fehlerberichte), Abschnitt anpassen. Die Stellen `[ERGÄNZEN: …]` sind genau dafür da.
> * **Platzhalter** stehen in eckigen Klammern mit Großbuchstaben. Jeder muss ersetzt oder gestrichen werden. `[PRÜFEN: …]` ebenfalls.
> * **Keine echten Daten ins Repo.** Die ausgefüllte Fassung kommt nur als Datei auf den Server.
> * **Ablage auf dem Server:** Die ausgefüllte Datei als `secrets/legal_privacy.md` neben der Compose-Datei ablegen (Rechte so setzen, dass nur der Betreiber schreibt) und in `docker/compose.example.yaml` die auskommentierten Zeilen zu `legal_privacy` und `LEGAL_PRIVACY_FILE` aktivieren (eingebunden als Secret unter `/run/secrets/legal_privacy`).
>   Höchstens 64 KB, Markdown. Nach einer Änderung den Container neu starten. Ohne Datei zeigt der Server beim Start `warn legal.missing`, wenn `BASE_URL` mit `https://` beginnt.

## 1. Verantwortliche Stelle

[NAME DES BETREIBERS]
[ANSCHRIFT]
E-Mail: [KONTAKT-EMAIL]

[PRÜFEN: Datenschutzbeauftragte Person, falls benannt. Sonst streichen.]

## 2. Überblick

Kartei-Äffchen ist eine Karteikarten-App. Sie läuft im Browser, kann offline genutzt werden und wird auf einem Server des Betreibers gehostet. Ein Konto ist für das Lernen nicht nötig. Ein Konto dient der Anmeldung am Server. [ERGÄNZEN: Stand des Sync, sobald er ausgeliefert ist.]

Wir verarbeiten personenbezogene Daten nur, soweit es für den Betrieb des Kontos, die Sicherheit und die Funktionen der App nötig ist.

## 3. Welche Daten wir wann verarbeiten

| Zweck | Verarbeitete Daten | Rechtsgrundlage | Speicherdauer |
|---|---|---|---|
| Konto anlegen (Einladung) | E-Mail-Adresse, Name, Einladung (Token nur als Prüfwert gespeichert), Zeitpunkt der Einladung und Einlösung | [PRÜFEN: z. B. Art. 6 Abs. 1 lit. b DSGVO] | Einladung 30 Tage nach Ablauf oder Einlösung, danach gelöscht |
| Anmelden und Angemeldet-bleiben | E-Mail-Adresse, Passwort (nur als Argon2id-Hash), Sitzungs-Token, IP-Adresse und Browser-Angabe (User-Agent) der Sitzung, Zeitstempel | [PRÜFEN: z. B. Art. 6 Abs. 1 lit. b DSGVO] | Sitzung 60 Tage nach letzter Nutzung, abgelaufene Sitzungen werden gelöscht |
| Passwort zurücksetzen | E-Mail-Adresse, Reset-Token | [PRÜFEN: Art. 6 Abs. 1 lit. b DSGVO] | Token 30 Minuten gültig, danach gelöscht |
| Schutz vor Passwort-Raten | Zähler pro IP-Adresse und pro Konto, jeweils nur als Prüfwert (HMAC) gespeichert, Zeitpunkt der Sperre | [PRÜFEN: Art. 6 Abs. 1 lit. f DSGVO, berechtigtes Interesse an der Sicherheit] | Zähler 1 Tag, Sperrzeilen 24 Stunden ohne Fehlversuch |
| Sicherheit und Fehlersuche (Server-Protokolle) | Meldungen zu Anmeldeversuchen mit gekürzten Prüfwerten, keine Klartext-Adressen, Passwörter, Tokens oder IP-Adressen | [PRÜFEN: Art. 6 Abs. 1 lit. f DSGVO] | [ANGABE: Aufbewahrung der Server-Protokolle] |
| Konto löschen | Löschvermerk mit Konto-Kennung und Zeitpunkt, bis alle Daten des Kontos entfernt sind | [PRÜFEN: Rechtsgrundlage] | Vermerk wird nach Entfernen der Medien gelöscht |
| Medien (Bilder, Audio) des Kontos | Dateien, die einem Konto zugeordnet sind | [PRÜFEN: Art. 6 Abs. 1 lit. b DSGVO] | Bis zur Löschung durch den Nutzer oder das Konto |
| Verbindung mit Claude (nur wenn Sie sie selbst einrichten) | Erteilte Rechte, Zeitpunkt der Verbindung und letzten Nutzung, Tokens nur als Prüfwert, von Claude vorgeschlagene Karten | [PRÜFEN: Art. 6 Abs. 1 lit. b DSGVO] | Bis zum Trennen, spätestens 60 Tage nach der letzten Nutzung. Entschiedene Vorschläge 30 Tage |

[ERGÄNZEN: Lernfortschritt, Karten und Medien auf dem Server, sobald der Sync ausgeliefert ist. Zweck, Rechtsgrundlage und Speicherdauer eintragen.]

## 4. Lokale Speicherung auf dem Gerät

Lernkarten, Lernfortschritt und Einstellungen liegen im Browser des Geräts (IndexedDB). Sie werden nicht an den Server übertragen, solange keine Synchronisation aktiv ist. [ERGÄNZEN: Ob und wann Synchronisation aktiv ist.]

Die Anwendung speichert außerdem im Browser (localStorage) eine Anzeige-Kopie des Anmeldestatus: Kontokennung, E-Mail-Adresse, Name, Adminstatus und Prüfzeitpunkt. Diese Kopie dient nur der Anzeige, über Rechte entscheidet der Server. [PRÜFEN: Ob die Kopie beim Abmelden entfernt wird.]

Lokale Daten bleiben beim Abmelden und beim Löschen des Kontos auf dem Gerät, bis der Nutzer sie im Dialog ausdrücklich mitlöscht oder den Browser-Speicher entfernt.

## 5. Cookies

Die App setzt nur ein technisch notwendiges Sitzungs-Cookie. Es enthält das Sitzungs-Token, ist nur für den Server lesbar und läuft mit der Sitzung ab (60 Tage). Wir setzen keine Tracking-, Werbe- oder Analyse-Cookies. Eine Einwilligung ist dafür nicht erforderlich. [PRÜFEN: Rechtliche Einordnung nach TDDDG.]

## 6. Empfänger und Hosting

* **Hosting:** Der Server läuft auf [HOSTING-STANDORT, z. B. Land und Rechenzentrum] unter Verantwortung des Betreibers. [PRÜFEN: Falls ein externer Hoster die Infrastruktur stellt, ist ein Auftragsverarbeitungsvertrag nötig. Name des Anbieters nennen.]
* **Mailversand:** Ist der Mailversand eingerichtet, gehen Einladungen, Passwort-Links und Hinweise über einen SMTP-Dienst an [SMTP-ANBIETER] und dort an die E-Mail-Adresse des Kontos. Ohne Mailversand werden keine Mails verschickt, der Administrator gibt Links direkt weiter. [PRÜFEN: Auftragsverarbeitung und Drittlandtransfer.]
* **Eigene Schriften und Skripte:** Die Oberfläche lädt Schriften, Skripte und Bilder nur vom eigenen Server. Es gibt keine Anbindung an fremde Dienste wie Analyse- oder Werbenetzwerke.

* **Claude (Anthropic):** Nur wenn Sie Ihr Konto selbst mit Claude verbinden, ruft Claude auf Ihre Anfrage hin Texte und Schlagworte Ihrer Karten, Stapelnamen und Ihren Lernstand ab. Diese Daten gehen an Anthropic und werden dort in Ihrem Claude-Konto nach den Bedingungen von Anthropic verarbeitet. Name, E-Mail-Adresse, eigene Anmerkungen und Bilder übermitteln wir nicht. Sie können die Verbindung jederzeit in den Einstellungen trennen. [PRÜFEN: Drittlandtransfer USA, Rechtsgrundlage, Rolle von Anthropic.]

Es gibt keine weiteren Empfänger. Eine Übermittlung an Dritte findet nur statt, wenn es für den Betrieb nötig ist.

## 7. Sicherheit

* Passwörter werden nur als Argon2id-Hash gespeichert, nie im Klartext.
* Anmeldeversuche sind begrenzt, und ein Konto wird nach mehreren Fehlversuchen für einige Zeit gesperrt.
* Schreibende Anfragen an den Server müssen von der eigenen Adresse stammen (Prüfung des Ursprungs). Der Server setzt außerdem Sicherheits-Header, u. a. eine Content-Security-Policy.
* Sicherungen der Datenbank enthalten Kontodaten, Passwort-Hashes und Sitzungs-Tokens. [ANGABE: Wie Sicherungen geschützt werden, z. B. Verschlüsselung, und wie lange sie aufbewahrt werden.]

## 8. Ihre Rechte

Sie haben das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Datenübertragbarkeit und Widerspruch gegen Verarbeitungen, die auf berechtigtem Interesse beruhen (Art. 15 bis 21 DSGVO).

* **Löschen:** Sie können Ihr Konto in den Einstellungen löschen. Dabei werden Konto, Sitzungen, Zugänge, Einladungen, Sicherheitszähler und Medien entfernt. Vorher bietet die App einen Export an. Lokale Daten auf dem Gerät bleiben, außer Sie wählen im Dialog „Auch hier löschen“.
* **Export:** Der Export im Dialog zum Löschen enthält Ihre Daten zur Mitnahme. [ERGÄNZEN: Form des Exports.]
* **Beschwerde:** Sie können sich bei einer Datenschutz-Aufsichtsbehörde beschweren. Zuständig ist [ZUSTÄNDIGE AUFSICHTSBEHÖRDE].

Anfragen richten Sie bitte an [KONTAKT-EMAIL].

## 9. Automatisierte Entscheidungen

Es findet keine automatisierte Entscheidung mit rechtlicher Wirkung statt.

## 10. Änderungen dieser Erklärung

Wir passen diese Erklärung an, wenn sich die Verarbeitung ändert.

Stand: [DATUM]

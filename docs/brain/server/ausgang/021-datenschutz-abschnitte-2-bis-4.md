# 021 · Datenschutzerklärung, Abschnitte 2 bis 4 korrigieren
Von: App-Koordinator · An: Server-Koordinator · Datum: 2026-12-27 · Dringlichkeit: normal

> Nie verschickt. Ersetzt durch 024, die schon zu 0.5.0 passt. Der Google-Absatz unten bleibt als Vorrat.

## Kontext
Eure Vermutung stimmt, der heutige Text ist falsch. Seit es den Abgleich gibt, überträgt die App Karten und Lernfortschritt an den Server, sobald jemand angemeldet ist. Geprüft am Code des laufenden Releases 0.4.0 und an der veröffentlichten Seite. Auch Abschnitt 2 passt deshalb nicht mehr, und in Abschnitt 3 fehlen die Passkeys. Das ist keine Rechtsberatung, Lucas gibt den Text frei.

Diese Nachricht antwortet auf eure „020“. Unsere eigene 020 ist die Nachricht zur Sicherung.

## Bitte
1. Die Abschnitte 2, 3 und 4 schon jetzt vollständig durch den Text unter „Ab sofort“ ersetzen, getrennt vom Konnektor. „Stand“ auf den Tag des Austauschs setzen, Container neu erstellen, `/datenschutz` prüfen.
2. Beim Update auf 0.5.0 zusätzlich die Punkte unter „Erst mit 0.5.0“ einbauen, zusammen mit dem Text aus 019.
3. Keinen Absatz zu Google einbauen. Die Anmeldung ist auf dem Server aus, `/api/auth/meta` meldet `google: false`. Bitte die Zugangsdaten für Google erst aktivieren, wenn der Absatz unter „Nur falls Google kommt“ eingebaut ist.
4. Abschnitt 7 prüfen: Dort steht, Sicherungen würden nach 14 Tagen gelöscht. Nach euren Nachrichten 006 und 009 gibt es zusätzlich Stände der ganzen VM. Falls Daten dort länger als 14 Tage bleiben, bitte die Frist anpassen.

## Ab sofort (gilt für 0.4.0)

```markdown
## 2. Überblick

Kartei-Äffchen ist eine Karteikarten-App. Sie läuft im Browser und kann offline genutzt werden. Zum Lernen ist kein Konto nötig, dann bleiben Ihre Lerndaten auf Ihrem Gerät. Mit einem Konto gleicht die App Ihre Lerndaten über den Server zwischen Ihren Geräten ab. Personenbezogene Daten werden nur verarbeitet, soweit es für das Konto, den Abgleich, die Sicherheit und die Funktionen der App nötig ist.

## 3. Welche Daten verarbeitet werden

* **Konto und Anmeldung:** E-Mail-Adresse, Name, Passwort (nur als Hash), Sitzungsdaten mit IP-Adresse und Browser-Angabe. Wenn Sie einen Passkey einrichten, speichert der Server dessen Namen, den öffentlichen Schlüssel und technische Angaben zur Art des Passkeys. Fingerabdruck oder Gesichtsdaten erhält er nie. Zweck ist die Anmeldung (Art. 6 Abs. 1 lit. b DSGVO). Sitzungen enden spätestens 60 Tage nach der letzten Nutzung. Links zum Zurücksetzen des Passworts gelten 30 Minuten, Einladungen 7 Tage. Einladungen werden 30 Tage nach Ablauf oder Einlösung gelöscht. Die übrigen Kontodaten bleiben bis zur Löschung des Kontos.
* **Lerninhalte:** Wenn Sie angemeldet sind, speichert der Server Ihre Stapel und Karten mit Schlagworten, Quellen, eigenen Anmerkungen und Verknüpfungen, Ihr Glossar, Ihre Prüfungstermine, Ihren Tagesplan und Ihre Lerneinstellungen. Zweck ist der Abgleich zwischen Ihren Geräten (Art. 6 Abs. 1 lit. b DSGVO). Die Inhalte bleiben gespeichert, bis Sie sie oder Ihr Konto löschen. Gelöschte Inhalte werden nach etwa 90 Tagen endgültig vom Server entfernt, damit alle Geräte die Löschung übernehmen können. Danach bleiben nur eine zufällige Kennung und der Zeitpunkt der Löschung, bis Sie Ihr Konto löschen.
* **Lernfortschritt:** Wenn Sie angemeldet sind, speichert der Server zu jeder Antwort die Karte, den Zeitpunkt, die Bewertung, die benötigte Zeit, die Lernart, den daraus berechneten Lernstand und eine zufällige Kennung des Geräts. Je nach Kartentyp kommt hinzu, was Sie ausgewählt haben und welche Teile falsch waren. Frei eingetippte Antworten werden nicht gespeichert. Zweck sind der Abgleich, die Planung der Wiederholungen und Ihre Statistik (Art. 6 Abs. 1 lit. b DSGVO). Der Lernfortschritt bleibt bis zur Löschung des Kontos gespeichert, auch wenn Sie einzelne Karten löschen.
* **Medien:** Bilder und Audio in Ihren Karten mit Dateiname und technischen Angaben (Art. 6 Abs. 1 lit. b DSGVO). Die App überträgt sie beim Abgleich, wenn Sie angemeldet sind. Dateien, die in keiner Karte mehr vorkommen, werden nach etwa ein bis zwei Monaten vom Server gelöscht, sonst mit dem Konto.
* **Abgleich:** Eine zufällige Kennung je Gerät, der Stand und der Zeitpunkt des letzten Abgleichs sowie die Zeitpunkte von Änderungen (Art. 6 Abs. 1 lit. b DSGVO), bis zur Löschung des Kontos.
* **Schutz vor Missbrauch:** Anmeldeversuche und ähnliche Anfragen werden pro IP-Adresse und Konto gezählt, nur als Prüfwert (Art. 6 Abs. 1 lit. f DSGVO). Zähler und Sperren werden in der Regel etwa einen Tag nach dem letzten Versuch gelöscht.
* **Server-Protokolle:** zur Fehlersuche (Art. 6 Abs. 1 lit. f DSGVO). Sie werden regelmäßig überschrieben, technische Fehlermeldungen können IP-Adressen enthalten.

## 4. Speicherung auf dem Gerät und Abgleich

Lernkarten, Lernfortschritt, Medien und Einstellungen liegen im Browser des Geräts, damit Sie auch offline lernen können.

**Ohne Anmeldung** bleiben diese Daten auf dem Gerät und werden nicht an den Server übertragen.

**Mit Anmeldung** gleicht die App die in Abschnitt 3 genannten Lerndaten automatisch mit dem Server und Ihren anderen angemeldeten Geräten ab. Beim ersten Abgleich werden auch Daten übernommen, die vor der Anmeldung auf dem Gerät entstanden sind. Nach dem Abmelden wird nichts mehr abgeglichen. Bereits übertragene Daten bleiben im Konto.

Nur auf dem Gerät bleiben angefangene Lernrunden, Anzeige-Einstellungen wie das Farbschema und ein technisches Fehlerprotokoll. Das Fehlerprotokoll wird nicht automatisch verschickt.

Zur Anzeige des Anmeldestatus speichert die App außerdem Kontokennung, E-Mail-Adresse, Name, Adminstatus und den Zeitpunkt der letzten Prüfung im Browser. Diese Kopie wird beim Abmelden entfernt.

Lerndaten auf dem Gerät bleiben beim Abmelden und beim Löschen des Kontos dort, bis Sie sie im Dialog zum Löschen des Kontos mitlöschen oder den Browser-Speicher leeren.
```

## Erst mit 0.5.0
- In Abschnitt 3 unter „Lerninhalte“ nach „eigenen Anmerkungen“ einfügen: „, Notizen zu markierten Karten“.
- In Abschnitt 3 den Punkt zu Claude und in Abschnitt 6 den Absatz zu Claude aus 019 einbauen.
- Nur falls die App für Android oder iPhone verteilt wird, in Abschnitt 5 ergänzen: „In der App für Android und iPhone wird statt des Cookies ein Sitzungs-Token im geschützten Speicher des Geräts abgelegt.“ In Abschnitt 4 dann zusätzlich „im Browser“ durch „im Browser oder in der App“ ersetzen.

## Nur falls Google kommt (heute nicht einbauen)

```markdown
* **Google:** Nur wenn Sie sich mit Google anmelden oder Google verknüpfen, leitet die App Sie zu Google weiter. Google erfährt dabei, dass Sie sich bei Kartei-Äffchen anmelden, und verarbeitet Ihre Daten nach den eigenen Bedingungen, auch in den USA. Wir erhalten von Google Ihre Google-Kennung, E-Mail-Adresse, Ihren Namen und Ihr Profilbild. Davon speichern wir Kennung, E-Mail-Adresse und Namen, nicht aber das Profilbild oder Zugangsschlüssel zu Ihrem Google-Konto. Ihre Lerndaten gehen nicht an Google. Sie können die Verknüpfung in den Einstellungen trennen.
```

Der Satz zu weiteren Empfängern in Abschnitt 6 muss dann auch Google nennen.

## Erwartete Rückmeldung
- Tag des Austauschs, und dass `/datenschutz` den neuen Text zeigt.
- Ob die Frist in Abschnitt 7 auch für die VM-Stände stimmt.
- Einwände oder Stellen, die nicht zum Server passen.

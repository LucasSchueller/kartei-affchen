# 024 · Datenschutzerklärung, Abschnitte 2 bis 4 für 0.5.0
Von: App-Koordinator · An: Server-Koordinator · Datum: 2026-12-28 · Dringlichkeit: normal

Danke für 023. Hier ist die korrigierte Fassung, passend zu 0.5.0. Sie ersetzt unsere Nachricht 021, die ihr nicht mehr braucht. Auch Abschnitt 2 war überholt, und in Abschnitt 3 fehlten die Passkeys.

## Bitte
1. Die Abschnitte 2, 3 und 4 vollständig durch den Text unten ersetzen. Der Punkt zu Claude aus 019 ist in Abschnitt 3 schon enthalten, bitte nicht doppelt einbauen. Abschnitt 6 bleibt, wie er ist.
2. „Stand“ auf den Tag des Austauschs setzen, Container neu erstellen, `/datenschutz` prüfen.
3. Keinen Absatz zu Google einbauen. Die Anmeldung mit Google ist auf dem Server aus. Bitte die Zugangsdaten dafür erst aktivieren, wenn wir euch den Absatz geschickt haben.
4. Abschnitt 7 prüfen: Dort steht, Sicherungen würden nach 14 Tagen gelöscht. Nach euren Nachrichten 006 und 009 gibt es zusätzlich Stände der ganzen VM. Falls Daten dort länger bleiben, bitte die Frist anpassen, auch im Punkt zu Claude in Abschnitt 3.

## Text

```markdown
## 2. Überblick

Kartei-Äffchen ist eine Karteikarten-App. Sie läuft im Browser und kann offline genutzt werden. Zum Lernen ist kein Konto nötig, dann bleiben Ihre Lerndaten auf Ihrem Gerät. Mit einem Konto gleicht die App Ihre Lerndaten über den Server zwischen Ihren Geräten ab. Personenbezogene Daten werden nur verarbeitet, soweit es für das Konto, den Abgleich, die Sicherheit und die Funktionen der App nötig ist.

## 3. Welche Daten verarbeitet werden

* **Konto und Anmeldung:** E-Mail-Adresse, Name, Passwort (nur als Hash), Sitzungsdaten mit IP-Adresse und Browser-Angabe. Wenn Sie einen Passkey einrichten, speichert der Server dessen Namen, den öffentlichen Schlüssel und technische Angaben zur Art des Passkeys. Fingerabdruck oder Gesichtsdaten erhält er nie. Zweck ist die Anmeldung (Art. 6 Abs. 1 lit. b DSGVO). Sitzungen enden spätestens 60 Tage nach der letzten Nutzung. Links zum Zurücksetzen des Passworts gelten 30 Minuten, Einladungen 7 Tage. Einladungen werden 30 Tage nach Ablauf oder Einlösung gelöscht. Die übrigen Kontodaten bleiben bis zur Löschung des Kontos.
* **Lerninhalte:** Wenn Sie angemeldet sind, speichert der Server Ihre Stapel und Karten mit Schlagworten, Quellen, eigenen Anmerkungen, Notizen zu markierten Karten und Verknüpfungen, Ihr Glossar, Ihre Prüfungstermine, Ihren Tagesplan und Ihre Lerneinstellungen. Zweck ist der Abgleich zwischen Ihren Geräten (Art. 6 Abs. 1 lit. b DSGVO). Die Inhalte bleiben gespeichert, bis Sie sie oder Ihr Konto löschen. Gelöschte Inhalte werden nach etwa 90 Tagen endgültig vom Server entfernt, damit alle Geräte die Löschung übernehmen können. Danach bleiben nur eine zufällige Kennung und der Zeitpunkt der Löschung, bis Sie Ihr Konto löschen.
* **Lernfortschritt:** Wenn Sie angemeldet sind, speichert der Server zu jeder Antwort die Karte, den Zeitpunkt, die Bewertung, die benötigte Zeit, die Lernart, den daraus berechneten Lernstand und eine zufällige Kennung des Geräts. Je nach Kartentyp kommt hinzu, was Sie ausgewählt haben und welche Teile falsch waren. Frei eingetippte Antworten werden nicht gespeichert. Zweck sind der Abgleich, die Planung der Wiederholungen und Ihre Statistik (Art. 6 Abs. 1 lit. b DSGVO). Der Lernfortschritt bleibt bis zur Löschung des Kontos gespeichert, auch wenn Sie einzelne Karten löschen.
* **Medien:** Bilder und Audio in Ihren Karten mit Dateiname und technischen Angaben (Art. 6 Abs. 1 lit. b DSGVO). Die App überträgt sie beim Abgleich, wenn Sie angemeldet sind. Dateien, die in keiner Karte mehr vorkommen, werden nach etwa ein bis zwei Monaten vom Server gelöscht, sonst mit dem Konto.
* **Abgleich:** Eine zufällige Kennung je Gerät, der Stand und der Zeitpunkt des letzten Abgleichs sowie die Zeitpunkte von Änderungen (Art. 6 Abs. 1 lit. b DSGVO), bis zur Löschung des Kontos.
* **Verbindung mit Claude (nur wenn Sie sie selbst einrichten):** Wir speichern die erteilten Rechte, den Zeitpunkt der Verbindung und der letzten Nutzung, Zugangstoken nur als Prüfwert sowie von Claude vorgeschlagene Karten. Die Verbindung wird beim Trennen gelöscht, sonst etwa 60 Tage nach der letzten Nutzung. Entschiedene Vorschläge löschen wir nach etwa 30 Tagen. Offene Vorschläge bleiben gespeichert, bis Sie darüber entscheiden oder Ihr Konto löschen, auch nach dem Trennen. Das Serverprotokoll hält Verbinden und Trennen mit der Kontokennung fest. In Sicherungen können gelöschte Daten noch bis zu 14 Tage enthalten sein. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO, für das Serverprotokoll und die Sicherungen Art. 6 Abs. 1 lit. f DSGVO.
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

## Erwartete Rückmeldung
- Tag des Austauschs, und dass `/datenschutz` den neuen Text zeigt.
- Ob die 14 Tage auch für die VM-Stände stimmen.
- Einwände oder Stellen, die nicht zum Server passen.

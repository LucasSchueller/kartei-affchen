# Impressum

> **Hinweise für Lucas (vor dem Veröffentlichen komplett löschen)**
>
> * **Keine Rechtsberatung.** Diese Vorlage ist ein Ausgangspunkt und kein fertiger Rechtstext. Die Pflichtangaben und ihre Form (derzeit § 5 DDG) müssen **von Lucas geprüft** werden, am besten zusätzlich von einer fachkundigen Stelle.
> * **Platzhalter** stehen in eckigen Klammern mit Großbuchstaben, z. B. `[NAME]`, `[ANSCHRIFT]`. Jeder Platzhalter muss ersetzt oder gestrichen werden. Hinweise mit `[PRÜFEN: …]` ebenfalls.
> * **Keine echten Daten ins Repo.** Die ausgefüllte Fassung kommt nur als Datei auf den Server, nie in dieses Repository.
> * **Ablage auf dem Server:** Die ausgefüllte Datei als `impressum.md` auf den Server kopieren (z. B. `/srv/kartei/legal/impressum.md`, Rechte so setzen, dass nur der Betreiber schreibt). Im Compose-File als Datei einbinden, nur lesbar:
>   ```yaml
>   volumes:
>     - /srv/kartei/legal/impressum.md:/etc/kartei/legal/impressum.md:ro
>   environment:
>     LEGAL_IMPRINT_FILE: /etc/kartei/legal/impressum.md
>   ```
>   Höchstens 64 KB, Markdown. Nach einer Änderung den Container neu starten. Ohne Datei zeigt der Server beim Start `warn legal.missing`, wenn `BASE_URL` mit `https://` beginnt.

## Angaben gemäß § 5 DDG

[NAME DES BETREIBERS]
[ANSCHRIFT: STRASSE UND HAUSNUMMER, PLZ, ORT]
[LAND]

Vertreten durch: [NAME DER VERTRETUNGSBERECHTIGTEN PERSON, nur bei Organisationen]

## Kontakt

E-Mail: [KONTAKT-EMAIL]
Telefon: [TELEFONNUMMER, optional]

## Registereintrag und Umsatzsteuer

[PRÜFEN: Nur ausfüllen, falls zutreffend, sonst streichen. Registergericht und Registernummer, Umsatzsteuer-Identifikationsnummer, zuständige Aufsichtsbehörde.]

## Verantwortlich für den Inhalt

[NAME UND ANSCHRIFT der Person, die nach § 18 Abs. 2 MStV für redaktionelle Inhalte verantwortlich ist, falls abweichend vom Betreiber. Sonst streichen.]

## Haftung für Inhalte und Links

Die Inhalte dieser Anwendung wurden mit Sorgfalt erstellt. Für deren Richtigkeit, Vollständigkeit und Aktualität übernimmt der Betreiber keine Gewähr. Die Lerninhalte stammen von den Personen, die sie erstellt oder importiert haben. [PRÜFEN: Ob und wie Nutzerinhalte zu verantworten sind, ergänzen.]

Für Inhalte externer Links sind ausschließlich deren Betreiber verantwortlich. [PRÜFEN: Nur angeben, wenn die Anwendung externe Links enthält.]

## Urheberrecht

[PRÜFEN: Hinweis zu Lizenz und Urheberrecht. Bei Open-Source-Software zusätzlich Link zum Quelltext und zur Lizenz, z. B. [REPO-LINK] und [LIZENZ].]

## Streitbeilegung

Der Betreiber ist nicht verpflichtet und nicht bereit, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen. [PRÜFEN: Ob diese Angabe zutrifft und ob eine andere Pflicht gilt.]

Stand: [DATUM]

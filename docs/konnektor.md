# Konnektor für Claude

Mit dem Konnektor legt Claude Karten direkt in Kartei-Äffchen an und liest auf Wunsch den Lernstand. Entscheidungen und Grenzen stehen in [ADR 0029](adr/0029-claude-konnektor.md), diese Seite beschreibt Einrichtung und Schnittstellen.

## Einrichten

Voraussetzung sind ein Konto in Kartei-Äffchen mit aktivem Abgleich und ein eigenes Claude-Konto.

1. In Kartei-Äffchen „Einstellungen“ und „Claude“ öffnen und die Adresse kopieren (`<BASE_URL>/mcp`).
2. In Claude unter [Konnektoren](https://claude.ai/customize/connectors) „Hinzufügen“ und „Eigenen Konnektor hinzufügen“ wählen und die Adresse einfügen.
3. Verbinden. Es öffnet sich Kartei-Äffchen. Dort anmelden, die Rechte prüfen und zustimmen.
4. Im Chat über das Plus den Konnektor einschalten.

Danach reicht zum Beispiel „Mach mir Karten aus diesem Text“ oder „Welche Karten fallen mir am schwersten?“.

## Vorschläge

Neue Karten kommen nie direkt in einen Stapel. Sie warten unter „Vorschläge von Claude“, die Stapelseite weist darauf hin. Dort lassen sich einzelne Notizen abwählen, der Stapel ändern und der Vorschlag annehmen oder ablehnen. Das Annehmen legt die Notizen lokal an, danach laufen sie wie alle anderen durch den Abgleich. Zum Ansehen und Annehmen braucht es eine Verbindung zum Server, zum Lernen nicht.

Die IDs der Notizen stehen schon im Vorschlag. Wird er nach einem Abbruch oder auf einem zweiten Gerät noch einmal angenommen, entsteht nichts doppelt. Entschiedene Vorschläge löscht der Wartungslauf nach 30 Tagen.

## Adressen

| Pfad | Zweck | Anmeldung |
| --- | --- | --- |
| `/mcp` | MCP über Streamable HTTP, zustandslos | `Authorization: Bearer` mit Konnektor-Token |
| `/.well-known/oauth-protected-resource`, auch mit `/mcp` am Ende | Metadaten der Ressource (RFC 9728) | keine |
| `/.well-known/oauth-authorization-server` | Metadaten der Anmeldung (RFC 8414) | keine |
| `/oauth/token`, `/oauth/revoke` | Code und Erneuerungstoken einlösen, Token widerrufen | PKCE, keine Cookies |
| `/verbinden` | Zustimmungsseite der Web-App | Sitzung |
| `/api/connector/*` | Verbindungen, Zustimmung und Vorschläge für die Web-App | Sitzung |

Ist der Konnektor aus (`CONNECTOR_ENABLED=false`) oder sind Konten aus, antworten die ersten vier Zeilen mit 404. `GET /api/auth/me` meldet `server.connector`.

### `/api/connector/*`

| Methode und Pfad | Inhalt |
| --- | --- |
| `GET /connections` | `{ url, connections: [{ id, name, scopes, createdAt, lastUsedAt }] }` |
| `DELETE /connections/:id` | trennt sofort, 204 oder 404 |
| `POST /authorize/check` | prüft die OAuth-Werte, `{ client: { name, host }, scopes, deniedTo }` oder 422 `{ error, redirectTo }` |
| `POST /authorize` | `{ params, scopes }`, Antwort `{ redirectTo }`, 403 `REAUTH_REQUIRED` bei zu alter Sitzung |
| `GET /proposals`, `GET /proposals/:id` | Liste und einzelner Vorschlag mit `payload` |
| `POST /proposals/:id/decision` | `{ status: 'accepted' \| 'rejected', acceptedCount }`, 204, 409 wenn schon entschieden |

Die Zustimmung (`/authorize*`) und die Vorschlagsrouten verlangen den Header `X-Sync-Account` mit der Konto-ID, damit nach einem Kontowechsel in einem anderen Tab weder das falsche Konto verbunden wird noch Karten in fremden Daten landen (sonst 409 `accountMismatch`).

### Format eines Vorschlags

`payload` folgt `ProposalPayloadSchema` in `packages/connector` (Version 1): `deck` nennt einen vorhandenen Stapel, einen neuen Stapel oder `null` (die Person wählt), `notes` enthält die fertigen Notizen mit Kartentyp, Feldern, Tags, Stufe, Hintergrund (`extra`) und Belegen (`sources`). Eine App, die einen Kartentyp noch nicht kennt, sagt das und lässt diese Notizen weg.

Claude schickt die Karten in einem einfacheren Format (`ProposeInputSchema`). Das Umsetzen in Felder geschieht einmal auf dem Server.

**Quellen.** Claude nennt Werke einmal oben in `sources` (Kürzel, Titel, Auflage, Jahr, Link nur mit `http` oder `https`), die Karten verweisen mit Kürzel, Seite und Abschnitt darauf. Beim Annehmen wird ein Werk mit gleichem Kürzel, Titel und gleicher Auflage wiederverwendet, sonst neu angelegt. Ist das Kürzel schon anders vergeben, bekommt das neue eine Nummer (`BIO-2`). Claude sieht die vorhandenen Quellen nicht.

**Abläufe.** Der Typ `flow` nimmt dieselben Angaben wie ein Paket ([Anleitung](format/stapel-erstellen.md)), auch `original` für die Ansicht wie in der Vorlage. Ziele heißen hier `box` und zählen ab 1.

## Wenn etwas nicht geht

* **Claude meldet, dass die Verbindung fehlschlägt.** Prüfen, ob `<BASE_URL>/.well-known/oauth-protected-resource/mcp` von außen JSON liefert und der Proxy `/mcp` und `/oauth/token` durchlässt.
* **„Diese Anfrage ist ungültig“ auf der Zustimmungsseite.** Zugelassen ist nur Claude. Ändert Anthropic seine Kennung, muss `packages/auth/src/connector/clients.ts` angepasst werden.
* **Claude kennt neue Karten oder Antworten nicht.** Es sieht nur, was die Geräte schon abgeglichen haben.
* **Verbindung ist plötzlich weg.** Ein neues Passwort und das Abmelden auf allen Geräten beenden sie absichtlich.

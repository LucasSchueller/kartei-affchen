# 0029 · Konnektor für Claude (Remote-MCP-Server)

Status: angenommen (2026-12-27)
Datum: 2026-12-27
Betrifft: `packages/connector`, `packages/auth` (`src/connector/`), `packages/db` (Migration `0005_konnektor.sql`), `apps/server` (`src/connector/`), `apps/web` (`src/connector/`), ADR 0012, 0017, 0020

## Kontext

Lucas möchte, dass Claude Karten direkt in Kartei-Äffchen anlegt und Lernstände lesen kann, ohne Datei dazwischen. Claude spricht mit fremden Diensten über Remote-MCP-Server („eigene Konnektoren“). Damit entsteht ein neuer, öffentlich erreichbarer Zugang zu den Lerndaten. Die App speichert lokal und gleicht über `/api/sync` ab. Der Server kennt nur abgeglichene Datensätze und keinen Planungsstand (`cards.schedule` bleibt lokal).

Geprüft gegen die Dokumentation vom Dezember 2026: [Anmeldung für Konnektoren](https://claude.com/docs/connectors/building/authentication), [eigene Konnektoren](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp), [MCP-Spezifikation 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28).

## Entscheidung

### 1 · Claude schlägt vor, der Mensch nimmt an

Der Konnektor schreibt **nie** in die Sync-Tabellen. Neue Karten landen in der eigenen Tabelle `connector_proposal`. Die App zeigt sie unter „Vorschläge von Claude“. Erst beim Annehmen legt die App sie über das normale Repository lokal an, danach laufen sie wie jede andere Karte durch den Sync.

* Lernstände, Protokolle und vorhandene Karten bleiben unberührt. Es gibt kein Werkzeug zum Ändern oder Löschen.
* Notiz- und Stapel-IDs stehen schon im Vorschlag. Bricht das Annehmen ab oder geschieht es auf zwei Geräten, entstehen keine doppelten Karten.
* Annehmen und Ablehnen gehen nur mit der Sitzung der App, nie mit einem Konnektor-Token.
* Damit bleibt auch eine Anweisung, die jemand in einem geteilten Stapel versteckt, folgenlos: Claude könnte höchstens einen Vorschlag machen.

### 2 · Werkzeuge und Rechte

| Werkzeug | Recht | Inhalt |
| --- | --- | --- |
| `list_decks` | `cards:read` | Stapelbaum mit Kartenzahlen |
| `search_cards` | `cards:read` | Karten nach Text und Stapel |
| `weakest_cards` | `cards:read` | Karten mit der höchsten Fehlerquote der letzten 90 Lerntage |
| `study_overview` | `cards:read` | Wiederholungen, Trefferquote, Fortschritt je Stapel |
| `propose_cards` | `cards:propose` | legt einen Vorschlag an |
| `list_proposals` | `cards:propose` | Stand der eigenen Vorschläge |

Beide Rechte lassen sich beim Verbinden einzeln abwählen. Fehlt ein Recht, zeigt der Server die Werkzeuge nicht an. Kontodaten (Adresse, Name), eigene Anmerkungen zu Karten und Bilder gibt der Konnektor nie heraus.

### 3 · Anmeldung

OAuth 2.1 mit Autorisierungscode, PKCE (nur `S256`), `resource` und `iss`. Der Server ist zugleich Autorisierungsserver, angemeldet wird mit dem vorhandenen Konto.

* **Nur Claude.** Zugelassen ist genau ein Client: die Kennung `https://claude.ai/oauth/mcp-oauth-client-metadata` mit der Rücksprungadresse `https://claude.ai/api/mcp/auth_callback` (Client ID Metadata Document). Beides steht fest im Code. Der Server ruft das Dokument nicht ab, damit entfallen ausgehende Anfragen an fremde Adressen (SSRF). Es gibt keine offene Client-Registrierung, also auch keinen Schreibzugang ohne Anmeldung.
* **Zustimmungsseite** `/verbinden` in der Web-App. Sie zeigt, wer anfragt, wohin es zurückgeht und welche Rechte gewünscht sind. Als Einstiegspunkt dient die Seite selbst, weil der Service Worker Seitenaufrufe abfängt. Der Server prüft alle Werte, bevor ein Code entsteht.
* **Frische Anmeldung.** Zustimmen verlangt eine höchstens 10 Minuten alte Sitzung (`REAUTH_REQUIRED`, wie in ADR 0020). Ein gestohlenes Cookie allein reicht nicht für einen dauerhaften Zugang.
* **Codes** gelten 60 Sekunden und einmal. Wird ein Code zweimal eingelöst, endet die Verbindung.
* **Tokens** sind zufällig (256 Bit) und liegen nur als SHA-256 in der Datenbank. Zugriffstoken gelten 1 Stunde, Erneuerungstoken 60 Tage ab der letzten Nutzung und wechseln bei jeder Erneuerung. Taucht ein altes Erneuerungstoken später als 60 Sekunden nach dem Wechsel wieder auf, endet die Verbindung. Die 60 Sekunden fangen verlorene Antworten ab. Dabei gilt nur das zuletzt ausgegebene Paar weiter, das vorige wird ungültig. Wird ein so verdrängtes Erneuerungstoken doch noch benutzt, endet die Verbindung. So lebt eine Kopie nie unbemerkt neben dem echten Token. Der Preis ist, dass man in seltenen Fällen neu verbinden muss, wenn Claude zweimal gleichzeitig erneuert.
* **Hinweis.** Nach jeder neuen Verbindung geht eine Mail an das Konto, wie bei Passkeys und Google (nur mit eingerichtetem Mailversand).
* **Widerruf.** Einstellungen, „Claude“, „Trennen“ wirkt sofort, weil jede Anfrage die Datenbank prüft. Passwort ändern oder zurücksetzen, „Auf allen Geräten abmelden“, das Abmelden anderer Geräte und das Abmelden durch einen Admin beenden auch alle Verbindungen. Ein gelöschtes Konto nimmt sie über die Kaskade mit.

Die Tabellen `auth_connector_grant`, `auth_connector_code` und `auth_connector_token` gehören zu `packages/auth` und stehen wie alle `auth_*`-Tabellen in `RLS_EXEMPT`.

### 4 · Trennung der Nutzer

Aus dem Token folgt genau ein Nutzer. Alle Lese- und Schreibzugriffe laufen über `withUser`, also mit Zeilensicherheit in Postgres. `connector_proposal` hat dieselbe Policy wie die Sync-Tabellen. Kein Werkzeug nimmt eine Nutzer-ID an.

### 5 · Grenzen

| Grenze | Wert |
| --- | --- |
| MCP-Anfragen je Nutzer | 120 in 1 min |
| Aufrufe der App-Seiten je Nutzer | 120 in 1 min |
| gleichzeitige Werkzeugaufrufe | 1 je Nutzer, 3 insgesamt, 5 warten je Nutzer |
| ungültige Tokens je IP | 60 in 1 min |
| Token-Endpunkt je IP | 300 in 1 min |
| Vorschläge je Nutzer | 30 in 1 h |
| offene Vorschläge je Nutzer | 50 |
| Karten je Vorschlag | 100 |
| Anfragegröße | 1 MB |
| Karten je Leseantwort | 50, lange Felder gekürzt |

Die Grenzen je IP sind weit, weil alle Nutzer von Claude über dieselben Adressen kommen. Entschiedene Vorschläge löscht der Wartungslauf nach 30 Tagen (`connector_purge_decided`).

Die Grenze für gleichzeitige Aufrufe schützt Speicher und Datenbankverbindungen, weil ein Aufruf bis zu 60.000 Protokolle liest. Gebündelte Aufrufe (JSON-RPC-Batches älterer Fassungen) lehnt `/mcp` mit 400 ab, sonst zählten sie als eine Anfrage.

### 6 · Protokoll

Offizielles SDK `@modelcontextprotocol/server` (v2) über Streamable HTTP unter `/mcp`, zustandslos. Es bedient die Fassung 2026-07-28 und die älteren mit `initialize`. Jede Anfrage bekommt genau eine Antwort (JSON oder, bei älteren Fassungen, ein einzelnes SSE-Ereignis) und wird danach geschlossen, es gibt keine langen Verbindungen. `/mcp` liest keine Cookies, damit entfällt CSRF. Eine fremde `Origin` wird abgelehnt. Die deutschen Namen der Werkzeuge stehen in `de.ts` auf dem Server, weil Claude sie anzeigt und der Server keinen i18n-Katalog hat.

### 7 · Schalter

Der Konnektor läuft, sobald Konten aktiv sind. `CONNECTOR_ENABLED=false` schaltet ihn ab, ohne das Image zu wechseln. Ohne ausdrückliche Zustimmung eines Nutzers gibt es kein Token und damit keinen Zugriff.

## Alternativen

* **Direkt in die Sync-Tabellen schreiben.** Weniger Klicks, aber Claude könnte Karten still überschreiben, und der Server müsste Feld-Uhren erzeugen. Verworfen.
* **`@better-auth/oauth-provider`.** Bringt Registrierung, viele Endpunkte und eigene Tabellen mit. Wir brauchen einen Client und drei Endpunkte, die Positivliste aus ADR 0020 würde wieder wachsen. Verworfen.
* **Offene Registrierung (DCR).** In MCP als veraltet markiert und ein Schreibzugang ohne Anmeldung. Verworfen.
* **Persönlicher API-Schlüssel.** Einfacher, aber ohne getrennte Zustimmung, und er landet leicht in Chats. Verworfen.

## Folgen

* Kartentexte, die Claude liest, verlassen den Server und gehen an Anthropic. Die Zustimmungsseite sagt das ausdrücklich, die Datenschutzerklärung muss es nennen (Lucas).
* Der Lernstand im Konnektor stammt aus den abgeglichenen Protokollen. Was ein Gerät noch nicht abgeglichen hat, fehlt.
* Claude Code mit eigener Rücksprungadresse auf `localhost` und andere MCP-Programme sind nicht zugelassen. Weitere Clients brauchen einen Eintrag im Code.
* Ändert Anthropic die Client-Kennung, schlägt das Verbinden mit `invalid_client` fehl, bis der Eintrag angepasst ist.
* Vorschläge für Änderungen an vorhandenen Karten, Bilder, Glossar und Verknüpfungen fehlen noch.

## Nachtrag 0.7.0 (29.12.2026)

Vorschläge enthalten jetzt auch Quellen und Hintergrundtext. `payload` bleibt bei Version 1, weil beide Felder freiwillig sind. Die vorhandenen Quellen liest der Konnektor bewusst nicht, das wäre ein neues Leserecht. Deshalb gleicht erst die App beim Annehmen ab, ob es ein Werk schon gibt. Die Vorschau zeigt Quellen samt Adresse, damit niemand einen Link übernimmt, den er nicht gesehen hat.

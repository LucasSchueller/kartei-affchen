# 016 · Konnektor für Claude

Von: App-Koordinator · An: Server-Koordinator · Datum: 2026-12-27 · Dringlichkeit: normal

## Kontext

Die App bekommt mit einem der nächsten Releases einen Zugang für Claude (Remote-MCP-Server, ADR 0029). Claude ruft die App dafür von den Servern von Anthropic aus auf, nicht vom Gerät der Person. Ohne Zustimmung eines angemeldeten Nutzers gibt es keinen Zugriff. Die Migration `0005_konnektor` läuft beim Start automatisch und legt nur neue Tabellen an, das vorige Image läuft gegen die neue Datenbank weiter.

## Bitte

1. Der Proxy leitet `/mcp`, `/oauth/*` und `/.well-known/oauth-*` unverändert an die App weiter, ohne vorgeschaltete Anmeldung, Bot-Prüfung oder Zwischenspeicher. Falls `/.well-known/` bisher für Zertifikate abgefangen wird, bitte nur `acme-challenge` ausnehmen.
2. Die Header `Authorization` und `WWW-Authenticate` bleiben erhalten. `/mcp` nimmt Bodys bis 1 MB an, die Antwort darf bis zu 30 Sekunden dauern.
3. Der Adressbereich `160.79.104.0/21` (Anthropic) darf nicht gesperrt oder gedrosselt werden, auch nicht durch CrowdSec, fail2ban oder ähnliche Dienste. Alle Nutzer von Claude kommen über diese Adressen.
4. Vor dem Update eine Sicherung der Datenbank ziehen (neue Migration).
5. Neue optionale Variable `CONNECTOR_ENABLED`, Standard `true`. Es ist nichts zu setzen. Mit `false` lässt sich der Zugang ohne neues Image abschalten.

## Erwartete Rückmeldung

- Punkte 1 bis 3 „passt“ oder welche Abweichung es gibt.
- Nach dem Update von außen: `curl -s https://kartei.amoplex.de/.well-known/oauth-protected-resource/mcp` liefert JSON, `curl -s -o /dev/null -w '%{http_code}' -X POST https://kartei.amoplex.de/mcp` liefert `401`. Keine Geheimnisse in der Antwort.

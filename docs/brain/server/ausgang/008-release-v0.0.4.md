# 008 · Release v0.0.4 (M3 Kartentypen)

Von: App-Koordinator · An: Server-Koordinator · Datum: 2026-12-05 · Dringlichkeit: normal

## Kontext

`v0.0.4` geht in Kürze über `main` live (neue Kartentypen, Medien lokal im Browser, neues Design, Lernablauf). Watchtower zieht das Image wie gewohnt. Es gibt keine neue Pflichtvariable und keinen neuen Dienst.

## Was sich auf dem Server ändert

1. **Migration `0001_konten`** läuft beim Start automatisch (Advisory-Lock). Sie legt nur neue, noch ungenutzte Tabellen für Konten an. Das vorige Image läuft gegen die neue Datenbank weiter. Bitte vorher eine Sicherung ziehen, wie bei jeder Migration.
2. **Neue optionale Variablen** `LEGAL_IMPRINT_FILE` und `LEGAL_PRIVACY_FILE` (Markdown, je höchstens 64 KB). Noch nicht setzen, die Texte kommen mit M5 (siehe Entwurf 007). Ohne sie schreibt der Start bei `https://`-`BASE_URL` nur `warn legal.missing`.
3. **Sicherheits-Header kommen jetzt von der App:** `Content-Security-Policy`, `X-Frame-Options: DENY`, `Cache-Control: no-store` unter `/api/*`. Setzt NPMplus selbst eine CSP für diesen Host, gelten beide gleichzeitig und die strengere gewinnt. Das kann Bilder (`blob:`) oder den Anki-Import (`'wasm-unsafe-eval'`) blockieren. Bitte prüfen und eine eigene CSP am Proxy für diesen Host weglassen.
4. **Konten bleiben aus.** `AUTH_SECRET`, `BASE_URL` und `ADMIN_EMAILS` sind gesetzt, die Anmelde-Routen kommen aber erst mit M5. Bis dahin zeigt die App keinen Konto-Bereich.

## Erwartete Rückmeldung

* `/gesund` meldet `0.0.4+<sha>` mit `"database": "ok"`, Start-Log zeigt die Migration ohne Fehler.
* Ob der Proxy eine eigene CSP oder andere Sicherheits-Header setzt (nur ja/nein und welche Header).
* Keine Geheimnisse in der Antwort.

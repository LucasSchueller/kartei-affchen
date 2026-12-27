# MCP-Konnektor: Stolperfallen

* **Zustimmungsseite in der Web-App.** Der Service Worker fängt Seitenaufrufe ab, ein Server-Endpunkt als Einstieg würde darum nie erreicht. `/verbinden` ist eine Seite der App, die Werte prüft der Server.
* **`state` nie durch den Router lesen.** TanStack Router deutet Suchwerte als JSON, aus einem `state` aus Ziffern würde eine Zahl. `captureConnectRequest` liest die Adresse, bevor der Router entsteht.
* **Hono kennt keine Platzhalter mitten im Segment.** `/.well-known/oauth-*` trifft nichts, die Pfade stehen einzeln in `app.ts`.
* **Antwortform.** Das SDK antwortet auf ältere Protokollfassungen mit einem einzelnen SSE-Ereignis, auch ohne Streaming. Wer `/mcp` mit `curl` prüft, sieht dann `event: message`.
* **Prüfen ohne Claude.** `e2e/konnektor.spec.ts` spielt Claudes Seite (PKCE, Token, Werkzeugaufruf). Ohne Docker geht es mit `node dist/main.js` gegen ein lokales Postgres und `E2E_BASE_URL=http://localhost:3000`.

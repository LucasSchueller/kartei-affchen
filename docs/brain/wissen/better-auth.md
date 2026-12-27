# Better Auth 1.7 in `packages/auth`

Stand: 2026-12-05 (Version 1.7.29, Lizenz MIT; seit 2026-12-27 läuft 1.7.32). Gilt für `packages/auth/src/better-auth.ts`.

* **Handler nur hinter Positivliste (ADR 0020).** `ba-handler.ts` reicht nur fünf Pfade durch, baut die Anfrage neu (nur bekannte Header, vertrauenswürdige IP in `x-kartei-client-ip`, Origin aus `BASE_URL`) und übersetzt Fehler zu `{ error: CODE }`; `SESSION_NOT_FRESH` wird `403 REAUTH_REQUIRED`. Die Pfadnamen aus dem ADR stimmen mit `@better-auth/passkey@1.7.29` überein. Abweichend vom ADR: `trustedProviders: []` (so greift die Prüfung `emailVerified` auf beiden Seiten), `allowUnlinkingAll: true` (die Regel `LAST_METHOD` setzt unsere Route), Passwort festlegen unter `POST /api/auth/password/set`, Re-Auth unter `POST /api/auth/reauth`.
* **Google im Test:** Token-Endpunkt (`oauth2.googleapis.com/token`) und Zertifikate sind in Better Auth fest verdrahtet; die Tests ersetzen `globalThis.fetch` und signieren ein RS256-ID-Token selbst. Der Software-Authenticator (`webauthn.testing.ts`) baut Attestation `none` mit eigenem CBOR-Schreiber, Signatur ES256 über `node:crypto`.
* **Konto ohne Passwort:** `delete-account` nimmt `password` optional (Konten nur mit Google oder Passkey).
* **Nur Server-API.** Passwort-Anmeldung und Kontoverwaltung laufen über `auth.api.*` mit `returnHeaders: true`. Der HTTP-Handler hängt nur hinter einer Positivliste unter `/api/auth/ba/*` (ADR 0020 Abschnitt 2), alles andere dort ist 404. `Set-Cookie` kommt aus `headers.getSetCookie()`.
* **Sitzungs-Token nur als Hash in der DB.** Better Auth speichert das Token im Klartext und signiert das Cookie mit dem Token aus dem Datensatz. Lösung: `session-token-hash.ts` umhüllt den Drizzle-Adapter (`database: (options) => …`). Abfragen nach `token` werden auf SHA-256 umgeschrieben, zurückgegebene Zeilen bekommen das Klartext-Token wieder, damit Cookie und Verlängerung (`updateAge`) stimmen. Zeilen ohne Token-Filter (Sitzungslisten) behalten den Hash. `session.create.before` reicht dafür nicht, weil das Cookie dann den Hash trüge.
* **Schlüssel des Schemas** (`schema.authSchema`) heißen `user`, `session`, `account`, `verification`, die SQL-Namen stehen in `packages/db`. Kein `modelName` nötig.
* **Reset-Tokens** liegen mit `verification.storeIdentifier: 'hashed'` nur als Hash in `auth_verification`. Der Link (`/passwort-neu#t=…`) wird in `sendResetPassword` selbst gebaut; `AsyncLocalStorage` (`linkSink`) fängt ihn ab, statt zu senden.
* **Unbekannte Adresse beim Anmelden:** Better Auth ruft `password.hash(password)` auf (Zeitangleich). Unser Hasher wirft bei weniger als 7 Zeichen, deshalb prüft `signIn` die Länge vorher und zählt das als Fehlversuch.
* **Hasher ausgelastet:** In `password.hash/verify` wird `PasswordBusyError` in eine `APIError` (`HASHER_BUSY`, 429) umgewandelt, sonst wird daraus ein 500 in Better Auth. Der Service macht daraus `rate_limited`.
* **Doppelte Adresse:** Fehlercode `USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL` (Status 422), nicht `USER_ALREADY_EXISTS`.
* **Torwächter:** `databaseHooks.user.create.before` gibt `false` zurück, wenn im Modus `invite` kein `invitationContext` mit gleicher Adresse läuft.
* **`changePassword` mit `revokeOtherSessions: true`** beendet alle Sitzungen und legt eine neue an; das neue Cookie steht in den Antwort-Headern.
* **Zwei drizzle-orm-Instanzen.** `better-auth` bringt `kysely` mit, pnpm legt dadurch eine zweite Peer-Variante von `drizzle-orm` an, und Typen aus `@kartei/db` passen nicht mehr zu denen in `packages/auth` (`shouldInlineParams`). Abhilfe: `kysely` (gleiche Version) als devDependency in `packages/db`, dann gibt es eine Variante.
* **Logger:** Better Auth bekommt nur Stufe und Meldung durchgereicht, nie die Zusatzargumente (Drizzle-Fehler enthalten SQL und Parameter).

## Smoke-Test gegen das Image (K9)

* **`E2E_BASE_URL` muss zum Origin von `BASE_URL` passen** (`http://localhost:3000`, nicht `127.0.0.1`), sonst antwortet der CSRF-Schutz mit 403. Der Link der Kommandozeile (`invite`) enthält `BASE_URL`, deshalb ruft Playwright ihn unverändert auf.
* **Der Browser meldet jede 401-Antwort als Konsolenfehler.** Sitzung beenden (alle Geräte, Konto löschen) erzeugt durch das Abmelden der schon beendeten Sitzung bewusst 401; `e2e/konten.spec.ts` erlaubt das nur in diesen Schritten.
* **Zod 4 löst eine CSP-Verletzung aus.** Die Eval-Probe (`new Function`) wird abgefangen, aber der Browser meldet `securitypolicyviolation` (`script-src eval`). Abhilfe in der Web-App: `z.config({ jitless: true })` in `apps/web/src/zod-config.ts`, als erster Import in `main.tsx`.
* **Löschdialog:** `onDeleted` vor `signOut()` aufrufen, sonst leitet die Einstellungsseite beim Wechsel auf „abgemeldet“ um und die Bestätigung geht verloren.

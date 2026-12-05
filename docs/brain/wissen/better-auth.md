# Better Auth 1.7 in `packages/auth`

Stand: 2026-12-05 (Version 1.7.29, Lizenz MIT). Gilt für `packages/auth/src/better-auth.ts`.

* **Nur Server-API.** `auth.api.*` mit `returnHeaders: true`, der HTTP-Handler wird nicht eingehängt. `Set-Cookie` kommt aus `headers.getSetCookie()`.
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

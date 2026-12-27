# 0020 · Passkeys und Anmeldung mit Google

Status: angenommen (2026-12-20)
Datum: 2026-12-20
Betrifft: `packages/auth`, `packages/db` (Migration `0004_passkeys.sql`), `apps/server` (`src/auth/`, Konfiguration), `apps/web` (`src/account/`), ADR 0012, Konzept 9.2, 9.3, 9.9

## Kontext

ADR 0012 hat Better Auth nur über die Server-API eingebunden und für M8 festgelegt: Der Handler wird unter `/api/auth/ba/*` mit einer Positivliste einzelner Pfade eingehängt, die Einladungspflicht greift über `databaseHooks.user.create.before`, automatisch verknüpft wird nur bei bestätigter, identischer Adresse. Installiert ist `better-auth@1.7.29`. Das Passkey-Plugin liegt seit 1.4 im eigenen Paket `@better-auth/passkey` (Version gleich der Kernversion, baut auf SimpleWebAuthn). Google ist im Kern enthalten (`socialProviders.google`).

Offen sind: Wie trägt eine Registrierung mit Google die Einladung über die Umleitung zu Google und zurück, welche Pfade freigegeben werden, wie mit Google-Tokens umgegangen wird, und welche Regeln für das Hinzufügen und Entfernen von Anmeldewegen gelten.

## Entscheidung

### 1 · Abhängigkeiten und Konfiguration

- `@better-auth/passkey` in genau der Version von `better-auth` (bei Einführung `1.7.29`) in `packages/auth`, `@simplewebauthn/browser` (kommt mit) nur im Web-Chunk der Kontoseiten.
- Passkey-Optionen: `rpID` = Host von `BASE_URL` (live `kartei.amoplex.de`), `rpName` = „Kartei-Äffchen“, `origin` = `BASE_URL`. `authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' }`, damit Anmelden ohne Adresse (auffindbare Zugangsdaten) geht.
- Google nur, wenn `GOOGLE_CLIENT_ID` und `GOOGLE_CLIENT_SECRET` (auch `_FILE`) beide gesetzt sind. Fehlt eins, startet der Server ohne Google und schreibt eine Info ins Log, kein Fehler. `prompt: 'select_account'`, Bereiche nur `openid email profile`.
- `GET /api/auth/meta` meldet zusätzlich `{ google: boolean, passkeys: true }`. Die Oberfläche zeigt den Google-Knopf nur bei `google: true`.

### 2 · Positivliste unter `/api/auth/ba/*`

Eine Hono-Route reicht nur diese Pfade an `auth.handler` weiter, alles andere unter `/api/auth/ba/*` antwortet 404:

| Methode und Pfad | Zweck |
| --- | --- |
| `GET /passkey/generate-register-options` | Optionen für einen neuen Passkey (angemeldet) |
| `POST /passkey/verify-registration` | Passkey speichern (angemeldet) |
| `GET /passkey/generate-authenticate-options` | Optionen zum Anmelden |
| `POST /passkey/verify-authentication` | Anmelden mit Passkey |
| `GET /callback/google` | OAuth-Rückkehr von Google |

Die genauen Pfadnamen prüft A1 gegen die installierte Version und hält Abweichungen in `docs/brain/wissen/better-auth.md` fest. Auflisten, Umbenennen und Löschen von Passkeys sowie Verknüpfen und Trennen von Google laufen über eigene Routen (Abschnitt 4), die `auth.api.*` aufrufen, damit Regeln und Fehlerformat einheitlich bleiben.

CSRF: Die bestehende Prüfung aus `security.ts` (erlaubte `Content-Type`s, Herkunft) gilt für alle `POST`-Pfade. `GET /callback/google` ist eine Navigation von Google und wird über den `state`-Parameter von Better Auth geschützt.

Rate Limits (eigene Umsetzung, ADR 0012 Abschnitt 4): `verify-authentication` wie die Passwort-Anmeldung pro IP, `generate-*` 30 je Minute pro IP, `google/start` 10 je Minute pro IP. Fehlversuche mit Passkeys zählen nicht in die Kontosperre (es gibt keine Adresse, die erraten wird).

### 3 · Google und die Einladungspflicht

Eigene Startroute `POST /api/auth/google/start` mit Body `{ mode: 'signIn' | 'register' | 'link', invitationToken?: string, returnTo?: string }`:

1. `register`: Einladung prüfen (wie `/invitation/check`, ohne sie zu verbrauchen). Gültig → Cookie `ka_oauth` setzen: `HttpOnly`, `Secure` (außer bei `http://localhost`), `SameSite=Lax`, Pfad `/api/auth/ba/callback`, 10 Minuten, Inhalt `{ invitationId, mode, exp }` mit HMAC-SHA-256 aus `AUTH_SECRET` signiert.
2. `link`: nur angemeldet, Cookie mit `{ userId, mode: 'link' }`; dann `auth.api.linkSocialAccount`.
3. `signIn`/`register`: `auth.api.signInSocial({ provider: 'google', callbackURL, errorCallbackURL })`, Antwort `{ url }`, die Oberfläche navigiert dorthin.

`returnTo` ist nur ein relativer Pfad innerhalb der App (beginnt mit `/`, nicht mit `//`), sonst `/decks`.

Die Callback-Weiterleitung liest `ka_oauth`, prüft Signatur und Ablauf und führt `auth.handler` innerhalb des bestehenden `invitationContext` (AsyncLocalStorage) mit `{ invitationId, email }` der Einladung aus. Danach wird das Cookie gelöscht.

Regeln im `user.create.before`-Haken (gilt für jeden Weg, ADR 0012):

- Modus `invite`: neues Konto nur mit Einladung im Kontext **und** Google-Adresse = Einladungsadresse (klein geschrieben verglichen) **und** `email_verified` von Google wahr. Sonst Abbruch, die Oberfläche zeigt „Diese Einladung gilt für eine andere Adresse“ bzw. „Für neue Konten brauchst du eine Einladung“.
- Bei Erfolg wird die Einladung im selben Ablauf mit dem bedingten `UPDATE` aus ADR 0012 Abschnitt 5 beansprucht (`user.create.after`), gleichzeitige Versuche: nur einer gewinnt, der andere bekommt den Abbruch.
- Anmelden mit Google ohne Konto und ohne Einladung legt nie ein Konto an.

**Verknüpfen.** `account.accountLinking: { enabled: true, trustedProviders: ['google'], allowDifferentEmails: false }`. Automatisch verknüpft wird beim Anmelden mit Google nur, wenn ein Konto mit derselben Adresse existiert, dessen Adresse bestätigt ist (`emailVerified`) und Google die Adresse als bestätigt meldet. In den Einstellungen kann ein angemeldetes Konto Google ausdrücklich verknüpfen, auch mit anderer Google-Adresse ist das nicht erlaubt (Konzept 9.3: nur identische Adresse).

**Tokens.** Die App braucht keinen Zugriff auf Google-Dienste. `databaseHooks.account.create.before` und `account.update.before` setzen `accessToken`, `refreshToken`, `idToken` und deren Ablaufzeiten für `providerId = 'google'` auf `null`. Gespeichert bleiben nur `providerId` und `accountId` (Google-`sub`).

### 4 · Eigene Routen für die Kontoseite

| Route | Verhalten |
| --- | --- |
| `GET /api/auth/methods` | `{ password: boolean, google: { linked, email? } , passkeys: [{ id, name, createdAt, deviceType, backedUp }] }` |
| `POST /api/auth/passkeys/rename` | `{ id, name }` (1 bis 60 Zeichen) |
| `POST /api/auth/passkeys/delete` | `{ id }` |
| `POST /api/auth/google/unlink` | trennt Google |

**Mindestens ein Anmeldeweg.** Löschen eines Passkeys und Trennen von Google sind nur erlaubt, wenn danach noch Passwort, Google oder ein anderer Passkey bleibt (409 `LAST_METHOD`). Konten, die nur über Google entstanden sind, haben kein Passwort; „Passwort festlegen“ setzt eines über `auth.api.setPassword` (nur angemeldet, Mindestlänge wie ADR 0012).

**Frische Anmeldung.** Passkey hinzufügen, Passkey löschen, Google verknüpfen und trennen verlangen eine Sitzung, die höchstens 10 Minuten alt ist, oder eine erneute Bestätigung mit Passwort bzw. Passkey (`403 REAUTH_REQUIRED`, die Oberfläche fragt dann nach). Ein gestohlenes Sitzungs-Cookie allein reicht so nicht, um einen dauerhaften Zugang anzulegen.

**Hinweis-Mails** (nur mit Mailanbieter, Konzept 9.3): „Passkey hinzugefügt“, „Passkey entfernt“, „Google verknüpft“, „Google getrennt“. Vorlagen in `packages/auth/src/mail/de.json`.

**Konto löschen** entfernt Passkeys und Google-Verknüpfung über die bestehende Kaskade auf `auth_user`.

### 5 · Datenbank

Migration `0004_passkeys.sql`, rein erweiternd: Tabelle `auth_passkey` nach dem Modell des Plugins (`id`, `name`, `public_key`, `user_id` → `auth_user` `ON DELETE CASCADE`, `credential_id` eindeutig, `counter`, `device_type`, `backed_up`, `transports`, `aaguid`, `created_at`), Index auf `user_id`, Rechte für `kartei_app`. Keine RLS (wie die übrigen `auth_*`-Tabellen, Zugriff nur über `packages/auth`). Der Schema-Abgleichstest aus M5 wird um das Passkey-Modell erweitert. `auth_account` braucht keine Änderung.

### 6 · Oberfläche

- Anmeldeseite: „Mit Passkey anmelden“ (auch als Autofill über `autocomplete="username webauthn"`, Conditional UI, wo der Browser es kann), „Mit Google anmelden“ (bei `google: true`), darunter wie bisher Adresse und Passwort.
- Einladungsseite: „Mit Google registrieren“ zusätzlich zu Passwort. Nach der Registrierung mit Passwort ein dezenter Vorschlag „Passkey hinzufügen“.
- Einstellungen „Konto“, Abschnitt „Anmeldewege“: Passkeys (Liste, Name ändern, entfernen, hinzufügen), Google (verknüpfen, trennen), Passwort (ändern bzw. festlegen).
- Die iOS-App (M9) nutzt dieselben Passkeys über Associated Domains; `/.well-known/apple-app-site-association` wird schon ausgeliefert, der Inhalt kommt mit M9.

## Folgen

- Neue Umgebungsvariablen `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (`_FILE`). Server-Nachricht 013 bittet um die Secrets und nennt die Redirect-URI `https://kartei.amoplex.de/api/auth/ba/callback/google` für die Google Cloud Console (legt Lucas an).
- Opus-Review vor dem Merge (Auth und Sicherheit).
- Integrationstests mit einem gefälschten Google-Endpunkt (lokaler OIDC-Stub, Better Auth erlaubt eigene Endpunkte über die Provider-Optionen) und mit simulierten WebAuthn-Antworten (SimpleWebAuthn-Testhilfen oder eigener Software-Authenticator im Test). Echte Google- und Passkey-Anmeldung prüft Lucas nach dem Release manuell.
- Passkeys hängen am Host aus `BASE_URL`. Ein späterer Domainwechsel macht bestehende Passkeys unbrauchbar, Passwort und Google bleiben.

## Nachtrag zur Umsetzung (Review A1)

Abweichungen und Präzisierungen zu Abschnitt 3 und 4, so umgesetzt:

- **`trustedProviders: []`** statt `['google']`. Eine automatische Verknüpfung geschieht nur, wenn beide Seiten die Adresse bestätigt haben (Konto `emailVerified` und Google meldet sie als bestätigt).
- **`allowUnlinkingAll: true`** mit eigener Regel `LAST_METHOD`: Der Service prüft unter einer Zeilensperre (`SELECT … FROM auth_user WHERE id = $1 FOR UPDATE` in einer Transaktion), dass nach dem Entfernen von Passkey oder Google noch ein Anmeldeweg bleibt. Zwei gleichzeitige Löschungen können so nicht beide durchgehen.
- **Einladungsprüfung gilt unabhängig vom Modus** (`open` oder `invite`): Ein neues Konto über Google entsteht nur mit passender, offener Einladung. Die Einladung gilt erst als verbraucht, wenn auch die Kontozeile angelegt ist; sonst wird sie wieder freigegeben.
- **Neue Routen** `POST /api/auth/password/set` (Passwort für Konten ohne Passwort, frische Sitzung) und `POST /api/auth/reauth` (Passwort bestätigen, macht die Sitzung wieder „frisch“).
- **`delete-account`**: Das Passwort ist optional. Konten ohne Passwort brauchen eine frische Sitzung (sonst 403 `REAUTH_REQUIRED`), Konten mit Passwort müssen es angeben (sonst 422).
- Beim Start von Google im Modus `signIn` wird ein übrig gebliebenes `ka_oauth`-Cookie immer gelöscht.


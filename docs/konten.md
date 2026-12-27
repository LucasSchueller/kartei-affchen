# Konten, Anmeldung und Schnittstelle

Verbindlich bleibt [ADR 0012](adr/0012-konten-und-anmeldung.md). Diese Seite beschreibt, was der Server ab M5 tatsächlich anbietet: Schalter, Schnittstelle `/api/auth/*`, Abläufe und Grenzen. Dazu kommen die Admin-Routen (`/api/admin/*`), die Kommandozeile und der Wartungslauf.

## Konten ein- und ausschalten

Konten sind **standardmäßig aus**. Der Server registriert die Routen nur, wenn beides gilt:

1. `ACCOUNTS_ENABLED=true` ist gesetzt (Standard: aus, `false` oder leer).
2. `BASE_URL`, `AUTH_SECRET` und `ADMIN_EMAILS` sind alle gesetzt.

Sonst antworten `/api/auth/*` und `/api/admin/*` mit **503** `{ "error": "auth_unconfigured" }` und `/gesund` meldet `"accounts": false`. Die Web-App fragt vor `/api/auth/me` zuerst `/gesund` und sieht dadurch keine Fehlermeldung in der Browser-Konsole. Sind die drei Variablen vollständig, der Schalter aber aus, steht beim Start `warn accounts.off`. Fehlt etwas, steht wie bisher `warn auth.disabled` mit den Namen.

Der Schalter erlaubt, ein Release auszuliefern, ohne dass Konten live gehen, auch wenn der Server die Variablen schon gesetzt hat. `ACCOUNTS_ENABLED` ist kein Geheimnis und wird von Release zu Release bewusst auf `true` gestellt.

## Allgemeine Regeln

* Alle Anfragen mit Body: `Content-Type: application/json`, höchstens 16 KB, `Origin` gleich `BASE_URL` (sonst 403 `csrf`, 415, 413).
* Bodies werden strikt geprüft (unbekannte Felder, falsche Typen, kaputtes JSON): 422 `validation`.
* Fehler: `{ "error": <Code>, "retryAfterSeconds"?: number }`, bei 429 zusätzlich der Header `Retry-After`.
* Die Sitzung steckt im Cookie `kartei.session_token` (mit `https://`-`BASE_URL` `__Secure-` davor), `HttpOnly`, `SameSite=Lax`. Das Token steht **nur** im `Set-Cookie`-Header, nie in Body oder Log. Eine gleitende Verlängerung schickt bei Bedarf ein neues `Set-Cookie` auch bei `GET /api/auth/me`.
* Grenzen pro IP (Fenster fest, Zähler in Postgres, IPv6 als /64): Anmelden 20 in 10 min, Registrieren und Einladung prüfen 10 in 1 h, „Passwort vergessen“ 5 in 1 h, Statusabfragen `GET /me` und `GET /meta` 600 in 1 min, alle übrigen Routen 120 in 1 min. Über der Grenze: 429 `rate_limited`. Die IP kommt nur über `TRUSTED_PROXIES` (ADR 0003), ein gefälschtes `X-Forwarded-For` eines nicht vertrauten Absenders zählt nicht.
* Pro Konto: ab 10 Fehlversuchen in Folge Sperre (5, 10, 20, 40, höchstens 60 min). Antwort 429 `locked` mit `Retry-After`. Ein belegter Passwort-Hasher (Warteschlange voll) ergibt 429 `rate_limited`.
* `User = { id, email, name, isAdmin }`. `isAdmin` folgt aus `ADMIN_EMAILS`.

Ein neues Passwort und das Abmelden aller oder anderer Geräte beenden auch die Verbindungen mit Claude ([Konnektor](konnektor.md)).

## Routen

| Methode und Pfad | Sitzung | Body | Erfolg | Fehler |
|---|---|---|---|---|
| `GET /api/auth/me` | optional | | 200 `{ user: User \| null, server: { registrationMode: 'invite' \| 'open', mail: boolean, google: boolean, passkeys: true, connector: boolean, appLogin: true } }` | 503 `auth_unconfigured` |
| `POST /api/auth/sign-in` | | `{ email, password }` | 200 `{ user }` + Cookie | 401 `invalid_credentials`, 429 `locked` / `rate_limited` |
| `POST /api/auth/sign-out` | ja | | 204, Cookie gelöscht | 401 `unauthorized` |
| `POST /api/auth/invitation/check` | | `{ token }` | 200 `{ email, expiresAt }` | 410 `invitation_invalid` / `_expired` / `_used`, 429 |
| `POST /api/auth/register` | | `{ token, name, password }` (Modus `open`: `{ email, name, password }`) | 201 `{ user }` + Cookie | 410 wie oben, 409 `email_taken`, 422 `weak_password`, 429 |
| `GET /api/auth/sessions` | ja | | 200 `{ sessions: { id, createdAt, lastActiveAt, expiresAt, device, current }[] }` | 401 |
| `DELETE /api/auth/sessions/:id` | ja | | 204 (nur eigene, nicht die aktuelle Sitzung) | 401, 404, 400 (keine UUID), 422 (aktuelle Sitzung) |
| `POST /api/auth/sessions/revoke-all` | ja | `{ includeCurrent: boolean }` | 204 (bei `true` Cookie gelöscht) | 401 |
| `POST /api/auth/password/change` | ja | `{ currentPassword, newPassword }` | 204, andere Sitzungen beendet, neues Cookie | 401 `invalid_credentials`, 422 `weak_password`, 429 `locked` |
| `POST /api/auth/password/forgot` | | `{ email }` | 202 immer, gleiche Antwort für bekannte und unbekannte Adressen | 429 |
| `POST /api/auth/password/reset` | | `{ token, newPassword }` | 204, alle Sitzungen beendet, Sperre aufgehoben | 410 `token_invalid`, 422 `weak_password` |
| `PATCH /api/auth/profile` | ja | `{ name }` (1 bis 100 Zeichen) | 200 `{ user }` | 401, 422 |
| `POST /api/auth/delete-account` | ja | `{ password? }` (Pflicht, wenn das Konto ein Passwort hat) | 204, Cookie gelöscht | 401 `invalid_credentials`, 429 `locked` |
| `GET /api/auth/meta` | | | 200 `{ registrationMode, mail, google, passkeys: true, appLogin: true }` | |
| `GET /api/auth/methods` | ja | | 200 `{ password, google: { linked, email? }, passkeys: { id, name, createdAt, deviceType, backedUp }[] }` | 401 |
| `POST /api/auth/google/start` | je nach Modus | `{ mode: 'signIn' \| 'register' \| 'link', invitationToken?, returnTo? }` | 200 `{ url }` (Weiterleitung zu Google) + Cookie `ka_oauth` | 404 ohne Google, 410 Einladung ungültig, 401 / 403 `REAUTH_REQUIRED` bei `link`, 429 |
| `POST /api/auth/google/unlink` | ja, frisch | | 204 | 404, 403 `REAUTH_REQUIRED`, 409 `LAST_METHOD` |
| `POST /api/auth/passkeys/rename` | ja | `{ id, name }` (1 bis 60 Zeichen) | 204 | 404, 422 |
| `POST /api/auth/passkeys/delete` | ja, frisch | `{ id }` | 204 | 404, 403 `REAUTH_REQUIRED`, 409 `LAST_METHOD` |
| `POST /api/auth/password/set` | ja, frisch | `{ newPassword }` (nur für Konten ohne Passwort) | 204 | 409 `password_set`, 422 `weak_password`, 403 `REAUTH_REQUIRED` |
| `POST /api/auth/reauth` | ja | `{ password }` | 200 `{ user }` + neues, frisches Cookie | 401 `invalid_credentials`, 429 `locked` |
| `POST /api/auth/app/code` | ja, nur Browser | `{ challenge, fresh? }` (PKCE `S256`) | 200 `{ code }`, einmal, 60 s gültig | 401, 422, 403 `REAUTH_REQUIRED` bei `fresh`, 404 aus der App |
| `POST /api/auth/app/session` | optional, nur App | `{ code, verifier, account? }` (`account` ist die Konto-ID, die die App beim Bestätigen erwartet) | 200 `{ user }` + eigene Sitzung in `X-Kartei-Session`, ersetzt die bisherige | 410 `token_invalid`, 409 `account_mismatch`, 404 aus dem Browser, 429 |
| `GET\|POST /api/auth/ba/…` | siehe unten | | | 404 für alles außerhalb der Positivliste |

**Passkeys und Google** ([ADR 0020](adr/0020-passkeys-und-google.md)). Better Auth ist nur über diese Pfade unter `/api/auth/ba/` erreichbar: `GET passkey/generate-register-options` und `POST passkey/verify-registration` (angemeldet und frisch), `GET passkey/generate-authenticate-options` und `POST passkey/verify-authentication` (Anmelden, auch ohne Adresse), `GET callback/google` (Rückkehr von Google). Alles andere antwortet 404. Die Pfadnamen entsprechen dem ADR. „Frisch“ heißt: die Sitzung ist höchstens 10 Minuten alt, sonst 403 `REAUTH_REQUIRED`; die Oberfläche fragt dann mit `reauth` (Passwort) oder einer erneuten Anmeldung nach. Mindestens ein Anmeldeweg (Passwort, Google, Passkey) bleibt immer: sonst 409 `LAST_METHOD`. Neue Konten mit Google gibt es nur über eine Einladung für dieselbe, von Google bestätigte Adresse (Fehler am Rückweg: `?error=invitation_required`, `invitation_email_mismatch`, `email_not_verified`, `invitation_invalid`). Verknüpft wird nur bei bestätigter, identischer Adresse. Google-Tokens werden nie gespeichert. Ratenbegrenzung je IP: Passkey-Anmeldung wie Passwort-Anmeldung, `generate-*` 30 je Minute, `google/start` 10 je Minute, `app/session` 20 in 10 Minuten. Hinweis-Mails (mit Mailanbieter): Passkey hinzugefügt oder entfernt, Google verknüpft oder getrennt, Claude verbunden.

`device` ist `{ browser: string | null, system: string | null }` aus dem User-Agent (z. B. `Safari`, `iPhone`; `null` wenn unbekannt), die Web-App übersetzt es („Safari auf iPhone“). `lastActiveAt` ist grob: der Wert ändert sich nur bei der gleitenden Verlängerung der Sitzung (höchstens einmal pro Tag). Namen dürfen keine Steuerzeichen enthalten (422 `validation`). iPadOS meldet sich als Mac, das ist hingenommen. Session-Tokens verlassen den Server nie, die Liste nutzt `auth_session.id`. Ein Passwort braucht 7 bis 128 Zeichen und darf nicht in der Liste häufiger Passwörter stehen (`weak_password`).

## Abläufe

**Einladung.** Ein Admin legt eine Einladung für eine Adresse an (7 Tage, einmal verwendbar, widerrufbar, erneuerbar). Mit `SMTP_URL` geht sie per Mail, ohne zeigt der Admin-Bereich den Link einmal zum Kopieren. Der Link steht im Fragment (`/einladung#t=<token>`), die Web-App prüft ihn mit `invitation/check` und schickt das Token bei `register` im Body. Die Adresse stammt aus der Einladung, nicht aus dem Formular. Scheitert die Registrierung (schwaches Passwort), bleibt die Einladung gültig. Admin-Adressen können sich nie ohne Einladung selbst registrieren. Den ersten Admin legt der Betreiber mit der Kommandozeile an (siehe unten).

**Passwort vergessen.** `password/forgot` antwortet immer 202. Mit `SMTP_URL` geht der Link (`/passwort-neu#t=<token>`, 30 Minuten, einmal verwendbar) per Mail an bekannte Adressen, ohne tut der Server nichts, und ein Admin erzeugt den Link (Admin-Bereich oder Kommandozeile). `password/reset` beendet alle Sitzungen und hebt die Sperre auf.

**Konto löschen.** `delete-account` mit Passwort (ein falsches zählt für die Sperre). Konto, Sitzungen und alle Nutzerdaten werden entfernt, das Medienverzeichnis des Nutzers folgt (Wartungslauf holt Fehlschläge nach). Daten auf dem Gerät bleiben, solange der Nutzer nicht ausdrücklich „Auch hier löschen“ wählt.

**Offline.** Keine Funktion der Lernoberfläche setzt ein Konto voraus. 401 heißt nur „abgemeldet“, lokale Daten bleiben unberührt (ADR 0012 Abschnitt 9).

## Admin-Routen, Rechtstexte, Wartung

Alle `/api/admin/*` verlangen eine Sitzung eines Admins (`ADMIN_EMAILS`): 401 ohne Sitzung, 403 `forbidden` für andere. Sie zählen wie die übrigen Routen gegen `auth_ip`.

| Methode und Pfad | Erfolg | Fehler |
|---|---|---|
| `GET /api/admin/invitations` | 200 `{ invitations }` | |
| `POST /api/admin/invitations` `{ email }` | 201 `{ invitation, link, mailed }` | 409 `email_taken` (Konto oder offene Einladung), 422 |
| `POST /api/admin/invitations/:id/renew` | 200 wie oben | 404, 410, 409 |
| `DELETE /api/admin/invitations/:id` | 204 | 404 |
| `GET /api/admin/users` | 200 `{ users: { id, email, name, createdAt, sessions, lastActiveAt, locked }[] }` | |
| `POST /api/admin/users/:id/reset-link` | 200 `{ link, mailed }` | 404, 403 `forbidden` für Admin-Konten (nur per Kommandozeile) |
| `POST /api/admin/users/:id/revoke-sessions` | 204 | 404 |
| `POST /api/admin/users/:id/unlock` | 204 | 404 |

`link` ist `null`, wenn die Mail rausging. Scheitert der Versand, steht `mailed: false` und der Link zum Kopieren in der Antwort. Der Link steht nur in dieser Antwort, die Einladungsliste enthält keine Token.

`GET /api/legal/impressum` und `/api/legal/datenschutz` liefern `{ "markdown": string | null }` (Quelle `LEGAL_IMPRINT(_FILE)`, `LEGAL_PRIVACY(_FILE)`), `null` wenn nichts hinterlegt ist, sonst 404. Sie antworten **auch ohne Konten**.

**Wartungslauf** (nur bei aktiven Konten): beim Start und dann stündlich entfernt der Server abgelaufene Sitzungen, Verifikationen, Zähler, Sperren, alte Einladungen und holt das Löschen von Medienordnern gelöschter Konten nach. Ein Advisory-Lock sorgt dafür, dass bei mehreren Instanzen nur eine läuft.

## Kommandozeile

```
docker exec <container> node dist/cli.js invite <email>
docker exec <container> node dist/cli.js reset-link <email>
docker exec <container> node dist/cli.js unlock <email>
```

`invite` legt eine Einladung an (7 Tage) und druckt **nur den Link** auf stdout (so entsteht der erste Admin, bevor Konten live gehen: `ADMIN_EMAILS` muss die Adresse enthalten). `reset-link` druckt einen Link zum Zurücksetzen (30 Minuten) für ein vorhandenes Konto, `unlock` hebt die Sperre auf und druckt nichts. Die Kommandozeile verschickt nie Mails und läuft **auch ohne `ACCOUNTS_ENABLED`**, braucht aber `BASE_URL`, `AUTH_SECRET`, `ADMIN_EMAILS` und eine migrierte Datenbank (der Server muss einmal gestartet sein). Exit-Code 0 bei Erfolg, 1 bei Fehlern (unbekanntes Konto, es gibt schon ein Konto oder eine offene Einladung, Datenbank nicht migriert), 2 bei falschem Aufruf. Meldungen enthalten nie Geheimnisse.

## Für Routen mit Nutzerdaten

`apps/server/src/auth/require-user.ts`: `requireUser(auth)` (401), `requireAdmin(auth)` (401, 403 `forbidden`) und `userTx(c, db, fn)`, das `fn` in einer Transaktion mit gesetztem `app.user_id` ausführt. Nutzerdaten werden nur darüber gelesen, damit die Zeilensicherheit (RLS) greift.

## Prüfung im Image

`pnpm smoke` startet das Image mit `ACCOUNTS_ENABLED=true` (`docker/compose.ci.yaml`) und prüft:

* `@node-rs/argon2` läuft im Image (Hash und Verify mit Argon2id).
* `docker compose exec app node dist/cli.js invite admin@example.test` druckt einen Einladungslink; er geht als `E2E_ADMIN_INVITE` an Playwright. `E2E_BASE_URL` ist `http://localhost:3000` und muss zum Origin von `BASE_URL` passen, sonst greift der CSRF-Schutz.
* `e2e/konten.spec.ts` (nur mit `E2E_BASE_URL`): der Admin registriert sich über den Link und lädt `melli@example.test` ein. Ein zweiter Browser-Kontext registriert sich, legt lokal einen Stapel an, meldet sich ab und wieder an. Der Admin sieht den Nutzer, die Person meldet sich in der Sitzungsliste auf allen Geräten ab (lokaler Stapel bleibt), löscht das Konto, und die alten Zugangsdaten werden abgelehnt. Dabei zählen Konsolenfehler und `securitypolicyviolation` als Fehler. Ausgenommen sind die 401-Antworten, die die Abläufe beabsichtigt erzeugen (Abmelden einer schon beendeten Sitzung, abgelehnte Anmeldung).
* Mit `--previous-image <ref>` startet er danach das vorige Release gegen dieselbe Datenbank und prüft `/gesund` (Szenario 14).

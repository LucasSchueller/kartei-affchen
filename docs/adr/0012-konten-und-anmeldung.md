# 0012 · Konten und Anmeldung (Better Auth, Sperren, Einladungen, Löschen)

Status: vorgeschlagen
Datum: 2026-12-05
Betrifft: `packages/auth`, `packages/db`, `apps/server`, `apps/web`, `docker/`, `docs/betrieb.md`, Konzept 9.1, 9.2, 9.3, 9.6, 9.7, 9.9, 9.10, 12 (Szenario 13), ADR 0002, 0003, 0009

## Kontext

M5 bringt Konten auf den eigenen Server: E-Mail und Passwort, Einladungen, Sitzungen, Schutz gegen Passwort-Raten, Konto löschen. Vorgaben aus dem Konzept: Better Auth mit Drizzle auf Postgres hinter `packages/auth`, Argon2id über `@node-rs/argon2`, Sitzungen in Postgres, Rate Limits in Postgres (kein Redis, RAM-Budget 9.1), Einladungen gebunden an eine Adresse, 7 Tage, einmalig, Admin-Links solange `SMTP_URL` leer ist, Client-IP nur über `TRUSTED_PROXIES` (ADR 0003). Harte Randbedingungen: Offline zuerst (die Lernoberfläche setzt nie einen Login voraus), Migrationen nur erweiternd (ADR 0002), keine Werte von Geheimnissen oder Zugangsdaten in Logs (ADR 0009).

Probleme, die das Konzept offen lässt:

- Better Auth liest die Client-IP selbst aus `X-Forwarded-For` und bringt nur ein IP-basiertes Rate Limit mit festen Fenstern. Szenario 13 verlangt eine Sperre pro Konto über wechselnde IPs und dass gefälschte Header von außen nichts bewirken.
- Better Auth legt viele HTTP-Endpunkte an (Profil, Adresse ändern, Konten verknüpfen usw.), die wir in M5 nicht wollen.
- Es gibt keine Einladung in Better Auth (nur im schweren Organisations-Plugin) und keinen Weg, den ersten Admin anzulegen, wenn jede Registrierung eine Einladung braucht.
- Drizzle-Fehlermeldungen enthalten SQL und Parameter (`docs/brain/wissen/drizzle-pg-fehler.md`), bei Auth-Abfragen also Adressen, Hashes oder Tokens.
- `BASE_URL`, `AUTH_SECRET` und `ADMIN_EMAILS` sind laut ADR 0003 „Pflicht ab M5“. Watchtower aktualisiert ohne Freigabe, eine neue Pflicht legt die App lahm, wenn der Wert fehlt.

## Entscheidung

### 1 · Schichten

```
apps/web  ──fetch──▶  apps/server (Hono)                         packages/auth                packages/db
                      /api/auth/*  eigene, stabile Routen  ──▶   AuthService (Fetch-API,      Drizzle-Schema auth_*,
                      Middleware: CSRF, Limits, Sperre           keine Hono-Abhängigkeit)     Migration, RLS_EXEMPT
                      requireUser → withUser(db, user.id)        Better Auth nur intern
```

- **Better Auth wird nur über seine Server-API (`auth.api.*`) benutzt, sein HTTP-Handler wird in M5 nicht eingehängt.** Die App bietet unter `/api/auth/*` eine eigene, kleine, dokumentierte Schnittstelle (Abschnitt 8). Jede Route ruft genau eine Better-Auth-Funktion (mit `asResponse` bzw. `returnHeaders`, um `Set-Cookie` weiterzureichen) oder eigene Logik. Damit gibt es keine ungewollten Endpunkte, ein einheitliches Fehlerformat, Rate Limits mit bereits geprüftem Body, und Better Auth bleibt austauschbar (Konzept 9.3). Ab M8 (Google, Passkeys) wird der Handler unter `/api/auth/ba/*` mit einer **Positivliste** einzelner Pfade eingehängt, nie pauschal.
- `packages/auth` hängt nur von `better-auth`, `@node-rs/argon2`, `nodemailer`, `@kartei/db` und `@kartei/log` ab, nicht von Hono. Schnittstelle in `docs/plan/m5.md` (K2, K3).
- Better-Auth-Optionen: `basePath: '/api/auth/ba'`, `baseURL: BASE_URL`, `secret: AUTH_SECRET`, `telemetry: { enabled: false }`, `rateLimit: { enabled: false }` (eigene Umsetzung, Abschnitt 4), `session.cookieCache` aus, `user.changeEmail` aus, `emailAndPassword.disableSignUp` bleibt `false` (Registrierung läuft über `auth.api.signUpEmail` aus der eigenen Route), `logger` leitet nur Stufe und Meldung ohne Zusatzargumente an `@kartei/log` weiter. Die genauen Optionsnamen prüft K3 gegen die installierte Version und hält Abweichungen in `docs/brain/wissen/better-auth.md` fest.

### 2 · Datenbank

Neue Tabellen in `packages/db/src/schema/auth.ts`, eine Migration `0001_konten` aus `drizzle-kit generate`, **nur neue Tabellen**, also rückwärtsverträglich: das vorige Image ignoriert sie, ein Rollback lässt sie stehen.

| Tabelle | Inhalt | Hinweise |
|---|---|---|
| `auth_user` | `id uuid` (UUIDv7), `name`, `email` (klein, eindeutig), `email_verified`, `image`, `created_at`, `updated_at` | Better-Auth-Modell `user` mit `modelName` |
| `auth_session` | `id uuid`, `token` (eindeutig), `user_id` → `auth_user` `ON DELETE CASCADE`, `expires_at`, `ip_address`, `user_agent`, Zeitstempel | Index auf `user_id` |
| `auth_account` | Better-Auth-Modell `account` inklusive `password` (Argon2id-PHC-String), `user_id` mit Kaskade | später auch Google |
| `auth_verification` | `identifier`, `value`, `expires_at` | Reset-Tokens |
| `auth_invitation` | `id`, `email`, `token_hash` (SHA-256, eindeutig), `created_by` (`SET NULL`), `created_at`, `expires_at`, `used_at`, `used_by` (`SET NULL`), `revoked_at` | Token nur als Hash |
| `auth_rate_limit` | `key text` PK, `window_start`, `hits` | Schlüssel `regel:HMAC(ip oder konto)` |
| `auth_lockout` | `subject text` PK (HMAC der Adresse), `failures`, `level`, `locked_until`, `last_failure_at` | auch für nicht existierende Adressen |
| `auth_deleted_user` | `user_id uuid` PK, `deleted_at` | Grabstein für das Löschen der Medien |

- IDs: `advanced.database.generateId` liefert UUIDv7 (`newId()` aus `@kartei/core`), damit `withUser` (prüft UUID) und künftige `uuid`-Fremdschlüssel passen.
- **RLS.** Alle `auth_*`-Tabellen stehen mit Begründung in `RLS_EXEMPT`: Better Auth und die Sperrlogik lesen sie, bevor eine Identität feststeht (Sitzung per Token, Konto per Adresse). Zugriff darauf gibt es nur in `packages/auth`. Lint-Regel (K3): Importe von `auth_*`-Tabellen außerhalb von `packages/auth` und `packages/db` sind verboten.
- **Bindung der Nutzerdaten.** Jede künftige Tabelle mit Nutzerdaten (ab M7) hat `user_id uuid NOT NULL REFERENCES auth_user(id) ON DELETE CASCADE` plus `ownedByUser()`. Zugriff zur Laufzeit nur über `requireUser` (Hono-Middleware, setzt `c.var.user`) und `withUser(db, c.var.user.id, tx => …)`. Geprüft per Prototyp am 2026-12-05 (Postgres 16, Rollen wie ADR 0002): Ein `DELETE FROM auth_user` als `kartei_app` ohne gesetztes `app.user_id` löscht über die Kaskade auch die RLS-geschützten Zeilen, weil referenzielle Aktionen RLS umgehen. Das Löschen eines Kontos braucht also keine Sonderrechte. K1 sichert das mit einem Integrationstest ab.
- **Schema-Abgleich.** Ein Test in `packages/auth` vergleicht die von Better Auth erwarteten Felder (`getAuthTables(options)` aus `better-auth/db`) mit dem Drizzle-Schema. Ein Update von Better Auth, das neue Felder verlangt, fällt so vor dem Merge auf und bekommt eine erweiternde Migration.
- Better Auth speichert Sitzungs-Tokens im Klartext. Wer eine Sicherung stiehlt, kann Sitzungen bis zu deren Ablauf übernehmen. Gegenmittel: Ablauf (Abschnitt 3), „Auf allen Geräten abmelden“, verschlüsselte Sicherung (Server-Nachricht 007).

### 3 · Passwörter, Sitzungen, Cookies

- **Argon2id** über `@node-rs/argon2`, OWASP-Parameter `m = 19456 KiB, t = 2, p = 1`, PHC-String in `auth_account.password`. Ein Semaphor erlaubt höchstens **2 gleichzeitige** Hash- oder Prüfvorgänge (höchstens ca. 40 MB Spitze, lässt den libuv-Threadpool für Dateien frei). Passwortlänge **7 bis 128 Zeichen** (Entscheidung Lucas, 2026-12-05). NIST SP 800-63B empfiehlt mindestens 8 Zeichen; die kürzere Grenze wird bewusst in Kauf genommen und durch Argon2id, die Rate Limits und die Sperre (Abschnitt 4) ausgeglichen. Vorschlag, noch nicht beauftragt: Prüfung neuer Passwörter gegen eine Liste häufiger Passwörter (`weak_password`). Für unbekannte Adressen muss trotzdem ein Prüfvorgang laufen (gleiche Antwortzeit). K3 prüft das mit einem Test, der den Hasher beobachtet, und ergänzt einen Leer-Vergleich, falls Better Auth es nicht tut.
- **Sitzungen** in `auth_session`, 60 Tage gültig (Entscheidung Lucas, 2026-12-05), gleitend verlängert (höchstens einmal pro Tag). Lang, weil Geräte tagelang offline sein dürfen und eine abgelaufene Sitzung nur den späteren Sync betrifft. Kein Cookie-Cache, damit ein Widerruf sofort wirkt.
- **Cookie** `__Secure-kartei.session_token` (`HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, `Max-Age` gleich Laufzeit). Ob `Secure` und das Präfix gesetzt werden, entscheidet **`BASE_URL`** (`https:` → ja), nie das Protokoll der eingehenden Verbindung, denn hinter dem Proxy spricht die App nur http. Lokal mit `http://localhost…` ohne Präfix und ohne `Secure`.
- **Abmelden.** Diese Sitzung, eine bestimmte andere Sitzung, alle anderen, alle (Konzept 9.3). Passwort ändern beendet alle anderen Sitzungen, Passwort zurücksetzen alle.
- Bearer-Tokens für die Capacitor-App kommen mit M9 (`bearer`-Plugin), das Schema braucht dafür nichts Neues.

### 4 · Rate Limits und Sperre (Postgres)

Eigene Umsetzung in `packages/auth/src/limits/`, Better Auths Limiter ist aus.

**Client-IP** kommt ausschließlich aus `c.var.clientIp` (ADR 0003). Wo Better Auth eine IP speichert (Sitzungsliste), reicht der Server sie über einen internen Header `x-kartei-client-ip` in den an `auth.api.*` übergebenen `Headers` weiter und konfiguriert `advanced.ipAddress.ipAddressHeaders: ['x-kartei-client-ip']`. Eingehende Header dieses Namens, `X-Forwarded-For` und `X-Real-IP` werden vorher entfernt.

**Zähler** mit festem Fenster, ein Aufruf pro Anfrage (per Prototyp geprüft):

```sql
INSERT INTO auth_rate_limit AS r (key, window_start, hits) VALUES ($1, now(), 1)
ON CONFLICT (key) DO UPDATE SET
  hits = CASE WHEN r.window_start <= now() - $2::interval THEN 1 ELSE r.hits + 1 END,
  window_start = CASE WHEN r.window_start <= now() - $2::interval THEN now() ELSE r.window_start END
RETURNING hits, window_start + $2::interval AS resets_at;
```

| Regel | Schlüssel | Grenze |
|---|---|---|
| `sign_in_ip` | IP | 20 Anfragen in 10 min |
| `register_ip` | IP | 10 in 1 h (Einladung prüfen und annehmen) |
| `forgot_ip` | IP | 5 in 1 h |
| `forgot_account` | Adresse | 3 in 1 h |
| `auth_read_ip` | IP | 600 in 1 min (`GET /api/auth/me` und `GET /api/auth/meta`, Nachtrag v0.2.0: geteilte IPs starten die App oft) |
| `auth_ip` | IP | 120 in 1 min (alle übrigen `/api/auth/*`) |

**Sperre pro Konto** (`auth_lockout`, Subjekt `HMAC-SHA256(lower(trim(email)))`, Schlüssel per HKDF aus `AUTH_SECRET` abgeleitet): Fehlversuche zählen bei Anmelden, Passwort ändern und Konto löschen. Ab **10 Fehlversuchen** in Folge (Entscheidung Lucas, 2026-12-05) gilt eine Sperre von `min(5 min · 2^(Stufe), 60 min)`, danach löst jeder weitere Fehlversuch die nächste Stufe aus (5, 10, 20, 40, 60, 60 … min). Eine erfolgreiche Anmeldung, ein Passwort-Reset oder das Entsperren durch den Admin setzt alles zurück, 24 h ohne Fehlversuch ebenso. Die Berechnung ist eine reine Funktion `applyFailure(state, now, policy)` mit Unit-Tests, geschrieben wird in einer Transaktion mit `SELECT … FOR UPDATE`.

Ablauf beim Anmelden: IP-Regel → Sperre prüfen (gesperrt: **429 `locked`** mit `Retry-After`, ohne Passwortprüfung, also ohne Argon2-Kosten) → Better Auth → bei 401 Fehlversuch zählen, bei Erfolg zurücksetzen. Unbekannte Adressen werden genauso behandelt, die Antworten verraten nicht, ob ein Konto existiert. Gleichzeitige Versuche können die Schwelle um die Zahl paralleler Anfragen überschreiten. Das ist hingenommen, weil der Semaphor sie auf 2 begrenzt.

Warum die Sperre bei höchstens 60 Minuten endet: Wer Mellis Adresse kennt, kann sie sonst beliebig lange aussperren. Weil die Lernoberfläche keinen Login braucht und Sitzungen 60 Tage laufen, trifft die Sperre nur neue Anmeldungen. Bei 60 Minuten pro Versuch bleiben einem Angreifer etwa 24 Versuche am Tag.

**Logs.** `warn` bei Fehlversuch und Sperre mit `subject` und `ip` nur als gekürzte HMACs (16 Hex-Zeichen), nie Adresse, Passwort, Token oder Klar-IP (ADR 0009 Anmerkung M2-B12). Kommt eine Anfrage mit `X-Forwarded-For` von einem nicht vertrauten Absender, schreibt der Server einmal pro Prozess `warn proxy.untrusted_forwarded_for` ohne IP. Das zeigt eine falsche `TRUSTED_PROXIES`-Einstellung, ohne Daten preiszugeben.

**Aufräumen.** Ein Wartungslauf im App-Prozess (stündlich, `pg_try_advisory_lock(727100002)`, damit mehrere Instanzen nicht doppelt arbeiten) löscht abgelaufene Sitzungen, Verifikationen, Zähler älter als 1 Tag, Sperren ohne Fehlversuch seit 24 h, Einladungen 30 Tage nach Ablauf oder Nutzung, und erledigt Medien aus `auth_deleted_user` (Abschnitt 6).

### 5 · Einladungen, erster Admin, Links ohne Mailanbieter

- **Einladung:** 32 zufällige Bytes als base64url, gespeichert nur als SHA-256. Gebunden an die Adresse, 7 Tage gültig, einmal verwendbar, widerrufbar, erneuerbar (neuer Token, neue 7 Tage). Der Link steht im **Fragment**: `${BASE_URL}/einladung#t=<token>`. Fragmente erreichen weder Proxy-Logs noch Server, die Web-App liest das Token aus `location.hash`, löscht das Fragment per `history.replaceState` und schickt es im Body. Dasselbe gilt für Reset-Links: `${BASE_URL}/passwort-neu#t=<token>` (das Token aus Better Auths `sendResetPassword` wird in diesen Link gesetzt, nicht Better Auths eigener URL mit Token im Pfad).
- **Annehmen** (`POST /api/auth/register`): Einladung per bedingtem `UPDATE … SET used_at = now() WHERE token_hash = $1 AND used_at IS NULL AND revoked_at IS NULL AND expires_at > now() RETURNING id, email` beanspruchen (gleichzeitige Versuche: nur einer gewinnt), dann `auth.api.signUpEmail` mit der **Adresse aus der Einladung** (die eingegebene wird ignoriert) in einem `AsyncLocalStorage`-Kontext `{ invitationId, email }`. Scheitert die Anlage, wird `used_at` wieder auf `NULL` gesetzt. Bei Erfolg `used_by` setzen und sofort angemeldet.
- **Torwächter:** `databaseHooks.user.create.before` lässt im Modus `invite` ein neues Konto nur zu, wenn der Kontext eine Einladung mit derselben Adresse trägt, und setzt dann `emailVerified = true` (Konzept 9.3: die Adresse ist über die persönliche Einladung bekannt). Dieser Haken greift für jeden Weg, auch für Google ab M8. Im Modus `open` ist keine Einladung nötig, mit Mailanbieter wird die Adresse bestätigt, ohne startet der Server mit einer Warnung.
- **Admin** ist, wessen Adresse in `ADMIN_EMAILS` steht (Vergleich klein geschrieben). Adressänderung ist in M5 abgeschaltet, niemand kann sich zum Admin umbenennen.
- **Erster Admin.** Eine Kommandozeile im Image legt Einladungen an, ohne HTTP: `docker exec kartei-app node dist/cli.js invite <adresse>` gibt den Link auf stdout aus (nicht ins Log). Wer die Shell auf dem Server hat, ist berechtigt. Entscheidung Lucas (2026-12-05): Den ersten Admin legt der Server-Koordinator mit diesem Befehl an und gibt Lucas den Link direkt weiter, nicht über eine Nachrichtendatei. Dieselbe Kommandozeile kann `reset-link <adresse>` (wenn auch der Admin sein Passwort verloren hat) und `unlock <adresse>`. Kein Einrichtungslink im Log, keine Registrierung ohne Einladung für Admin-Adressen (wer die Adresse kennt, könnte sonst zuvorkommen).
- **Ohne Mailanbieter** (`SMTP_URL` leer) zeigt der Admin-Bereich den Einladungs-Link nach dem Anlegen einmal zum Kopieren an (gespeichert ist nur der Hash) und erzeugt Reset-Links auf Knopfdruck. Technik: der Admin-Aufruf führt `auth.api.requestPasswordReset` in einem `AsyncLocalStorage`-Kontext „Link abfangen“ aus, `sendResetPassword` legt den Link dort ab statt zu senden. Ein normaler „Passwort vergessen“-Aufruf ohne Mailanbieter antwortet wie immer mit 202 und tut nichts weiter, die Oberfläche sagt „Bitte wende dich an die Person, die dich eingeladen hat“.
- **Mit Mailanbieter** laufen Einladung, Reset und der Hinweis „Passwort geändert“ per Mail (`nodemailer`, nur `SMTP_URL`). Scheitert der Versand einer Einladung, zeigt der Admin-Bereich den Link als Ersatz. Mailtexte liegen als deutsche Vorlagen mit Schlüsseln in `packages/auth/src/mail/de.json`.
- Reset-Tokens: 30 Minuten, einmal verwendbar (Better Auth löscht sie nach Gebrauch), Reset beendet alle Sitzungen und hebt die Sperre auf.

### 6 · Konto löschen

`POST /api/auth/delete-account` mit Passwort (zählt in die Sperre). Ablauf:

1. `beforeDelete`: Zeile in `auth_deleted_user` schreiben.
2. Better Auth löscht Konto, Sitzungen, Zugänge. Die Kaskade entfernt alle Nutzerdaten (ab M7, Fehlerberichte nach 0009).
3. `afterDelete`: Einladungen mit dieser Adresse und die Sperrzeile löschen, `MEDIA_DIR/<user_id>/` rekursiv entfernen (nur wenn `user_id` eine UUID ist, Pfad aufgelöst und innerhalb von `MEDIA_DIR`), dann den Grabstein löschen.
4. Scheitert Schritt 3 oder stürzt der Prozess ab, holt der Wartungslauf es nach. Er löscht Medien **nur** für IDs mit Grabstein, zu denen es kein Konto gibt, nie für unbekannte Ordner. So kann ein zurückgespieltes Backup (Konto fehlt, Ordner da) keine Medien eines anderen Nutzers vernichten.

Die Web-App meldet sich danach ab. Lokale Daten auf dem Gerät bleiben, solange der Nutzer im selben Dialog nicht ausdrücklich „Auch hier löschen“ wählt (Standard: aus, weil es die letzte Kopie sein kann; Entscheidung Lucas, 2026-12-05). Der Dialog bietet vorher den Export an.

### 7 · CSRF, Header, Proxy

- **CSRF.** Für `POST`, `PUT`, `PATCH`, `DELETE` unter `/api/*` muss `Origin` gleich dem Origin von `BASE_URL` sein. Fehlt `Origin`, reicht `Sec-Fetch-Site: same-origin`, sonst 403 `csrf`. Dazu `Content-Type: application/json` Pflicht und Body höchstens 16 KB für `/api/auth/*` und `/api/admin/*`. `SameSite=Lax` ist die zweite Sicherung. Bearer-Anfragen ohne Cookie (ab M9) sind ausgenommen.
- **Sicherheits-Header** (die in ADR 0003 angekündigte CSP) für HTML-Antworten: `Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self' blob:; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`, dazu `X-Frame-Options: DENY`. Für `/api/*` zusätzlich `Cache-Control: no-store`. HSTS setzt der Proxy.
- **Fehler und Logs.** `app.onError` und der Auth-Logger ersetzen Meldungen, die mit `Failed query` beginnen, durch `database query failed` plus Postgres-Code aus `cause`, weil Drizzle SQL und Parameter (Adressen, Hashes, Tokens) in die Meldung schreibt. Routen mit IDs im Pfad sind als Muster registriert (`/api/auth/sessions/:id`), Tokens stehen nie im Pfad.

### 8 · Schnittstelle `/api/auth/*` und `/api/admin/*`

Antworten JSON, Fehler einheitlich `{ "error": <code>, "retryAfterSeconds"?: number }` mit den Codes `unauthorized`, `forbidden`, `csrf`, `validation`, `invalid_credentials`, `locked`, `rate_limited`, `invitation_invalid`, `invitation_expired`, `invitation_used`, `email_taken`, `weak_password`, `token_invalid`, `mail_unavailable`, `auth_unconfigured`. Die genaue Liste der Routen mit Bodies steht in `docs/plan/m5.md` und wird mit K5 nach `docs/konten.md` übernommen.

### 9 · Offline zuerst

- Keine Route der Web-App wartet auf den Server oder auf eine Sitzung. Anmeldung, Konto und Admin liegen unter „Einstellungen“. Der Anmeldestatus kommt von `GET /api/auth/me` (bei Start, bei `online`, beim Wechsel in den Vordergrund) und wird als Anzeige-Kopie in `localStorage` (`kartei.account`: `id`, `email`, `name`, `isAdmin`, `checkedAt`) gehalten. Diese Kopie entscheidet nie über Rechte.
- Ist der Server nicht erreichbar, zeigt die Oberfläche „Angemeldet als … (offline)“ bzw. „Anmelden ist gerade nicht möglich“. 401 vom Server heißt „abgemeldet“, nie „Daten löschen“.
- **Abmelden und Konto-Wechsel ändern in M5 nichts an den lokalen Daten.** Wie lokale Daten beim ersten Sync einem Konto zugeordnet werden, entscheidet das Sync-ADR in M7.
- Der Service Worker cacht nichts unter `/api/` (bestehende `navigateFallbackDenylist`, keine Laufzeit-Caches). Login-Seiten sind Teil der vorab gecachten App.
- Auf iOS haben die installierte Web-App und der Safari-Tab getrennte Cookies. Wer den Einladungslink im Messenger öffnet, registriert sich im Safari-Tab und muss sich in der installierten App einmal anmelden. Die Seite nach der Registrierung sagt das.
- Ein Playwright-Test lernt mit blockiertem `/api/**` eine Karte durch (Abschnitt 12 bleibt erfüllt).

### 10 · Konfiguration

- **Stufenweise Pflicht.** Im ersten Release mit M5 startet der Server ohne `BASE_URL`, `AUTH_SECRET` oder `ADMIN_EMAILS` weiter, schreibt `warn auth.disabled` mit den fehlenden Namen und beantwortet `/api/auth/*` und `/api/admin/*` mit 503 `auth_unconfigured`. Erst das Release, das nach der Bestätigung des Servers (Antwort auf 007) erscheint, macht sie zur Startbedingung. Auf dem Server sind alle drei laut Nachricht 003 schon gesetzt.
- **Neu, optional:** `LEGAL_IMPRINT` und `LEGAL_PRIVACY`, in der Praxis als `LEGAL_IMPRINT_FILE` und `LEGAL_PRIVACY_FILE` (Markdown). Betreiberangaben gehören nicht ins öffentliche Repo, außerdem ist so nichts auf eine Person zugeschnitten. `GET /api/legal/impressum` und `/api/legal/datenschutz` liefern `{ markdown: string | null }`. Fehlen sie bei `https://`-`BASE_URL`, schreibt der Server beim Start `warn legal.missing`. Vorlagen für Impressum und Datenschutzerklärung (ohne Personenangaben, mit Platzhaltern) entstehen in `docs/vorlagen/impressum.md` und `docs/vorlagen/datenschutz.md` (Arbeitspaket K11). Lucas schreibt die Texte selbst; echte Texte kommen nur als Dateien auf den Server, nie ins Repo.
- `AUTH_SECRET` signiert Cookies und ist Schlüsselquelle der HMACs. Ein Wechsel meldet alle ab und setzt Sperren zurück, Daten gehen nicht verloren.
- Keine Konfigurationsvariablen für Grenzen, Sperrzeiten, Argon2-Parameter oder Sitzungsdauer. Das sind Konstanten in `packages/auth` und hier dokumentiert.

## Alternativen

- **Better Auths HTTP-Handler direkt unter `/api/auth/*`:** weniger eigener Code, aber Dutzende Endpunkte, eigenes Fehlerformat, IP aus Headern und Rate Limits nur pro IP. Eine Positivliste plus Header-Umschreiben wäre fast genauso viel Code und schwerer zu testen.
- **Better Auths Rate Limiter mit `storage: 'database'`:** nur pro IP und Pfad, keine wachsende Sperre pro Konto. Zwei Mechanismen nebeneinander wären schwerer zu begründen als einer.
- **Redis oder Speicher im Prozess für Zähler:** Redis widerspricht 9.1 und dem RAM-Budget, Zähler im Prozess gehen beim Neustart (Watchtower) verloren und funktionieren nicht mit mehreren Instanzen (9.10).
- **Dauerhafte Sperre bis zur Entsperrung durch den Admin:** macht das Aussperren fremder Konten trivial.
- **Eigene DB-Rolle für Auth-Tabellen mit RLS:** zweite `DATABASE_URL`, zweiter Pool. Bei Abfragen nur über Drizzle mit Parametern und Zugriff nur aus `packages/auth` lohnt das nicht.
- **Erster Admin per Registrierung ohne Einladung für `ADMIN_EMAILS` oder Einrichtungslink im Log:** Wettlauf mit jedem, der die Adresse kennt, bzw. Geheimnis im Log.
- **Token in Query oder Pfad:** landet in Proxy-Logs.
- **Better Auths `organization`-Plugin für Einladungen:** Organisationen, Rollen, Mitglieder, nichts davon brauchen wir.
- **Lokale Daten beim Abmelden löschen:** Datenverlust bei der einzigen Kopie, widerspricht Offline zuerst.

## Folgen

- Der Server bekommt eine Startbedingung mehr, aber erst nach Bestätigung (Nachricht 007). Bis dahin läuft ein Image ohne die Variablen wie bisher, nur ohne Konten.
- Die Sicherungen enthalten ab M5 personenbezogene Daten, Passwort-Hashes und Sitzungs-Tokens. Verschlüsselung und Ablage außer Haus werden dringlicher (an den Server gemeldet).
- Für M7: Sync-Routen nutzen `requireUser` und `withUser`, jede Nutzertabelle bekommt die Kaskade auf `auth_user`. Der Sync-Client pausiert bei 401 und bittet um Anmeldung, ohne das Lernen zu stören.
- Für M8: Better-Auth-Handler mit Positivliste unter `/api/auth/ba/*` für OAuth-Callback und Passkeys, Einladungspflicht greift über den `user.create.before`-Haken. Adressänderung mit Bestätigung erst mit Mailanbieter.
- Better-Auth-Updates nur mit grünem Schema-Abgleichstest. Bricht eine Version die Server-API, bleibt die äußere Schnittstelle gleich, nur `packages/auth` ändert sich.
- Szenario 14 (voriges Image gegen neue DB) wird mit M5 erstmals sinnvoll und bekommt einen Schritt im Smoke-Skript (K9, ADR 0002 „prüfen in M5“).
- Zu prüfen im Pilot: ob 60 Tage Sitzungsdauer und die Sperrstufen im Alltag passen.
- Mit 7 Zeichen liegt die Mindestlänge unter der NIST-Empfehlung (8). Im Pilot beobachten.

## Entschiedene Fragen (Lucas, 2026-12-05)

| Frage | Entscheidung |
|---|---|
| Impressum und Datenschutzerklärung | Lucas schreibt sie selbst. Vorlagen mit Platzhaltern als Arbeitspaket K11 in M5, Vorlagen im Repo, echte Texte nur als Dateien auf dem Server. |
| Konto löschen, lokale Daten | Standard aus: Daten auf dem Gerät bleiben, solange „Auch hier löschen“ nicht angekreuzt ist. Bestätigt. |
| Sitzungsdauer, Sperre | 60 Tage Sitzungsdauer, Sperre ab 10 Fehlversuchen, höchstens 60 Minuten Sperrzeit. Bestätigt. |
| Erster Admin | Der Server-Koordinator legt ihn per `docker exec … cli.js invite` an und gibt Lucas den Link. |
| Passwort-Mindestlänge | 7 Zeichen (Lucas: „7 reichen“). NIST SP 800-63B empfiehlt 8. Ausgleich: Argon2id, Rate Limits, Sperre, Prüfung gegen häufige Passwörter (Vorschlag). |

## Nachtrag (K4): Content-Security-Policy

Die Richtlinie in Abschnitt 7 ist um `'wasm-unsafe-eval'` in `script-src` ergänzt, weil sql.js im Anki-Import WebAssembly kompiliert (ohne die Direktive schlägt das in Browsern mit CSP fehl). `unsafe-eval` bleibt verboten. `blob:` bei `img-src` (Bilder als Object-URLs) und `worker-src` stand bereits dort. Zusätzlich steht `media-src 'self' blob:` für Audio und Video aus Object-URLs. Ein Test liefert die gebaute Web-App aus und prüft diese Direktiven. Die CSRF-Prüfung nimmt je Pfadpräfix eine Positivliste für `Content-Type` an (Standard JSON, `/api/media/upload` für tus ab M7 `application/offset+octet-stream`).

## Nachtrag (K6): Admin-Protokoll und Admin-Konten

* Admin-Aktionen (Einladung anlegen, erneuern, widerrufen, Reset-Link, Sitzungen beenden, Entsperren) schreiben eine Logzeile `admin.*` mit `{ actorId, targetId }` (`actorId` ist `null` bei der Kommandozeile). Nie Adresse, Link oder Token.
* Über die API darf ein Admin keinen Reset-Link für ein anderes Admin-Konto erzeugen (403 `forbidden`). Ein gestohlener Admin-Zugang soll sich nicht auf weitere Admins ausweiten lassen. Admin-Konten setzt der Betreiber nur per `docker exec … node dist/cli.js reset-link <email>` zurück.
* `unlockUser` und `createInvitation` gibt es zusätzlich in der Kommandozeile (auch ohne `ACCOUNTS_ENABLED`); `AdminService` in `packages/auth` bekam dafür `listUsers`, `resetLinkFor`, `revokeUserSessions`, `unlockUser`.

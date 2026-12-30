# Android-App

Die Android-App ist die Web-App in einer nativen Hülle (Capacitor). Entscheidungen stehen in `docs/adr/0028-app-huelle-capacitor.md`.

## Aufbau

| Pfad | Inhalt |
|---|---|
| `apps/mobile` | Capacitor-Konfiguration, Projekte für Android und iOS ([ios-app.md](ios-app.md)), Bauskripte |
| `apps/web/src/platform` | alles, was die Web-App nur in der Hülle tut (Sitzung, Dateien, Erinnerung, Zurück-Taste) |
| `apps/server/src/app-client.ts` | Anmeldung der App ohne Cookies |

`apps/mobile/android/capacitor.settings.gradle` und `app/capacitor.build.gradle` schreibt `cap sync` bei jedem Bau neu, sie stehen nicht im Repo.

## Schnittstelle zum Server

Anfragen mit `Origin: https://localhost` oder `capacitor://localhost` gelten als App.

- Anfrage: `Authorization: Bearer <Token>`, Cookies werden ignoriert.
- Antwort: `X-Kartei-Session: <Token>` bei neuer oder verlängerter Sitzung, `X-Kartei-Session: none` nach dem Abmelden. Kein `Set-Cookie`.
- `/api/auth/ba/*` (Google, Passkeys) antwortet der App mit 404. Dafür öffnet sie den Browser und bekommt über `POST /api/auth/app/session` eine eigene Sitzung (ADR 0033, `docs/konten.md`).

Der Reverse Proxy muss `OPTIONS` und den Header `Authorization` durchreichen und darf selbst keine CORS-Header setzen.

Aufrufe an `/api` in der Web-App laufen immer über `serverFetch` (`apps/web/src/platform/serverFetch.ts`), nie über `fetch('/api/…')`. In der App liegt der Server unter einer anderen Adresse.

## Bauen

Voraussetzungen: Node 24, Java 21, Android SDK (`platforms;android-37.0`, `build-tools;36.0.0`), `ANDROID_HOME`.

```
KARTEI_KEYSTORE=<Pfad>/kartei-affchen.jks
KARTEI_KEYSTORE_PASSWORD_FILE=<Pfad>/passwort.txt
KARTEI_BUILD=1
node apps/mobile/scripts/build-apk.mjs release
```

Das Ergebnis liegt in `apps/mobile/dist/`. `KARTEI_BUILD` (0 bis 99) muss steigen, wenn dieselbe Version noch einmal verteilt wird, denn Android installiert nur höhere Nummern. `KARTEI_SERVER_URL` baut für einen anderen Server (nur `https`, eine Debug-App erlaubt auch `http://localhost:3000` mit `adb reverse tcp:3000 tcp:3000`). `debug` statt `release` baut ohne eigenen Schlüssel, so eine App lässt sich nicht über die echte installieren.

In Cloud-Sitzungen drosselt Maven Central (HTTP 429). Dort hilft Googles Spiegel `https://maven-central-eu.storage-download.googleapis.com/maven2` in einem Gradle-Init-Skript unter `~/.gradle/init.d/`.

## Aktualisieren

Die App holt sich neue Web-Stände selbst vom Server (ADR 0043). Eine neue APK braucht es nur, wenn sich am Android-Teil etwas ändert.

| Teil | Aufgabe |
|---|---|
| `apps/web/scripts/pack-app.mjs` | packt den App-Bau nach `dist/app-stand/`, läuft beim Bau des Images (`pnpm --filter @kartei/web run pack:app`) |
| `KarteiUpdatesPlugin.java` | fragt nach, lädt, prüft, wechselt |
| `WebVersions.java` | merkt sich den laufenden, den letzten guten und den vorgemerkten Stand |
| `apps/web/src/platform/appUpdate.ts` | Hinweis in der App und die Meldung „läuft“ |

`GET /app-stand/stand.json` antwortet mit

```json
{ "version": "0.8.0", "native": 1, "server": "https://kartei.amoplex.de", "file": "0.8.0-<hash>.zip", "size": 4141737, "sha256": "…" }
```

**Android-Teil geändert?** Der Test `nativeLevel.test.ts` schlägt an, wenn sich Plugins oder deren Versionen ändern. Dann `apps/mobile/native.json` nachziehen. `level` steigt, wenn die Web-App ohne die Änderung nicht richtig läuft. Danach muss eine neue APK verteilt werden, ältere Apps bleiben bis dahin auf ihrem Stand und zeigen einen Hinweis.

Wer für einen eigenen Server baut, setzt `KARTEI_SERVER_URL` für die APK und für `pack:app` gleich. Einen Stand für einen anderen Server lehnt die App ab.

## Schlüssel

Der Schlüssel liegt im privaten Projektordner unter `android-app/signatur/` und in Lucas' Passwortmanager. Geht er verloren, muss die App auf jedem Gerät deinstalliert und neu installiert werden, nicht synchronisierte Karten sind dann weg.

## Von Hand prüfen

1. Installieren, im Flugmodus starten, eine Karte lernen.
2. Anmelden, Karte ändern, auf einem zweiten Gerät nachsehen.
3. Eine `.lernpaket`-Datei aus einem Messenger teilen, einmal bei geschlossener und einmal bei offener App.
4. Sicherung speichern und die Datei in der Dateien-App finden.
5. Abmelden und über „Mit Google oder Passkey anmelden“ wieder anmelden, einmal mit Google und einmal mit Passkey.
6. Erinnerung einschalten, Uhrzeit wenige Minuten später, Mitteilung abwarten.
7. Nach einem Release die App öffnen, kurz warten und den Hinweis „Eine neue Version ist bereit“ antippen. Unter Einstellungen steht danach die neue Version, und alle Karten sind noch da.

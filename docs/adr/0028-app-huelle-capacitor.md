# 0028 · App-Hülle mit Capacitor (Android zuerst)

Status: vorgeschlagen
Datum: 2026-12-27
Betrifft: `apps/mobile`, `apps/web/src/platform`, `apps/server/src/app-client.ts`, Konzept 7, 9.3, ADR 0006, 0012, 0020

## Kontext

Lucas nutzt Android, Melli ein iPhone, einen Mac gibt es nicht. Die Android-App kommt zuerst und wird als Datei direkt installiert, iOS folgt aus derselben Hülle. Konzept 7 gibt Capacitor vor, Konzept 9.3 und ADR 0012 sehen für die App Bearer-Tokens statt Cookies vor. Offen waren der genaue Weg der Anmeldung, der Speicher, der Bau und der Umgang mit dem Signaturschlüssel.

## Entscheidung

### 1 · Eine Web-App, zwei Bauarten

- `vite build --mode app` baut dieselbe Web-App nach `apps/web/dist-app`. Die Konstanten `__APP_SHELL__` und `__SERVER_URL__` schalten den App-Teil ein. Im normalen Web-Build fallen alle Capacitor-Aufrufe weg.
- Die Dateien liegen in der App und starten ohne Netz. Service Worker und Manifest entfallen. Eine neue Version kommt als neue App. Die CSP des Servers steht als `<meta>` in der Seite, `connect-src` erlaubt zusätzlich nur den Server.
- `apps/mobile` enthält Capacitor-Konfiguration, Android-Projekt und Bauskript. Paketname `de.amoplex.kartei` (später nicht mehr änderbar). Alles Native liegt hinter `apps/web/src/platform`, damit iOS dieselben Aufrufe nutzt.

### 2 · Anmeldung

- Die App nutzt **normale Kontositzungen**. Es gibt keine zweite Token-Art, die Sitzung steht in „Geräte“ und lässt sich dort beenden.
- Am Rand des Servers übersetzt `appClientMiddleware`: Nur für die Origins `https://localhost` (Android) und `capacitor://localhost` (iOS) beantwortet sie CORS, **verwirft Cookies**, liest `Authorization: Bearer` und gibt eine neue Sitzung im Header `X-Kartei-Session` statt als `Set-Cookie` zurück (`none` heißt beendet). Routen, `packages/auth` und Better Auth bleiben unverändert.
- **Kein `Access-Control-Allow-Credentials`.** Eine fremde Seite unter `https://localhost` kommt damit nie an die Sitzung eines angemeldeten Browsers. Für App-Anfragen entfällt deshalb die Origin-Prüfung gegen CSRF, die Prüfung des `Content-Type` bleibt.
- Das Token liegt im Android Keystore bzw. in der iOS Keychain (`@aparajita/capacitor-secure-storage`). Es geht nur an Pfade des eigenen Servers.
- Google und Passkeys sind in der App vorerst ausgeblendet. Google sperrt Anmeldungen in WebViews, Passkeys brauchen die Verknüpfung von App und Domain. Wer nur Google nutzt, legt im Browser ein Passwort an.

### 3 · Speicher

Die erste Fassung nutzt dieselbe IndexedDB (Dexie) wie die Web-App. In der App-Hülle liegt sie im privaten Speicher der App und verschwindet beim Deinstallieren oder beim Löschen der App-Daten. Das System-Backup ist aus, weil eine halb zurückgespielte Datenbank mehr schadet als nützt. Sicherung sind Sync und Sicherungsdatei. Natives SQLite bleibt für M9 offen und wird nötig, falls sich auf iOS Datenverlust zeigt.

### 4 · Gerätefunktionen

- **Erinnerung:** lokale Mitteilungen, je Gerät eingestellt, 14 Tage im Voraus geplant und bei jedem Öffnen und Verlassen neu berechnet. Wer heute schon gelernt hat, wird heute nicht erinnert. Keine exakten Alarme, also keine Sonderberechtigung.
- **Teilen und Öffnen mit:** Das eigene Plugin `KarteiFiles` kopiert die Datei in den Cache, die Import-Seite öffnet sich damit. Angenommen wird nur `content://`. Android kennt für `.lernpaket` und `.apkg` keinen Typ, deshalb meldet sich die App auch bei ZIP-Dateien und unbekannten Dateien.
- **Speichern:** Exporte und Sicherungen laufen über den Systemdialog „Speichern unter“, weil WebViews weder `navigator.share` noch Downloads von `blob:` können.

### 5 · Bau und Schlüssel

- Gebaut wird in der Cloud-Sitzung mit `apps/mobile/scripts/build-apk.mjs`, ohne GitHub Actions. Ein eigener Workflow entsteht nicht.
- Der Signaturschlüssel liegt im privaten Projektordner und als Kopie in Lucas' Passwortmanager (Entscheidung Lucas, 2026-12-27), nie im Repo. Ohne ihn lassen sich installierte Apps nicht aktualisieren.

## Alternativen

- **Better Auths `bearer`-Plugin:** ändert die Sitzungsauflösung für alle Anfragen und löst weder CORS noch CSRF. Die Übersetzung am Rand ist kleiner und nur für zwei Origins aktiv.
- **App lädt die Website direkt (`server.url`):** keine Anmeldung zu lösen, aber ohne Netz kein sicherer Start, und Capacitor rät davon ab.
- **Native HTTP-Aufrufe mit Cookie:** kein CORS nötig, aber Abbruch, Streaming und große Uploads verhalten sich anders als im Browser.
- **Trusted Web Activity:** kleiner, aber nur für Android und ohne die Gerätefunktionen.

## Folgen

- Anmelden und Sync in der App gehen erst, wenn der Server diese Änderung ausliefert. Lernen und Import gehen ohne.
- Server und App werden unabhängig voneinander aktualisiert. Eine ältere App muss mit einem neueren Server laufen, dafür gilt die Protokollversion aus ADR 0017.
- Für iOS offen: Xcode-Projekt, `KarteiFiles` in Swift, Dateityp für `.lernpaket`, Bau auf einem Mac in der Cloud.

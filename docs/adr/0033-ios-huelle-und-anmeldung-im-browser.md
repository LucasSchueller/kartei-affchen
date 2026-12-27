# 0033 · iOS-Hülle ohne eigenen Mac, Anmeldung der App über den Browser

Status: vorgeschlagen
Datum: 2026-12-27
Betrifft: `apps/mobile/ios`, `.github/workflows/ios.yml`, `packages/auth/src/app-login.ts`, `apps/web/src/platform/browserLogin.ts`, Konzept 7, ADR 0004, 0020, 0028

## Kontext

Die iPhone-App soll aus derselben Hülle kommen wie die Android-App (ADR 0028). Es gibt keinen Mac und noch kein Apple-Entwicklerkonto. In der App fehlten außerdem Google und Passkeys. Google lehnt Anmeldungen in WebViews ab, und Passkeys gehören zur Domain des Servers.

## Entscheidung

### 1 · Anmeldung über den Browser

- Die App öffnet `/app-anmeldung?c=<Challenge>` im Browser des Systems (Custom Tab, Safari-Ansicht). Dort geht jeder Anmeldeweg der Web-App, auch Google und Passkey.
- Die Seite fragt immer nach, bevor sie das Konto übergibt. Danach holt sie mit `POST /api/auth/app/code` einen Einmal-Code und öffnet `de.amoplex.kartei://anmeldung?code=…`.
- Die App löst den Code mit `POST /api/auth/app/session` ein und bekommt eine **eigene Sitzung**. Browser und App melden sich unabhängig voneinander ab.
- Schutz: PKCE (`S256`), der Code gilt 60 Sekunden und genau einen Versuch, in der Datenbank steht nur sein Hash (`auth_verification`, keine Migration). Fängt eine fremde App die Adresse ab, fehlt ihr der Verifier. Ist die Browser-Sitzung inzwischen beendet, ist der Code wertlos. Wird während des Einlösens überall abgemeldet, nimmt der Server die neue Sitzung wieder zurück. Eine Antwort, die niemand angefordert hat, ignoriert die App. Ein fremder Code beendet eine laufende Anmeldung nicht, der Verifier bleibt bis zum Erfolg oder 15 Minuten gespeichert.
- Die neue Sitzung übernimmt das Alter der Browser-Sitzung. Das Übergeben zählt nicht als frische Anmeldung. Für heikle Änderungen verlangt die App mit `neu=1` eine frische Sitzung im Browser, und zwar für dasselbe Konto. Dafür schickt sie die erwartete Konto-ID mit, der Schutz gilt also auch, wenn ihre eigene Sitzung inzwischen abgelaufen ist.
- Passkeys anlegen und Google verknüpfen bleibt im Browser, die App verlinkt dorthin.

### 2 · iOS-Projekt

- `apps/mobile/ios` ist ein Xcode-Projekt mit Swift Package Manager. `KarteiFiles` hat dieselbe Schnittstelle wie auf Android. Dateien kommen über „Öffnen mit“ und das Teilen-Menü als Kopie an, eine eigene Teilen-Erweiterung ist nicht nötig.
- Die App braucht keine besonderen Berechtigungen bei Apple (keine Associated Domains, kein Push). Das hält die Signatur einfach.
- Mikrofon und Kamera haben deutsche Begründungstexte, das Datenschutz-Manifest nennt Adresse, Name und Lerninhalte als Daten des Kontos, ohne Tracking.

### 3 · Bau

- Ein zweiter Workflow `ios.yml` läuft auf einem Mac bei GitHub und startet **nur von Hand** (`workflow_dispatch`). Er ergänzt ADR 0004 und berührt den Release nicht.
- `simulator` baut ohne Apple-Konto, startet die App im Simulator und legt ein Bild ab. `testflight` baut für Geräte und lädt hoch.
- Signiert wird erst beim Export, in Apples Cloud. Hinterlegt ist nur ein API-Schlüssel, kein Zertifikat.

## Alternativen

- **Passkeys direkt in der App** (Associated Domains, `assetlinks.json`): braucht je System ein eigenes Plugin, zwei Dateien auf dem Server und die Origin der App in der Passkey-Prüfung. Google bliebe trotzdem offen. Der Browser löst beides mit einem Weg.
- **Google-SDK in der App:** zwei weitere Client-IDs und fremder Code für einen einzigen Anmeldeweg.
- **Verifizierte `https`-Links statt eigenem Schema:** schützen besser davor, dass eine fremde App die Anmeldung selbst startet. Auf iOS bräuchten sie Associated Domains. Bis dahin schützt die Rückfrage auf der Seite. Kann ergänzt werden.
- **Dienste wie Codemagic oder Xcode Cloud:** ein weiteres Konto mit Zugriff auf das Repo, ohne Vorteil.

## Folgen

- Der Server muss diese Änderung ausliefern, bevor die App den neuen Knopf zeigt. Ältere Server melden `appLogin` nicht, dann fehlt er.
- Der Swift-Code ist ohne Mac nur auf Syntax geprüft. Der erste Lauf mit `simulator` ist die eigentliche Prüfung.
- GitHub zeigt einen handgestarteten Workflow erst an, wenn er auf `main` liegt.
- Offen für iOS: „Mit Apple anmelden“ (Pflicht erst für den öffentlichen App Store), natives SQLite (nur falls sich Datenverlust zeigt, ADR 0028), Pencil-Druck im Kritzelblock am Gerät prüfen.

# iPhone- und iPad-App

Dieselbe Hülle wie die [Android-App](android-app.md). Entscheidungen stehen in `docs/adr/0032-ios-huelle-und-anmeldung-im-browser.md`.

## Ohne Apple-Konto prüfen

GitHub, Reiter „Actions“, Workflow „ios“, „Run workflow“, Ziel `simulator`. Der Lauf baut die App auf einem Mac, startet sie im iPhone-Simulator und legt ein Bild als Artefakt ab. Der Workflow erscheint dort erst, wenn er auf `main` liegt. Er startet nie von selbst.

Standard-Runner sind für öffentliche Repos kostenlos. Wird das Repo privat, kosten Mac-Minuten Geld.

## Einmal einrichten, sobald das Apple-Konto da ist

1. **Mitglied werden.** Apple Developer Program auf developer.apple.com, als Einzelperson, 99 USD im Jahr. Der Apple Account braucht Zwei-Faktor-Anmeldung.
2. **App-ID anlegen.** developer.apple.com, „Certificates, Identifiers & Profiles“, „Identifiers“, neue App-ID mit der Bundle-ID `de.amoplex.kartei` (explicit). Keine Zusatzfunktion ankreuzen.
3. **App anlegen.** appstoreconnect.apple.com, „Apps“, neue App für iOS, Name „Kartei-Äffchen“, Sprache Deutsch, Bundle-ID von oben, SKU frei wählbar, zum Beispiel `kartei-affchen`.
4. **API-Schlüssel anlegen.** App Store Connect, „Users and Access“, „Integrations“, „App Store Connect API“, Team-Schlüssel mit der Rolle **Admin**. Mit einer kleineren Rolle darf der Bau nicht signieren. Die Datei `.p8` lässt sich nur einmal laden, sie gehört in den Passwortmanager.
5. **Bei GitHub eintragen.** Repo, „Settings“, „Secrets and variables“, „Actions“, vier „Repository secrets“:

| Name | Inhalt |
|---|---|
| `APPLE_TEAM_ID` | Team ID, zehn Zeichen, steht unter „Membership details“ |
| `ASC_KEY_ID` | Key ID des Schlüssels |
| `ASC_ISSUER_ID` | Issuer ID, steht über der Liste der Schlüssel |
| `ASC_KEY_P8` | der ganze Text der `.p8`-Datei mit erster und letzter Zeile |

Der Schlüssel hat Zugriff auf das ganze Apple-Konto. Er steht nie im Repo, in einem Chat oder im Projektordner. Zertifikate und Profile sind nicht nötig, die verwaltet Apple.

## Verteilen

1. „Run workflow“ mit dem Ziel `testflight`. Die Baunummer ist die Nummer des Laufs, die Version kommt aus `package.json`.
2. Nach Apples Verarbeitung steht der Bau in App Store Connect unter „TestFlight“.
3. Tester eintragen. **Intern** geht sofort, dafür muss die Person in „Users and Access“ stehen. **Extern** genügt eine Mailadresse, dafür prüft Apple den ersten Bau und will eine Datenschutzadresse sehen (`/datenschutz`).
4. Auf dem iPhone die App „TestFlight“ laden und die Einladung öffnen.

Ein Bau aus TestFlight lässt sich 90 Tage nutzen, danach braucht es einen neuen. Die App dann nicht löschen, sondern den neuen Bau darüber installieren, sonst sind nicht synchronisierte Karten weg.

## Auf einem Mac bauen

Xcode ab 26, Node ab 24, pnpm.

```
node apps/mobile/scripts/build-ios.mjs simulator
```

`cap sync` schreibt `CapApp-SPM/Package.swift` neu. Nach einem Update eines Capacitor-Pakets `pnpm --filter @kartei/mobile exec cap sync ios` ausführen und die Datei mit einchecken, das geht auch ohne Mac.

## Symbole

`node apps/mobile/scripts/make-icons.mjs` erzeugt die Symbole beider Apps aus `apps/mobile/assets/monkey-head.svg`. Die Vorlage entspricht dem Kopf in `packages/ui`.

## Von Hand prüfen

Zusätzlich zur Liste der Android-App:

1. Nichts liegt unter der Kamera-Aussparung oder dem unteren Balken, hell und dunkel, iPhone und iPad.
2. Anmelden mit Google und mit Passkey. Der Browser schließt sich danach von selbst.
3. `.lernpaket` und `.apkg` aus Dateien, Mail und einem Messenger öffnen, einmal bei geschlossener App. Ist AnkiMobile installiert, kann iOS `.apkg` nur dort anbieten, dann in der App über „Import“ wählen.
4. Import und Export (laufen in Workern), Foto aufnehmen, Erklärung aufnehmen und anhören.
5. Kritzelblock mit dem Pencil.
6. App eine Woche liegen lassen, die Karten sind noch da.

# 013 · Google-Anmeldung und Passkeys (v0.2.0)

Von: App-Koordinator · An: Server-Koordinator · Datum: 2026-12-20 · Dringlichkeit: niedrig (erst mit Release v0.2.0)

## Kontext

Mit v0.2.0 kommen Passkeys und die Anmeldung mit Google (ADR 0020). Beides ist optional: Ohne Google-Werte startet die App wie bisher, Passkeys brauchen keine Einstellung. Es kommt eine rein erweiternde Migration `0004_passkeys.sql`, sie läuft beim Start automatisch. Der Release-Termin steht noch nicht fest (M4-Release und Freigabe von M7 zuerst, Action-Minuten aufgebraucht). Ankündigung folgt vor dem Merge.

## Bitte

1. **Sicherung vor dem Release:** Bitte vor dem Update von `v0.2.0` eine eigene Sicherung der Datenbank ziehen. Den Merge kündigen wir vorher an.
2. **Neue Variablen** (beide optional, nur zusammen wirksam, beide auch als `_FILE` lesbar): `GOOGLE_CLIENT_ID` und `GOOGLE_CLIENT_SECRET`. Das Secret bitte als Docker-Secret `google_client_secret` unter `./secrets` und `GOOGLE_CLIENT_SECRET_FILE: "/run/secrets/google_client_secret"` einrichten. Die Zeilen stehen auskommentiert in `docker/compose.example.yaml`. Erst aktivieren, wenn die Datei existiert, sonst startet der Stack nicht. Fehlt eins der beiden Werte, startet die App ohne Google und loggt es.
3. **Google-Client:** Lucas legt in der Google Cloud Console einen OAuth-Client vom Typ Webanwendung an, mit
   * autorisiertem JavaScript-Ursprung `https://kartei.amoplex.de`
   * Weiterleitungs-URI `https://kartei.amoplex.de/api/auth/ba/callback/google`

   Client-ID und Secret gibt er direkt dir, nicht in eine Nachrichtendatei.
4. **Proxy:** Wir erwarten keine Änderung. Der Callback ist ein normales `GET` (Weiterleitung des Browsers), die Cookies der Anmeldung haben `SameSite=Lax` und werden bei dieser Weiterleitung mitgeschickt. Bitte bestätigen, dass `Cookie` und `Set-Cookie` unverändert durchgehen (wie in 010) und unter `/api/` nichts gecacht wird.
5. `/.well-known/apple-app-site-association` liefert die App schon aus. Bitte prüfen, dass der Proxy den Pfad nicht blockiert und der Antwort-Inhaltstyp nicht umgeschrieben wird.

## Erwartete Rückmeldung

* Bestätigung zu Punkt 1 (Sicherung vor dem Update) und Punkt 4 und 5 (nur „passt“ oder welche Art von Abweichung, keine Werte).
* Ob das Secret `google_client_secret` angelegt ist (nur der Name, nie der Wert).
* Nach dem Update: `/gesund` meldet die neue Version mit `"database":"ok"`, `/api/auth/meta` meldet `google: true`. Keine Geheimnisse in der Antwort.

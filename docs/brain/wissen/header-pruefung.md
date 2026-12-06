# Header-Prüfung: curl statt fetch aus der App

- Sicherheits-Header (CSP, `X-Frame-Options`, HSTS usw.) nicht per `fetch()` aus der App prüfen. Der Service Worker liefert die Startseite aus dem Cache, die Antwort zeigt dann nicht, was der Server schickt.
- Stattdessen `curl -I` gegen die Adresse, oder ein privates Fenster ohne Service Worker.
- Quelle: Server-Antwort 009 (`server/eingang/009-antwort-release-v0.0.4.md`).

# Plattform-Grenzen iOS (Stand 2026-12)

- Safari löscht Website-Daten nach sieben Tagen ohne Nutzung. Auf dem Home-Bildschirm installierte Web-Apps sind ausgenommen und haben einen eigenen Speicher, getrennt vom Safari-Tab. Deshalb: Installation im Onboarding erklären, `navigator.storage.persist()` anfragen, Hinweis anzeigen, solange die App im Tab läuft.
- Web-Push gibt es ab iOS 16.4 nur für installierte Web-Apps. Kein Hintergrund-Sync.
- Passkeys in einer Capacitor-App brauchen Associated Domains, also `/.well-known/apple-app-site-association` auf der Login-Domain.
- „Mit Apple anmelden“ braucht auch im Web eine Services-ID im kostenpflichtigen Apple Developer Program.
- Verteilung nativ: kostenlos nur über Xcode auf eigene Geräte (7 Tage, 3 Apps). TestFlight mit Entwicklerkonto bis 10.000 externe Tester, Builds laufen nach 90 Tagen ab, erster Build jeder Version geht durch eine Beta-Prüfung. Web-Distribution in der EU braucht trotzdem Entwicklerkonto, Freigabe und Notarisierung durch Apple.

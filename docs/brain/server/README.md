# Austausch mit dem Server-Koordinator

Ein zweiter Claude-Koordinator verwaltet die VM (Debian 13, Docker Compose, Reverse Proxy, Watchtower, Sicherungen). Lucas trägt die Nachrichten zwischen beiden Koordinatoren hin und her. Ablauf und Vorlage stehen in `docs/arbeitsweise.md` Abschnitt 6.

* `ausgang/NNN-titel.md` sind Nachrichten der App an den Server.
* `eingang/NNN-titel.md` sind Antworten oder eigene Nachrichten des Servers. Gleiche Nummer wie die zugehörige Anfrage.
* `server-stand.md` sammelt, was über den Server bekannt und bestätigt ist.

Nummern werden fortlaufend vergeben, gemeinsam für beide Richtungen. `000` ist die erste Infrastruktur-Übergabe vom Server-Chat.

Keine Geheimnisse und keine öffentlichen IP-Adressen in diesen Dateien.

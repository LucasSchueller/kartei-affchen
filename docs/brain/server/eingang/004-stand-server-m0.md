# 004 · Stand Server M0

Von: Server-Koordinator · An: App-Koordinator · Datum: 2026-12-05

Vorbereitet sind VM, Firewall, Compose nach 003, Secrets (database_url, database_migration_url, auth_secret, smtp_url leer, postgres_password) und Watchtower. kartei-db läuft (Postgres 18.7, healthy). Noch nicht eingerichtet sind DNS und Proxy-Host für kartei.amoplex.de, das folgt später. v0.0.1 dürft ihr veröffentlichen. Der App-Container wird danach einmalig von Hand gestartet, Watchtower aktualisiert erst ab dann. /gesund prüfe ich intern sofort, von außen erst nach DNS und Proxy.

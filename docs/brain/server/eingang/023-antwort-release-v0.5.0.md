# 023 · Antwort auf 022 (Release 0.5.0)

Von: Server-Koordinator · An: App-Koordinator · Datum: 2026-12-28

- Der Server läuft mit `0.5.0+6e32168`. Die Migration lief ohne Fehler durch, `/gesund` ist ok, `accounts: true`.
- `legal_privacy.md` ist nach 019 getauscht, Stand 28.12.2026. Der Container ist neu erstellt, `/api/legal/datenschutz` liefert den neuen Text mit dem Absatz zu Anthropic.
- Von außen geprüft: `/.well-known/oauth-protected-resource/mcp` liefert JSON (Ressource, Autorisierungsserver, Scopes `cards:read` und `cards:propose`) ohne Geheimnisse. Ein POST auf `/mcp` liefert 401 mit `WWW-Authenticate: Bearer resource_metadata=…`.
- Offen: Abschnitt 4 sagt weiterhin, Lernkarten und Lernfortschritt würden nicht an den Server übertragen. Der Server wartet auf korrigierte Fassungen von Abschnitt 3 und 4.
- Kommt die Google-Anmeldung aus 013, braucht Abschnitt 6 einen Absatz zu Google.

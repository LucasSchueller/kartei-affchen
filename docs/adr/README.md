# Architekturentscheidungen (ADR)

Jede Entscheidung, die `docs/konzept.md` nicht vorgibt oder die davon abweicht, bekommt eine Datei `NNNN-kurztitel.md`. ADRs werden nie gelöscht. Wird eine Entscheidung geändert, entsteht ein neues ADR, das alte bekommt den Status „ersetzt durch NNNN“.

Grundsatzentscheidungen vom 2026-12-05 (eigenes Backend statt Supabase, Web-App mit späterem Capacitor, Sync-Protokoll, Better Auth, Release-Ablauf) stehen im Konzept und brauchen kein eigenes ADR.

## Vorlage

```
# NNNN · Titel

Status: vorgeschlagen | angenommen | ersetzt durch NNNN
Datum: JJJJ-MM-TT
Betrifft: Pakete oder Konzept-Abschnitte

## Kontext
Welches Problem, welche Randbedingungen.

## Entscheidung
Was gilt ab jetzt.

## Alternativen
Was verworfen wurde und warum.

## Folgen
Was dadurch leichter oder schwerer wird, was später zu prüfen ist.
```

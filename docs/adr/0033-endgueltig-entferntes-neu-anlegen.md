# 0033 · Endgültig Entferntes neu anlegen

Status: angenommen
Datum: 2026-12-27
Betrifft: `apps/server/src/sync`, `packages/sync-protocol`, `packages/core`, `packages/storage-dexie`, `packages/format`, ändert ADR 0017 Abschnitt 7

## Kontext

90 Tage nach dem Löschen ersetzt der Server einen Datensatz durch einen Grabstein und ignorierte danach jeden Push darauf. IDs aus Lernpaketen sind fest. Wer ein gelöschtes Paket später wieder importierte, bekam die Notizen nur auf diesem Gerät. Der Grabstein schützt davor, dass ein lange abgeschaltetes Gerät einen Teil eines Datensatzes wiederbelebt.

## Entscheidung

- **Server:** Ein Push hebt den Grabstein auf, wenn er `deletedAt: null` mit einer neueren Uhr als der Grabstein und zusätzlich `createdAt` enthält. `createdAt` ändert sich nie, es steht also nur in vollständig gesendeten Datensätzen. Alles andere wird weiter ignoriert.
- **Pull** meldet zu einem Grabstein zusätzlich die Uhr des Löschens (`h`, optional). Ältere Apps lassen das Feld weg.
- **Client:** Hat er den Datensatz nach dieser Uhr selbst zurückgeholt, behält er ihn und sendet ihn vollständig. Sonst löscht er ihn wie bisher.
- **Lernstand:** Protokolle bleiben auf dem Server und auf den Geräten. Entsteht beim Import eine Karte neu, zu der es Protokolle gibt, berechnet der Import ihren Stand daraus. Sonst stünde sie hier auf neu und auf anderen Geräten auf gelernt.

## Alternativen

- **Neue IDs beim erneuten Import:** Die nächste Fassung würde die Notizen nicht mehr erkennen.
- **Neuer Ablehnungsgrund in der Push-Antwort:** Ältere Apps lehnen unbekannte Gründe ab und kämen nicht mehr durch den Abgleich.

## Folgen

- Keine Migration, keine neue Protokollversion. Das vorige Image läuft gegen dieselbe Datenbank weiter, es ignoriert solche Pushes wie bisher.
- Der Import bringt auch nach 90 Tagen den alten Lernstand zurück, solange die Protokolle da sind.

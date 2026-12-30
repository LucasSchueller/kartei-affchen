# 0043 · Die Android-App holt sich neue Web-Stände selbst

Status: angenommen
Datum: 2026-12-30
Betrifft: `apps/mobile`, `apps/web/src/platform/appUpdate.ts`, `apps/web/scripts/pack-app.mjs`, `docker/Dockerfile`, ADR 0004, 0006, 0028

## Kontext

Die APK bringt ihre eigene Kopie der Web-App mit (ADR 0028). Jede neue Funktion brauchte deshalb eine neue APK, obwohl sich am Android-Teil fast nie etwas ändert. Lucas hat am 30.12.2026 entschieden, dass sich die App den Web-Stand selbst vom Server holt. Lernen ohne Netz und nicht synchronisierte Karten dürfen dabei nie in Gefahr geraten.

## Entscheidung

### 1 · Der Server liefert den Stand mit

- Das Image enthält neben der Web-App dieselbe Version als App-Bauart unter `/app-stand/`: `stand.json` (Version, Android-Stufe, Server, Dateiname, SHA-256) und ein ZIP mit allen Dateien, etwa 4 MB. Server und App-Stand kommen damit immer aus demselben Release. Es gibt keinen neuen Dienst, keine neue Umgebungsvariable und keinen neuen Workflow.
- Die Versionsnummer aus `package.json` entscheidet, nicht der Bauzeitpunkt. Ein Stand wird nur geladen, wenn seine Nummer höher ist als die laufende.

### 2 · Die App lädt im Hintergrund und wechselt nie mitten im Lernen

- Das eigene Plugin `KarteiUpdates` fragt beim Öffnen nach, höchstens einmal pro Stunde. Ohne Netz passiert nichts, die App läuft mit dem weiter, was sie hat.
- Ein Stand wird vollständig geladen, gegen den SHA-256 geprüft, in einen eigenen Ordner entpackt und erst dann vorgemerkt. Der laufende Stand wird dabei nicht angefasst.
- Der Wechsel geschieht beim nächsten Start der App oder über den bekannten Hinweis „Eine neue Version ist bereit“, der während einer Sitzung nicht erscheint.
- Das Nachfragen liegt im Android-Teil. So lässt sich auch eine Web-App ersetzen, die selbst nicht mehr dazu kommt.

### 3 · Rückfall

- Ein neuer Stand läuft zuerst auf Probe. Er gilt als gut, wenn die Datenbank offen ist und danach drei Sekunden lang keine Fehleransicht erscheint, auch nicht auf einer einzelnen Seite. Erscheint eine, startet sofort der letzte gute Stand. Ein Fehler auf einer Seite, die erst später geöffnet wird, führt nicht zurück. Dafür braucht es das nächste Release, das die App weiter von selbst lädt. Meldet er sich nach 45 Sekunden im Vordergrund nicht oder dreimal hintereinander nicht, startet der letzte gute Stand, notfalls der aus der APK. Der fehlerhafte Stand wird nicht noch einmal geladen, der nächste schon.
- Aufgehoben werden nur der laufende, der letzte gute und der vorgemerkte Stand.

### 4 · Karten und Lernstand

Die Karten liegen in der IndexedDB unter `https://localhost`. Diese Adresse bleibt bei jedem Wechsel gleich, das Plugin fasst nur Programmdateien an. Beim Rückfall öffnet älterer Code eine womöglich neuere Datenbank. Das ist durch die Regel „erweitern, dann aufräumen“ aus ADR 0006 gedeckt, die damit auch für die App bindend ist.

### 5 · Wann es doch eine neue APK braucht

- `apps/mobile/native.json` nennt die Stufe des Android-Teils und seine Plugins. Braucht die Web-App etwas Neues vom Android-Teil, steigt `level`. Eine ältere APK lädt diesen Stand dann nicht und zeigt den Hinweis, dass eine neue App-Datei nötig ist.
- Ein Test vergleicht die Liste mit den eingebauten Plugins. Er schlägt an, sobald sich der Android-Teil ändert, und erzwingt so die Entscheidung über die Stufe.

### 6 · Vertrauen

- Geladen wird nur über HTTPS von dem Server, der in der APK steht. Weiterleitungen werden nicht verfolgt, und die Adresse kommt nie aus der Web-App. Ein Stand, der für einen anderen Server gebaut ist, wird abgelehnt, sonst gingen Karten an den falschen.
- Die Pakete tragen keine eigene Signatur. Wer den Server übernimmt, kann also Code in die App bringen, genau wie heute schon bei der Web-App. Eine Signatur bräuchte einen weiteren geheimen Schlüssel in GitHub Actions und würde nur diesen einen Weg schließen.

## Alternativen

- **`@capgo/capacitor-updater`:** kann dasselbe, bringt aber viel fremden Code für einen Cloud-Dienst mit, den wir nicht nutzen. Der eigene Teil ist klein und ohne Gerät testbar.
- **App lädt die Website direkt (`server.url`):** immer aktuell, aber ohne Netz kein sicherer Start (ADR 0028).
- **Nur geänderte Dateien laden:** spart etwas Datenvolumen, braucht aber viele Anfragen und mehr Prüfungen. Bei 4 MB pro Release lohnt es sich nicht.

## Folgen

- Einmal braucht es noch eine neue APK, die das Plugin enthält. Ältere APKs aktualisieren sich nicht.
- Wird auf dem Server ein älteres Image gestartet, geht die App nicht mit zurück. Fehler werden durch ein neues Release behoben.
- Das Image wächst um etwa 4 MB, der Bau dauert einige Sekunden länger.
- Auf iOS fehlt das Plugin, dort ändert sich nichts. Apple erlaubt solche Updates für Web-Inhalte in Grenzen, das ist vor einer Umsetzung zu prüfen.

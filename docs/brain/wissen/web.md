# Web-Oberfläche

* **Literal-Test und Generics:** `apps/web/src/no-hardcoded-text.test.ts` sucht per Regex Text zwischen `>` und `<` in `.tsx`-Dateien. Ein Generic wie `Wrapped: ComponentType<P>` in einer `.tsx`-Datei wird als sichtbarer Text gemeldet. Hilfen mit Generics gehören in `.ts`-Dateien (z. B. `errors/withBoundary.ts` mit `createElement`).
* **Error Boundary pro Route:** Beim Wechsel zwischen zwei Pfaden derselben Route (`/study/A` nach `/study/B`) bleibt die Komponente montiert und die Boundary im Fehlerzustand. `withBoundary` setzt deshalb `key` auf den Pfad inklusive Parametern.
* **Log-Spiegel:** Der Spiegel öffnet die Datenbank ohne Version und bricht das Upgrade ab, damit er sie nie neu anlegt. Einträge, die während des Öffnens geschrieben werden, werden gepuffert und danach in Reihenfolge geschrieben.
* **Zod-Fehler nie als `cause`:** `translateError` gibt für `validation` nur Anzahl und Pfadtiefe der Probleme weiter, weil Zod-Meldungen Inhalte und Schlüsselnamen aus Nutzerdaten zitieren können.

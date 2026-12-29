# E2E (Playwright)

- **Sporadisch "Found another Vite preview process":** Vite 8 führt eine Sperre pro Projekt. Folgt ein `pnpm test:e2e` direkt auf den vorigen Lauf, lebt dessen Vorschau-Prozess noch kurz und Vite verweigert den Start. Lösung: `--bypass-lock` im `webServer.command` von `playwright.config.ts` (der Port ist per `--strictPort` ohnehin exklusiv).
- **Neustart-Test:** `e2e/m1-persistenz.spec.ts` nutzt `chromium.launchPersistentContext` mit temporärem Verzeichnis, damit IndexedDB wirklich über das Schließen des Browsers hinweg geprüft wird. Einen Tag später simuliert `page.clock.install` (vor `goto`).
- Der Chromium-Pfad kommt aus `PLAYWRIGHT_CHROMIUM_PATH`, auch für selbst gestartete Kontexte.
- **Kontrollierte Checkboxen:** Playwright `check()`/`uncheck()` prüft den Zustand direkt nach dem Klick. Wird die Checkbox erst nach einer Live-Abfrage (Dexie) neu gerendert, springt sie kurz zurück und `check()` schlägt fehl. Stattdessen `click()` und danach `expect(...).toBeChecked()`.
- **Lokal gegen Vite-Preview, nicht gegen den Server:** `pnpm test:e2e` läuft gegen `vite preview`. Der beantwortet jede Adresse mit `index.html`. Unterschiede zum Hono-Server (404 unter `/api`, CSP, Header) zeigen sich dadurch lokal nicht. Erst `pnpm smoke` gegen das Image zeigt sie. Vor jedem Release Pflicht.
- **Cloud-Sitzung:** Vor `pnpm smoke` und `pnpm drill` `PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium` setzen. Sonst scheitern alle Tests nach einer Millisekunde, weil die Browser-Version des Projekts dort fehlt.

## WebKit in der Cloud-Sitzung prüfen

* `playwright install webkit` geht dort nicht. `apt-get install webkit2gtk-driver xvfb` bringt aber den `MiniBrowser` (WebKitGTK), steuerbar über `xvfb-run WebKitWebDriver`. Das ist die Engine von Safari, aber nicht iOS: Gesten und Bildschirmtastatur bleiben ungeprüft.
* WebKit überspringt beim Zurückgehen Einträge, die ohne echte Nutzereingabe entstanden sind. Wer im Test per Skript klickt oder `pushState` aufruft, landet beim Zurück auf einer früheren Seite. Klicks deshalb über WebDriver-Aktionen auslösen.

# M8 Umsetzung: Stolperfallen

* **Playwright `reuseExistingServer`:** Läuft schon ein fremder Preview-Server auf Port 4173, testet Playwright still gegen diesen (veralteten) Stand. Vor dem Lauf prüfen, dass der Port frei ist.
* **Web-Paket vor E2E neu bauen.** Der Preview liefert `dist`, nicht den Quelltext.
* **`PLAYWRIGHT_CHROMIUM_PATH`** muss in der Cloud-Sitzung gesetzt sein, auch für selbst gestartete Kontexte.
* **Workspace-Pakete vor Vitest bauen** (`pnpm build`), sonst fehlen die `dist`-Dateien der Abhängigkeiten.
* **`no-hardcoded-text.test`** meldet Generics (`<T>`) in `.tsx` als Text. Typargumente in eine eigene Typdeklaration auslagern.
* **remark-directive zerlegt `[[g:…|x]]`:** Der Doppelpunkt wird als Direktive gelesen. Die Verweise werden in `packages/content/src/markdown.ts` selbst erkannt und nicht über Direktiven.
* **Conditional UI (Passkey-Autofill)** konkurriert im E2E mit dem Anmelde-Knopf um die WebAuthn-Anfrage. Im Test den Knopf-Weg gezielt wählen.
* **Registrierungs-Rate-Limit:** Viele E2E-Läufe hintereinander laufen in die Begrenzung der Registrierung. Abstand zwischen den Läufen lassen oder weniger Konten je Lauf anlegen.
* **ImportReport liegt in Dexie-Meta:** Neue Felder immer optional ergänzen, alte Berichte müssen weiter lesbar sein.
* **`ts-fsrs/models/fsrs-6`** exportiert `forgettingCurve`, die Bereitschaft der Prüfungen nutzt sie (siehe auch `ts-fsrs-6.md`).

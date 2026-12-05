# E2E Bildverdeckung, Touch, Offline

- **Zoom-Knöpfe überdecken die obere rechte Ecke** der Zeichenfläche. Rechtecke dort zu ziehen trifft die Knöpfe und zeichnet nichts. Raster ab etwa 30 % Höhe wählen.
- **Antwortfeld hängt kurz an der alten Auswahl.** Nach dem Zeichnen zuerst `toHaveValue('')` abwarten, sonst überschreibt `fill` die Antwort des vorigen Feldes.
- **Zeichenfläche ins Sichtfeld scrollen** (`scrollIntoView`), Zeiger außerhalb des Viewports kommen nicht an.
- **Mehrfinger-Gesten** gehen nur über CDP `Input.dispatchTouchEvent`; der Kontext braucht `hasTouch`. Pointer-Ereignisse mit `pointerType: touch` erreichen Konva und `usePanZoom`.
- **Empfehlung der Bewertung** steht als `aria-description="Empfohlen"` am Knopf, nicht im Text.
- **`selection=all` holt Lernschritte nicht zurück** (ADR 0013). Für „Für heute fertig“ den Standard `/study/<id>` nutzen.
- **Offline-Test:** Konva liegt als `assets/IoEditor-*.js` im Precache. Erst Service Worker bereit und Cache gefüllt abwarten, einmal neu laden (Seite wird kontrolliert), dann `setOffline(true)`.
- Projekt `ipad` ist Chromium mit Touch und 1180x820, kein WebKit.

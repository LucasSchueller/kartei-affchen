# E2E Bildverdeckung, Touch, Offline

- **Die Zoom-Knöpfe stehen unter der Zeichenfläche**, sie überdecken nichts mehr. Auf dem Handy liegt aber die Leiste „Mehr“ über dem unteren Rand: Punkte dort vorher ins Sichtfeld scrollen.
- **Ein Tipp ohne Ziehen** auf einen farbigen Kasten legt ein Feld an, auch mit dem Werkzeug Rechteck. Das Testbild aus `makeImage` hat keine Kästen, `makePath` schon.
- **Antwortfeld hängt kurz an der alten Auswahl.** Nach dem Zeichnen zuerst `toHaveValue('')` abwarten, sonst überschreibt `fill` die Antwort des vorigen Feldes.
- **Zeichenfläche ins Sichtfeld scrollen** (`scrollIntoView`), Zeiger außerhalb des Viewports kommen nicht an.
- **Mehrfinger-Gesten** gehen nur über CDP `Input.dispatchTouchEvent`; der Kontext braucht `hasTouch`. Pointer-Ereignisse mit `pointerType: touch` erreichen Konva und `usePanZoom`.
- **Empfehlung der Bewertung** steht als `aria-description="Empfohlen"` am Knopf, nicht im Text.
- **`selection=all` holt Lernschritte nicht zurück** (ADR 0013). Für „Für heute fertig“ den Standard `/study/<id>` nutzen.
- **Offline-Test:** Konva liegt als `assets/IoEditor-*.js` im Precache. Erst Service Worker bereit und Cache gefüllt abwarten, einmal neu laden (Seite wird kontrolliert), dann `setOffline(true)`.
- Projekt `ipad` ist Chromium mit Touch und 1180x820, kein WebKit.

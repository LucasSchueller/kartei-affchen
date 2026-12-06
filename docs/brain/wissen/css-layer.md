# CSS-Schichten und Tailwind

* **Komponentenschicht wird überstimmt:** Regeln in `@layer components` verlieren gegen Tailwind-Utilities. Eine Komponente mit `display: none` in der Komponentenschicht wird also trotzdem angezeigt, wenn am selben Element eine Utility wie `flex` steht. Die Utility hebt das `display:none` auf.
* **Beispiel aus M2/Design B:** App-Kopf im Fokusmodus wurde zunächst über die Komponentenschicht ausgeblendet und blieb sichtbar. Behoben im Review (Sonnet).

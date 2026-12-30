# Android-Emulator in der Cloud-Sitzung

- Es gibt kein KVM. Der Emulator läuft nur mit `ANDROID_I_WANT_MY_TCG=yes` und `-accel off`, der Start dauert etwa sechs Minuten, die Installation einer APK knapp eine.
- Der Android-Teil läuft damit, die WebView (Android 35, `aosp_atd`) stürzt beim Laden der Seite ab oder antwortet nie. Prüfbar sind also Plugins, Dateien (`adb root`) und `logcat`, nicht die Oberfläche.
- Für die Oberfläche: `dist-app` in Chromium unter `https://localhost` ausliefern (Playwright `route`) und `window.Capacitor` mit `PluginHeaders`, `nativePromise` und `nativeCallback` nachbilden. `SecureStorage` muss in den Headern stehen, sonst läuft die Seite in eine Endlosschleife.

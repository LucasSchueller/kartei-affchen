package de.amoplex.kartei;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.DigestOutputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Fetches new versions of the web app from our server (ADR 0043). Looking for one is done here and
 * not in the web app, so that a faulty web app can still be replaced.
 */
@CapacitorPlugin(name = "KarteiUpdates")
public class KarteiUpdatesPlugin extends Plugin {

    /** Files of the web app inside the APK. */
    private static final String ASSETS = "public";
    private static final String FOLDER = "/app-stand/";
    private static final long CHECK_EVERY_MS = 60 * 60 * 1000;
    /** Time in the foreground a new version has to come up, also on a slow device. */
    private static final long TRIAL_MS = 45_000;
    private static final int TIMEOUT_MS = 20_000;
    private static final int MAX_INFO_BYTES = 16 * 1024;
    private static final long MAX_ZIP_BYTES = 64L * 1024 * 1024;

    /** Shared by all activities of the process: there is only one set of files. */
    private static final ExecutorService IO = Executors.newSingleThreadExecutor();
    private static JSONObject shipped;
    private static WebVersions versions;
    private static long checkedAt;
    /** Newest version that needs a newer APK than this one, or null. */
    private static volatile String needsApp;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable trialOver = this::trialOver;

    /** Folder the app starts from, null for the files inside the APK. */
    static synchronized File startFolder(Context context) {
        try {
            if (versions == null) {
                try (InputStream in = context.getAssets().open(ASSETS + "/stand.json")) {
                    shipped = new JSONObject(text(in));
                }
                versions = new WebVersions(
                    new File(context.getFilesDir(), "web"),
                    shipped.getString("version")
                );
            }
            return versions.start();
        } catch (IOException | JSONException | RuntimeException e) {
            // Whatever is wrong here, the files inside the APK always work.
            Logger.error("KarteiUpdates", "starting from the APK", e);
            return null;
        }
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (versions == null) return;
        watchTrial();
        IO.execute(() -> check(false));
    }

    @Override
    protected void handleOnPause() {
        main.removeCallbacks(trialOver);
        super.handleOnPause();
    }

    @Override
    protected void handleOnDestroy() {
        main.removeCallbacks(trialOver);
        super.handleOnDestroy();
    }

    private void watchTrial() {
        main.removeCallbacks(trialOver);
        if (versions.onTrial()) main.postDelayed(trialOver, TRIAL_MS);
    }

    private void trialOver() {
        if (!versions.giveUp()) return;
        Logger.warn("KarteiUpdates", "the new version did not come up, going back");
        serve(versions.runningFolder());
    }

    private void serve(File folder) {
        if (folder == null) bridge.setServerAssetPath(ASSETS);
        else bridge.setServerBasePath(folder.getPath());
    }

    /** What the web app may offer: a downloaded version, or the hint that a new APK is needed. */
    @PluginMethod
    public void state(PluginCall call) {
        call.resolve(currentState());
    }

    private JSObject currentState() {
        JSObject state = new JSObject();
        state.put("waiting", versions == null ? JSONObject.NULL : orNull(versions.waiting()));
        state.put("needsApp", orNull(needsApp));
        return state;
    }

    private static Object orNull(String value) {
        return value == null ? JSONObject.NULL : value;
    }

    /** The web app is up. It names its version: an answer of the page before does not count. */
    @PluginMethod
    public void ready(PluginCall call) {
        if (versions != null) {
            versions.ready(call.getString("version"));
            if (!versions.onTrial()) main.removeCallbacks(trialOver);
        }
        call.resolve();
    }

    /** The web app shows an error view right after the start. */
    @PluginMethod
    public void failed(PluginCall call) {
        String version = call.getString("version");
        call.resolve();
        main.post(() -> {
            if (versions != null && versions.isRunning(version)) trialOver();
        });
    }

    /** Switches to the downloaded version and loads the page again. */
    @PluginMethod
    public void apply(PluginCall call) {
        if (versions == null || versions.waiting() == null) {
            call.reject("no new version");
            return;
        }
        call.resolve();
        main.post(() -> {
            serve(versions.start());
            watchTrial();
        });
    }

    /** Looks for a new version now, for example because the server refuses this one. */
    @PluginMethod
    public void check(PluginCall call) {
        if (versions != null) IO.execute(() -> check(true));
        call.resolve();
    }

    private void check(boolean now) {
        long time = SystemClock.elapsedRealtime();
        if (!now && checkedAt != 0 && time - checkedAt < CHECK_EVERY_MS) return;
        File zip = new File(getContext().getCacheDir(), "app-stand.zip");
        try {
            String server = shipped.getString("server");
            ByteArrayOutputStream info = new ByteArrayOutputStream();
            download(server + FOLDER + "stand.json", info, MAX_INFO_BYTES);
            JSONObject offer = new JSONObject(info.toString(StandardCharsets.UTF_8.name()));
            checkedAt = time;
            // Files made for another server would send the cards there.
            if (!server.equals(offer.getString("server"))) return;
            String version = offer.getString("version");
            boolean tooNew = offer.getInt("native") > shipped.getInt("native");
            needsApp = tooNew && versions.newerThanRunning(version) ? version : null;
            if (!tooNew && versions.wants(version)) {
                String file = offer.getString("file");
                if (!file.matches("[\\w.-]+\\.zip")) throw new IOException("unexpected file name");
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                try (OutputStream out = new DigestOutputStream(new FileOutputStream(zip), digest)) {
                    download(server + FOLDER + file, out, MAX_ZIP_BYTES);
                } catch (IOException e) {
                    // The network broke off: try again when the app is opened next.
                    checkedAt = 0;
                    throw e;
                }
                if (!hex(digest.digest()).equals(offer.getString("sha256"))) {
                    throw new IOException("the download is damaged");
                }
                versions.install(zip, version);
            }
            notifyListeners("changed", currentState());
        } catch (IOException | JSONException | NoSuchAlgorithmException | RuntimeException e) {
            // Usually no network. The app keeps running on what it has and asks again later.
            Logger.warn("KarteiUpdates", "no new version loaded: " + e);
        } finally {
            WebVersions.deleteAll(zip);
        }
    }

    private static void download(String address, OutputStream out, long max) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        try {
            // Only our own server, never where it might point to.
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(TIMEOUT_MS);
            connection.setReadTimeout(TIMEOUT_MS);
            connection.setUseCaches(false);
            if (connection.getResponseCode() != HttpURLConnection.HTTP_OK) {
                throw new IOException("answer " + connection.getResponseCode());
            }
            try (InputStream in = connection.getInputStream()) {
                IncomingFiles.copy(in, out, max);
            }
        } finally {
            connection.disconnect();
        }
    }

    private static String text(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        IncomingFiles.copy(in, out, MAX_INFO_BYTES);
        return out.toString(StandardCharsets.UTF_8.name());
    }

    private static String hex(byte[] bytes) {
        StringBuilder out = new StringBuilder();
        for (byte b : bytes) out.append(String.format("%02x", b));
        return out.toString();
    }
}

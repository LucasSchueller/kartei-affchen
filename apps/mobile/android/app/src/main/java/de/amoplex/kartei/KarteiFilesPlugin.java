package de.amoplex.kartei;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import androidx.activity.result.ActivityResult;
import androidx.core.content.IntentCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Files from other apps ("Teilen", "Öffnen mit") and to a place the person picks. */
@CapacitorPlugin(name = "KarteiFiles")
public class KarteiFilesPlugin extends Plugin {

    private static final String HANDLED = "de.amoplex.kartei.HANDLED";
    private final ExecutorService io = Executors.newSingleThreadExecutor();

    @Override
    public void load() {
        // Copies of an earlier run that nobody picked up.
        io.execute(() -> deleteAll(incomingDir()));
        receive(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        receive(intent);
    }

    @Override
    protected void handleOnDestroy() {
        io.shutdown();
        super.handleOnDestroy();
    }

    private File incomingDir() {
        return new File(getContext().getCacheDir(), "incoming");
    }

    private void receive(Intent intent) {
        if (intent == null || intent.getBooleanExtra(HANDLED, false)) return;
        // Opened again from the list of recent apps: that is not a new file.
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        Uri uri = null;
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            uri = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri.class);
        } else if (Intent.ACTION_VIEW.equals(intent.getAction())) {
            uri = intent.getData();
            // The way back from signing in with the browser, handled by the web app.
            if (uri != null && getContext().getPackageName().equals(uri.getScheme())) return;
        } else {
            return;
        }
        intent.putExtra(HANDLED, true);
        // Only content:// carries a permission of the sender. A file:// address could point at
        // our own private files.
        if (uri == null || !ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) {
            notifyListeners("fileFailed", new JSObject(), true);
            return;
        }
        final Uri source = uri;
        io.execute(() -> copyIn(source));
    }

    private void copyIn(Uri uri) {
        File dir = new File(incomingDir(), UUID.randomUUID().toString());
        try {
            String name = FileNames.safe(displayName(uri));
            if (!dir.mkdirs()) throw new IOException("no folder for the file");
            File target = new File(dir, name);
            try (
                InputStream in = getContext().getContentResolver().openInputStream(uri);
                OutputStream out = new FileOutputStream(target)
            ) {
                if (in == null) throw new IOException("file not readable");
                copy(in, out);
            }
            JSObject data = new JSObject();
            data.put("path", Uri.fromFile(target).toString());
            data.put("name", name);
            // Kept until the web app listens: the file may have started the app.
            notifyListeners("fileReceived", data, true);
        } catch (Exception e) {
            Logger.error("KarteiFiles", "receiving a file failed", e);
            deleteAll(dir);
            notifyListeners("fileFailed", new JSObject(), true);
        }
    }

    private String displayName(Uri uri) {
        String[] columns = { OpenableColumns.DISPLAY_NAME };
        try (Cursor c = getContext().getContentResolver().query(uri, columns, null, null, null)) {
            if (c != null && c.moveToFirst() && !c.isNull(0)) return c.getString(0);
        }
        return uri.getLastPathSegment();
    }

    /** The file behind a path from the web app, only inside our cache. */
    private File cacheFile(String path) throws IOException {
        String raw = path == null ? null : Uri.parse(path).getPath();
        if (raw == null) throw new IOException("no path");
        File file = new File(raw).getCanonicalFile();
        String root = getContext().getCacheDir().getCanonicalPath() + File.separator;
        if (!file.getPath().startsWith(root)) throw new IOException("path outside the cache");
        return file;
    }

    @PluginMethod
    public void discard(PluginCall call) {
        io.execute(() -> {
            try {
                File file = cacheFile(call.getString("path"));
                File dir = file.getParentFile();
                if (dir == null || !incomingDir().getCanonicalFile().equals(dir.getParentFile())) {
                    throw new IOException("not a received file");
                }
                deleteAll(dir);
                call.resolve();
            } catch (IOException e) {
                call.reject(e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void save(PluginCall call) {
        String mime = call.getString("mime", "");
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(mime == null || mime.isEmpty() ? "application/octet-stream" : mime)
            .putExtra(Intent.EXTRA_TITLE, FileNames.safe(call.getString("name")));
        startActivityForResult(call, intent, "saveResult");
    }

    @ActivityCallback
    private void saveResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        Uri target = data == null ? null : data.getData();
        if (result.getResultCode() != Activity.RESULT_OK || target == null) {
            call.resolve(new JSObject().put("saved", false));
            return;
        }
        io.execute(() -> {
            try (
                InputStream in = new FileInputStream(cacheFile(call.getString("path")));
                OutputStream out = getContext().getContentResolver().openOutputStream(target, "wt")
            ) {
                if (out == null) throw new IOException("target not writable");
                copy(in, out);
            } catch (Exception e) {
                call.reject("saving failed", e);
                return;
            }
            call.resolve(new JSObject().put("saved", true));
        });
    }

    /** `InputStream.transferTo` only exists from Android 13 on. */
    private static void copy(InputStream in, OutputStream out) throws IOException {
        byte[] buffer = new byte[64 * 1024];
        for (int n = in.read(buffer); n >= 0; n = in.read(buffer)) out.write(buffer, 0, n);
    }

    private static void deleteAll(File file) {
        File[] children = file.listFiles();
        if (children != null) for (File child : children) deleteAll(child);
        if (file.exists() && !file.delete()) Logger.warn("KarteiFiles", "could not delete a file");
    }
}

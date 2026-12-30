package de.amoplex.kartei;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Properties;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * The downloaded versions of the web app and which of them runs (ADR 0043). A new version is on
 * trial until the web app reports that it works; otherwise the app returns to the last good one,
 * in the end to the files inside the APK. Only program files live here, never cards.
 */
final class WebVersions {

    /** Starts a new version gets to prove itself. One could be the person closing the app early. */
    static final int MAX_STARTS = 3;

    private static final long MAX_UNPACKED = 200L * 1024 * 1024;
    private static final int MAX_FILES = 5000;
    private static final Pattern VERSION = Pattern.compile("\\d{1,4}\\.\\d{1,4}\\.\\d{1,4}");

    /** Being unpacked, by one thread only; what a crash leaves behind goes with the next download. */
    private static final String PART = "part";
    private static final String GOOD = "good";
    private static final String NEXT = "next";
    private static final String STARTS = "starts";
    private static final String FAILED = "failed";

    private final File root;
    private final String builtIn;
    private final Properties state = new Properties();
    /** Null while the files inside the APK run. */
    private String running;

    WebVersions(File root, String builtInVersion) {
        this.root = root;
        this.builtIn = builtInVersion;
        try (InputStream in = new FileInputStream(stateFile())) {
            state.load(in);
        } catch (IOException | IllegalArgumentException e) {
            // First start or a damaged file: begin again with the files inside the APK.
            state.clear();
        }
    }

    /** Folder to start from, null for the files inside the APK. */
    synchronized File start() {
        // An APK that is as new as a download replaces it.
        if (!usable(state.getProperty(GOOD))) state.remove(GOOD);
        if (!usable(state.getProperty(NEXT))) state.remove(NEXT);
        running = state.getProperty(GOOD);
        String next = state.getProperty(NEXT);
        if (next != null) {
            int starts = number(state.getProperty(STARTS));
            if (starts >= MAX_STARTS) {
                reject(next);
            } else {
                state.setProperty(STARTS, String.valueOf(starts + 1));
                // Without a counted start a broken version could come back forever.
                if (save()) running = next;
            }
        }
        cleanUp();
        return folder(running);
    }

    synchronized boolean isRunning(String version) {
        return running != null && running.equals(version);
    }

    /** Whether the running version still has to prove itself. */
    synchronized boolean onTrial() {
        return running != null && running.equals(state.getProperty(NEXT));
    }

    /** The web app of this version is up and has its database. */
    synchronized void ready(String version) {
        if (!onTrial() || !running.equals(version)) return;
        state.setProperty(GOOD, running);
        state.remove(NEXT);
        state.remove(STARTS);
        state.remove(FAILED);
        save();
        cleanUp();
    }

    /** The running version did not come up. True if another one is to be started now. */
    synchronized boolean giveUp() {
        if (!onTrial()) return false;
        reject(running);
        running = state.getProperty(GOOD);
        return true;
    }

    /** Downloaded and not started yet, or null. */
    synchronized String waiting() {
        return onTrial() ? null : state.getProperty(NEXT);
    }

    synchronized File runningFolder() {
        return folder(running);
    }

    synchronized boolean newerThanRunning(String version) {
        return valid(version) && compare(version, running == null ? builtIn : running) > 0;
    }

    /** Whether to download this version. */
    synchronized boolean wants(String version) {
        return (
            newerThanRunning(version) &&
            !onTrial() &&
            !version.equals(state.getProperty(NEXT)) &&
            !version.equals(state.getProperty(FAILED))
        );
    }

    /** Unpacks a checked download; it runs from the next start on. */
    void install(File zip, String version) throws IOException {
        File part = new File(root, PART);
        deleteAll(part);
        try {
            // Takes a while. Without the lock, so that opening the app never waits for it.
            unpack(zip, part);
            if (!new File(part, "index.html").isFile()) throw new IOException("no index.html");
            activate(part, version);
        } finally {
            deleteAll(part);
        }
    }

    private synchronized void activate(File part, String version) throws IOException {
        if (!wants(version)) return;
        File target = new File(root, version);
        deleteAll(target);
        if (!part.renameTo(target)) throw new IOException("could not move the new version");
        state.setProperty(NEXT, version);
        state.remove(STARTS);
        if (!save()) {
            state.remove(NEXT);
            throw new IOException("could not note the new version");
        }
        cleanUp();
    }

    private void reject(String version) {
        state.setProperty(FAILED, version);
        state.remove(NEXT);
        state.remove(STARTS);
        save();
    }

    private boolean usable(String version) {
        return (
            valid(version) &&
            compare(version, builtIn) > 0 &&
            new File(folder(version), "index.html").isFile()
        );
    }

    private File folder(String version) {
        return version == null ? null : new File(root, version);
    }

    private File stateFile() {
        return new File(root, "state.properties");
    }

    /** Written next to the old file and swapped: a crash leaves the old or the new state. */
    private boolean save() {
        File temp = new File(root, "state.tmp");
        if (!root.isDirectory() && !root.mkdirs()) return false;
        try (FileOutputStream out = new FileOutputStream(temp)) {
            state.store(out, null);
            out.getFD().sync();
        } catch (IOException e) {
            return false;
        }
        return temp.renameTo(stateFile());
    }

    /** Removes every version that is neither running, nor the way back, nor waiting. */
    private void cleanUp() {
        File[] files = root.listFiles(File::isDirectory);
        if (files == null) return;
        for (File file : files) {
            String name = file.getName();
            if (
                !name.equals(PART) &&
                !name.equals(running) &&
                !name.equals(state.getProperty(GOOD)) &&
                !name.equals(state.getProperty(NEXT))
            ) deleteAll(file);
        }
    }

    private static void unpack(File zip, File target) throws IOException {
        String base = target.getCanonicalPath() + File.separator;
        long left = MAX_UNPACKED;
        int files = 0;
        try (
            ZipInputStream in = new ZipInputStream(new BufferedInputStream(new FileInputStream(zip)))
        ) {
            for (ZipEntry e = in.getNextEntry(); e != null; e = in.getNextEntry()) {
                if (e.isDirectory()) continue;
                if (++files > MAX_FILES) throw new IOException("too many files");
                File file = new File(target, e.getName()).getCanonicalFile();
                if (!file.getPath().startsWith(base)) throw new IOException("path outside the folder");
                File dir = file.getParentFile();
                if (dir == null || (!dir.isDirectory() && !dir.mkdirs())) {
                    throw new IOException("no folder for a file");
                }
                try (FileOutputStream out = new FileOutputStream(file)) {
                    IncomingFiles.copy(in, out, left);
                    // The state may only name files that survive a power cut.
                    out.getFD().sync();
                }
                left -= file.length();
            }
        }
    }

    static boolean valid(String version) {
        return version != null && VERSION.matcher(version).matches();
    }

    static int compare(String a, String b) {
        String[] x = a.split("\\.");
        String[] y = b.split("\\.");
        for (int i = 0; i < 3; i++) {
            int order = Integer.compare(number(i < x.length ? x[i] : null), number(i < y.length ? y[i] : null));
            if (order != 0) return order;
        }
        return 0;
    }

    private static int number(String value) {
        try {
            return value == null ? 0 : Integer.parseInt(value);
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    static void deleteAll(File file) {
        File[] children = file.listFiles();
        if (children != null) for (File child : children) deleteAll(child);
        // What cannot be deleted now is tried again at the next start.
        if (file.exists()) file.delete();
    }
}

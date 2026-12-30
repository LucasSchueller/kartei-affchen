package de.amoplex.kartei;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public class WebVersionsTest {

    @Rule
    public TemporaryFolder temp = new TemporaryFolder();

    /** A new start of the app: nothing but the files on the device is left. */
    private WebVersions app(String builtIn) {
        return new WebVersions(new File(temp.getRoot(), "web"), builtIn);
    }

    private File zip(String... names) throws IOException {
        File file = temp.newFile();
        try (ZipOutputStream out = new ZipOutputStream(new FileOutputStream(file))) {
            for (String name : names) {
                out.putNextEntry(new ZipEntry(name));
                out.write(name.getBytes(StandardCharsets.UTF_8));
                out.closeEntry();
            }
        }
        return file;
    }

    private void installed(String builtIn, String version, boolean works) throws IOException {
        WebVersions v = app(builtIn);
        v.start();
        v.install(zip("index.html", "assets/a.js"), version);
        if (!works) return;
        WebVersions next = app(builtIn);
        next.start();
        next.ready(version);
    }

    private static String name(File folder) {
        return folder == null ? null : folder.getName();
    }

    @Test
    public void aDownloadRunsFromTheNextStartOnAndStays() throws IOException {
        WebVersions v = app("0.8.0");
        assertNull(v.start());
        v.install(zip("index.html", "assets/a.js"), "0.9.0");
        assertEquals("0.9.0", v.waiting());
        assertNull(v.runningFolder());

        WebVersions next = app("0.8.0");
        File folder = next.start();
        assertEquals("0.9.0", name(folder));
        assertTrue(new File(folder, "assets/a.js").isFile());
        assertTrue(next.onTrial());
        assertNull(next.waiting());
        next.ready("0.9.0");
        assertFalse(next.onTrial());
        for (int i = 0; i < 5; i++) assertEquals("0.9.0", name(app("0.8.0").start()));
    }

    @Test
    public void aVersionThatNeverComesUpIsDroppedForTheLastGoodOne() throws IOException {
        installed("0.8.0", "0.9.0", true);
        installed("0.8.0", "0.10.0", false);
        for (int i = 0; i < WebVersions.MAX_STARTS; i++) {
            assertEquals("0.10.0", name(app("0.8.0").start()));
        }
        WebVersions back = app("0.8.0");
        assertEquals("0.9.0", name(back.start()));
        assertFalse("not loaded again", back.wants("0.10.0"));
        assertTrue("the repaired one is", back.wants("0.10.1"));
        assertFalse(new File(temp.getRoot(), "web/0.10.0").exists());
    }

    @Test
    public void givingUpGoesBackAtOnce() throws IOException {
        installed("0.8.0", "0.9.0", false);
        WebVersions v = app("0.8.0");
        v.start();
        v.ready("0.8.0"); // late answer of the page before
        assertTrue(v.onTrial());
        assertTrue(v.giveUp());
        assertNull(v.runningFolder());
        assertFalse("a good version is never given up", v.giveUp());
        assertNull(app("0.8.0").start());
    }

    @Test
    public void aNewApkReplacesOlderDownloads() throws IOException {
        installed("0.8.0", "0.9.0", true);
        assertNull(app("0.9.0").start());
        assertFalse(new File(temp.getRoot(), "web/0.9.0").exists());
    }

    @Test
    public void onlyNewerVersionsAreWanted() {
        WebVersions v = app("0.9.0");
        v.start();
        assertFalse(v.wants("0.8.9"));
        assertFalse(v.wants("0.9.0"));
        assertTrue(v.wants("0.10.0"));
        assertFalse(v.wants("../1.0.0"));
        assertFalse(v.wants(null));
    }

    @Test
    public void aBadArchiveChangesNothing() {
        WebVersions v = app("0.8.0");
        v.start();
        assertThrows(IOException.class, () -> v.install(zip("index.html", "../../evil.js"), "0.9.0"));
        assertThrows(IOException.class, () -> v.install(zip("assets/a.js"), "0.9.0"));
        assertFalse(new File(temp.getRoot(), "evil.js").exists());
        assertNull(v.waiting());
        assertNull(app("0.8.0").start());
    }

    @Test
    public void missingFilesFallBackToTheApk() throws IOException {
        installed("0.8.0", "0.9.0", true);
        assertTrue(new File(temp.getRoot(), "web/0.9.0/index.html").delete());
        assertNull(app("0.8.0").start());
    }
}

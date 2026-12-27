package de.amoplex.kartei;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import org.junit.Test;

public class IncomingFilesTest {

    private static final String APP = "de.amoplex.kartei";

    @Test
    public void ourOwnProviderIsRefused() {
        assertTrue(IncomingFiles.isOwn(APP + ".fileprovider", APP));
        assertTrue(IncomingFiles.isOwn("10@" + APP + ".fileprovider", APP));
        assertFalse(IncomingFiles.isOwn("com.android.providers.downloads.documents", APP));
        assertFalse(IncomingFiles.isOwn(APP + "x.files", APP));
        assertFalse(IncomingFiles.isOwn(null, APP));
    }

    @Test
    public void copyingStopsAtTheLimit() throws IOException {
        byte[] data = new byte[100_000];
        data[99_999] = 7;
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        IncomingFiles.copy(new ByteArrayInputStream(data), out, data.length);
        assertArrayEquals(data, out.toByteArray());

        ByteArrayOutputStream cut = new ByteArrayOutputStream();
        assertThrows(IOException.class, () ->
            IncomingFiles.copy(new ByteArrayInputStream(data), cut, data.length - 1)
        );
        assertTrue(cut.size() < data.length);
    }
}

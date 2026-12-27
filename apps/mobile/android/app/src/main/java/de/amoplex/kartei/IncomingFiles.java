package de.amoplex.kartei;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/** Rules for files that other apps hand over: neither the address nor the size can be trusted. */
final class IncomingFiles {

    /** Larger than any deck we know, small enough not to fill the storage without end. */
    static final long MAX_BYTES = 2L * 1024 * 1024 * 1024;

    private IncomingFiles() {}

    /**
     * Whether a content:// address points at our own provider. We may always read that, so another
     * app could make us open our own files. The user id (`10@…`) in front does not matter.
     */
    static boolean isOwn(String authority, String packageName) {
        if (authority == null) return false;
        String host = authority.substring(authority.lastIndexOf('@') + 1);
        return host.equals(packageName) || host.startsWith(packageName + ".");
    }

    /** Copies at most `max` bytes. `InputStream.transferTo` only exists from Android 13 on. */
    static void copy(InputStream in, OutputStream out, long max) throws IOException {
        byte[] buffer = new byte[64 * 1024];
        long total = 0;
        for (int n = in.read(buffer); n >= 0; n = in.read(buffer)) {
            total += n;
            if (total > max) throw new IOException("file too large");
            out.write(buffer, 0, n);
        }
    }
}

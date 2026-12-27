package de.amoplex.kartei;

/** File names that come from other apps are untrusted: they never decide on a folder. */
final class FileNames {

    private static final int MAX = 120;

    private FileNames() {}

    static String safe(String name) {
        if (name == null) return "datei";
        String last = name.substring(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1);
        String clean = last.replaceAll("[\\p{Cntrl}:*?\"<>|]", "_").trim();
        // Keep the ending: the import recognises some files by it.
        if (clean.length() > MAX) clean = clean.substring(clean.length() - MAX);
        return clean.isEmpty() || clean.matches("\\.+") ? "datei" : clean;
    }
}

package de.amoplex.kartei;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class FileNamesTest {

    @Test
    public void namesFromOtherAppsNeverLeaveTheFolder() {
        assertEquals("a.lernpaket", FileNames.safe("../../databases/a.lernpaket"));
        assertEquals("a.apkg", FileNames.safe("C:\\x\\a.apkg"));
        assertEquals("datei", FileNames.safe(".."));
        assertEquals("datei", FileNames.safe("x/"));
        assertEquals("datei", FileNames.safe(null));
    }

    @Test
    public void readableNamesAndTheEndingStay() {
        assertEquals("SAA und BPR (Probe).lernpaket", FileNames.safe("SAA und BPR (Probe).lernpaket"));
        assertTrue(FileNames.safe("x".repeat(300) + ".colpkg").endsWith("x.colpkg"));
    }
}

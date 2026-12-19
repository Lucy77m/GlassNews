package com.glassnews.app.mobile;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class MobileFeedbackDiagnosticsTest {
    private static final String HEADER = "GlassNews Mobile diagnostics\nPlatform: Android\nApp version: ";

    @Test
    public void formatsOnlyAppVersionBuildAndCoarseAndroidApi() {
        assertEquals(HEADER + "0.1.1\nAndroid version code: 102\nAndroid API level: 37",
            MobileFeedbackDiagnostics.format("0.1.1", 102L, 37));
        assertEquals(HEADER + "1234.0.9999\nAndroid version code: 2100000000\nAndroid API level: 26",
            MobileFeedbackDiagnostics.format("1234.0.9999", 2_100_000_000L, 26));
    }

    @Test
    public void suppressesUnrecognizedAppMetadataRatherThanCopyingIt() {
        String expected = HEADER + "unknown\nAndroid version code: unknown\nAndroid API level: unknown";
        for (String version : new String[] {
            null, "", "2.7", "01.0.0", "1.2.3\n", "2.1.0-local",
            "fixture-credential", "https://sync.example.invalid/team/", "device-fixture-42"
        }) {
            assertEquals(expected, MobileFeedbackDiagnostics.format(version, Long.MAX_VALUE, Integer.MAX_VALUE));
        }
    }

    @Test
    public void handlesVersionSourceUnavailableWithoutBlockingSupport() {
        assertEquals(HEADER + "unknown\nAndroid version code: unknown\nAndroid API level: 37",
            MobileFeedbackDiagnostics.format(null, 0L, 37));
    }
}

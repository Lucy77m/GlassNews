package com.glassnews.app.mobile;

import java.util.regex.Pattern;

/** Fixed support summary; never accepts free-form reports, logs or a device identifier. */
final class MobileFeedbackDiagnostics {
    private static final Pattern RELEASE_VERSION = Pattern.compile(
        "(?:0|[1-9][0-9]{0,3})(?:\\.(?:0|[1-9][0-9]{0,3})){2}");
    private static final String UNKNOWN = "unknown";

    private MobileFeedbackDiagnostics() {}

    static String format(String versionName, long versionCode, int sdk) {
        String version = versionName != null && versionName.length() <= 14 &&
            RELEASE_VERSION.matcher(versionName).matches() ? versionName : UNKNOWN;
        String build = versionCode > 0 && versionCode <= 2_100_000_000L
            ? Long.toString(versionCode) : UNKNOWN;
        String api = sdk >= 26 && sdk <= 999 ? Integer.toString(sdk) : UNKNOWN;
        return "GlassNews Mobile diagnostics\nPlatform: Android\nApp version: " + version +
            "\nAndroid version code: " + build + "\nAndroid API level: " + api;
    }
}

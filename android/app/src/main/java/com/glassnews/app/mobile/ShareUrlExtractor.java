package com.glassnews.app.mobile;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Pure Java URL extractor and public-host SSRF guard for Android ACTION_SEND text/plain intents.
 * Zero Android framework dependencies so JUnit 4 can run directly on JVM.
 */
public final class ShareUrlExtractor {

    private static final Pattern URL_PATTERN =
        Pattern.compile("(?i)https?://[^\\s<>\"'`\\u3000\\uff0c\\u3002\\uff1b\\uff09\\u3011\\u300b]+");
    private static final Pattern TRAILING_PUNCT =
        Pattern.compile("[),.;:!?'\"\\u3002\\uff0c\\uff1b\\uff1a\\uff01\\uff1f\\u300d\\u300f\\u3011\\u3009\\uff09]+$");
    private static final Pattern IPV4_PATTERN =
        Pattern.compile("^(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})$");
    private static final int MAX_TITLE_LENGTH = 240;

    private ShareUrlExtractor() {}

    /**
     * Extracts the first safe public HTTP(S) URL from shared text.
     * Rejects loopback, RFC1918, link-local, CGNAT, ULA, non-HTTP(S) schemes, and URLs with userinfo.
     */
    public static String extractFirstPublicHttpUrl(String rawText) {
        if (rawText == null || rawText.trim().isEmpty()) {
            return null;
        }
        Matcher matcher = URL_PATTERN.matcher(rawText);
        while (matcher.find()) {
            String candidate = TRAILING_PUNCT.matcher(matcher.group()).replaceAll("").trim();
            if (candidate.isEmpty()) {
                continue;
            }
            String safe = validatePublicHttpUrl(candidate);
            if (safe != null) {
                return safe;
            }
        }
        return null;
    }

    public static String validatePublicHttpUrl(String candidate) {
        if (candidate == null || candidate.trim().isEmpty()) {
            return null;
        }
        final URI uri;
        try {
            uri = new URI(candidate.trim());
        } catch (URISyntaxException ex) {
            return null;
        }
        String scheme = uri.getScheme();
        if (scheme == null) {
            return null;
        }
        String lowerScheme = scheme.toLowerCase(Locale.ROOT);
        if (!"http".equals(lowerScheme) && !"https".equals(lowerScheme)) {
            return null;
        }
        if (uri.getRawUserInfo() != null && !uri.getRawUserInfo().isEmpty()) {
            return null;
        }
        String host = uri.getHost();
        if (host == null || host.trim().isEmpty()) {
            return null;
        }
        if (!isSafePublicHost(host)) {
            return null;
        }
        return uri.toASCIIString();
    }

    public static String normalizeTitle(String subject, String rawText, String extractedUrl) {
        if (subject != null && !subject.trim().isEmpty()) {
            return truncate(subject.trim(), MAX_TITLE_LENGTH);
        }
        if (rawText == null || rawText.trim().isEmpty()) {
            return null;
        }
        String stripped = extractedUrl != null ? rawText.replace(extractedUrl, " ") : rawText;
        String collapsed = stripped.replaceAll("\\s+", " ").trim();
        if (collapsed.isEmpty()) {
            return null;
        }
        return truncate(collapsed, MAX_TITLE_LENGTH);
    }

    private static boolean isSafePublicHost(String rawHost) {
        String host = rawHost.toLowerCase(Locale.ROOT).trim();
        if (host.startsWith("[") && host.endsWith("]")) {
            host = host.substring(1, host.length() - 1);
        }
        while (host.endsWith(".")) {
            host = host.substring(0, host.length() - 1);
        }
        if (host.isEmpty()) {
            return false;
        }
        if (
            "localhost".equals(host) ||
            host.endsWith(".localhost") ||
            host.endsWith(".local") ||
            host.endsWith(".internal") ||
            host.endsWith(".home.arpa")
        ) {
            return false;
        }

        // Check IPv6 literal
        if (host.contains(":")) {
            return isPublicIpv6(host);
        }

        // Check IPv4 literal
        Matcher ipv4 = IPV4_PATTERN.matcher(host);
        if (ipv4.matches()) {
            return isPublicIpv4(ipv4);
        }

        // Reject bare single-label hostnames (e.g. "intranet")
        return host.contains(".");
    }

    private static boolean isPublicIpv4(Matcher ipv4) {
        int a = Integer.parseInt(ipv4.group(1));
        int b = Integer.parseInt(ipv4.group(2));
        int c = Integer.parseInt(ipv4.group(3));
        int d = Integer.parseInt(ipv4.group(4));
        if (a > 255 || b > 255 || c > 255 || d > 255) {
            return false;
        }
        if (a == 0 || a == 10 || a == 127) {
            return false;
        }
        if (a == 169 && b == 254) {
            return false;
        }
        if (a == 172 && b >= 16 && b <= 31) {
            return false;
        }
        if (a == 192 && b == 168) {
            return false;
        }
        if (a == 100 && b >= 64 && b <= 127) {
            return false;
        }
        if (a >= 224) {
            return false;
        }
        return true;
    }

    private static boolean isPublicIpv6(String host) {
        String normalized = host.toLowerCase(Locale.ROOT);
        int zoneIdx = normalized.indexOf('%');
        if (zoneIdx >= 0) {
            normalized = normalized.substring(0, zoneIdx);
        }
        if ("::".equals(normalized) || "::1".equals(normalized) || "0:0:0:0:0:0:0:1".equals(normalized)) {
            return false;
        }
        if (normalized.startsWith("fc") || normalized.startsWith("fd")) {
            return false;
        }
        if (
            normalized.startsWith("fe8") ||
            normalized.startsWith("fe9") ||
            normalized.startsWith("fea") ||
            normalized.startsWith("feb")
        ) {
            return false;
        }
        if (normalized.startsWith("ff")) {
            return false;
        }
        if (normalized.startsWith("::ffff:")) {
            String mapped = normalized.substring("::ffff:".length());
            Matcher ipv4 = IPV4_PATTERN.matcher(mapped);
            if (ipv4.matches()) {
                return isPublicIpv4(ipv4);
            }
            return false;
        }
        return true;
    }

    private static String truncate(String value, int maxLength) {
        if (value.length() <= maxLength) {
            return value;
        }
        return value.substring(0, maxLength);
    }
}

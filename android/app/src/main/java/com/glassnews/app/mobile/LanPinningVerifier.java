package com.glassnews.app.mobile;

import java.net.URI;
import java.net.URISyntaxException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/**
 * Stage A4 W4 — pure Java LAN transfer SSRF / certificate-pinning verifier.
 *
 * - Only RFC1918 / Tailscale (100.64.0.0/10) private IPv4 literals are accepted; loopback,
 *   public, link-local and IPv6 literals are rejected.
 * - The custom {@link X509TrustManager} only accepts a single temporary leaf certificate whose
 *   SHA-256 fingerprint equals the pairing `certFp` byte-for-byte. No system CA fallback,
 *   no hostname-verification relaxation, no cleartext policy change.
 *
 * Zero Android framework dependencies so JUnit 4 can verify every guard directly on JVM.
 */
public final class LanPinningVerifier {

    public static final int MIN_PORT = 1024;
    public static final int MAX_PORT = 65535;
    public static final int MAX_PATH_LENGTH = 256;

    private static final Pattern IPV4_PATTERN = Pattern.compile(
        "^(?:0|[1-9]\\d{0,2})(?:\\.(?:0|[1-9]\\d{0,2})){3}$"
    );
    private static final Pattern FINGERPRINT_PATTERN = Pattern.compile("^[0-9a-fA-F]{64}$");
    private static final Pattern PATH_PATTERN = Pattern.compile("^/[A-Za-z0-9._~/-]{0,255}$");

    private LanPinningVerifier() {}

    /** Strict dotted-quad IPv4 parser (rejects leading zeros, shorthand and hostnames). */
    public static int[] parseIpv4Octets(String host) {
        if (host == null) {
            return null;
        }
        String clean = host.trim();
        if (!IPV4_PATTERN.matcher(clean).matches()) {
            return null;
        }
        String[] parts = clean.split("\\.");
        if (parts.length != 4) {
            return null;
        }
        int[] octets = new int[4];
        for (int i = 0; i < 4; i++) {
            int value = Integer.parseInt(parts[i]);
            if (value < 0 || value > 255) {
                return null;
            }
            octets[i] = value;
        }
        return octets;
    }

    public static boolean isRfc1918Ipv4(String host) {
        int[] octets = parseIpv4Octets(host);
        if (octets == null) {
            return false;
        }
        int a = octets[0];
        int b = octets[1];
        if (a == 10) {
            return true;
        }
        if (a == 172 && b >= 16 && b <= 31) {
            return true;
        }
        return a == 192 && b == 168;
    }

    /** Tailscale CGNAT range 100.64.0.0/10. */
    public static boolean isTailscaleIpv4(String host) {
        int[] octets = parseIpv4Octets(host);
        return octets != null && octets[0] == 100 && octets[1] >= 64 && octets[1] <= 127;
    }

    public static boolean isLoopbackIpv4(String host) {
        int[] octets = parseIpv4Octets(host);
        return octets != null && octets[0] == 127;
    }

    /** Private LAN transfer targets only: RFC1918 or Tailscale CGNAT, never loopback/public/link-local. */
    public static boolean isPrivateLanIpv4(String host) {
        if (host == null || host.trim().contains(":")) {
            return false;
        }
        if (isLoopbackIpv4(host)) {
            return false;
        }
        return isRfc1918Ipv4(host) || isTailscaleIpv4(host);
    }

    public static boolean isValidPort(int port) {
        return port >= MIN_PORT && port <= MAX_PORT;
    }

    public static boolean isValidFingerprint(String certFp) {
        return certFp != null && FINGERPRINT_PATTERN.matcher(certFp.trim()).matches();
    }

    public static boolean isValidPath(String path) {
        if (path == null) {
            return false;
        }
        if (path.length() > MAX_PATH_LENGTH || path.contains("..") || path.contains("//")) {
            return false;
        }
        return PATH_PATTERN.matcher(path).matches();
    }

    public static boolean isValidMethod(String method) {
        return "GET".equals(method) || "POST".equals(method);
    }

    /** Lowercase 64-hex SHA-256 fingerprint of the DER-encoded certificate. */
    public static String computeFingerprint(byte[] certDer) {
        if (certDer == null || certDer.length == 0) {
            return "";
        }
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(certDer);
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte value : digest) {
                sb.append(String.format(Locale.ROOT, "%02x", value & 0xff));
            }
            return sb.toString();
        } catch (NoSuchAlgorithmException ex) {
            return "";
        }
    }

    /** Constant-time byte comparison of a DER certificate SHA-256 against the expected 64-hex pin. */
    public static boolean matchesCertificateFingerprint(byte[] certDer, String certFp) {
        if (certDer == null || certDer.length == 0 || !isValidFingerprint(certFp)) {
            return false;
        }
        byte[] expected = hexToBytes(certFp.trim());
        if (expected == null) {
            return false;
        }
        try {
            byte[] actual = MessageDigest.getInstance("SHA-256").digest(certDer);
            return MessageDigest.isEqual(actual, expected);
        } catch (NoSuchAlgorithmException ex) {
            return false;
        }
    }

    public static X509TrustManager createPinnedTrustManager(String certFp) {
        if (!isValidFingerprint(certFp)) {
            throw new IllegalArgumentException("INVALID_CERTIFICATE_FINGERPRINT");
        }
        final String expectedFp = certFp.trim().toLowerCase(Locale.ROOT);
        return new X509TrustManager() {
            @Override
            public void checkClientTrusted(X509Certificate[] chain, String authType) throws CertificateException {
                throw new CertificateException("CLIENT_CERTIFICATES_NOT_SUPPORTED");
            }

            @Override
            public void checkServerTrusted(X509Certificate[] chain, String authType) throws CertificateException {
                if (chain == null || chain.length != 1) {
                    throw new CertificateException("CERTIFICATE_CHAIN_UNEXPECTED");
                }
                byte[] encoded = chain[0].getEncoded();
                if (!matchesCertificateFingerprint(encoded, expectedFp)) {
                    throw new CertificateException("CERTIFICATE_PIN_MISMATCH");
                }
            }

            @Override
            public X509Certificate[] getAcceptedIssuers() {
                return new X509Certificate[0];
            }
        };
    }

    public static SSLSocketFactory createPinnedSocketFactory(String certFp) throws GeneralSecurityException {
        X509TrustManager trustManager = createPinnedTrustManager(certFp);
        SSLContext context = SSLContext.getInstance("TLS");
        context.init(null, new TrustManager[] { trustManager }, new SecureRandom());
        return context.getSocketFactory();
    }

    /** Composite pre-flight validation used by the native plugin before opening any socket. */
    public static String validateRequest(String host, int port, String certFp, String method, String path) {
        if (!isPrivateLanIpv4(host)) {
            return "LAN_TARGET_MUST_BE_PRIVATE_IPV4";
        }
        if (!isValidPort(port)) {
            return "INVALID_PORT";
        }
        if (!isValidFingerprint(certFp)) {
            return "INVALID_FINGERPRINT";
        }
        if (!isValidMethod(method)) {
            return "INVALID_METHOD";
        }
        if (!isValidPath(path)) {
            return "INVALID_PATH";
        }
        return null;
    }

    public static String buildRequestUrl(String host, int port, String path) throws URISyntaxException {
        String uriText = "https://" + host + ":" + port + path;
        URI uri = new URI(uriText);
        if (!"https".equalsIgnoreCase(uri.getScheme())) {
            throw new URISyntaxException(uriText, "HTTPS_REQUIRED");
        }
        return uri.toASCIIString();
    }

    private static byte[] hexToBytes(String hex) {
        if (hex == null || hex.length() != 64) {
            return null;
        }
        byte[] out = new byte[32];
        for (int i = 0; i < 32; i++) {
            int hi = Character.digit(hex.charAt(i * 2), 16);
            int lo = Character.digit(hex.charAt(i * 2 + 1), 16);
            if (hi < 0 || lo < 0) {
                return null;
            }
            out[i] = (byte) ((hi << 4) | lo);
        }
        return out;
    }
}

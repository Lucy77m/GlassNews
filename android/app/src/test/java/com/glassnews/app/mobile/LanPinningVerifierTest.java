package com.glassnews.app.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import java.nio.charset.StandardCharsets;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import javax.net.ssl.X509TrustManager;
import org.junit.Test;

public class LanPinningVerifierTest {

    @Test
    public void acceptsOnlyRfc1918AndTailscalePrivateIpv4() {
        assertTrue(LanPinningVerifier.isPrivateLanIpv4("192.168.1.20"));
        assertTrue(LanPinningVerifier.isPrivateLanIpv4("10.0.0.5"));
        assertTrue(LanPinningVerifier.isPrivateLanIpv4("172.16.0.1"));
        assertTrue(LanPinningVerifier.isPrivateLanIpv4("172.31.255.254"));
        assertTrue(LanPinningVerifier.isPrivateLanIpv4("100.64.0.1"));
        assertTrue(LanPinningVerifier.isPrivateLanIpv4("100.127.255.254"));

        assertFalse(LanPinningVerifier.isPrivateLanIpv4("172.15.0.1"));
        assertFalse(LanPinningVerifier.isPrivateLanIpv4("172.32.0.1"));
        assertFalse(LanPinningVerifier.isPrivateLanIpv4("192.169.1.1"));
        assertFalse(LanPinningVerifier.isPrivateLanIpv4("127.0.0.1"));
        assertFalse(LanPinningVerifier.isPrivateLanIpv4("8.8.8.8"));
        assertFalse(LanPinningVerifier.isPrivateLanIpv4("169.254.169.254"));
        assertFalse(LanPinningVerifier.isPrivateLanIpv4("::1"));
        assertFalse(LanPinningVerifier.isPrivateLanIpv4("[::1]"));
        assertFalse(LanPinningVerifier.isPrivateLanIpv4("localhost"));
        assertFalse(LanPinningVerifier.isPrivateLanIpv4("192.168.01.1"));
        assertFalse(LanPinningVerifier.isPrivateLanIpv4("192.168.1"));
        assertFalse(LanPinningVerifier.isPrivateLanIpv4(null));
        assertTrue(LanPinningVerifier.isLoopbackIpv4("127.0.0.1"));
    }

    @Test
    public void validatesPortsPathsMethodsAndFingerprintShape() {
        assertTrue(LanPinningVerifier.isValidPort(1024));
        assertTrue(LanPinningVerifier.isValidPort(65535));
        assertFalse(LanPinningVerifier.isValidPort(80));
        assertFalse(LanPinningVerifier.isValidPort(443));
        assertFalse(LanPinningVerifier.isValidPort(65536));
        assertFalse(LanPinningVerifier.isValidPort(-1));

        assertTrue(LanPinningVerifier.isValidPath("/v1/sync"));
        assertFalse(LanPinningVerifier.isValidPath("v1/sync"));
        assertFalse(LanPinningVerifier.isValidPath("/../etc/passwd"));
        assertFalse(LanPinningVerifier.isValidPath("//evil.example.com/v1/sync"));
        assertFalse(LanPinningVerifier.isValidPath("/v1/sync\r\nHost: evil"));
        assertFalse(LanPinningVerifier.isValidPath("https://192.168.1.2/v1/sync"));
        assertFalse(LanPinningVerifier.isValidPath(null));

        assertTrue(LanPinningVerifier.isValidMethod("GET"));
        assertTrue(LanPinningVerifier.isValidMethod("POST"));
        assertFalse(LanPinningVerifier.isValidMethod("PUT"));
        assertFalse(LanPinningVerifier.isValidMethod("DELETE"));
        assertFalse(LanPinningVerifier.isValidMethod(null));

        String goodFp = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        assertTrue(LanPinningVerifier.isValidFingerprint(goodFp));
        assertTrue(LanPinningVerifier.isValidFingerprint(goodFp.toUpperCase()));
        assertFalse(LanPinningVerifier.isValidFingerprint(goodFp.substring(1)));
        assertFalse(LanPinningVerifier.isValidFingerprint(goodFp + "0"));
        assertFalse(LanPinningVerifier.isValidFingerprint("zz" + goodFp.substring(2)));
        assertFalse(LanPinningVerifier.isValidFingerprint(null));
    }

    @Test
    public void computesAndConstantTimeMatchesCertificateFingerprint() {
        byte[] certDer = "abc".getBytes(StandardCharsets.UTF_8);
        String expected = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        assertEquals(expected, LanPinningVerifier.computeFingerprint(certDer));
        assertTrue(LanPinningVerifier.matchesCertificateFingerprint(certDer, expected));
        assertTrue(LanPinningVerifier.matchesCertificateFingerprint(certDer, expected.toUpperCase()));
        assertFalse(
            LanPinningVerifier.matchesCertificateFingerprint(
                "abcd".getBytes(StandardCharsets.UTF_8),
                expected
            )
        );
        assertFalse(LanPinningVerifier.matchesCertificateFingerprint(certDer, "bad"));
        assertFalse(LanPinningVerifier.matchesCertificateFingerprint(null, expected));
        assertFalse(LanPinningVerifier.matchesCertificateFingerprint(new byte[0], expected));
    }

    @Test
    public void pinnedTrustManagerRejectsInvalidFingerprintAndClientCerts() throws Exception {
        String goodFp = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        try {
            LanPinningVerifier.createPinnedTrustManager("bad");
            fail("expected invalid fingerprint rejection");
        } catch (IllegalArgumentException expected) {
            // expected
        }
        X509TrustManager manager = LanPinningVerifier.createPinnedTrustManager(goodFp);
        assertNotNull(manager);
        assertEquals(0, manager.getAcceptedIssuers().length);
        try {
            manager.checkClientTrusted(new X509Certificate[0], "ECDHE_ECDSA");
            fail("client certificates must never be trusted");
        } catch (CertificateException expected) {
            // expected
        }
        assertNotNull(LanPinningVerifier.createPinnedSocketFactory(goodFp));
        assertEquals(
            "https://192.168.1.20:45443/v1/sync",
            LanPinningVerifier.buildRequestUrl("192.168.1.20", 45443, "/v1/sync")
        );
    }

    @Test
    public void compositeRequestValidationRejectsUnsafeTargets() {
        String goodFp = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        assertNull(LanPinningVerifier.validateRequest("192.168.1.20", 45443, goodFp, "POST", "/v1/sync"));
        assertEquals(
            "LAN_TARGET_MUST_BE_PRIVATE_IPV4",
            LanPinningVerifier.validateRequest("127.0.0.1", 45443, goodFp, "POST", "/v1/sync")
        );
        assertEquals(
            "LAN_TARGET_MUST_BE_PRIVATE_IPV4",
            LanPinningVerifier.validateRequest("8.8.8.8", 45443, goodFp, "POST", "/v1/sync")
        );
        assertEquals(
            "LAN_TARGET_MUST_BE_PRIVATE_IPV4",
            LanPinningVerifier.validateRequest("example.com", 45443, goodFp, "POST", "/v1/sync")
        );
        assertEquals(
            "INVALID_PORT",
            LanPinningVerifier.validateRequest("192.168.1.20", 443, goodFp, "POST", "/v1/sync")
        );
        assertEquals(
            "INVALID_FINGERPRINT",
            LanPinningVerifier.validateRequest("192.168.1.20", 45443, "abc", "POST", "/v1/sync")
        );
        assertEquals(
            "INVALID_METHOD",
            LanPinningVerifier.validateRequest("192.168.1.20", 45443, goodFp, "PUT", "/v1/sync")
        );
        assertEquals(
            "INVALID_PATH",
            LanPinningVerifier.validateRequest("192.168.1.20", 45443, goodFp, "POST", "//evil")
        );
    }
}

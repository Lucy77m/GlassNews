package com.glassnews.app.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import org.junit.Test;

public class VaultCryptoCodecTest {

    private static SecretKey generateTestKey() throws Exception {
        KeyGenerator gen = KeyGenerator.getInstance("AES");
        gen.init(256);
        return gen.generateKey();
    }

    @Test
    public void enforcesKeyAllowlistStrictly() {
        assertTrue(VaultCryptoCodec.isAllowedKey("webdav-sync-secret:default"));
        assertTrue(VaultCryptoCodec.isAllowedKey("sync-passphrase:profile_1.a-b"));
        // Stage A3: BYOK provider keys and FreshRSS/Miniflux account secrets.
        assertTrue(VaultCryptoCodec.isAllowedKey("byok-api-key:openai.gpt-4o"));
        assertTrue(VaultCryptoCodec.isAllowedKey("feed-sync-secret:miniflux_prod"));
        assertFalse(VaultCryptoCodec.isAllowedKey("api-key:openai"));
        assertFalse(VaultCryptoCodec.isAllowedKey("byok-api-key:"));
        assertFalse(VaultCryptoCodec.isAllowedKey("feed-sync-secret:bad/slash"));
        assertFalse(VaultCryptoCodec.isAllowedKey("webdav-sync-secret:"));
        assertFalse(VaultCryptoCodec.isAllowedKey("webdav-sync-secret:bad/slash"));
        assertFalse(VaultCryptoCodec.isAllowedKey("tts-api-key:default"));
        assertFalse(VaultCryptoCodec.isAllowedKey("search-api-key:tavily"));
        assertFalse(VaultCryptoCodec.isAllowedKey(null));
    }

    @Test
    public void encryptsAndDecryptsRoundTripWithRandomIv() throws Exception {
        SecretKey key = generateTestKey();
        String vaultKey = "webdav-sync-secret:default";
        String secret = "super-secret-webdav-password-中文-🔐";

        byte[] iv1 = new byte[VaultCryptoCodec.GCM_IV_LENGTH_BYTES];
        byte[] iv2 = new byte[VaultCryptoCodec.GCM_IV_LENGTH_BYTES];
        SecureRandom rng = new SecureRandom();
        rng.nextBytes(iv1);
        rng.nextBytes(iv2);

        String enc1 = VaultCryptoCodec.encryptWithExplicitIv(key, vaultKey, secret, iv1);
        String enc2 = VaultCryptoCodec.encryptWithExplicitIv(key, vaultKey, secret, iv2);

        assertTrue(enc1.startsWith("v1:"));
        assertNotEquals(enc1, enc2);
        assertEquals(secret, VaultCryptoCodec.decrypt(key, vaultKey, enc1));
        assertEquals(secret, VaultCryptoCodec.decrypt(key, vaultKey, enc2));
    }

    @Test
    public void rejectsTamperedCiphertextAndKeySwapping() throws Exception {
        SecretKey key = generateTestKey();
        byte[] iv = new byte[VaultCryptoCodec.GCM_IV_LENGTH_BYTES];
        new SecureRandom().nextBytes(iv);

        String encoded = VaultCryptoCodec.encryptWithExplicitIv(
            key,
            "sync-passphrase:default",
            "my-e2e-passphrase",
            iv
        );

        // Wrong vault key (AAD mismatch) must fail authentication
        try {
            VaultCryptoCodec.decrypt(key, "webdav-sync-secret:default", encoded);
            fail("Expected GeneralSecurityException on AAD key mismatch");
        } catch (GeneralSecurityException expected) {
            // expected
        }

        // Tampered ciphertext must fail authentication
        String tampered = encoded.substring(0, encoded.length() - 2) + "AA";
        try {
            VaultCryptoCodec.decrypt(key, "sync-passphrase:default", tampered);
            fail("Expected GeneralSecurityException on tampered ciphertext");
        } catch (GeneralSecurityException expected) {
            // expected
        }
    }
}

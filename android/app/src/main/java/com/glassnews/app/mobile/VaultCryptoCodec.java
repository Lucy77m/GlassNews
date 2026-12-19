package com.glassnews.app.mobile;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.Base64;
import java.util.regex.Pattern;
import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Pure Java AES-256-GCM vault codec and allowlist validator.
 * Zero Android framework dependencies so JUnit 4 can verify encryption, tamper rejection,
 * and key allowlisting directly on JVM.
 */
public final class VaultCryptoCodec {

    public static final int GCM_IV_LENGTH_BYTES = 12;
    public static final int GCM_TAG_LENGTH_BITS = 128;
    public static final String PAYLOAD_VERSION = "v1";
    private static final String CIPHER_TRANSFORMATION = "AES/GCM/NoPadding";
    private static final String AAD_PREFIX = "glassnews-vault-v1:";
    /**
     * Stage A3 allowlist — must stay byte-identical to `src/mobile/native/vault-bridge.ts`:
     * webdav-sync-secret / sync-passphrase / byok-api-key / feed-sync-secret prefixes.
     */
    private static final Pattern ALLOWED_KEY_PATTERN = Pattern.compile(
        "^(?:webdav-sync-secret|sync-passphrase|byok-api-key|feed-sync-secret):[A-Za-z0-9._-]{1,80}$"
    );

    private VaultCryptoCodec() {}

    public static boolean isAllowedKey(String key) {
        return key != null && ALLOWED_KEY_PATTERN.matcher(key).matches();
    }

    public static String assertAllowedKey(String key) {
        if (!isAllowedKey(key)) {
            throw new IllegalArgumentException("Vault key rejected by allowlist");
        }
        return key;
    }

    /**
     * Encrypts plaintext using a provider-generated 12-byte GCM IV (required by AndroidKeyStore
     * when randomized encryption is enabled).
     */
    public static String encryptWithProviderIv(SecretKey secretKey, String vaultKey, String plaintext)
        throws GeneralSecurityException {
        String safeKey = assertAllowedKey(vaultKey);
        if (secretKey == null) {
            throw new IllegalArgumentException("SecretKey must not be null");
        }
        if (plaintext == null) {
            throw new IllegalArgumentException("Plaintext must not be null");
        }
        Cipher cipher = Cipher.getInstance(CIPHER_TRANSFORMATION);
        cipher.init(Cipher.ENCRYPT_MODE, secretKey);
        byte[] iv = cipher.getIV();
        if (iv == null || iv.length != GCM_IV_LENGTH_BYTES) {
            throw new GeneralSecurityException("Unexpected GCM IV length");
        }
        cipher.updateAAD(buildAad(safeKey));
        byte[] ciphertextWithTag = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
        return encodePayload(iv, ciphertextWithTag);
    }

    /**
     * Encrypts plaintext using an explicit 12-byte IV (used in JVM JUnit verification).
     */
    public static String encryptWithExplicitIv(
        SecretKey secretKey,
        String vaultKey,
        String plaintext,
        byte[] iv
    ) throws GeneralSecurityException {
        String safeKey = assertAllowedKey(vaultKey);
        if (secretKey == null) {
            throw new IllegalArgumentException("SecretKey must not be null");
        }
        if (plaintext == null) {
            throw new IllegalArgumentException("Plaintext must not be null");
        }
        if (iv == null || iv.length != GCM_IV_LENGTH_BYTES) {
            throw new IllegalArgumentException("GCM IV must be exactly 12 bytes");
        }
        Cipher cipher = Cipher.getInstance(CIPHER_TRANSFORMATION);
        cipher.init(Cipher.ENCRYPT_MODE, secretKey, new GCMParameterSpec(GCM_TAG_LENGTH_BITS, iv));
        cipher.updateAAD(buildAad(safeKey));
        byte[] ciphertextWithTag = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
        return encodePayload(iv, ciphertextWithTag);
    }

    /**
     * Decrypts a v1:<base64-iv>:<base64-ciphertextWithTag> payload and verifies GCM auth tag + AAD.
     */
    public static String decrypt(SecretKey secretKey, String vaultKey, String encodedPayload)
        throws GeneralSecurityException {
        String safeKey = assertAllowedKey(vaultKey);
        if (secretKey == null) {
            throw new IllegalArgumentException("SecretKey must not be null");
        }
        if (encodedPayload == null || encodedPayload.isEmpty()) {
            throw new IllegalArgumentException("Encoded payload must not be empty");
        }
        String[] parts = encodedPayload.split(":", -1);
        if (parts.length != 3 || !PAYLOAD_VERSION.equals(parts[0])) {
            throw new IllegalArgumentException("Malformed vault payload format");
        }
        final byte[] iv;
        final byte[] ciphertextWithTag;
        try {
            iv = Base64.getDecoder().decode(parts[1]);
            ciphertextWithTag = Base64.getDecoder().decode(parts[2]);
        } catch (IllegalArgumentException ex) {
            throw new IllegalArgumentException("Invalid Base64 in vault payload", ex);
        }
        if (iv.length != GCM_IV_LENGTH_BYTES) {
            throw new IllegalArgumentException("Invalid GCM IV length");
        }
        if (ciphertextWithTag.length < 16) {
            throw new IllegalArgumentException("Ciphertext shorter than GCM auth tag");
        }
        Cipher cipher = Cipher.getInstance(CIPHER_TRANSFORMATION);
        cipher.init(Cipher.DECRYPT_MODE, secretKey, new GCMParameterSpec(GCM_TAG_LENGTH_BITS, iv));
        cipher.updateAAD(buildAad(safeKey));
        byte[] plaintextBytes = cipher.doFinal(ciphertextWithTag);
        return new String(plaintextBytes, StandardCharsets.UTF_8);
    }

    private static byte[] buildAad(String safeKey) {
        return (AAD_PREFIX + safeKey).getBytes(StandardCharsets.UTF_8);
    }

    private static String encodePayload(byte[] iv, byte[] ciphertextWithTag) {
        Base64.Encoder encoder = Base64.getEncoder();
        return PAYLOAD_VERSION + ":" + encoder.encodeToString(iv) + ":" + encoder.encodeToString(ciphertextWithTag);
    }
}

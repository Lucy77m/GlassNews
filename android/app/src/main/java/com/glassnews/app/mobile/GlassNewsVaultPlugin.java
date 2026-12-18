package com.glassnews.app.mobile;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import org.json.JSONObject;

/**
 * Zero-third-party-dependency hardware-backed secret vault for GlassNews Mobile.
 * Uses AndroidKeyStore non-exportable AES-256-GCM key + MODE_PRIVATE SharedPreferences.
 * Strictly enforces key allowlist (`webdav-sync-secret:*` and `sync-passphrase:*`).
 */
@CapacitorPlugin(name = "GlassNewsVault")
public class GlassNewsVaultPlugin extends Plugin {

    private static final String ANDROID_KEYSTORE = "AndroidKeyStore";
    private static final String KEY_ALIAS = "glassnews_mobile_vault_aes256_gcm_v1";
    private static final String PREFS_NAME = "glassnews_secure_vault_v1";

    private final Object keystoreLock = new Object();

    @PluginMethod
    public void getSecret(PluginCall call) {
        String key = call.getString("key");
        if (!VaultCryptoCodec.isAllowedKey(key)) {
            call.reject("Vault key rejected by allowlist");
            return;
        }
        Context context = getContext();
        if (context == null) {
            call.reject("Android context unavailable");
            return;
        }
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String encoded = prefs.getString(key, null);
        if (encoded == null || encoded.isEmpty()) {
            JSObject result = new JSObject();
            result.put("value", JSONObject.NULL);
            call.resolve(result);
            return;
        }
        try {
            SecretKey secretKey = getOrCreateSecretKey();
            String plaintext = VaultCryptoCodec.decrypt(secretKey, key, encoded);
            JSObject result = new JSObject();
            result.put("value", plaintext);
            call.resolve(result);
        } catch (Exception ex) {
            call.reject("Failed to decrypt vault entry");
        }
    }

    @PluginMethod
    public void setSecret(PluginCall call) {
        String key = call.getString("key");
        if (!VaultCryptoCodec.isAllowedKey(key)) {
            call.reject("Vault key rejected by allowlist");
            return;
        }
        Context context = getContext();
        if (context == null) {
            call.reject("Android context unavailable");
            return;
        }
        String value = call.getString("value");
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (value == null || value.isEmpty()) {
            prefs.edit().remove(key).apply();
            call.resolve();
            return;
        }
        try {
            SecretKey secretKey = getOrCreateSecretKey();
            String encoded = VaultCryptoCodec.encryptWithProviderIv(secretKey, key, value);
            prefs.edit().putString(key, encoded).apply();
            call.resolve();
        } catch (Exception ex) {
            call.reject("Failed to encrypt vault entry");
        }
    }

    @PluginMethod
    public void deleteSecret(PluginCall call) {
        String key = call.getString("key");
        if (!VaultCryptoCodec.isAllowedKey(key)) {
            call.reject("Vault key rejected by allowlist");
            return;
        }
        Context context = getContext();
        if (context == null) {
            call.reject("Android context unavailable");
            return;
        }
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().remove(key).apply();
        call.resolve();
    }

    @PluginMethod
    public void hasSecret(PluginCall call) {
        String key = call.getString("key");
        if (!VaultCryptoCodec.isAllowedKey(key)) {
            call.reject("Vault key rejected by allowlist");
            return;
        }
        Context context = getContext();
        if (context == null) {
            call.reject("Android context unavailable");
            return;
        }
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String encoded = prefs.getString(key, null);
        JSObject result = new JSObject();
        result.put("exists", encoded != null && !encoded.isEmpty());
        call.resolve(result);
    }

    private SecretKey getOrCreateSecretKey() throws GeneralSecurityException, java.io.IOException {
        synchronized (keystoreLock) {
            KeyStore keyStore = KeyStore.getInstance(ANDROID_KEYSTORE);
            keyStore.load(null);
            if (keyStore.containsAlias(KEY_ALIAS)) {
                KeyStore.Entry entry = keyStore.getEntry(KEY_ALIAS, null);
                if (entry instanceof KeyStore.SecretKeyEntry) {
                    SecretKey existing = ((KeyStore.SecretKeyEntry) entry).getSecretKey();
                    if (existing != null) {
                        return existing;
                    }
                }
            }
            KeyGenerator keyGenerator =
                KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE);
            KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setRandomizedEncryptionRequired(true)
                .build();
            keyGenerator.init(spec);
            return keyGenerator.generateKey();
        }
    }
}

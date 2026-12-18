package com.glassnews.app.mobile;

import android.Manifest;
import android.content.Context;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Stage A4 W4 — native bridge for the background sync probe.
 *
 * - `saveConfig` validates/sanitizes the non-secret config JSON, writes
 *   `background_sync_config.json` and schedules/cancels the persisted JobScheduler job.
 * - `consumeInbox` atomically returns and clears `background_sync_inbox.json`.
 * - `ensureNotificationPermission` requests POST_NOTIFICATIONS on Android 13+ on demand
 *   (never at cold start) and resolves the current grant state.
 */
@CapacitorPlugin(
    name = "GlassNewsBgSync",
    permissions = {
        @Permission(
            alias = "notifications",
            strings = { Manifest.permission.POST_NOTIFICATIONS }
        )
    }
)
public class GlassNewsBgSyncPlugin extends Plugin {

    public static final String CONFIG_FILENAME = "background_sync_config.json";
    public static final String INBOX_FILENAME = "background_sync_inbox.json";
    private static final int MAX_INBOX_READ_BYTES = 512 * 1024;

    @PluginMethod
    public void saveConfig(PluginCall call) {
        String configJson = call.getString("configJson");
        BackgroundSyncConfigCodec.Config config = BackgroundSyncConfigCodec.parseConfig(configJson);
        if (config == null) {
            call.reject("Invalid background sync config");
            return;
        }
        Context context = getContext();
        if (context == null) {
            call.reject("Android context unavailable");
            return;
        }
        try {
            File file = new File(context.getFilesDir(), CONFIG_FILENAME);
            byte[] bytes = config.toJsonString().getBytes(StandardCharsets.UTF_8);
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(bytes);
                out.flush();
            }
            GlassNewsBgSyncJobService.scheduleOrCancel(context, config);
            call.resolve();
        } catch (Exception ex) {
            call.reject("Failed to persist background sync config");
        }
    }

    @PluginMethod
    public void consumeInbox(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.reject("Android context unavailable");
            return;
        }
        String raw = "{\"items\":[]}";
        synchronized (GlassNewsBgSyncJobService.INBOX_LOCK) {
            File file = new File(context.getFilesDir(), INBOX_FILENAME);
            if (file.isFile()) {
                try (FileInputStream in = new FileInputStream(file)) {
                    byte[] bytes = readLimited(in, MAX_INBOX_READ_BYTES);
                    if (bytes != null && bytes.length > 0) {
                        raw = new String(bytes, StandardCharsets.UTF_8);
                    }
                } catch (Exception ignored) {
                    raw = "{\"items\":[]}";
                }
                try {
                    // Consume is destructive: delete the inbox after a copy is captured.
                    // Deleting before returning avoids duplicate ingestion on retries.
                    if (!file.delete()) {
                        try (FileOutputStream clear = new FileOutputStream(file)) {
                            clear.write("{\"items\":[]}".getBytes(StandardCharsets.UTF_8));
                        }
                    }
                } catch (Exception ignored) {
                    // A failed clear leaves the next consume to re-read; JS side dedupes by URL.
                }
            }
        }
        JSObject result = new JSObject();
        result.put("itemsJson", raw);
        call.resolve(result);
    }

    @PluginMethod
    public void ensureNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33) {
            JSObject result = new JSObject();
            result.put("granted", true);
            call.resolve(result);
            return;
        }
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            JSObject result = new JSObject();
            result.put("granted", true);
            call.resolve(result);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationPermissionCallback");
    }

    @PermissionCallback
    private void notificationPermissionCallback(PluginCall call) {
        JSObject result = new JSObject();
        result.put(
            "granted",
            getPermissionState("notifications") == PermissionState.GRANTED
        );
        call.resolve(result);
    }

    private static byte[] readLimited(FileInputStream in, int maxBytes) throws Exception {
        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int total = 0;
        int read;
        while ((read = in.read(buffer)) >= 0) {
            if (read == 0) {
                continue;
            }
            total += read;
            if (total > maxBytes) {
                return null;
            }
            out.write(buffer, 0, read);
        }
        return out.toByteArray();
    }
}

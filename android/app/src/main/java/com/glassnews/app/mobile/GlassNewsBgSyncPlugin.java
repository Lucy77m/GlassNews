package com.glassnews.app.mobile;

import android.Manifest;
import android.content.Context;
import android.os.Build;
import android.util.AtomicFile;
import java.io.IOException;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Set;

/**
 * Stage A4 W4 — native bridge for the background sync probe.
 *
 * - `saveConfig` validates/sanitizes the non-secret config JSON, writes
 *   `background_sync_config.json` and schedules/cancels the persisted JobScheduler job.
 * - `consumeInbox` returns a snapshot; `ackInbox` removes only durably handled items.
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
            synchronized (GlassNewsBgSyncJobService.CONFIG_LOCK) {
                AtomicFile file = new AtomicFile(new File(context.getFilesDir(), CONFIG_FILENAME));
                byte[] bytes = config.toJsonString().getBytes(StandardCharsets.UTF_8);
                FileOutputStream out = file.startWrite();
                try {
                    out.write(bytes);
                    if (!GlassNewsBgSyncJobService.scheduleOrCancel(context, config)) {
                        throw new IOException("Android did not accept the requested schedule");
                    }
                    file.finishWrite(out);
                } catch (Exception failure) {
                    file.failWrite(out);
                    throw failure;
                }
            }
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
        try {
            String raw = new GlassNewsBackgroundInbox(context.getFilesDir()).snapshot();
            JSObject result = new JSObject();
            result.put("itemsJson", raw);
            call.resolve(result);
        } catch (Exception failure) {
            call.reject("Unable to read the background inbox");
        }
    }

    @PluginMethod
    public void ackInbox(PluginCall call) {
        Context context = getContext();
        JSArray input = call.getArray("ids");
        if (context == null || input == null || input.length() > BackgroundSyncConfigCodec.MAX_INBOX_ITEMS) {
            call.reject("Invalid background inbox acknowledgement");
            return;
        }
        Set<String> ids = new HashSet<>();
        for (int i = 0; i < input.length(); i++) {
            String id = input.optString(i, "");
            if (id.isEmpty() || id.length() > 160) {
                call.reject("Invalid background inbox acknowledgement");
                return;
            }
            ids.add(id);
        }
        try {
            new GlassNewsBackgroundInbox(context.getFilesDir()).acknowledge(ids);
            call.resolve();
        } catch (Exception failure) {
            call.reject("Unable to acknowledge the background inbox");
        }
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

}

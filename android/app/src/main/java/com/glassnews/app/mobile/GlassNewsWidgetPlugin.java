package com.glassnews.app.mobile;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import com.getcapacitor.Bridge;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONObject;

/**
 * Stage A4 W4 — zero-permission front-page widget bridge.
 *
 * - `updateSnapshot` validates + persists the sanitized Top-3 snapshot and refreshes all widgets.
 * - Widget topic clicks are parked in an atomic pending slot and dispatched to JS once a
 *   `widgetTopic` listener is registered (cold & warm launch), mirroring the shortcuts plugin.
 */
@CapacitorPlugin(name = "GlassNewsWidget")
public class GlassNewsWidgetPlugin extends Plugin {

    private static final String EVENT_WIDGET_TOPIC = "widgetTopic";
    private static final AtomicReference<String> PENDING_TOPIC = new AtomicReference<>(null);
    private static volatile GlassNewsWidgetPlugin activeInstance = null;

    /** Called from MainActivity for cold start (onCreate) and warm start (onNewIntent). */
    public static void dispatchIntent(Intent intent) {
        if (intent == null) {
            return;
        }
        if (!WidgetSnapshotCodec.INTENT_ACTION.equals(intent.getAction())) {
            return;
        }
        String topicId = intent.getStringExtra(WidgetSnapshotCodec.EXTRA_TOPIC_ID);
        if (!WidgetSnapshotCodec.isAllowedTopicId(topicId)) {
            return;
        }
        String clean = topicId.trim();
        PENDING_TOPIC.set(clean);
        GlassNewsWidgetPlugin instance = activeInstance;
        if (instance == null) {
            return;
        }
        try {
            if (!instance.hasListeners(EVENT_WIDGET_TOPIC)) {
                return;
            }
            if (instance.getActivity() == null || instance.getBridge() == null) {
                return;
            }
            instance.emitWidgetTopic(clean);
        } catch (Exception ignored) {
            // Pending slot stays populated for the next consumePendingTopic call.
        }
    }

    @Override
    public void load() {
        super.load();
        activeInstance = this;
    }

    @Override
    protected void handleOnDestroy() {
        if (activeInstance == this) {
            activeInstance = null;
        }
        super.handleOnDestroy();
    }

    @PluginMethod
    public void updateSnapshot(PluginCall call) {
        String snapshotJson = call.getString("snapshotJson");
        WidgetSnapshotCodec.Snapshot snapshot = WidgetSnapshotCodec.parseSnapshot(snapshotJson);
        if (snapshot == null) {
            call.reject("Invalid widget snapshot");
            return;
        }
        Context context = getContext();
        if (context == null) {
            call.reject("Android context unavailable");
            return;
        }
        try {
            SharedPreferences prefs = context.getSharedPreferences(
                WidgetSnapshotCodec.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            prefs.edit().putString(WidgetSnapshotCodec.PREFS_KEY_SNAPSHOT, snapshot.toJsonString()).apply();
            GlassNewsFrontPageWidgetProvider.updateAllWidgets(context);
            call.resolve();
        } catch (Exception ex) {
            call.reject("Failed to persist widget snapshot");
        }
    }

    @PluginMethod
    public void consumePendingTopic(PluginCall call) {
        JSObject result = new JSObject();
        String topicId = PENDING_TOPIC.getAndSet(null);
        result.put("topicId", topicId == null ? JSONObject.NULL : topicId);
        call.resolve(result);
    }

    private void emitWidgetTopic(String topicId) {
        JSObject payload = new JSObject();
        payload.put("topicId", topicId);
        notifyListeners(EVENT_WIDGET_TOPIC, payload);
    }
}

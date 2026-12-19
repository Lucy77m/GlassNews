package com.glassnews.app.mobile;

import android.content.Intent;
import com.getcapacitor.Bridge;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONObject;

/**
 * Receives Android ACTION_SEND text/plain share intents (cold & warm starts).
 * Validates extracted URL through ShareUrlExtractor before forwarding to JS.
 */
@CapacitorPlugin(name = "GlassNewsShareTarget")
public class GlassNewsShareTargetPlugin extends Plugin {

    private static final String EVENT_SHARE_RECEIVED = "shareReceived";
    private static final AtomicReference<JSObject> PENDING_SHARE = new AtomicReference<>(null);
    private static volatile GlassNewsShareTargetPlugin activeInstance = null;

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
    public void consumePendingShare(PluginCall call) {
        JSObject pending = PENDING_SHARE.getAndSet(null);
        if (pending == null) {
            JSObject empty = new JSObject();
            empty.put("url", JSONObject.NULL);
            call.resolve(empty);
            return;
        }
        call.resolve(pending);
    }

    /**
     * Called from MainActivity.onCreate (cold start) and MainActivity.onNewIntent (warm start).
     */
    public static void dispatchIntent(Bridge bridge, Intent intent) {
        if (intent == null) {
            return;
        }
        String action = intent.getAction();
        String type = intent.getType();
        if (!Intent.ACTION_SEND.equals(action) || type == null || !type.startsWith("text/")) {
            return;
        }
        String rawText = intent.getStringExtra(Intent.EXTRA_TEXT);
        String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
        String safeUrl = ShareUrlExtractor.extractFirstPublicHttpUrl(rawText);
        if (safeUrl == null) {
            return;
        }
        String title = ShareUrlExtractor.normalizeTitle(subject, rawText, safeUrl);
        JSObject payload = new JSObject();
        payload.put("url", safeUrl);
        if (title != null) {
            payload.put("title", title);
        }
        if (rawText != null && !rawText.trim().isEmpty()) {
            payload.put("rawText", rawText.trim());
        }

        GlassNewsShareTargetPlugin instance = activeInstance;
        try {
            if (instance != null && instance.getBridge() != null && instance.getActivity() != null
                    && !instance.getActivity().isDestroyed() && !instance.getActivity().isFinishing()
                    && instance.hasListeners(EVENT_SHARE_RECEIVED)) {
                instance.notifyListeners(EVENT_SHARE_RECEIVED, payload, true);
                return;
            }
        } catch (RuntimeException ignored) {
            // A replacement bridge can drain the pending share after recreation.
        }
        PENDING_SHARE.set(payload);
    }
}

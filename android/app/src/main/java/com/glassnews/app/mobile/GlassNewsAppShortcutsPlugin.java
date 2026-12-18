package com.glassnews.app.mobile;

import android.content.Intent;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONObject;

/**
 * Stage A4 W1 — zero-permission App Shortcuts plugin aligned with {@link GlassNewsShareTargetPlugin}.
 * Cold/warm shortcut intents park in an atomic pending slot and only emit to JS when the
 * WebView bridge is alive AND a {@code shortcutAction} listener is registered; consume reads
 * and clears the slot atomically. Strictly whitelisted internal action IDs only.
 */
@CapacitorPlugin(name = "GlassNewsAppShortcuts")
public class GlassNewsAppShortcutsPlugin extends Plugin {

    private static final String EVENT_SHORTCUT_ACTION = "shortcutAction";
    private static final AtomicReference<String> PENDING_ACTION = new AtomicReference<>(null);
    private static volatile GlassNewsAppShortcutsPlugin activeInstance = null;

    /** Called from MainActivity for cold start (onCreate) and warm start (onNewIntent). */
    public static void dispatchIntent(Intent intent) {
        if (intent == null) {
            return;
        }
        String action = ShortcutActionParser.parseAction(
            intent.getStringExtra(ShortcutActionParser.EXTRA_SHORTCUT_ACTION)
        );
        if (action == null) {
            return;
        }
        PENDING_ACTION.set(action);
        GlassNewsAppShortcutsPlugin instance = activeInstance;
        if (instance == null) {
            return;
        }
        try {
            if (!instance.hasListeners(EVENT_SHORTCUT_ACTION)) {
                return;
            }
            if (instance.getActivity() == null || instance.getBridge() == null) {
                return;
            }
            instance.emitShortcutAction(action);
        } catch (Exception ignored) {
            // Pending slot stays populated for the next consumePendingAction call.
        }
    }

    @Override
    public void load() {
        super.load();
        activeInstance = this;
    }

    /** Use view feedback to respect system preferences without requesting VIBRATE. */
    @PluginMethod
    public void feedback(PluginCall call) {
        String kind = call.getString("kind", "light");
        int effect = switch (kind) {
            case "medium" -> HapticFeedbackConstants.LONG_PRESS;
            case "success" -> android.os.Build.VERSION.SDK_INT >= 30
                ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.VIRTUAL_KEY;
            case "selection" -> HapticFeedbackConstants.CLOCK_TICK;
            default -> HapticFeedbackConstants.KEYBOARD_TAP;
        };
        if (getActivity() == null || getBridge() == null) {
            call.resolve();
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                Bridge bridge = getBridge();
                WebView webView = bridge == null ? null : bridge.getWebView();
                if (webView != null) {
                    webView.performHapticFeedback(effect);
                }
            } catch (Exception ignored) {
                // no-op
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void consumePendingAction(PluginCall call) {
        JSObject result = new JSObject();
        String action = PENDING_ACTION.getAndSet(null);
        result.put("action", action == null ? JSONObject.NULL : action);
        call.resolve(result);
    }

    @Override
    protected void handleOnDestroy() {
        if (activeInstance == this) {
            activeInstance = null;
        }
        super.handleOnDestroy();
    }

    private void emitShortcutAction(String action) {
        JSObject payload = new JSObject();
        payload.put("action", action);
        notifyListeners(EVENT_SHORTCUT_ACTION, payload);
    }
}

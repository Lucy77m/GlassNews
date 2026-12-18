package com.glassnews.app.mobile;

import android.content.Intent;
import android.view.HapticFeedbackConstants;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;

/**
 * Stage A3 D7 — zero-permission App Shortcuts plugin.
 * Cold-start shortcut intents are parked in a static pending slot and consumed
 * exactly once by the WebView via {@code consumePendingAction}; warm starts notify
 * the {@code shortcutAction} listener directly. Strictly whitelisted internal
 * action IDs only ({@link ShortcutActionParser}) — no external URL injection.
 */
@CapacitorPlugin(name = "GlassNewsAppShortcuts")
public class GlassNewsAppShortcutsPlugin extends Plugin {

    private static volatile String pendingAction = null;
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
        pendingAction = action;
        GlassNewsAppShortcutsPlugin instance = activeInstance;
        if (instance != null) {
            instance.emitShortcutAction(action);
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
        getActivity().runOnUiThread(() -> {
            getBridge().getWebView().performHapticFeedback(effect);
            call.resolve();
        });
    }

    @PluginMethod
    public void consumePendingAction(PluginCall call) {
        JSObject result = new JSObject();
        String action = pendingAction;
        pendingAction = null;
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
        notifyListeners("shortcutAction", payload);
    }
}

package com.glassnews.app.mobile;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.webkit.WebView;
import androidx.core.content.pm.PackageInfoCompat;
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

    /** Set only this activity's status inset from one opaque paper color. */
    @PluginMethod
    public void setPaperStatusBar(PluginCall call) {
        String color = call.getString("color");
        if (color == null || !color.matches("#[0-9a-fA-F]{6}")) {
            call.reject("Expected an opaque paper color");
            return;
        }
        if (!(getActivity() instanceof MainActivity activity)) {
            JSObject result = new JSObject();
            result.put("applied", false);
            call.resolve(result);
            return;
        }
        activity.runOnUiThread(() -> {
            JSObject result = new JSObject();
            result.put("applied", activity.applyPaperStatusBar(Color.parseColor(color)));
            call.resolve(result);
        });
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

    /** One explicit settings action. The web bridge supplies neither text nor a URL. */
    @PluginMethod
    public void reportFeedback(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null || activity.isFinishing()) {
            resolveFeedback(call, "copy_failed");
            return;
        }
        activity.runOnUiThread(() -> {
            if (activity.isFinishing() || activity.isDestroyed() || !activity.hasWindowFocus()) {
                resolveFeedback(call, "copy_failed");
                return;
            }
            resolveFeedback(call, MobileFeedbackFlow.run(() -> copyDiagnostic(activity),
                () -> activity.startActivity(issuesBrowserIntent(activity))));
        });
    }

    private static void resolveFeedback(PluginCall call, String status) {
        JSObject result = new JSObject();
        result.put("status", status);
        call.resolve(result);
    }

    private static void copyDiagnostic(Activity activity) {
        ClipboardManager clipboard = activity.getSystemService(ClipboardManager.class);
        if (clipboard == null) throw new IllegalStateException("Clipboard unavailable");
        try {
            PackageInfo self = activity.getPackageManager().getPackageInfo(activity.getPackageName(), 0);
            String diagnostic = MobileFeedbackDiagnostics.format(self.versionName,
                PackageInfoCompat.getLongVersionCode(self), Build.VERSION.SDK_INT);
            clipboard.setPrimaryClip(ClipData.newPlainText("GlassNews", diagnostic));
        } catch (PackageManager.NameNotFoundException unavailable) {
            throw new IllegalStateException("Own package information unavailable");
        }
    }

    static Intent issuesBrowserIntent(Context context) {
        Uri issues = Uri.parse(context.getString(R.string.glassnews_feedback_issues_url));
        Intent view = new Intent(Intent.ACTION_VIEW, issues).addCategory(Intent.CATEGORY_BROWSABLE);
        // Resolve a browser instead of a verified deep-link handler; the outer intent carries only the URL.
        view.setSelector(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_BROWSER));
        return view;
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

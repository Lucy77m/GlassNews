package com.glassnews.app.mobile;

import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

/**
 * GlassNews Mobile main activity (Stage A4 W4).
 *
 * - Registers all 8 self-contained plugins before {@code super.onCreate}.
 * - Android 14+ predictive back via {@link OnBackPressedCallback}, forwarding the hardware
 *   back gesture to the WebView route stack through the `backbutton` document event.
 * - Android 15–17 Edge-to-Edge + IME insets: safe-area and keyboard heights are injected as
 *   CSS custom properties (`--safe-area-inset-*`, `--ime-height`) and applied to root padding.
 * - Dispatches share-target, App Shortcut and front-page widget topic Intents on cold/warm start.
 */
public class MainActivity extends BridgeActivity {

    private OnBackPressedCallback backCallback;
    private int lastInsetTop = 0;
    private int lastInsetRight = 0;
    private int lastInsetBottom = 0;
    private int lastInsetLeft = 0;
    private int lastImeHeight = 0;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(GlassNewsVaultPlugin.class);
        registerPlugin(GlassNewsTtsPlugin.class);
        registerPlugin(GlassNewsShareTargetPlugin.class);
        registerPlugin(GlassNewsMediaPlugin.class);
        registerPlugin(GlassNewsAppShortcutsPlugin.class);
        registerPlugin(GlassNewsBgSyncPlugin.class);
        registerPlugin(GlassNewsLanTransferPlugin.class);
        registerPlugin(GlassNewsWidgetPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        setupEdgeToEdgeInsets();
        setupPredictiveBack();
        Bridge bridge = getBridge();
        if (bridge != null) {
            bridge.addWebViewListener(
                new WebViewListener() {
                    @Override
                    public void onPageLoaded(WebView webView) {
                        injectViewportInsets(webView);
                    }
                }
            );
        }
        dispatchIntents(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        dispatchIntents(intent);
    }

    private void dispatchIntents(Intent intent) {
        if (intent == null) {
            return;
        }
        GlassNewsShareTargetPlugin.dispatchIntent(getBridge(), intent);
        GlassNewsAppShortcutsPlugin.dispatchIntent(intent);
        GlassNewsWidgetPlugin.dispatchIntent(intent);
    }

    /** Predictive back: route the back gesture into the WebView's in-app route stack. */
    private void setupPredictiveBack() {
        backCallback = new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                Bridge bridge = getBridge();
                if (bridge == null) {
                    finish();
                    return;
                }
                try {
                    bridge.triggerDocumentJSEvent("backbutton");
                } catch (Exception ignored) {
                    finish();
                }
            }
        };
        getOnBackPressedDispatcher().addCallback(this, backCallback);
    }

    /** Edge-to-Edge + IME: keep content clear of system bars and publish CSS inset variables. */
    private void setupEdgeToEdgeInsets() {
        View root = findViewById(android.R.id.content);
        if (root == null) {
            return;
        }
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, windowInsets) -> {
            Insets bars = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars());
            Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
            int imeHeight = Math.max(0, ime.bottom);
            int bottom = Math.max(bars.bottom, imeHeight);
            view.setPadding(bars.left, bars.top, bars.right, bottom);
            lastInsetTop = Math.max(0, bars.top);
            lastInsetRight = Math.max(0, bars.right);
            lastInsetBottom = bottom;
            lastInsetLeft = Math.max(0, bars.left);
            lastImeHeight = imeHeight;
            Bridge bridge = getBridge();
            if (bridge != null) {
                injectViewportInsets(bridge.getWebView());
            }
            return windowInsets;
        });
        ViewCompat.requestApplyInsets(root);
    }

    private void injectViewportInsets(WebView webView) {
        if (webView == null) {
            return;
        }
        final String js =
            "(function(){var r=document.documentElement;if(!r)return;" +
            "r.style.setProperty('--safe-area-inset-top','" + lastInsetTop + "px');" +
            "r.style.setProperty('--safe-area-inset-right','" + lastInsetRight + "px');" +
            "r.style.setProperty('--safe-area-inset-bottom','" + lastInsetBottom + "px');" +
            "r.style.setProperty('--safe-area-inset-left','" + lastInsetLeft + "px');" +
            "r.style.setProperty('--ime-height','" + lastImeHeight + "px');" +
            "r.style.setProperty('--keyboard-height','" + lastImeHeight + "px');})();";
        webView.post(() -> {
            try {
                webView.evaluateJavascript(js, null);
            } catch (Exception ignored) {
                // WebView may not be attached yet; page-loaded callback re-injects.
            }
        });
    }
}

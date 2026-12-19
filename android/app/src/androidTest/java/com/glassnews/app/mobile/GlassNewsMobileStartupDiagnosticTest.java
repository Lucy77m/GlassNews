package com.glassnews.app.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;
import static org.junit.Assume.assumeTrue;

import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.webkit.WebView;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Read-only observation of the ordinary installed MainActivity on the owned W5 Android guest. */
@RunWith(AndroidJUnit4.class)
public final class GlassNewsMobileStartupDiagnosticTest {
    private static final long STARTUP_BUDGET_MS = 20_000L;
    private static final int[] SAMPLE_AT_MS = {0, 1000, 3000, 6000, 12000, 19000};
    private static final String[] FLAGS = {
        "settings", "settingsVisible", "nav", "main", "onboarding", "skip", "skipVisible",
        "tabRoot", "adaptive", "retry", "entryModule", "anyLocalModuleResource", "moduleResourceError",
        "bridgeJs", "nonzeroViewport",
    };

    // Do not read content, text, input, HTML, browser storage, request details, or exception values.
    private static final String DOM_PROBE = """
        (() => {
          const origin = location.origin === 'https://localhost' ? 'local_https'
            : location.origin === 'http://localhost' ? 'local_http' : 'unexpected';
          if (origin === 'unexpected') return {origin};
          const root = document.getElementById('root');
          const has = selector => !!root?.querySelector(selector);
          const shown = selector => !!root?.querySelector(selector)?.getClientRects().length;
          const settings = '[data-testid="mobile-tab-settings"]';
          const skip = '[data-testid="onboarding-skip"]';
          const storageIssue = has('main.gn-mobile-shell > p[role="alert"]');
          const renderFallback = !!root?.querySelector(':scope > section.gn-content-state[role="alert"]');
          const boot = !root ? 'missing' : storageIssue ? 'storage_error'
            : renderFallback ? 'render_fallback' : has('.gn-mobile-shell') ? 'app_shell'
            : root.childElementCount > 0 ? 'unrecognized_content' : 'empty';
          const storage = storageIssue ? 'open_error'
            : has('main.gn-mobile-main > p[role="status"]') ? 'volatile_indicator' : 'no_indicator';
          const scripts = performance.getEntriesByType('resource').filter(e =>
            e.initiatorType === 'script' && e.name.startsWith(location.origin + '/'));
          return {
            origin, boot, storage, state: document.readyState,
            settings: has(settings), settingsVisible: shown(settings), nav: has('nav.gn-mobile-tabbar'),
            main: has('main.gn-mobile-main'), onboarding: has('[data-testid="mobile-onboarding-modal"]'),
            skip: has(skip), skipVisible: shown(skip),
            tabRoot: has('[data-testid="mobile-tab-root"]'), adaptive: has('[data-testid="mobile-adaptive-wide"]'),
            retry: storageIssue && has('main.gn-mobile-shell > button[type="button"]'),
            entryModule: !!document.querySelector('head script[type="module"][src], body script[type="module"][src]'),
            anyLocalModuleResource: scripts.length > 0,
            moduleResourceError: scripts.some(e => typeof e.responseStatus === 'number' && e.responseStatus >= 400),
            bridgeJs: typeof window.Capacitor === 'object', nonzeroViewport: innerWidth > 0 && innerHeight > 0,
          };
        })()
        """;

    @Test public void observesStartupWithoutChangingBootOrAcceptance() throws Exception {
        Bundle arguments = InstrumentationRegistry.getArguments();
        assumeTrue("Only the isolated operator starts this diagnostic",
            "observe".equals(arguments.getString("a5StartupDiagnostic")));
        String runId = arguments.getString("a5RunId", "");
        assertTrue("Expected the scoped run's nonce", runId.matches("[a-f0-9]{32}"));
        assertEquals("owned-avd", arguments.getString("a5Fixture"));
        assertTrue("Never record diagnostics on physical devices",
            "ranchu".equals(Build.HARDWARE) || "goldfish".equals(Build.HARDWARE));

        Instrumentation runner = InstrumentationRegistry.getInstrumentation();
        Context context = runner.getTargetContext();
        assertEquals("com.glassnews.app.mobile", context.getPackageName());
        assertTrue("This is an isolated Debug artifact only",
            (context.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        emit(runner, "A5_STARTUP_PROVIDER:" + runId + ":" + webViewProvider());

        MainActivity activity = null;
        Handler main = new Handler(Looper.getMainLooper());
        try {
            Intent launch = new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                activity = (MainActivity) runner.startActivitySync(launch);
            } catch (RuntimeException failure) {
                emit(runner, "A5_STARTUP_PRECONDITION:" + runId + ":activity_launch_failed");
                fail("MainActivity could not be launched; no DOM observation was possible");
            }
            assertNotNull(activity);
            final long start = SystemClock.uptimeMillis();
            boolean anyDom = false;
            boolean visibleShell = false;
            for (int at : SAMPLE_AT_MS) {
                SystemClock.sleep(Math.max(0, start + at - SystemClock.uptimeMillis()));
                long remaining = start + STARTUP_BUDGET_MS - SystemClock.uptimeMillis();
                if (remaining <= 0) break;
                Sample sample = readSample(main, activity, Math.min(remaining, 800L));
                emit(runner, "A5_STARTUP_SAMPLE:" + runId + ":" + at + ":" + sample.sanitizedLine());
                anyDom |= sample.dom != null;
                visibleShell |= sample.visibleShell();
            }
            // An observation status is not the notification, rotation, smoke, or visual gate.
            emit(runner, "A5_STARTUP_SUMMARY:" + runId + ":" + (visibleShell
                ? "selector_visible_in_budget" : anyDom ? "no_visible_selector_in_budget" : "dom_probe_unavailable"));
        } finally {
            if (activity != null) {
                MainActivity launched = activity;
                main.post(launched::finish);
            }
        }
    }

    private static Sample readSample(Handler main, MainActivity activity, long waitMs) throws InterruptedException {
        AtomicReference<Sample> value = new AtomicReference<>(new Sample("ui_no_reply", "unknown", "unknown", null));
        CountDownLatch ready = new CountDownLatch(1);
        main.post(() -> {
            try {
                if (activity.getBridge() == null) {
                    value.set(new Sample("bridge_missing", "none", "not_known", null));
                } else if (activity.getBridge().getWebView() == null) {
                    value.set(new Sample("view_missing", "none", "not_known", null));
                } else {
                    WebView view = activity.getBridge().getWebView();
                    String name = view.getClass().getSimpleName();
                    String kind = view.getClass() == WebView.class ? "framework"
                        : "CapacitorWebView".equals(name) ? "capacitor" : "other_webview";
                    String url = categorize(view.getUrl());
                    if ("local_https".equals(url) || "local_http".equals(url)) {
                        value.set(new Sample("js_no_reply", kind, url, null));
                        view.evaluateJavascript(DOM_PROBE, result -> {
                            try {
                                JSONObject clean = result == null ? null : new JSONObject(result);
                                value.set(new Sample(clean == null ? "js_empty" : "dom_observed", kind, url, clean));
                            } catch (JSONException ignored) {
                                value.set(new Sample("js_unreadable", kind, url, null));
                            } finally {
                                ready.countDown();
                            }
                        });
                        return;
                    }
                    value.set(new Sample("not_app_origin", kind, url, null));
                }
            } catch (RuntimeException ignored) {
                value.set(new Sample("native_read_failed", "unknown", "unknown", null));
            }
            ready.countDown();
        });
        ready.await(waitMs, TimeUnit.MILLISECONDS);
        return value.get();
    }

    private static String categorize(String raw) {
        if (raw == null || raw.isEmpty()) return "unset";
        if ("about:blank".equals(raw)) return "blank";
        Uri parsed = Uri.parse(raw);
        if ("localhost".equals(parsed.getHost()) && parsed.getPort() == -1 && parsed.getUserInfo() == null) {
            if ("https".equals(parsed.getScheme())) return "local_https";
            if ("http".equals(parsed.getScheme())) return "local_http";
        }
        if ("chrome-error".equals(parsed.getScheme())) return "browser_error_page";
        if ("file".equals(parsed.getScheme())) return "file_origin";
        return "other_origin";
    }

    private static String webViewProvider() {
        try {
            PackageInfo provider = WebView.getCurrentWebViewPackage();
            if (provider == null) return "unavailable";
            String kind = switch (provider.packageName) {
                case "com.android.webview" -> "aosp_webview";
                case "com.google.android.webview" -> "google_webview";
                case "com.android.chrome" -> "chrome";
                default -> "other_provider";
            };
            String version = provider.versionName;
            return kind + ":" + (version != null && version.length() <= 24 &&
                version.matches("[0-9]{1,4}(?:[.][0-9]{1,6}){1,3}") ? version : "unknown");
        } catch (RuntimeException ignored) {
            return "unavailable";
        }
    }

    private static void emit(Instrumentation runner, String fixedLine) {
        Bundle progress = new Bundle();
        progress.putString("a5Startup", fixedLine);
        runner.sendStatus(2, progress);
    }

    private record Sample(String probe, String view, String url, JSONObject dom) {
        String sanitizedLine() {
            StringBuilder out = new StringBuilder("probe=").append(probe).append(",view=").append(view)
                .append(",url=").append(url);
            if (dom == null) return out.toString();
            out.append(",origin=").append(oneOf("origin", "local_https", "local_http", "unexpected"))
                .append(",state=").append(oneOf("state", "loading", "interactive", "complete"))
                .append(",root=").append(oneOf("boot", "missing", "empty", "storage_error", "render_fallback",
                    "app_shell", "unrecognized_content"))
                .append(",storage=").append(oneOf("storage", "no_indicator", "open_error", "volatile_indicator"));
            for (String flag : FLAGS) out.append(",").append(flag).append("=").append(dom.optBoolean(flag) ? '1' : '0');
            return out.toString();
        }

        String oneOf(String key, String... accepted) {
            String value = dom.optString(key);
            for (String safe : accepted) if (safe.equals(value)) return safe;
            return "unknown";
        }

        boolean visibleShell() {
            return dom != null && (dom.optBoolean("settingsVisible") || dom.optBoolean("skipVisible"));
        }
    }
}

package com.glassnews.app.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assume.assumeTrue;

import android.Manifest;
import android.app.Instrumentation;
import android.app.UiAutomation;
import android.accessibilityservice.AccessibilityServiceInfo;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.os.Process;
import android.os.SystemClock;
import android.view.accessibility.AccessibilityNodeInfo;
import android.webkit.WebView;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

/** W5 only: the operator must bind these phases to a new, owned, isolated Android fixture. */
@RunWith(AndroidJUnit4.class)
public final class GlassNewsMobileLifecycleTest {
    private static final long UI_TIMEOUT_MS = 20_000L;
    private static final String SETTINGS_BUTTON = "[data-testid='mobile-tab-settings']";
    private static final String KEYWORD_INPUT = "[data-testid='mobile-keywords-card'] input";
    private static final String PERMISSION_BUTTON = "[data-testid='bg-permission-btn']";
    private static final String[] PERMISSION_CONTROLLERS = {
        "com.android.permissioncontroller", "com.google.android.permissioncontroller",
    };

    @Test public void deniesNotificationsThroughSystemPrompt() throws Exception {
        String runId = claimFixture("notification-deny");
        assertTrue("The isolated fixture must implement Android notification permission", Build.VERSION.SDK_INT >= 33);
        Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();
        UiAutomation automation = instrumentation.getUiAutomation();
        assertNotNull("Isolated instrumentation accessibility was unavailable", automation);
        AccessibilityServiceInfo accessibility = automation.getServiceInfo();
        assertNotNull("Isolated instrumentation service did not initialize", accessibility);
        int originalFlags = accessibility.flags;
        accessibility.flags |= AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS;
        automation.setServiceInfo(accessibility);
        try (FixtureActivity app = FixtureActivity.open(instrumentation)) {
            assertEquals("Use a fresh installation with notifications not granted",
                PackageManager.PERMISSION_DENIED,
                app.activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS));
            app.openSettings();
            assertTrue("Settings notification entry was not ready", app.await(has(PERMISSION_BUTTON)));
            assertFalse("An unsolicited permission dialog appeared", pressPermissionDeny(automation, false));
            assertTrue("Settings did not dispatch the notification request", app.eval(click(PERMISSION_BUTTON)));
            long deadline = SystemClock.uptimeMillis() + UI_TIMEOUT_MS;
            boolean selected = false;
            while (!selected && SystemClock.uptimeMillis() < deadline) {
                selected = pressPermissionDeny(automation, true);
                if (!selected) SystemClock.sleep(150L);
            }
            assertTrue("Explicit request never exposed the system permission controller's deny button", selected);
            assertTrue("GlassNews did not show the refusal callback",
                app.await("(function(){const e=document.querySelector('[data-testid=\"bg-permission-status\"]');" +
                    "return !!e && [" +
                    "'未授予通知权限，摘要仍会写入本地收件箱'," +
                    "'Permission not granted; summaries still go to the local inbox'," +
                    "'通知権限未許可。要約はローカル受信箱に保存されます'," +
                    "'알림 권한이 없습니다. 요약은 로컬 수신함에 저장됩니다'" +
                    "].includes(e.textContent.trim());})()"));
            assertEquals(PackageManager.PERMISSION_DENIED,
                app.activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS));
            assertTrue("Settings unexpectedly closed after the denial", app.eval(settingsActive()));
            emitReceipt(instrumentation, "notification-deny", runId);
        } finally {
            accessibility.flags = originalFlags;
            automation.setServiceInfo(accessibility);
        }
    }

    @Test public void seedRecoveryFixture() throws Exception {
        String runId = claimFixture("seed");
        String syntheticKeyword = syntheticKeyword(runId);
        Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();
        try (FixtureActivity app = FixtureActivity.open(instrumentation)) {
            app.openSettings();
            assertTrue("The existing keyword entry was not ready", app.await(has(KEYWORD_INPUT)));
            assertFalse("Fixture already exists; this is not a fresh run", app.eval(keywordVisible(syntheticKeyword)));
            assertTrue("Synthetic text did not reach the Settings input",
                app.eval("(function(){const input=document.querySelector(" + JSONObject.quote(KEYWORD_INPUT) + ");" +
                    "if(!input)return false;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')" +
                    ".set.call(input," + JSONObject.quote(syntheticKeyword) + ");" +
                    "input.dispatchEvent(new Event('input',{bubbles:true}));return true;})()"));
            assertTrue("The Settings form did not receive its normal submit action",
                app.eval("(function(){const input=document.querySelector(" + JSONObject.quote(KEYWORD_INPUT) + ");" +
                    "const button=input?.parentElement.querySelector('button');if(!button)return false;" +
                    "button.click();return true;})()"));
            // This component only rereads the committed Settings value after repo.saveSettings finishes.
            assertTrue("Committed synthetic keyword did not appear in Settings",
                app.await(keywordVisible(syntheticKeyword)));
            emitReceipt(instrumentation, "seed", runId);
        }
    }

    @Test public void verifyRecoveryFixture() throws Exception {
        String runId = claimFixture("verify");
        final String previous = InstrumentationRegistry.getArguments().getString("a5PreviousPid", "");
        assertTrue("The scoped runner must record the process that it actually stopped", previous.matches("[1-9][0-9]{0,8}"));
        assertNotEquals("Recovery requires a new process", Integer.parseInt(previous), Process.myPid());
        Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();
        try (FixtureActivity app = FixtureActivity.open(instrumentation)) {
            app.openSettings();
            assertTrue("The exact prior run's keyword was not read after restart",
                app.await(keywordVisible(syntheticKeyword(runId))));
            emitReceipt(instrumentation, "verify", runId);
        }
    }

    @Test public void rotatesPhoneWithoutLosingSettingsView() throws Exception {
        String runId = claimFixture("rotate-phone");
        Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();
        try (FixtureActivity app = FixtureActivity.open(instrumentation)) {
            app.openSettings();
            int initial = app.activity.getResources().getConfiguration().orientation;
            assertTrue("Phone fixture must have a stable starting orientation",
                initial == Configuration.ORIENTATION_PORTRAIT || initial == Configuration.ORIENTATION_LANDSCAPE);
            boolean toLandscape = initial == Configuration.ORIENTATION_PORTRAIT;
            int request = toLandscape ? ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE : ActivityInfo.SCREEN_ORIENTATION_PORTRAIT;
            int expected = toLandscape ? Configuration.ORIENTATION_LANDSCAPE : Configuration.ORIENTATION_PORTRAIT;
            int priorRequest = app.activity.getRequestedOrientation();
            try {
                instrumentation.runOnMainSync(() -> app.activity.setRequestedOrientation(request));
                assertTrue("Settings and the WebView viewport did not survive the activity rotation",
                    app.await("(" + settingsActive() + ") && " +
                        (toLandscape ? "(innerWidth > innerHeight)" : "(innerHeight > innerWidth)")));
                assertEquals("Activity did not observe the requested Android orientation", expected,
                    app.activity.getResources().getConfiguration().orientation);
                emitReceipt(instrumentation, "rotate-phone", runId);
            } finally {
                instrumentation.runOnMainSync(() -> app.activity.setRequestedOrientation(priorRequest));
            }
        }
    }

    private static String claimFixture(String phase) {
        Bundle arguments = InstrumentationRegistry.getArguments();
        assumeTrue("Lifecycle cases are deliberately excluded from default instrumentation suites",
            phase.equals(arguments.getString("a5LifecyclePhase")));
        String runId = arguments.getString("a5RunId", "");
        assertEquals("The gate must explicitly select its owned fixture", "owned-avd", arguments.getString("a5Fixture"));
        assertTrue("The gate must supply the run's nonce", runId.matches("[a-f0-9]{32}"));
        assertTrue("These cases may not run on physical devices",
            "ranchu".equals(Build.HARDWARE) || "goldfish".equals(Build.HARDWARE));
        return runId;
    }

    private static void emitReceipt(Instrumentation instrumentation, String phase, String runId) {
        Bundle result = new Bundle();
        result.putString("a5Lifecycle", "A5_LIFECYCLE:" + phase + ":" + runId + ":" + Process.myPid());
        instrumentation.sendStatus(2, result);
    }

    private static boolean pressPermissionDeny(UiAutomation automation, boolean act) {
        AccessibilityNodeInfo root = automation.getRootInActiveWindow();
        if (root == null || root.getPackageName() == null) return false;
        for (String controller : PERMISSION_CONTROLLERS) {
            if (!controller.contentEquals(root.getPackageName())) continue;
            for (AccessibilityNodeInfo node : root.findAccessibilityNodeInfosByViewId(controller + ":id/permission_deny_button")) {
                if (node.isVisibleToUser() && node.isEnabled() &&
                    (!act || node.performAction(AccessibilityNodeInfo.ACTION_CLICK))) return true;
            }
        }
        return false;
    }

    private static String syntheticKeyword(String runId) { return "a5fixture-" + runId; }

    private static String keywordVisible(String keyword) {
        return "Array.from(document.querySelectorAll('[data-testid=\"mobile-keywords-card\"] button'))." +
            "some(e=>e.getClientRects().length>0 && e.textContent.trim()===" + JSONObject.quote(keyword) + ")";
    }

    private static String has(String selector) {
        return "!!document.querySelector(" + JSONObject.quote(selector) + ")?.getClientRects().length";
    }

    private static String settingsActive() { return has(SETTINGS_BUTTON + "[aria-current='page']"); }

    private static String click(String selector) {
        return "(function(){const e=document.querySelector(" + JSONObject.quote(selector) + ");" +
            "if(!e || !e.getClientRects().length || e.disabled)return false;e.scrollIntoView({block:'center'});" +
            "e.click();return true;})()";
    }

    private static final class FixtureActivity implements AutoCloseable {
        private final Instrumentation instrumentation;
        final MainActivity activity;
        private WebView webView;

        private FixtureActivity(Instrumentation instrumentation, MainActivity activity) {
            this.instrumentation = instrumentation;
            this.activity = activity;
        }

        static FixtureActivity open(Instrumentation instrumentation) {
            Intent launch = new Intent(instrumentation.getTargetContext(), MainActivity.class);
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            MainActivity activity = (MainActivity) instrumentation.startActivitySync(launch);
            assertNotNull(activity);
            return new FixtureActivity(instrumentation, activity);
        }

        void openSettings() throws InterruptedException {
            assertTrue("Local app shell did not start",
                await("(" + has(SETTINGS_BUTTON) + ") || (" + has("[data-testid='onboarding-skip']") + ")"));
            String skip = "[data-testid='onboarding-skip']";
            if (eval(has(skip))) assertTrue("Fresh onboarding could not be skipped", eval(click(skip)));
            assertTrue("Onboarding did not close", await("!" + has("[data-testid='mobile-onboarding-modal']")));
            assertTrue("Settings navigation was not ready", await(has(SETTINGS_BUTTON)));
            assertTrue("Could not open Settings", eval(click(SETTINGS_BUTTON)));
            assertTrue("Settings did not become active", await(settingsActive()));
            String driver = "(function(){const p=document.querySelector('[data-testid=\"mobile-settings-app-info\"] > p');" +
                "return !!p && /(?:capacitor-sqlite|indexeddb)/.test(p.textContent);})()";
            // The onboarding modal is only attached once the repository has loaded, potentially after tab render.
            assertTrue("Neither a persistent repository nor its onboarding was shown",
                await("(" + driver + ") || (" + has(skip) + ")"));
            if (eval(has(skip))) assertTrue("Fresh repository onboarding could not be skipped", eval(click(skip)));
            assertTrue("Settings did not remain usable with a persistent repository",
                await("(" + driver + ") && !(" + has("[data-testid='mobile-onboarding-modal']") + ")"));
        }

        boolean await(String expression) throws InterruptedException {
            long deadline = SystemClock.uptimeMillis() + UI_TIMEOUT_MS;
            while (SystemClock.uptimeMillis() < deadline) {
                if (eval(expression)) return true;
                SystemClock.sleep(125L);
            }
            return false;
        }

        boolean eval(String expression) throws InterruptedException {
            AtomicReference<String> result = new AtomicReference<>();
            CountDownLatch returned = new CountDownLatch(1);
            instrumentation.runOnMainSync(() -> {
                if (webView == null && activity.getBridge() != null) webView = activity.getBridge().getWebView();
                if (webView == null || webView.getUrl() == null) { returned.countDown(); return; }
                // Evaluate only in the packaged application WebView; read only stable UI selectors.
                android.net.Uri page = android.net.Uri.parse(webView.getUrl());
                if (!"localhost".equals(page.getHost()) ||
                    !("https".equals(page.getScheme()) || "http".equals(page.getScheme()))) {
                    returned.countDown();
                    return;
                }
                webView.evaluateJavascript("Boolean(" + expression + ")",
                    value -> { result.set(value); returned.countDown(); });
            });
            return returned.await(1, TimeUnit.SECONDS) && "true".equals(result.get());
        }

        @Override public void close() {
            instrumentation.runOnMainSync(activity::finish);
            instrumentation.waitForIdleSync();
        }
    }
}

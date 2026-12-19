package com.glassnews.app.mobile;

import static androidx.test.espresso.Espresso.onView;
import static androidx.test.espresso.assertion.ViewAssertions.matches;
import static androidx.test.espresso.matcher.ViewMatchers.isAssignableFrom;
import static androidx.test.espresso.matcher.ViewMatchers.isDisplayed;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import android.app.job.JobScheduler;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProviderInfo;
import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.os.SystemClock;
import android.net.Uri;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.TextView;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import android.webkit.WebView;
import android.widget.RemoteViews;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.getcapacitor.Bridge;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.xmlpull.v1.XmlPullParser;

/**
 * Stage A4 W7 — real instrumented Espresso smoke test.
 *
 * Verifies cold launch without crash, Capacitor WebView readiness, all 8 self-contained
 * plugins registered, the exact seven approved permissions, and packaged static shortcuts /
 * zero-permission front-page widget / persisted background JobService resources.
 */
@RunWith(AndroidJUnit4.class)
public class GlassNewsMobileSmokeTest {

    /** Builds the Android intent without launching a browser or accessing the clipboard. */
    @Test public void feedbackIntentTargetsBrowserWithOnlyPublicIssueUrl() {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        Intent intent = GlassNewsAppShortcutsPlugin.issuesBrowserIntent(context);
        assertEquals(Intent.ACTION_VIEW, intent.getAction());
        assertTrue(intent.hasCategory(Intent.CATEGORY_BROWSABLE));
        Uri target = intent.getData();
        assertNotNull(target);
        assertEquals(context.getString(R.string.glassnews_feedback_issues_url), target.toString());
        assertEquals("https", target.getScheme());
        assertEquals("github.com", target.getHost());
        assertEquals("/Lucy77m/GlassNews/issues", target.getEncodedPath());
        assertEquals(-1, target.getPort());
        assertEquals(null, target.getUserInfo());
        assertEquals(null, target.getEncodedQuery());
        assertEquals(null, target.getEncodedFragment());
        assertEquals(null, intent.getExtras());
        assertEquals(null, intent.getClipData());
        Intent selector = intent.getSelector();
        assertNotNull(selector);
        assertEquals(Intent.ACTION_MAIN, selector.getAction());
        assertTrue(selector.hasCategory(Intent.CATEGORY_APP_BROWSER));
        assertEquals(null, selector.getData());
        assertEquals(null, selector.getExtras());
        assertEquals(null, selector.getClipData());
    }

    /** Exercises the Android plain-text clip shape entirely in memory; never reads/writes the clipboard. */
    @Test public void feedbackDiagnosticIsOneSyntheticPlainTextClip() {
        String expected = "GlassNews Mobile diagnostics\nPlatform: Android\nApp version: 0.1.1\n" +
            "Android version code: 102\nAndroid API level: 37";
        ClipData clip = ClipData.newPlainText("GlassNews",
            MobileFeedbackDiagnostics.format("0.1.1", 102L, 37));
        assertEquals(1, clip.getItemCount());
        assertTrue(clip.getDescription().hasMimeType(ClipDescription.MIMETYPE_TEXT_PLAIN));
        ClipData.Item item = clip.getItemAt(0);
        assertEquals(expected, item.getText().toString());
        assertEquals(null, item.getUri());
        assertEquals(null, item.getIntent());
        assertEquals(null, item.getHtmlText());
    }

    private static final String[] EXPECTED_PLUGINS = {
        "GlassNewsVault",
        "GlassNewsTts",
        "GlassNewsShareTarget",
        "GlassNewsMedia",
        "GlassNewsAppShortcuts",
        "GlassNewsBgSync",
        "GlassNewsLanTransfer",
        "GlassNewsWidget",
    };

    private static final String[] EXPECTED_PERMISSIONS = {
        "android.permission.ACCESS_LOCAL_NETWORK",
        "android.permission.INTERNET",
        "android.permission.ACCESS_NETWORK_STATE",
        "android.permission.FOREGROUND_SERVICE",
        "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
        "android.permission.POST_NOTIFICATIONS",
        "android.permission.RECEIVE_BOOT_COMPLETED",
    };

    @Test
    public void launchesWithWebViewReadyAndRegistersAllEightPlugins() throws Exception {
        android.app.Instrumentation instrumentation =
            InstrumentationRegistry.getInstrumentation();
        // The device gate binds this live instrumentation stream to a fresh run. Manual
        // AndroidJUnitRunner invocations without a nonce continue working normally.
        String runId = InstrumentationRegistry.getArguments().getString("a5RunId", "");
        if (!runId.isEmpty()) {
            assertTrue("Invalid smoke-run receipt", runId.matches("[0-9a-f]{32}"));
            android.os.Bundle live = new android.os.Bundle();
            live.putString("a5RunId", "A5_DEVICE_RECEIPT:" + runId);
            instrumentation.sendStatus(2, live);
        }
        Context context = instrumentation.getTargetContext();
        Intent intent = new Intent(context, MainActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        final MainActivity activity = (MainActivity) instrumentation.startActivitySync(intent);
        assertNotNull("MainActivity should launch", activity);
        try {
            instrumentation.waitForIdleSync();
            long deadline = SystemClock.uptimeMillis() + 30_000L;
            Bridge bridge = null;
            WebView webView = null;
            while (SystemClock.uptimeMillis() < deadline) {
                final Bridge[] bridgeHolder = new Bridge[1];
                instrumentation.runOnMainSync(() -> bridgeHolder[0] = activity.getBridge());
                bridge = bridgeHolder[0];
                if (bridge != null && bridge.getWebView() != null) {
                    webView = bridge.getWebView();
                    break;
                }
                SystemClock.sleep(250L);
            }
            assertNotNull("Capacitor bridge should be created", bridge);
            assertNotNull("WebView should be created", webView);
            final WebView targetWebView = webView;
            long urlDeadline = SystemClock.uptimeMillis() + 15_000L;
            boolean renderedLocalPage = false;
            while (SystemClock.uptimeMillis() < urlDeadline) {
                final String[] urlHolder = new String[1];
                instrumentation.runOnMainSync(() -> urlHolder[0] = targetWebView.getUrl());
                if (urlHolder[0] != null && !urlHolder[0].isEmpty()) {
                    Uri localPage = Uri.parse(urlHolder[0]);
                    if ("localhost".equalsIgnoreCase(localPage.getHost()) &&
                        ("https".equals(localPage.getScheme()) || "http".equals(localPage.getScheme()))) {
                        final AtomicBoolean rendered = new AtomicBoolean(false);
                        CountDownLatch evaluated = new CountDownLatch(1);
                        instrumentation.runOnMainSync(() -> targetWebView.evaluateJavascript(
                            "(function(){var r=document.getElementById('root');if(!r||!r.firstElementChild)return false;" +
                            "var c=r.firstElementChild,b=c.getBoundingClientRect();return b.width>0&&b.height>0&&" +
                            "getComputedStyle(c).visibility!=='hidden'&&r.innerText.trim().length>0;})()",
                            value -> { rendered.set("true".equals(value)); evaluated.countDown(); }
                        ));
                        if (evaluated.await(500, TimeUnit.MILLISECONDS) && rendered.get()) {
                            renderedLocalPage = true;
                            break;
                        }
                    }
                }
                SystemClock.sleep(250L);
            }
            instrumentation.waitForIdleSync();
            assertTrue("Expected visible content from this app's local WebView origin", renderedLocalPage);
            onView(isAssignableFrom(WebView.class)).check(matches(isDisplayed()));
            assertFalse("MainActivity must stay alive after launch", activity.isFinishing());
            for (String pluginName : EXPECTED_PLUGINS) {
                assertNotNull("Capacitor plugin missing: " + pluginName, bridge.getPlugin(pluginName));
            }
        } finally {
            instrumentation.runOnMainSync(activity::finish);
            instrumentation.waitForIdleSync();
        }
    }

    @Test
    public void requestsExactlySevenApprovedPermissions() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        PackageManager packageManager = context.getPackageManager();
        PackageInfo info = packageManager.getPackageInfo(
            context.getPackageName(),
            PackageManager.GET_PERMISSIONS
        );
        String[] requested = info.requestedPermissions == null
            ? new String[0]
            : info.requestedPermissions;
        Set<String> actual = new HashSet<>(Arrays.asList(requested));
        Set<String> expected = new HashSet<>(Arrays.asList(EXPECTED_PERMISSIONS));
        assertEquals("Manifest must request exactly seven approved permissions", expected, actual);
        assertEquals("Manifest must not duplicate permissions", EXPECTED_PERMISSIONS.length, requested.length);
        String[] forbidden = {
            "android.permission.CAMERA",
            "android.permission.WAKE_LOCK",
            "android.permission.VIBRATE",
            "android.permission.USE_BIOMETRIC",
            "android.permission.USE_FINGERPRINT",
            "android.permission.READ_EXTERNAL_STORAGE",
            "android.permission.REQUEST_INSTALL_PACKAGES",
            context.getPackageName() + ".DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION",
        };
        for (String name : forbidden) {
            assertFalse("Forbidden permission requested: " + name, actual.contains(name));
        }
    }

    @Test
    public void registersShortcutsWidgetAndBackgroundJobResources() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();

        Set<String> shortcutIds = new HashSet<>();
        XmlPullParser parser = context.getResources().getXml(R.xml.shortcuts);
        int event = parser.getEventType();
        while (event != XmlPullParser.END_DOCUMENT) {
            if (event == XmlPullParser.START_TAG && "shortcut".equals(parser.getName())) {
                String id = parser.getAttributeValue(
                    "http://schemas.android.com/apk/res/android",
                    "shortcutId"
                );
                if (id != null) {
                    shortcutIds.add(id);
                }
            }
            event = parser.next();
        }
        assertEquals(
            "Static shortcuts must be exactly the four whitelisted actions",
            new HashSet<>(Arrays.asList("front-page", "rumor-desk", "search", "library")),
            shortcutIds
        );

        AppWidgetManager widgetManager = AppWidgetManager.getInstance(context);
        assertNotNull(widgetManager);
        boolean foundWidget = false;
        List<AppWidgetProviderInfo> providers = widgetManager.getInstalledProviders();
        for (AppWidgetProviderInfo provider : providers) {
            if (
                provider.provider != null &&
                context.getPackageName().equals(provider.provider.getPackageName()) &&
                GlassNewsFrontPageWidgetProvider.class.getName().equals(provider.provider.getClassName())
            ) {
                foundWidget = true;
                break;
            }
        }
        assertTrue("Front-page widget provider should be registered", foundWidget);
        RemoteViews widgetViews = new RemoteViews(
            context.getPackageName(),
            R.layout.widget_front_page
        );
        assertNotNull("Widget RemoteViews descriptor should exist", widgetViews);
        final String[] renderedTitle = {null};
        final int[] visibility = {-1, -1, -1, -1};
        final java.util.concurrent.atomic.AtomicReference<RuntimeException> renderFailure = new java.util.concurrent.atomic.AtomicReference<>();
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
            try {
                FrameLayout host = new FrameLayout(context);
                WidgetSnapshotCodec.Story story = new WidgetSnapshotCodec.Story("synthetic", "A5 fixture headline", "science", 42, 1);
                WidgetSnapshotCodec.Snapshot snapshot = new WidgetSnapshotCodec.Snapshot("2026-01-01T00:00:00Z", Arrays.asList(story));
                View rendered = GlassNewsFrontPageWidgetProvider.buildRemoteViews(context, snapshot).apply(context, host);
                TextView title = rendered.findViewById(R.id.widget_story_1_title);
                renderedTitle[0] = title.getText().toString();
                visibility[0] = rendered.findViewById(R.id.widget_story_1).getVisibility();
                visibility[1] = rendered.findViewById(R.id.widget_empty).getVisibility();
                View empty = GlassNewsFrontPageWidgetProvider.buildRemoteViews(context, null).apply(context, host);
                visibility[2] = empty.findViewById(R.id.widget_empty).getVisibility();
                visibility[3] = empty.findViewById(R.id.widget_story_1).getVisibility();
            } catch (RuntimeException failure) { renderFailure.set(failure); }
        });
        if (renderFailure.get() != null) throw renderFailure.get();
        assertEquals("A5 fixture headline", renderedTitle[0]);
        assertEquals(View.VISIBLE, visibility[0]);
        assertEquals(View.GONE, visibility[1]);
        assertEquals(View.VISIBLE, visibility[2]);
        assertEquals(View.GONE, visibility[3]);
        GlassNewsFrontPageWidgetProvider.updateAllWidgets(context);

        ServiceInfo serviceInfo = context.getPackageManager().getServiceInfo(
            new ComponentName(context, GlassNewsBgSyncJobService.class),
            PackageManager.GET_META_DATA
        );
        assertNotNull("Background JobService should resolve", serviceInfo);
        assertFalse("Background JobService must stay non-exported", serviceInfo.exported);
        JobScheduler scheduler = (JobScheduler) context.getSystemService(
            Context.JOB_SCHEDULER_SERVICE
        );
        assertNotNull("JobScheduler service should be available", scheduler);
        assertEquals(4201, GlassNewsBgSyncJobService.JOB_ID);
    }
}

package com.glassnews.app.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assume.assumeTrue;

import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.webkit.WebView;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Normal encrypted pairing and backup UI, only on the operator-owned W5 Android fixture. */
@RunWith(AndroidJUnit4.class)
public final class GlassNewsMobileLanInteropTest {
    private static final String MOBILE_BOOKMARK = "W5 AVD sent from mobile";
    private static final String DESKTOP_BOOKMARK = "W5 AVD sent from desktop";
    private static final String PIN = "W5 AVD synthetic tracking";
    private static final String LAN_PERMISSION = "android.permission.ACCESS_LOCAL_NETWORK";
    private static final String SETTINGS = "[data-testid='mobile-tab-settings']";
    private static final String OPEN_LAN = "[data-testid='lan-transfer-open-btn']";
    private static final String LAN_INPUT = "[data-testid='lan-pairing-input']";
    private static final String LAN_SYNC = "[data-testid='lan-sync-btn']";
    private static final String CLOSE_LAN = "[data-testid='lan-sheet-close']";
    private static final String BACKUP_INPUT = "input[type='file'][accept='.json,application/json']";
    private static final String BOOKMARKS = "[data-testid='library-seg-bookmarks']";
    private static final String TRACKINGS = "[data-testid='library-seg-trackings']";
    private static final String LIBRARY = "[data-testid='mobile-tab-library']";

    @Test public void importsLanSeedThroughSettingsV4() throws Exception {
        String runId = claim("seed");
        Instrumentation runner = InstrumentationRegistry.getInstrumentation();
        Path handoff = cacheHandoff(runner.getTargetContext(), runId, ".json");
        try (LocalUi app = LocalUi.launch(runner)) {
            app.openSettings();
            verifyUnseeded(app);
            app.openSettings();
            assertTrue("The existing backup file input was unavailable", app.waitFor(exists(BACKUP_INPUT), 20));
            String seed = consume(handoff, 64 * 1024);
            assertTrue("The v4 fixture is not the approved offline synthetic seed", isOfflineMobileSeed(seed));
            assertTrue("The synthetic file was not delivered to the ordinary backup import control",
                app.eval("(function(){const i=document.querySelector(" + q(BACKUP_INPUT) + ");" +
                    "if(!i)return false;const d=new DataTransfer();" +
                    "d.items.add(new File([" + q(seed) + "],'w5-synthetic-lan-seed.json',{type:'application/json'}));" +
                    "i.files=d.files;i.dispatchEvent(new Event('change',{bubbles:true}));return true;})()"));
            verifyLibrary(app, false);
            app.openSettings();
            assertTrue("The imported seed did not turn off Wi-Fi auto-refresh at launch",
                app.waitFor(offlineRefreshSwitch(), 15));
            status(runner, "A5_LAN:seed:" + runId);
        } finally {
            Files.deleteIfExists(handoff);
        }
    }

    @Test public void syncsThroughForegroundLan() throws Exception {
        completePairing("sync-first", false);
    }

    @Test public void repeatsLanSyncWithoutDuplicatingItems() throws Exception {
        completePairing("sync-repeat", true);
    }

    private static void completePairing(String phase, boolean repeat) throws Exception {
        String runId = claim(phase);
        Instrumentation runner = InstrumentationRegistry.getInstrumentation();
        Path handoff = cacheHandoff(runner.getTargetContext(), runId, ".uri");
        try (LocalUi app = LocalUi.launch(runner)) {
            app.openSettings();
            verifyLibrary(app, repeat);
            app.openSettings();
            assertTrue("Only run LAN after the offline seed controls launch refresh",
                app.waitFor(offlineRefreshSwitch(), 15));
            app.activate(OPEN_LAN, "The foreground LAN Settings entry could not open");
            assertTrue("The ordinary pairing input did not render", app.waitFor(visible(LAN_INPUT), 20));
            assertTrue("The fixture did not begin with the expected number of completed LAN runs",
                app.waitFor(completedCount(repeat ? 1 : 0), 10));
            String pairing = consume(handoff, 2048);
            assertTrue("The one-use handoff must target this isolated guest's host alias",
                isGuestFixturePairing(pairing));
            assertTrue("The ordinary pairing UI did not accept the transient fixture text",
                app.eval("(function(){const e=document.querySelector(" + q(LAN_INPUT) + ");if(!e)return false;" +
                    "Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e," +
                    q(pairing) + "); e.dispatchEvent(new Event('input',{bubbles:true}));return true;})()"));
            boolean needsPermission = runner.getTargetContext().checkSelfPermission(LAN_PERMISSION) !=
                PackageManager.PERMISSION_GRANTED;
            app.activate(LAN_SYNC, "The foreground LAN sync control did not run");
            if (needsPermission) status(runner, "A5_LAN_WAIT_PERMISSION:" + runId);
            // No shell grant or automated system approval; only the operator can accept the actual OS dialog.
            assertTrue("The normal foreground permission and one-use LAN exchange did not complete",
                app.waitFor("(" + completedCount(repeat ? 2 : 1) + ") && " +
                    "document.querySelector(" + q(LAN_INPUT) + ")?.value === '' && " +
                    "!document.querySelector(" + q(LAN_SYNC) + ")?.disabled", 100));
            assertEquals("LAN must keep the approved Android runtime permission in force",
                PackageManager.PERMISSION_GRANTED, runner.getTargetContext().checkSelfPermission(LAN_PERMISSION));
            app.activate(CLOSE_LAN, "The completed LAN dialog could not close");
            verifyLibrary(app, true);
            status(runner, "A5_LAN:" + phase + ":" + runId);
        } finally {
            Files.deleteIfExists(handoff);
        }
    }

    private static void verifyUnseeded(LocalUi app) throws InterruptedException {
        app.openLibrary();
        app.activate(BOOKMARKS, "The bookmarks segment is unavailable");
        assertTrue("Pre-existing fixture bookmarks would invalidate this pass",
            app.eval("(" + countTitle(MOBILE_BOOKMARK, 0) + ") && (" + countTitle(DESKTOP_BOOKMARK, 0) + ")"));
    }

    private static void verifyLibrary(LocalUi app, boolean expectsDesktop) throws InterruptedException {
        app.openLibrary();
        app.activate(BOOKMARKS, "The bookmarks segment is unavailable");
        assertTrue("The expected mobile and desktop bookmark counts were not visible",
            app.waitFor("(" + countTitle(MOBILE_BOOKMARK, 1) + ") && (" +
                countTitle(DESKTOP_BOOKMARK, expectsDesktop ? 1 : 0) + ")", 25));
        app.activate(TRACKINGS, "The tracking segment is unavailable");
        assertTrue("Expected exactly one retained synthetic pinned tracking",
            app.waitFor("(" + countTitle(PIN, 1) + ") && Array.from(document.querySelectorAll('article h3'))." +
                "some(h=>h.getClientRects().length && h.textContent.trim()===" + q(PIN) +
                " && ['置顶','Pin','固定','고정'].includes(h.closest('article')?.querySelector('button p')?.textContent.trim()" +
                ".split('·')[0].trim()))", 15));
    }

    private static String countTitle(String title, int count) {
        return "Array.from(document.querySelectorAll('article h3')).filter(h=>h.getClientRects().length" +
            " && h.textContent.trim()===" + q(title) + ").length===" + count;
    }

    private static String completedCount(int count) {
        return "Array.from(document.querySelectorAll('[data-testid=\"lan-history-list\"] li')).filter(li=>{" +
            "const fields=li.textContent.split('·').map(v=>v.trim());return ['局域网','LAN'].includes(fields[1])" +
            " && ['成功','Completed','성공'].includes(fields[2]);}).length===" + count;
    }

    private static String offlineRefreshSwitch() {
        return "Array.from(document.querySelectorAll('button[role=\"switch\"][aria-checked=\"false\"]'))." +
            "some(e=>e.getClientRects().length && " +
            "['冷启动 Wi-Fi 优先自动刷新','Wi-Fi auto-refresh on launch','起動時のWi-Fi優先自動更新'," +
            "'실행 시 Wi-Fi 우선 자동 새로고침'].includes(" +
            "e.getAttribute('aria-label')))";
    }

    private static boolean isOfflineMobileSeed(String content) {
        try {
            JSONObject seed = new JSONObject(content);
            JSONObject data = seed.getJSONObject("data");
            JSONObject settings = data.getJSONObject("settings");
            return "glassnews-backup".equals(seed.optString("format")) && seed.optInt("schemaVersion") == 4 &&
                "glassnews-mobile".equals(seed.optString("source")) && seed.optBoolean("secretFree") &&
                settings.has("wifiAutoRefreshOnLaunch") && !settings.optBoolean("wifiAutoRefreshOnLaunch", true) &&
                !settings.optBoolean("webdavEnabled", true) && settings.optString("webdavUrl").isEmpty() &&
                settings.getJSONArray("enabledSourcePacks").length() == 0;
        } catch (JSONException ignored) {
            return false;
        }
    }

    private static boolean isGuestFixturePairing(String pairing) {
        Uri candidate = Uri.parse(pairing);
        return candidate.isHierarchical() && "gnpair".equals(candidate.getScheme()) &&
            "v1".equals(candidate.getHost()) && "10.0.2.2".equals(candidate.getQueryParameter("host"));
    }

    private static String claim(String phase) {
        Bundle arguments = InstrumentationRegistry.getArguments();
        assumeTrue("Disabled outside the explicit isolated LAN phase", phase.equals(arguments.getString("a5LanPhase")));
        String runId = arguments.getString("a5RunId", "");
        assertTrue("The scoped operator must identify this test", runId.matches("[a-f0-9]{32}"));
        assertEquals("owned-avd", arguments.getString("a5Fixture"));
        assertTrue("Never run a controlled fixture on a physical device",
            "ranchu".equals(Build.HARDWARE) || "goldfish".equals(Build.HARDWARE));
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assertEquals("com.glassnews.app.mobile", context.getPackageName());
        assertTrue("Fixture handoff belongs only to the debug build",
            (context.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        assertTrue("Use the Android 17 fixture with actual runtime permission", Build.VERSION.SDK_INT >= 37);
        return runId;
    }

    private static Path cacheHandoff(Context context, String runId, String ext) {
        return context.getCacheDir().toPath().resolve("a5-lan-" + runId + ext);
    }

    private static String consume(Path path, int maximumSize) throws IOException {
        byte[] bytes = null;
        try {
            if (!Files.isRegularFile(path, LinkOption.NOFOLLOW_LINKS) || Files.size(path) > maximumSize) {
                throw new IOException("Expected bounded, disposable app-private handoff");
            }
            bytes = Files.readAllBytes(path);
            if (bytes.length == 0 || bytes.length > maximumSize) throw new IOException("Invalid handoff size");
            return new String(bytes, StandardCharsets.UTF_8).trim();
        } finally {
            if (bytes != null) Arrays.fill(bytes, (byte) 0);
            Files.deleteIfExists(path);
        }
    }

    private static void status(Instrumentation runner, String value) {
        Bundle progress = new Bundle();
        progress.putString("a5Lan", value);
        runner.sendStatus(2, progress);
    }

    private static String q(String literal) { return JSONObject.quote(literal); }

    private static String exists(String selector) { return "!!document.querySelector(" + q(selector) + ")"; }

    private static String visible(String selector) {
        return "!!document.querySelector(" + q(selector) + ")?.getClientRects().length";
    }

    private static final class LocalUi implements AutoCloseable {
        private final Instrumentation runner;
        private final MainActivity activity;

        LocalUi(Instrumentation runner, MainActivity activity) {
            this.runner = runner;
            this.activity = activity;
        }

        static LocalUi launch(Instrumentation runner) {
            Intent launch = new Intent(runner.getTargetContext(), MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            MainActivity activity = (MainActivity) runner.startActivitySync(launch);
            assertNotNull("The local application did not open", activity);
            return new LocalUi(runner, activity);
        }

        void activate(String selector, String message) throws InterruptedException {
            assertTrue(message, waitFor(visible(selector), 20));
            assertTrue(message, eval("(function(){const e=document.querySelector(" + q(selector) +
                ");if(!e || !e.getClientRects().length || e.disabled)return false;" +
                "e.scrollIntoView({block:'center',inline:'nearest'});e.click();return true;})()"));
        }

        void openSettings() throws InterruptedException {
            openTab(SETTINGS);
            String skip = "[data-testid='onboarding-skip']";
            String nativeStorage = "document.querySelector('[data-testid=\"mobile-settings-app-info\"] > p')" +
                "?.textContent.includes('capacitor-sqlite')";
            assertTrue("Waiting for Android SQLite or fresh onboarding",
                waitFor("(" + nativeStorage + ") || (" + visible(skip) + ")", 25));
            if (eval(visible(skip))) activate(skip, "Could not close synthetic onboarding after repository load");
            assertTrue("The native SQLite Settings view is required",
                waitFor("(" + nativeStorage + ") && !(" + exists("[data-testid='mobile-onboarding-modal']") + ")", 15));
        }

        void openLibrary() throws InterruptedException { openTab(LIBRARY); }

        private void openTab(String tab) throws InterruptedException {
            String skip = "[data-testid='onboarding-skip']";
            String modal = "[data-testid='mobile-onboarding-modal']";
            assertTrue("The local app never rendered", waitFor("(" + visible(tab) + ") || (" + visible(skip) + ")", 20));
            if (eval(visible(skip))) activate(skip, "Could not close synthetic onboarding");
            assertTrue("Synthetic onboarding did not close", waitFor("!(" + exists(modal) + ")", 12));
            activate(tab, "Could not open the expected navigation tab");
            assertTrue("The expected navigation tab did not become current",
                waitFor(visible(tab + "[aria-current='page']"), 15));
        }

        boolean waitFor(String expression, int seconds) throws InterruptedException {
            long until = SystemClock.uptimeMillis() + seconds * 1000L;
            while (SystemClock.uptimeMillis() < until) {
                if (eval(expression)) return true;
                SystemClock.sleep(125L);
            }
            return false;
        }

        boolean eval(String expression) throws InterruptedException {
            CountDownLatch complete = new CountDownLatch(1);
            AtomicReference<String> value = new AtomicReference<>();
            runner.runOnMainSync(() -> {
                WebView view = activity.getBridge() == null ? null : activity.getBridge().getWebView();
                if (view == null || view.getUrl() == null) { complete.countDown(); return; }
                Uri page = Uri.parse(view.getUrl());
                if (!"localhost".equals(page.getHost()) ||
                    !("https".equals(page.getScheme()) || "http".equals(page.getScheme()))) {
                    complete.countDown();
                    return;
                }
                view.evaluateJavascript("Boolean(" + expression + ")", v -> { value.set(v); complete.countDown(); });
            });
            return complete.await(1, TimeUnit.SECONDS) && "true".equals(value.get());
        }

        @Override public void close() {
            runner.runOnMainSync(activity::finish);
            runner.waitForIdleSync();
        }
    }
}

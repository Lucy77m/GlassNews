package com.glassnews.app.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.net.ConnectivityManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Process;
import android.os.SystemClock;
import android.webkit.WebView;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry;
import androidx.test.runner.lifecycle.Stage;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;
import org.junit.Assume;
import org.junit.Test;
import org.junit.runner.RunWith;

/** W5 supplementary live-fold proof, independent of the visual matrix and its screenshot quotas. */
@RunWith(AndroidJUnit4.class)
public final class GlassNewsMobileHingeContinuityTest {
    private static final String APP = "com.glassnews.app.mobile";
    private static final String BOOKMARKS = tid("library-seg-bookmarks");
    private static final String LIBRARY = tid("mobile-tab-library");
    private static final String SETTINGS = tid("mobile-tab-settings");
    private static final String SKIP = tid("onboarding-skip");
    private static final String FILE_INPUT = "input[type='file'][accept='.json,application/json']";
    private static final String CACHE_CONTROL = tid("library-cache-bookmarks-btn");
    private static final String NATIVE_STORAGE = tid("mobile-settings-app-info") + " > p";
    private static final String[] TITLES = {
        "W5 Hinge: Riverside footpath", "W5 Hinge: Atlas shelf", "W5 Hinge: Orchard notebook"
    };
    private static final long UI_DEADLINE_MS = 20_000;
    private static final long ACK_DEADLINE_MS = 35_000;
    private Instrumentation runner;
    private Context target;

    @Test public void retainsActiveAppContentAcrossActualFold() throws Exception {
        Bundle args = InstrumentationRegistry.getArguments();
        Assume.assumeTrue("Only the explicit isolated live-fold gate runs this class",
            "continuity".equals(args.getString("a5HingeMode")));
        assertEquals("owned-avd", args.getString("a5Fixture"));
        String runId = args.getString("a5RunId", "");
        String source = args.getString("a5SourceCommit", "");
        assertTrue("Invalid run nonce", runId.matches("[0-9a-f]{32}"));
        assertTrue("Missing exact installed build source", source.matches("[0-9a-f]{40}"));
        assertTrue("Only an isolated Android emulator may run the fixture",
            ("ranchu".equals(Build.HARDWARE) || "goldfish".equals(Build.HARDWARE)) && Build.VERSION.SDK_INT >= 33);
        runner = InstrumentationRegistry.getInstrumentation();
        target = runner.getTargetContext();
        assertEquals(APP, target.getPackageName());
        assertTrue("Only the disposable debug target may host the fixture",
            (target.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        requireOffline();

        Path base = target.getFilesDir().toPath().resolve("a5-hinge");
        Files.createDirectories(base);
        assertFalse("Unexpected evidence base", Files.isSymbolicLink(base));
        Path run = Files.createDirectory(base.resolve(runId));
        Path ack = target.getCacheDir().toPath().resolve("a5-hinge-" + runId + ".ack");
        assertFalse("A stale ACK may not authorize this transition", Files.exists(ack));
        try {
            // Launch exactly once. If Android recreates the Activity, observe the current one
            // through its real lifecycle, never bring it back or redo the actions after READY.
            runner.startActivitySync(new Intent(target, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            openEmptyLibrary();
            importThreeBookmarks(runId);
            tap(LIBRARY);
            tap(BOOKMARKS);
            Frame before = observeLibrary();
            JSONObject beforePng = capture(run.resolve("before.png"), before);
            assertTrue("The live Library was no longer in front before hinge READY",
                before.window.sameLiveView(currentWindow()) && bool(activeLibrary()));
            requireOffline();
            status("A5_HINGE_READY:" + runId);
            awaitFoldAcknowledgment(ack, runId);
            requireOffline();
            Frame after = observeLibrary(); // Do not click a tab, restart, reimport, or reopen.
            JSONObject afterPng = capture(run.resolve("after.png"), after);
            assertTrue("The live Library was no longer in front at the final readback",
                after.window.sameLiveView(currentWindow()) && bool(activeLibrary()));
            requireOffline();

            boolean images = beforePng.getString("status").equals("CAPTURED")
                && afterPng.getString("status").equals("CAPTURED");
            Path report = run.resolve("receipt.json");
            JSONObject receipt = new JSONObject()
                .put("runId", runId).put("sourceCommit", source)
                .put("continuityResult", "PASS").put("fixture", "isolated-owned-avd")
                .put("scope", "same live foreground Library/Bookmarks; no second launch/import")
                .put("postureEvidence", "operator-observed state; exact nonce ACK required")
                .put("operatorFromState", 3).put("operatorToState", 1)
                .put("sameProcess", before.window.pid == after.window.pid)
                .put("sameActivity", before.window.activity == after.window.activity)
                .put("geometryChanged", !before.window.sameGeometry(after.window)
                    || before.dom.getInt("width") != after.dom.getInt("width")
                    || before.dom.getInt("height") != after.dom.getInt("height"))
                .put("before", before.toJson().put("png", beforePng))
                .put("after", after.toJson().put("png", afterPng))
                .put("nativePngStatus", images ? "CAPTURED" : "UNAVAILABLE")
                .put("assertedTitles", new JSONArray(TITLES)).put("bookmarkCount", TITLES.length);
            Files.write(report, receipt.toString(2).getBytes(StandardCharsets.UTF_8),
                StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE);
            status("A5_HINGE_RESULT:" + runId + ":" + sha256(report));
        } finally {
            Files.deleteIfExists(ack);
            // Leave this exact foreground view intact for the sole operator's readback.
        }
    }

    private void openEmptyLibrary() throws Exception {
        awaitTrue("Local app navigation never appeared", visible(SKIP) + "||" + visible(SETTINGS));
        if (bool(visible(SKIP))) tap(SKIP);
        tap(SETTINGS);
        awaitTrue("The installed app does not show its real native SQLite driver",
            "(document.querySelector(" + q(NATIVE_STORAGE) + ")?.textContent.includes('capacitor-sqlite')===true)||" + visible(SKIP));
        if (bool(visible(SKIP))) tap(SKIP);
        awaitTrue("The disposable profile did not complete real SQLite onboarding",
            "document.querySelector(" + q(NATIVE_STORAGE) + ")?.textContent.includes('capacitor-sqlite')===true&&!document.querySelector(" + q(SKIP) + ")");
        tap(LIBRARY);
        tap(BOOKMARKS);
        awaitTrue("A fresh synthetic bookmark pane is required; no dataset will be cleared",
            activeLibrary() + "&&!document.querySelector(" + q(CACHE_CONTROL) + ")&&document.querySelectorAll('main article h3').length===0");
    }

    private void importThreeBookmarks(String runId) throws Exception {
        tap(SETTINGS);
        awaitTrue("The one production Settings backup input was not ready",
            "document.querySelectorAll(" + q(FILE_INPUT) + ").length===1");
        JSONArray records = new JSONArray();
        for (int i = 0; i < TITLES.length; i++) {
            records.put(new JSONObject().put("id", "w5-hinge-" + runId + "-" + i)
                .put("url", "https://w5-hinge.example.test/" + runId + "/item-" + i)
                .put("title", TITLES[i]).put("platform", "W5 isolated fixture")
                .put("created_at", "2026-04-02T11:00:00.000Z"));
        }
        String backup = new JSONObject().put("format", "glassnews-backup").put("schemaVersion", 4)
            .put("data", new JSONObject().put("bookmarks", records)).toString();
        assertTrue("The ordinary Settings file input did not accept the one synthetic selection",
            bool("(()=>{const e=document.querySelector(" + q(FILE_INPUT) + ");"
                + "if(!e||e.disabled||typeof DataTransfer!=='function')return false;"
                + "const d=new DataTransfer();d.items.add(new File([" + q(backup)
                + "],'a5-hinge-synthetic.json',{type:'application/json'}));e.files=d.files;"
                + "e.dispatchEvent(new Event('change',{bubbles:true}));return true;})()"));
    }

    private Frame observeLibrary() throws Exception {
        long until = SystemClock.uptimeMillis() + UI_DEADLINE_MS;
        String titles = new JSONArray(TITLES).toString();
        String script = "(()=>{const titles=" + titles
            + ";const rows=[...document.querySelectorAll('main article h3')];"
            + "const exact=rows.length===titles.length&&titles.every(t=>rows.filter(e=>e.textContent.trim()===t).length===1);"
            + "if(!(" + activeLibrary() + ")||!exact||document.querySelector('.gn-mobile-toast[role=status]'))return null;"
            + "if(document.readyState!=='complete'||document.fonts?.status==='loading')return null;"
            + "const w=innerWidth,h=innerHeight;if(w<=0||h<=0||document.documentElement.scrollWidth>w+2)return null;"
            + "const buttons=rows.map(e=>e.closest('button'));"
            + "if(!buttons.every(b=>b&&!b.disabled))return null;"
            + "const limits=rows.map(e=>e.getBoundingClientRect());"
            + "if(!limits.every(r=>r.width>0&&r.height>0&&r.left>=-1&&r.right<=w+1))return null;"
            + "const inView=buttons.filter(b=>{const r=b.getBoundingClientRect();const x=(r.left+r.right)/2,y=(r.top+r.bottom)/2;"
            + "return y>=0&&y<h&&b.contains(document.elementFromPoint(x,y));}).length;"
            + "if(inView===0)return null;"
            + "return {page:'library/bookmarks',width:w,height:h,wide:!!document.querySelector("
            + q(tid("mobile-adaptive-wide")) + "),bookmarks:rows.length,visibleControls:inView};})()";
        while (SystemClock.uptimeMillis() < until) {
            Window window = currentWindow();
            Object sampled = evaluate(window, script);
            Window confirmed = currentWindow();
            if (sampled instanceof JSONObject && window != null && window.sameLiveView(confirmed)) {
                return new Frame(confirmed, (JSONObject) sampled);
            }
            SystemClock.sleep(125);
        }
        throw new AssertionError("Expected the foreground Library/Bookmarks, its three exact controls and a usable layout without re-navigation");
    }

    private void requireOffline() {
        ConnectivityManager manager = target.getSystemService(ConnectivityManager.class);
        assertNotNull("No reliable guest connectivity state", manager);
        assertTrue("This continuity case does not permit an active app network", manager.getActiveNetwork() == null);
    }

    private static String activeLibrary() {
        return "(!!document.querySelector(" + q(LIBRARY + "[aria-current='page']")
            + ")&&document.querySelector(" + q(BOOKMARKS) + ")?.classList.contains('bg-[var(--ink)]')===true)";
    }

    private void tap(String selector) throws Exception {
        awaitTrue("The real app control did not accept focus and activation: " + selector,
            "(()=>{const e=document.querySelector(" + q(selector) + ");if(!e||e.disabled)return false;"
                + "e.scrollIntoView({block:'center',inline:'nearest'});const r=e.getBoundingClientRect();"
                + "if(!e.contains(document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2)))return false;"
                + "e.click();return true;})()");
    }

    private void awaitTrue(String reason, String expression) throws Exception {
        long until = SystemClock.uptimeMillis() + UI_DEADLINE_MS;
        while (SystemClock.uptimeMillis() < until) {
            if (bool(expression)) return;
            SystemClock.sleep(125);
        }
        throw new AssertionError(reason);
    }

    private boolean bool(String expression) throws Exception {
        return Boolean.TRUE.equals(evaluate(currentWindow(), "Boolean(" + expression + ")"));
    }

    private Window currentWindow() {
        AtomicReference<Window> result = new AtomicReference<>();
        runner.runOnMainSync(() -> {
            for (Activity item : ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED)) {
                if (!(item instanceof MainActivity) || item.isFinishing() || item.isDestroyed() || !item.hasWindowFocus()) continue;
                MainActivity activity = (MainActivity) item;
                WebView web = activity.getBridge() == null ? null : activity.getBridge().getWebView();
                if (web != null && web.isShown() && web.getWidth() > 0 && web.getHeight() > 0 && isLocal(web.getUrl())) {
                    if (result.get() != null) { result.set(null); return; }
                    result.set(new Window(activity, web));
                }
            }
        });
        return result.get();
    }

    private Object evaluate(Window window, String script) throws Exception {
        if (window == null) return null;
        AtomicReference<String> result = new AtomicReference<>();
        CountDownLatch returned = new CountDownLatch(1);
        runner.runOnMainSync(() -> {
            if (!window.activity.hasWindowFocus() || window.activity.isDestroyed() || !isLocal(window.web.getUrl())) {
                returned.countDown();
                return;
            }
            window.web.evaluateJavascript(script, value -> { result.set(value); returned.countDown(); });
        });
        if (!returned.await(1, TimeUnit.SECONDS) || result.get() == null) return null;
        return new JSONTokener(result.get()).nextValue();
    }

    private static boolean isLocal(String url) {
        if (url == null) return false;
        Uri uri = Uri.parse(url);
        return "localhost".equals(uri.getHost()) && uri.getPort() == -1 && uri.getUserInfo() == null
            && ("https".equals(uri.getScheme()) || "http".equals(uri.getScheme()));
    }

    private static void awaitFoldAcknowledgment(Path ack, String runId) throws Exception {
        long until = SystemClock.uptimeMillis() + ACK_DEADLINE_MS;
        while (SystemClock.uptimeMillis() < until) {
            if (Files.exists(ack)) {
                assertTrue("ACK must be one atomically written, tiny private regular file",
                    !Files.isSymbolicLink(ack) && Files.isRegularFile(ack) && Files.size(ack) <= 64);
                byte[] bytes = Files.readAllBytes(ack);
                assertEquals("The operator did not acknowledge this exact owned 3-to-1 fold",
                    "A5_HINGE_ACK:" + runId + ":1", new String(bytes, StandardCharsets.US_ASCII));
                Files.delete(ack);
                return;
            }
            SystemClock.sleep(100);
        }
        throw new AssertionError("No exact fold ACK arrived; visual continuity is not proven");
    }

    private JSONObject capture(Path path, Frame frame) throws Exception {
        Bitmap image;
        try { image = runner.getUiAutomation().takeScreenshot(); }
        catch (RuntimeException unavailable) { return pngUnavailable("OS_CAPTURE_UNAVAILABLE"); }
        if (image == null) return pngUnavailable("OS_CAPTURE_UNAVAILABLE");
        try {
            if (!frame.window.sameLiveView(currentWindow())) return pngUnavailable("FOREGROUND_CHANGED_DURING_CAPTURE");
            Window w = frame.window;
            if (w.x < 0 || w.y < 0 || w.x + w.width > image.getWidth() || w.y + w.height > image.getHeight()) {
                return pngUnavailable("OS_FRAME_HAS_NO_FULL_APP_CROP");
            }
            Set<Integer> colors = new HashSet<>();
            for (int y = w.y + 3; y < w.y + w.height && colors.size() < 24; y += Math.max(3, w.height / 100)) {
                for (int x = w.x + 3; x < w.x + w.width && colors.size() < 24; x += Math.max(3, w.width / 100)) {
                    colors.add(image.getPixel(x, y));
                }
            }
            if (colors.size() < 24) return pngUnavailable("BLANK_OR_INCOMPLETE_APP_CROP");
            try (OutputStream stream = Files.newOutputStream(path, StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE)) {
                if (!image.compress(Bitmap.CompressFormat.PNG, 100, stream)) throw new IOException("No native PNG bytes");
            } catch (IOException noPng) {
                Files.deleteIfExists(path);
                return pngUnavailable("PNG_WRITE_FAILED");
            }
            return new JSONObject().put("status", "CAPTURED").put("file", path.getFileName().toString())
                .put("width", image.getWidth()).put("height", image.getHeight()).put("bytes", Files.size(path))
                .put("sha256", sha256(path)).put("source", "UiAutomation.takeScreenshot; unchanged full screen");
        } finally { image.recycle(); }
    }

    private static JSONObject pngUnavailable(String reason) throws Exception {
        return new JSONObject().put("status", "UNAVAILABLE").put("reason", reason);
    }

    private static String sha256(Path path) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] block = new byte[8192];
        try (InputStream stream = Files.newInputStream(path)) {
            int count;
            while ((count = stream.read(block)) != -1) digest.update(block, 0, count);
        }
        StringBuilder hex = new StringBuilder(64);
        for (byte b : digest.digest()) hex.append(String.format(Locale.ROOT, "%02x", b & 255));
        return hex.toString();
    }

    private void status(String value) {
        Bundle payload = new Bundle();
        payload.putString("a5Hinge", value);
        runner.sendStatus(2, payload);
    }

    private static String tid(String id) { return "[data-testid='" + id + "']"; }
    private static String q(String s) { return JSONObject.quote(s); }
    private static String visible(String s) { return "(!!document.querySelector(" + q(s) + ")?.getClientRects().length)"; }

    private static final class Frame {
        final Window window;
        final JSONObject dom;

        Frame(Window window, JSONObject dom) { this.window = window; this.dom = dom; }

        JSONObject toJson() throws Exception {
            return new JSONObject().put("dom", dom).put("window", window.toJson()).put("foreground", true);
        }
    }

    private static final class Window {
        final MainActivity activity;
        final WebView web;
        final int x, y, width, height, orientation, densityDpi, pid;

        Window(MainActivity activity, WebView web) {
            this.activity = activity; this.web = web;
            int[] xy = new int[2];
            web.getLocationOnScreen(xy);
            x = xy[0]; y = xy[1]; width = web.getWidth(); height = web.getHeight();
            Configuration config = activity.getResources().getConfiguration();
            orientation = config.orientation; densityDpi = config.densityDpi; pid = Process.myPid();
        }

        boolean sameGeometry(Window other) {
            return x == other.x && y == other.y && width == other.width && height == other.height
                && orientation == other.orientation && densityDpi == other.densityDpi;
        }

        boolean sameLiveView(Window other) {
            return other != null && activity == other.activity && web == other.web && pid == other.pid && sameGeometry(other);
        }

        JSONObject toJson() throws Exception {
            return new JSONObject().put("x", x).put("y", y).put("width", width).put("height", height)
                .put("orientation", orientation).put("densityDpi", densityDpi).put("pid", pid);
        }
    }
}

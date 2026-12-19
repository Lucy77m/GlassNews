package com.glassnews.app.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.app.Instrumentation;
import android.app.UiAutomation;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Point;
import android.net.ConnectivityManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.webkit.WebView;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.getcapacitor.Bridge;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;
import org.junit.Assume;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Separate, opt-in A5/W5 device gate. This source ships only in the Android test APK. */
@RunWith(AndroidJUnit4.class)
public final class GlassNewsMobileVisualMatrixTest {
    private static final String[] LOCALES = {"zh-CN", "en-US", "ja-JP", "ko-KR"};
    private static final String[] PAPERS = {"studio-white", "ivory-carbon", "newsprint-burgundy", "stone-pine", "charcoal-ink"};
    private static final String[] CANVAS = {"#f3f4f6", "#f2efe9", "#f3eae1", "#edefec", "#131312"};
    private static final String[] PRIVACY_HEADINGS = {
        "默认保存在这台设备", "Stored on this device by default", "既定では端末内に保存", "기본적으로 이 기기에 저장",
    };
    private static final String[] SAMPLE_TITLES = {
        "[W5 fixture] 雨后步道观察",
        "[W5 fixture] 池の水位を調べる",
        "[W5 fixture] 학교 정원 관찰 일지",
    };
    private static final String PRIVACY = "[data-testid=\"mobile-privacy-view\"]";
    private static final String BACK = "header button";
    private static final String FOLLOW_DARK = ".gn-mobile-card:has([data-testid=\"paper-theme-studio-white\"]) button[role=\"switch\"]";

    private final Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();
    private final JSONArray screenshots = new JSONArray();
    private Context target;
    private MainActivity activity;
    private WebView web;
    private UiAutomation automation;
    private File output;
    private String shape;
    private String runId;
    private String companion;
    private boolean operatorPng;
    private boolean tabletPaperProbe;
    private boolean paperProbeUsed;
    private boolean paperProbeActive;

    @Test
    public void capturesActualAndroidScreensFromSettings() throws Exception {
        Bundle arguments = InstrumentationRegistry.getArguments();
        runId = arguments.getString("a5RunId", "");
        // Broad connectedDebugAndroidTest is not permission to inspect a physical device.
        // The visual gate must be selected separately and must carry the operator's receipt.
        Assume.assumeTrue("Select the isolated A5 visual gate with a5RunId and a5Shape", !runId.isEmpty());
        assertTrue("Malformed run identifier", runId.matches("[0-9a-f]{32}"));
        String revision = arguments.getString("a5SourceCommit", "");
        assertTrue("Expected a pinned 40-hex mobile source revision", revision.matches("[0-9a-f]{40}"));
        shape = arguments.getString("a5Shape", "");
        String mode = arguments.getString("a5VisualMode", "matrix");
        String posture = arguments.getString("a5Posture", "");
        companion = arguments.getString("a5VisualCompanion", "library");
        String captureMode = arguments.getString("a5CaptureMode", "uiautomation");
        assertTrue("Unexpected screenshot capture mode", Arrays.asList("uiautomation", "operator-png").contains(captureMode));
        operatorPng = "operator-png".equals(captureMode);
        String tabletProbeMode = arguments.getString("a5TabletPaperProbe", "0");
        assertTrue("Unexpected tablet paper diagnostic selection", "0".equals(tabletProbeMode) || "1".equals(tabletProbeMode));
        tabletPaperProbe = "1".equals(tabletProbeMode);
        assertTrue("Paper input probe applies only to the original tablet matrix path",
            !tabletPaperProbe || ("tablet".equals(shape) && "matrix".equals(mode) && !operatorPng));
        assertTrue("Operator capture only targets the approved modern emulator runtime", !operatorPng || Build.VERSION.SDK_INT >= 33);
        assertTrue("Expected an explicit emulator shape", Arrays.asList("phone", "tablet", "fold").contains(shape));
        assertTrue("Invalid visual mode", Arrays.asList("matrix", "rotate", "posture").contains(mode));
        assertTrue("A matrix requires the actual phone or tablet AVD", !"matrix".equals(mode) || !"fold".equals(shape));
        assertTrue("Expected an operator-verified fold posture", "posture".equals(mode)
            ? "fold".equals(shape) && Arrays.asList("folded", "unfolded").contains(posture)
            : posture.isEmpty());
        assertTrue("Invalid companion content selector", Arrays.asList("library", "hot").contains(companion));

        target = instrumentation.getTargetContext();
        assertEquals("com.glassnews.app.mobile", target.getPackageName());
        assertTrue("Only the debuggable isolated test installation may run this gate",
            (target.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        // The host operator additionally verifies AVD name, private port, serial, ownership and boot.
        assertTrue("Expected the emulator virtual hardware", Arrays.asList("ranchu", "goldfish").contains(Build.HARDWARE));
        assertTrue("Expected the dedicated x86_64 emulator image", Arrays.asList(Build.SUPPORTED_ABIS).contains("x86_64"));
        assertOffline();

        output = new File(new File(target.getFilesDir(), "a5"), runId).getCanonicalFile();
        File parent = new File(target.getFilesDir(), "a5").getCanonicalFile();
        assertEquals("Proof output must be below the app-private test folder", parent, output.getParentFile());
        assertFalse("Never overwrite a previous visual receipt", output.exists());
        assertTrue("Could not create the unique visual run folder", output.mkdirs());
        status("A5_VISUAL_START:" + runId + ":" + shape + ":" + mode);
        try {
            start(!operatorPng || "rotate".equals(mode));
            finishOnboarding();
            tapTestId("mobile-tab-settings");
            await("paper controls", () -> visibleTestId("paper-theme-studio-white"));
            if (evalBoolean("(()=>{const b=document.querySelector(" + quote(FOLLOW_DARK) +
                ");return b?.getAttribute('aria-checked')==='true'})()")) {
                tap(FOLLOW_DARK);
                await("manual paper override", () -> evalBoolean("(()=>{const b=document.querySelector(" +
                    quote(FOLLOW_DARK) + ");return b?.getAttribute('aria-checked')==='false'})()"));
            }

            if (!"rotate".equals(mode) && "library".equals(companion)) seedThroughBackupInput();

            if ("matrix".equals(mode)) {
                requireMatrixShape();
                for (int locale = 0; locale < LOCALES.length; locale++) {
                    tapTestId("locale-btn-" + LOCALES[locale]);
                    final String selected = LOCALES[locale];
                    await("applied locale " + selected, () -> evalBoolean("document.documentElement.lang===" + quote(selected)));
                    for (int paper = 0; paper < PAPERS.length; paper++) {
                        selectPaper(paper);
                        captureCell(locale, paper, shape + "--" + selected + "--" + PAPERS[paper], "");
                    }
                }
                assertEquals("Twenty settings combinations, each with two real views", 40, screenshots.length());
            } else {
                tapTestId("locale-btn-en-US");
                await("English visual controls", () -> evalBoolean("document.documentElement.lang==='en-US'"));
                selectPaper(4);
                if ("rotate".equals(mode)) measureRotation(1, 4);
                else {
                    captureCell(1, 4, "fold--" + posture + "--en-US--charcoal-ink", posture);
                    assertEquals(2, screenshots.length());
                }
            }
            JSONObject report = new JSONObject()
                .put("schema", 1).put("outcome", "PASS").put("runId", runId).put("sourceCommit", revision)
                .put("shape", shape).put("mode", mode).put("operatorPosture", posture)
                .put("deviceClass", "Android emulator; not physical hardware")
                .put("androidApi", Build.VERSION.SDK_INT).put("androidRelease", Build.VERSION.RELEASE)
                .put("hardware", Build.HARDWARE).put("activeNetwork", "ABSENT")
                .put("appId", target.getPackageName())
                .put("companionFixture", "rotate".equals(mode) ? "none" : "library".equals(companion)
                    ? "fixed synthetic Backup v4 submitted at the production Settings file input; no system picker, no direct DB write"
                    : "explicit offline Hot empty-state companion; no imported news")
                .put("postureLimits", "Fold labels come from the operator's verified emulator-state log; distinct runs do not prove state continuity.")
                .put("captureMode", operatorPng ? "operator-png" : "uiautomation")
                .put("captureMethod", operatorPng ? "Emulator host console screenrecord screenshot, entire Android display"
                    : "UiAutomation.takeScreenshot, entire Android display")
                .put("uiAutomationScreenshot", operatorPng ? "NOT_RUN" : "PASS")
                .put("tabletPaperProbe", tabletPaperProbe ? "TRUSTED_IVORY_TARGET_CHECKED" : "NOT_RUN")
                .put("screenshots", screenshots);
            File receipt = writeJson("receipt.json", report);
            status("A5_VISUAL_PASS:" + runId + ":" + screenshots.length() + ":" + sha256(receipt));
        } catch (Exception | AssertionError failed) {
            // No partial run is allowed to look like a completed matrix.
            writeJson("failure.json", new JSONObject().put("runId", runId).put("outcome", "FAIL")
                .put("completedScreenshots", screenshots.length()).put("type", failed.getClass().getSimpleName()));
            throw failed;
        } finally {
            if (activity != null) {
                instrumentation.runOnMainSync(activity::finish);
                instrumentation.waitForIdleSync();
            }
        }
    }

    private void start(boolean needsUiAutomation) throws Exception {
        Intent intent = new Intent(target, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        activity = (MainActivity) instrumentation.startActivitySync(intent);
        assertNotNull(activity);
        if (needsUiAutomation) {
            automation = instrumentation.getUiAutomation();
            assertNotNull("Android UiAutomation required for direct capture or real rotation is unavailable", automation);
        }
        await("own packaged WebView", () -> {
            AtomicReference<WebView> reference = new AtomicReference<>();
            AtomicReference<String> url = new AtomicReference<>();
            instrumentation.runOnMainSync(() -> {
                Bridge bridge = activity.getBridge();
                WebView current = bridge != null ? bridge.getWebView() : null;
                reference.set(current);
                if (current != null) url.set(current.getUrl());
            });
            if (reference.get() == null || url.get() == null) return false;
            Uri page = Uri.parse(url.get());
            return "localhost".equalsIgnoreCase(page.getHost())
                && ("https".equals(page.getScheme()) || "http".equals(page.getScheme()))
                && (web = reference.get()) != null
                && evalBoolean("document.querySelector('#root .gn-mobile-shell')!==null");
        });
    }

    private void finishOnboarding() throws Exception {
        await("onboarding or the Hot tab", () -> visibleTestId("onboarding-skip") || visibleTestId("mobile-tab-hot"));
        boolean skipped = false;
        // The repository may resolve after the first shell paint; do not click through a modal.
        long deadline = SystemClock.uptimeMillis() + 1_000;
        while (SystemClock.uptimeMillis() <= deadline) {
            if (visibleTestId("onboarding-skip")) {
                tapTestId("onboarding-skip");
                skipped = true;
                break;
            }
            SystemClock.sleep(60);
        }
        if (skipped) await("onboarding dismissed", () -> !visibleTestId("onboarding-skip"));
        await("app navigation", () -> visibleTestId("mobile-tab-hot") && !visibleTestId("onboarding-skip"));
    }

    private void selectPaper(int index) throws Exception {
        String paper = PAPERS[index];
        boolean probe = tabletPaperProbe && !paperProbeUsed && "ivory-carbon".equals(paper);
        if (probe) {
            paperProbeUsed = true;
            assertTrue("Could not arm the bounded tablet pointer probe", evalBoolean(GlassNewsMobileTabletPaperProbe.INSTALL));
            paperProbeActive = true;
        }
        boolean accepted = false;
        try {
            if (probe) emitPaperProbe("before", readPaperProbe());
            tapTestId("paper-theme-" + paper);
            if (probe) emitPaperProbe("returned", readPaperProbe());
            await("applied paper " + paper, () -> evalBoolean("document.documentElement.dataset.paper===" + quote(paper)
                + "&&getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim().toLowerCase()===" + quote(CANVAS[index])));
            if (probe) {
                JSONObject proof = readPaperProbe();
                assertTrue("The actual tablet event was not exactly one trusted ivory-button click",
                    proof.getInt("trustedClicks") == 1 && proof.getInt("blocked") == 0 && proof.getInt("dropped") == 0
                    && proof.getInt("targetCount") == 1 && proof.getBoolean("inListPane")
                    && "true".equals(proof.getString("ariaPressed")));
            }
            accepted = true;
        } finally {
            if (probe) {
                try {
                    emitPaperProbe("final", readPaperProbe().put("accepted", accepted));
                } catch (Exception | AssertionError unavailable) {
                    emitPaperProbe("final", new JSONObject().put("accepted", false).put("measurementUnavailable", true));
                    if (accepted) throw unavailable;
                } finally {
                    try {
                        eval(GlassNewsMobileTabletPaperProbe.DISPOSE);
                    } catch (Exception | AssertionError unsafeCallbackLifetime) {
                        if (accepted) throw unsafeCallbackLifetime;
                    } finally {
                        paperProbeActive = false;
                    }
                }
            }
        }
    }

    private JSONObject readPaperProbe() throws Exception {
        Object snapshot = eval(GlassNewsMobileTabletPaperProbe.READ);
        assertTrue("The diagnostic snapshot was unavailable", snapshot instanceof JSONObject);
        return (JSONObject) snapshot;
    }

    private void emitPaperProbe(String phase, JSONObject values) {
        assertTrue("Unbounded tablet paper probe", values.toString().length() <= 4096);
        status("A5_TABLET_PAPER_PROBE:" + runId + ":" + phase + ":" + values);
    }

    /** Uses the installed app's existing file-input handler and real local backup transaction. */
    private void seedThroughBackupInput() throws Exception {
        tapTestId("mobile-tab-library");
        tapTestId("library-seg-bookmarks");
        await("fresh empty bookmarks", () -> visibleTestId("library-seg-bookmarks")
            && evalBoolean("document.querySelector('[data-testid=\"library-seg-bookmarks\"]')?.classList.contains('bg-[var(--ink)]')===true"));
        assertFalse("Not a fresh synthetic profile: bookmarks already existed", visibleTestId("library-cache-bookmarks-btn"));
        tapTestId("mobile-tab-settings");
        await("current settings Backup v4 input", () -> evalBoolean(
            "document.querySelectorAll('input[type=\"file\"][accept=\".json,application/json\"]').length===1"));
        JSONArray records = new JSONArray();
        for (int i = 0; i < SAMPLE_TITLES.length; i++) {
            records.put(new JSONObject()
                .put("id", "w5-visual-" + i).put("title", SAMPLE_TITLES[i]).put("platform", "W5 fixture")
                .put("url", "https://w5-visual.example.test/sample-" + i)
                .put("created_at", "2026-04-02T11:00:00.000Z"));
        }
        String json = new JSONObject().put("format", "glassnews-backup").put("schemaVersion", 4)
            .put("data", new JSONObject().put("bookmarks", records)).toString();
        assertTrue("Synthetic file could not be submitted at the existing file input",
            evalBoolean("(()=>{const el=document.querySelector('input[type=\"file\"][accept=\".json,application/json\"]');"
                + "if(!el||typeof DataTransfer!=='function')return false;const dt=new DataTransfer();"
                + "dt.items.add(new File([" + quote(json) + "],'glassnews-w5-visual-fixture.json',{type:'application/json'}));"
                + "el.files=dt.files;el.dispatchEvent(new Event('change',{bubbles:true}));return true;})()"));
        tapTestId("mobile-tab-library");
        tapTestId("library-seg-bookmarks");
        await("fixed imported visible library heading", this::hasVisibleLibraryFixture);
        tapTestId("mobile-tab-settings");
    }

    private boolean hasVisibleLibraryFixture() throws Exception {
        return evalBoolean("(()=>{const rows=[...document.querySelectorAll('main article h3')];"
            + "return rows.length===" + SAMPLE_TITLES.length + "&&rows.some(h=>h.textContent.trim()==="
            + quote(SAMPLE_TITLES[0]) + ")&&rows.every(h=>h.textContent.trim().startsWith('[W5 fixture]')&&h.getClientRects().length>0);})()");
    }

    private void captureCell(int locale, int paper, String prefix, String posture) throws Exception {
        tapTestId("mobile-settings-open-privacy");
        awaitPrivacy(locale);
        capture(prefix + "--privacy", locale, paper, "privacy", posture);
        tap(BACK);
        await("settings restored after Privacy", () -> visibleTestId("mobile-settings-open-privacy"));
        if ("library".equals(companion)) {
            tapTestId("mobile-tab-library");
            tapTestId("library-seg-bookmarks");
            await("fixed imported visible library heading", this::hasVisibleLibraryFixture);
            capture(prefix + "--library", locale, paper, "library", posture);
        } else {
            tapTestId("mobile-tab-hot");
            await("visible offline Hot empty state", () -> visibleTestId("mobile-empty-state"));
            capture(prefix + "--hot", locale, paper, "hot", posture);
        }
        tapTestId("mobile-tab-settings");
        await("settings available for next case", () -> visibleTestId("paper-theme-studio-white"));
    }

    private void awaitPrivacy(int locale) throws Exception {
        await("localized non-empty Privacy view", () -> evalBoolean("(()=>{const v=document.querySelector(" + quote(PRIVACY)
            + ");return !!v&&v.getClientRects().length>0&&v.querySelector('h2')?.textContent.trim()==="
            + quote(PRIVACY_HEADINGS[locale]) + "&&v.querySelectorAll('[data-permission]').length===7;})()"));
    }

    @SuppressWarnings("deprecation")
    private void measureRotation(int locale, int paper) throws Exception {
        tapTestId("mobile-settings-open-privacy");
        awaitPrivacy(locale);
        ViewState initialView = physical();
        JSONObject initialLayout = layout();
        capture(shape + "--rotate--before", locale, paper, "privacy", "");
        int turned = (initialView.rotation + 1) % 4;
        try {
            assertTrue("UiAutomation did not accept an actual Android rotation", automation.setRotation(turned));
            await("rotated Android Activity and renderer", () -> {
                ViewState view = physical();
                JSONObject css = layout();
                return view.rotation == turned && view.orientation != initialView.orientation
                    && view.width != initialView.width && css.optInt("viewportWidth") != initialLayout.optInt("viewportWidth");
            });
            awaitPrivacy(locale);
            capture(shape + "--rotate--turned", locale, paper, "privacy", "");
            assertTrue("UiAutomation did not restore the original orientation", automation.setRotation(initialView.rotation));
            await("restored Android Activity and renderer", () -> {
                ViewState view = physical();
                return view.rotation == initialView.rotation && view.orientation == initialView.orientation
                    && view.width == initialView.width && layout().optInt("viewportWidth") == initialLayout.optInt("viewportWidth");
            });
            awaitPrivacy(locale);
            capture(shape + "--rotate--restored", locale, paper, "privacy", "");
            assertEquals(3, screenshots.length());
        } finally {
            automation.setRotation(initialView.rotation);
            automation.setRotation(UiAutomation.ROTATION_UNFREEZE);
        }
    }

    private void requireMatrixShape() throws Exception {
        int width = layout().getInt("viewportWidth");
        assertTrue("The actual CSS viewport does not match the selected AVD role", "tablet".equals(shape) ? width >= 768 : width < 768);
    }

    private JSONObject layout() throws Exception {
        Object observed = eval("(()=>{const html=document.documentElement, root=document.querySelector('#root .gn-mobile-shell');"
            + "const delta=e=>e?e.scrollWidth-e.clientWidth:0;const text=(selector)=>{const e=document.querySelector(selector);return !!e&&e.getClientRects().length>0&&e.innerText.trim().length>0};"
            + "const privacy=document.querySelector(" + quote(PRIVACY) + ");const perms=privacy?[...privacy.querySelectorAll('[data-permission]')]:[];"
            + "return {localOrigin:location.origin,locale:html.lang,paper:html.dataset.paper,canvas:getComputedStyle(html).getPropertyValue('--canvas').trim().toLowerCase(),"
            + "viewportWidth:Math.floor(innerWidth),viewportHeight:Math.floor(innerHeight),pixelRatio:devicePixelRatio,wide:!!document.querySelector('[data-testid=\"mobile-adaptive-wide\"]'),"
            + "rootWidth:html.clientWidth,rootScrollWidth:html.scrollWidth,mainWidth:document.querySelector('main')?.clientWidth||0,"
            + "overflow:Math.max(delta(html),delta(root),delta(document.querySelector('main')),delta(document.querySelector('.gn-adaptive-list')),delta(document.querySelector('.gn-adaptive-detail'))),"
            + "privacy:text(" + quote(PRIVACY) + "),hot:text('[data-testid=\"mobile-empty-state\"]'),"
            + "permissions:perms.map(e=>e.dataset.permission),permissionNameMin:perms.length?Math.min(...perms.map(e=>parseFloat(getComputedStyle(e.querySelector('code')).fontSize))):null,"
            + "fontsSettled:!document.fonts||document.fonts.status==='loaded',"
            + "transientNoticeAbsent:document.querySelector('.gn-mobile-toast[role=\"status\"]')===null};})()");
        assertTrue("Expected a structured local DOM snapshot", observed instanceof JSONObject);
        return (JSONObject) observed;
    }

    private void capture(String stem, int locale, int paper, String surface, String posture) throws Exception {
        assertOffline();
        assertTrue("Invalid screenshot stem", stem.matches("[A-Za-z0-9-]{1,100}"));
        frameVisibleContent(surface);
        // A real successful synthetic import may still cover the next screen with its toast.
        // Let the application remove it on its own timer; never hide, dismiss, or edit the overlay.
        await("synthetic setup toast to expire naturally", this::noTransientVisualNotice);
        await("local fonts settled", () -> layout().optBoolean("fontsSettled"));
        instrumentation.waitForIdleSync();
        SystemClock.sleep(120); // Give the actual Android compositor a paint after the last control event.
        JSONObject css = layout();
        assertTrue("A transient setup toast must not obscure the baseline frame", css.getBoolean("transientNoticeAbsent"));
        assertTrue("Snapshot left the installed local WebView", Arrays.asList("https://localhost", "http://localhost").contains(css.getString("localOrigin")));
        assertEquals("Wrong displayed locale", LOCALES[locale], css.getString("locale"));
        assertEquals("Wrong displayed paper", PAPERS[paper], css.getString("paper"));
        assertEquals("Wrong effective canvas color", CANVAS[paper], css.getString("canvas"));
        assertEquals("Adaptive layout must reflect actual viewport", css.getInt("viewportWidth") >= 768, css.getBoolean("wide"));
        assertTrue("App gained horizontal overflow", css.getInt("overflow") <= 1);
        if ("privacy".equals(surface)) {
            awaitPrivacy(locale);
            assertTrue("Privacy content is not rendered", css.getBoolean("privacy"));
            JSONArray expected = new JSONArray(Arrays.asList(
                "INTERNET", "ACCESS_NETWORK_STATE", "FOREGROUND_SERVICE",
                "FOREGROUND_SERVICE_MEDIA_PLAYBACK", "POST_NOTIFICATIONS", "RECEIVE_BOOT_COMPLETED", "ACCESS_LOCAL_NETWORK"));
            assertEquals(expected.toString(), css.getJSONArray("permissions").toString());
            assertTrue("A rendered permission name is smaller than 12 CSS px", css.getDouble("permissionNameMin") >= 12.0);
            css.put("contentRows", 7);
        } else if ("library".equals(surface)) {
            assertTrue("Expected the non-empty synthetic saved articles list", hasVisibleLibraryFixture());
            css.put("contentRows", SAMPLE_TITLES.length);
        } else {
            assertEquals("hot", surface);
            assertTrue("Expected the explicit Hot offline empty state", css.getBoolean("hot"));
            css.put("contentRows", 0);
        }

        ViewState window = physical();
        assertTrue("App WebView is not in the focused foreground", window.focused);
        if (operatorPng) {
            captureThroughOperator(stem, surface, posture, css, window);
            return;
        }
        Bitmap image = automation.takeScreenshot();
        assertNotNull("The Android compositor did not provide a screenshot", image);
        try {
            int colors = distinctAppColors(image, window);
            assertTrue("Android screenshot app region is blank or uniform", colors >= 5);
            File png = new File(output, stem + ".png");
            assertFalse("No screenshot overwrite", png.exists());
            try (FileOutputStream out = new FileOutputStream(png)) {
                assertTrue("System screenshot PNG could not be encoded", image.compress(Bitmap.CompressFormat.PNG, 100, out));
                out.getFD().sync();
            }
            assertTrue("System screenshot PNG is empty", png.length() > 0);
            screenshots.put(css.put("file", png.getName()).put("sha256", sha256(png)).put("bytes", png.length())
                .put("surface", surface).put("operatorPosture", posture)
                .put("displayWidthPx", image.getWidth()).put("displayHeightPx", image.getHeight())
                .put("webViewWidthPx", window.width).put("webViewHeightPx", window.height)
                .put("orientation", window.orientation == Configuration.ORIENTATION_LANDSCAPE ? "landscape" : "portrait")
                .put("rotation", window.rotation).put("smallestWidthDp", window.smallestWidthDp)
                .put("systemFontScale", window.fontScale).put("sampledColorsInApp", colors));
        } finally {
            image.recycle();
        }
    }

    /** Explicit second capture transport for an owned emulator, not a retry/fallback of the default API. */
    private void captureThroughOperator(String stem, String surface, String posture, JSONObject css, ViewState window)
        throws Exception {
        int sequence = screenshots.length() + 1;
        String frameNonce = UUID.randomUUID().toString().replace("-", "");
        Point display = realDisplaySize();
        assertTrue("Unusable native display size", display.x > 0 && display.y > 0 && display.x <= 8192 && display.y <= 8192);
        assertTrue("The captured WebView crop must be entirely inside the real display", window.x >= 0 && window.y >= 0
            && window.width > 0 && window.height > 0 && window.x + window.width <= display.x && window.y + window.height <= display.y);
        File ack = new File(output, "operator-" + sequence + ".ack");
        assertFalse("An earlier frame cannot acknowledge this device state", ack.exists());
        Object rows = css.remove("contentRows");
        String expectedLayout = css.toString();
        css.put("contentRows", rows);
        String baseline = operatorSurfaceSignature(surface, expectedLayout);
        String geometry = window.x + "," + window.y + "," + window.width + "," + window.height;
        status("A5_VISUAL_FRAME_READY:" + runId + ":" + sequence + ":" + stem + ":"
            + display.x + "x" + display.y + ":" + geometry + ":" + frameNonce);
        long expires = SystemClock.uptimeMillis() + 28_000;
        do {
            assertOffline();
            assertTrue("Foreground app changed while the host compositor frame was pending", sameWindow(window, physical()));
            if (ack.isFile()) break;
            SystemClock.sleep(90);
        } while (SystemClock.uptimeMillis() < expires);
        assertTrue("No fresh complete host frame ACK arrived while the app was held", SystemClock.uptimeMillis() < expires
            && ack.isFile() && ack.getCanonicalFile().equals(ack) && ack.length() >= 100 && ack.length() <= 256);
        String metadata;
        try (FileInputStream input = new FileInputStream(ack)) {
            metadata = new String(input.readNBytes(257), StandardCharsets.US_ASCII);
        }
        String[] transcript = metadata.split(":", -1);
        assertTrue("Wrong or non-canonical operator capture receipt", transcript.length == 8
            && runId.equals(transcript[0]) && String.valueOf(sequence).equals(transcript[1])
            && frameNonce.equals(transcript[2]) && String.valueOf(display.x).equals(transcript[3])
            && String.valueOf(display.y).equals(transcript[4]) && transcript[5].matches("[1-9][0-9]{0,7}")
            && transcript[6].matches("[0-9a-f]{64}") && transcript[7].matches("[1-9][0-9]?"));
        long bytes = Long.parseLong(transcript[5]);
        int colors = Integer.parseInt(transcript[7]);
        assertTrue("The host frame must be bounded and show a non-blank WebView crop",
            bytes >= 45 && bytes <= 20_000_000 && colors >= 5 && colors <= 32);
        assertOffline();
        assertTrue("App foreground changed before the acknowledged PNG was accepted", sameWindow(window, physical()));
        assertEquals("Native display changed during host capture", display, realDisplaySize());
        assertTrue("Local route, locale, paper, scroll state or layout changed before the acknowledged PNG was accepted",
            baseline.equals(operatorSurfaceSignature(surface, expectedLayout)));
        screenshots.put(css.put("file", stem + ".png").put("sha256", transcript[6]).put("bytes", bytes)
            .put("surface", surface).put("operatorPosture", posture)
            .put("displayWidthPx", display.x).put("displayHeightPx", display.y)
            .put("webViewLeftPx", window.x).put("webViewTopPx", window.y)
            .put("webViewWidthPx", window.width).put("webViewHeightPx", window.height)
            .put("orientation", window.orientation == Configuration.ORIENTATION_LANDSCAPE ? "landscape" : "portrait")
            .put("rotation", window.rotation).put("smallestWidthDp", window.smallestWidthDp)
            .put("systemFontScale", window.fontScale).put("sampledColorsInApp", colors)
            .put("captureSequence", sequence).put("frameNonce", frameNonce));
        status("A5_VISUAL_FRAME_ACK:" + runId + ":" + sequence + ":" + frameNonce + ":" + transcript[6]);
    }

    @SuppressWarnings("deprecation")
    private Point realDisplaySize() {
        Point result = new Point();
        instrumentation.runOnMainSync(() -> activity.getWindowManager().getDefaultDisplay().getRealSize(result));
        return result;
    }

    private static boolean sameWindow(ViewState a, ViewState b) {
        return a.focused && b.focused && a.x == b.x && a.y == b.y && a.width == b.width && a.height == b.height
            && a.orientation == b.orientation && a.rotation == b.rotation && a.smallestWidthDp == b.smallestWidthDp
            && a.fontScale == b.fontScale;
    }

    /** Read-only snapshot: do not repair scroll/route changes during the READY/ACK interval. */
    private String operatorSurfaceSignature(String surface, String expectedLayout) throws Exception {
        String anchor;
        if ("privacy".equals(surface)) anchor = "document.querySelector('[data-testid=\"mobile-privacy-view\"] h2')";
        else if ("hot".equals(surface)) anchor = "document.querySelector('[data-testid=\"mobile-empty-state\"] p')";
        else if ("library".equals(surface)) anchor = "[...document.querySelectorAll('main article h3')].find(h=>h.textContent.trim()==="
            + quote(SAMPLE_TITLES[0]) + ")";
        else throw new IllegalArgumentException("Unknown operator frame surface");
        Object location = eval("(()=>{const e=" + anchor + ";if(!e)return null;"
            + "const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;"
            + "if(r.width<=0||r.height<=0||r.top<0||r.bottom>innerHeight||!e.contains(document.elementFromPoint(x,y)))return null;"
            + "return [r.x,r.y,r.width,r.height,scrollX,scrollY,...['main','.gn-adaptive-list','.gn-adaptive-detail']"
            + ".map(s=>document.querySelector(s)?.scrollTop??-1)];})()");
        assertTrue("Missing the same real, unobscured content in the operator frame", location instanceof JSONArray);
        JSONObject current = layout();
        assertTrue("Operator frame must remain on the installed settled WebView",
            Arrays.asList("https://localhost", "http://localhost").contains(current.getString("localOrigin"))
                && current.optBoolean("fontsSettled"));
        assertTrue("The acknowledged frame layout must match the original measured DOM", expectedLayout.equals(current.toString()));
        return current.toString() + ":" + location.toString();
    }

    private boolean noTransientVisualNotice() throws Exception {
        return evalBoolean("document.querySelector('.gn-mobile-toast[role=\"status\"]')===null");
    }

    private void frameVisibleContent(String surface) throws Exception {
        String picker;
        if ("privacy".equals(surface)) picker = "document.querySelector('[data-testid=\"mobile-privacy-view\"] h2')";
        else if ("hot".equals(surface)) picker = "document.querySelector('[data-testid=\"mobile-empty-state\"] p')";
        else if ("library".equals(surface)) picker = "[...document.querySelectorAll('main article h3')].find(h=>h.textContent.trim()===" + quote(SAMPLE_TITLES[0]) + ")";
        else throw new IllegalArgumentException("Unknown visual surface");
        final String expression = "const el=" + picker + ";if(!el)return false;";
        await("visible screenshot content on " + surface, () -> evalBoolean("(()=>{" + expression
            + "const visible=()=>{const b=el.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2;"
            + "return b.width>0&&b.height>0&&b.top>=0&&b.bottom<=innerHeight&&el.contains(document.elementFromPoint(x,y))};"
            + "if(visible())return true;el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});return visible();})()"));
    }

    private static int distinctAppColors(Bitmap bitmap, ViewState view) {
        int l = Math.max(0, view.x), t = Math.max(0, view.y);
        int r = Math.min(bitmap.getWidth(), view.x + view.width), b = Math.min(bitmap.getHeight(), view.y + view.height);
        Set<Integer> colors = new HashSet<>();
        for (int y = t + 3; y < b; y += Math.max(4, (b - t) / 90)) {
            for (int x = l + 3; x < r; x += Math.max(4, (r - l) / 90)) {
                colors.add(bitmap.getPixel(x, y));
                if (colors.size() >= 32) return colors.size();
            }
        }
        return colors.size();
    }

    private boolean visibleTestId(String id) throws Exception {
        return evalBoolean("(()=>{const e=document.querySelector(" + quote(testId(id)) +
            ");return !!e&&e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden';})()");
    }

    private void tapTestId(String id) throws Exception { tap(testId(id)); }

    private static String testId(String id) {
        if (!id.matches("[A-Za-z0-9-]{1,100}")) throw new IllegalArgumentException("Invalid test ID");
        return "[data-testid=\"" + id + "\"]";
    }

    /**
     * The DOM scroll and the Android compositor's input map need not settle in the same callback.
     * Require two matching observations within the existing tap deadline, then positively address
     * the same visible DOM node against the actual foreground WebView before sending one native tap.
     */
    private void tap(String selector) throws Exception {
        AtomicReference<JSONObject> first = new AtomicReference<>();
        AtomicReference<JSONObject> latest = new AtomicReference<>();
        AtomicReference<ViewState> latestWindow = new AtomicReference<>();
        await("stable tappable app control " + selector, () -> {
            JSONObject measured = touchGeometry(selector, latest.get() == null);
            if (measured == null) {
                latest.set(null);
                latestWindow.set(null);
                return false;
            }
            ViewState now = physical();
            if (!now.focused) {
                latest.set(null);
                latestWindow.set(null);
                return false;
            }
            first.compareAndSet(null, measured);
            JSONObject before = latest.getAndSet(measured);
            ViewState previousWindow = latestWindow.getAndSet(now);
            return before != null && previousWindow != null && before.toString().equals(measured.toString())
                && sameWindow(previousWindow, now);
        });
        JSONObject center = latest.get();
        JSONObject confirmed = touchGeometry(selector, false);
        ViewState view = physical();
        assertTrue("The verified DOM hit or native WebView moved before the tap", confirmed != null
            && center.toString().equals(confirmed.toString()) && sameWindow(latestWindow.get(), view));
        assertTrue("Unexpected WebView visual viewport offset or zoom",
            Math.abs(center.getDouble("offsetX")) <= 0.5 && Math.abs(center.getDouble("offsetY")) <= 0.5
                && Math.abs(center.getDouble("visualScale") - 1) <= 0.01);
        double scale = view.width / center.getDouble("vw");
        assertTrue("Unusable WebView physical-to-CSS ratio", Double.isFinite(scale) && scale >= 0.5 && scale <= 6);
        assertTrue("Unexpected WebView CSS zoom or coordinate scale", Math.abs(center.getDouble("dpr") - scale) <= 0.2);
        float localX = (float) (center.getDouble("x") * scale), localY = (float) (center.getDouble("y") * scale);
        assertTrue("Touch would be outside the active app WebView", localX >= 0 && localY >= 0 && localX < view.width && localY < view.height);
        if (paperProbeActive) {
            emitPaperProbe("motion", new JSONObject().put("firstCss", first.get()).put("settledCss", center)
                .put("nativeLeft", view.x).put("nativeTop", view.y).put("nativeWidth", view.width).put("nativeHeight", view.height)
                .put("nativeRotation", view.rotation).put("screenX", view.x + localX).put("screenY", view.y + localY));
        }
        long down = SystemClock.uptimeMillis();
        touch(down, down, MotionEvent.ACTION_DOWN, view.x + localX, view.y + localY);
        SystemClock.sleep(50);
        touch(down, SystemClock.uptimeMillis(), MotionEvent.ACTION_UP, view.x + localX, view.y + localY);
        instrumentation.waitForIdleSync();
    }

    private JSONObject touchGeometry(String selector, boolean center) throws Exception {
        Object result = eval("(()=>{const e=document.querySelector(" + quote(selector) + ");"
            + "if(!e||!e.getClientRects().length||e.disabled)return null;"
            + (center ? "e.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});" : "")
            + "const b=e.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2,visual=window.visualViewport;"
            + "if(!e.contains(document.elementFromPoint(x,y)))return null;"
            + "const pane=e.closest('.gn-adaptive-list,.gn-adaptive-detail');"
            + "return {x,y,width:b.width,height:b.height,vw:innerWidth,vh:innerHeight,dpr:devicePixelRatio,"
            + "offsetX:visual?.offsetLeft??0,offsetY:visual?.offsetTop??0,visualScale:visual?.scale??1,"
            + "paneTop:pane?.scrollTop??null,paneLeft:pane?.scrollLeft??null,rootTop:scrollY};})()");
        return result instanceof JSONObject ? (JSONObject) result : null;
    }

    private void touch(long down, long stamp, int action, float x, float y) {
        MotionEvent event = MotionEvent.obtain(down, stamp, action, x, y, 0);
        try {
            event.setSource(InputDevice.SOURCE_TOUCHSCREEN);
            instrumentation.sendPointerSync(event);
        } finally {
            event.recycle();
        }
    }

    @SuppressWarnings("deprecation")
    private ViewState physical() {
        AtomicReference<ViewState> reference = new AtomicReference<>();
        instrumentation.runOnMainSync(() -> {
            int[] xy = new int[2];
            web.getLocationOnScreen(xy);
            Configuration conf = activity.getResources().getConfiguration();
            reference.set(new ViewState(xy[0], xy[1], web.getWidth(), web.getHeight(), conf.orientation,
                activity.getWindowManager().getDefaultDisplay().getRotation(), conf.smallestScreenWidthDp,
                conf.fontScale, !activity.isFinishing() && !activity.isDestroyed() && web.isShown() && activity.hasWindowFocus()));
        });
        return reference.get();
    }

    private void assertOffline() {
        ConnectivityManager manager = target.getSystemService(ConnectivityManager.class);
        assertNotNull("Connectivity state is unavailable", manager);
        assertNull("An active guest network would invalidate the offline visual run", manager.getActiveNetwork());
    }

    private Object eval(String code) throws Exception {
        AtomicReference<String> result = new AtomicReference<>();
        CountDownLatch called = new CountDownLatch(1);
        instrumentation.runOnMainSync(() -> web.evaluateJavascript(code, value -> {
            result.set(value);
            called.countDown();
        }));
        assertTrue("Timed out reading the local WebView", called.await(4, TimeUnit.SECONDS));
        return new JSONTokener(result.get() == null ? "null" : result.get()).nextValue();
    }

    private boolean evalBoolean(String code) throws Exception { return Boolean.TRUE.equals(eval(code)); }

    private static String quote(String value) { return JSONObject.quote(value); }

    private interface Check { boolean ready() throws Exception; }

    private static void await(String what, Check check) throws Exception {
        long deadline = SystemClock.uptimeMillis() + 18_000;
        while (SystemClock.uptimeMillis() < deadline) {
            if (check.ready()) return;
            SystemClock.sleep(100);
        }
        assertTrue("Timed out waiting for " + what, false);
    }

    private void status(String token) {
        Bundle bundle = new Bundle();
        bundle.putString("a5Visual", token);
        instrumentation.sendStatus(2, bundle);
    }

    private File writeJson(String name, JSONObject value) throws Exception {
        File file = new File(output, name);
        assertTrue("Visual receipt must be new", file.createNewFile());
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write((value.toString(2) + "\n").getBytes(StandardCharsets.UTF_8));
            out.getFD().sync();
        }
        return file;
    }

    private static String sha256(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (FileInputStream stream = new FileInputStream(file)) {
            byte[] buffer = new byte[16 * 1024];
            int received;
            while ((received = stream.read(buffer)) != -1) digest.update(buffer, 0, received);
        }
        StringBuilder builder = new StringBuilder(64);
        for (byte b : digest.digest()) builder.append(String.format(Locale.ROOT, "%02x", b & 0xff));
        return builder.toString();
    }

    private static final class ViewState {
        final int x, y, width, height, orientation, rotation, smallestWidthDp;
        final float fontScale;
        final boolean focused;
        ViewState(int x, int y, int width, int height, int orientation, int rotation, int smallestWidthDp, float fontScale, boolean focused) {
            this.x = x; this.y = y; this.width = width; this.height = height;
            this.orientation = orientation; this.rotation = rotation; this.smallestWidthDp = smallestWidthDp;
            this.fontScale = fontScale; this.focused = focused;
        }
    }
}

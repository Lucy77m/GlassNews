package com.glassnews.app.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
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
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Locale;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONObject;
import org.json.JSONTokener;
import org.junit.Assume;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Ordinary one-attempt LAN outcomes on a previously accepted W5 phone; not a trust or network override. */
@RunWith(AndroidJUnit4.class)
public final class GlassNewsMobileLanRejectionTest {
    private static final String PERMISSION = "android.permission.ACCESS_LOCAL_NETWORK";
    private static final String SETTINGS = id("mobile-tab-settings");
    private static final String LIBRARY = id("mobile-tab-library");
    private static final String OPEN = id("lan-transfer-open-btn");
    private static final String INPUT = id("lan-pairing-input");
    private static final String SYNC = id("lan-sync-btn");
    private static final String CLOSE = id("lan-sheet-close");
    private static final String STORE = id("mobile-settings-app-info") + " > p";
    private static final String FINGERPRINT = "CERTIFICATE_PIN_OR_TLS_FAILED";
    private static final String ALL_ROWS = "[...document.querySelectorAll(" + q(id("lan-history-list") + " li") + ")]"
        + ".map(li=>li.textContent.split('·').map(v=>v.trim()))";
    private static final String IS_LAN = "['局域网','LAN'].includes(r[1])";
    private static final String FAILED_STATUS = "['失败','Failed','失敗','실패'].includes(r[2])";
    private static final String SUCCESS_STATUS = "['成功','Completed','성공'].includes(r[2])";
    private Instrumentation runner;
    private Context target;
    private MainActivity activity;

    @Test public void rejectsOneOrdinarySyntheticPairing() throws Exception {
        String phase = phase();
        Assume.assumeTrue("Only a selected ordinary refusal runs this method",
            Arrays.asList("wrong-code", "expired-session", "replaced-session").contains(phase));
        exercise(phase, false);
    }

    @Test public void verifiesFreshPairingAfterOrdinaryPeerRestart() throws Exception {
        String phase = phase();
        Assume.assumeTrue("Only the separate peer-restart confirmation runs this method",
            "replacement-confirm".equals(phase));
        exercise(phase, true);
    }

    private void exercise(String phase, boolean confirmReplacement) throws Exception {
        Bundle args = InstrumentationRegistry.getArguments();
        assertEquals("owned-avd", args.getString("a5Fixture"));
        String runId = args.getString("a5RunId", "");
        String source = args.getString("a5SourceCommit", "");
        String port = args.getString("a5LanExpectedPort", "");
        assertTrue("Expected an independently scoped run nonce and exact candidate",
            runId.matches("[0-9a-f]{32}") && source.matches("[0-9a-f]{40}"));
        assertTrue("The owned loopback fixture must be explicitly bound first",
            port.matches("[1-9][0-9]{3,4}") && Integer.parseInt(port) >= 1024 && Integer.parseInt(port) <= 65535);
        assertTrue("Only the isolated Android 17 emulator is permitted",
            ("ranchu".equals(Build.HARDWARE) || "goldfish".equals(Build.HARDWARE)) && Build.VERSION.SDK_INT >= 37);
        runner = InstrumentationRegistry.getInstrumentation();
        target = runner.getTargetContext();
        assertEquals("com.glassnews.app.mobile", target.getPackageName());
        assertTrue("Only the disposable debug application may use this test fixture",
            (target.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        Path handoff = target.getCacheDir().toPath().resolve("a5-lan-" + runId + ".uri");
        try {
            requireScopedGuest();
            Path out = Files.createDirectories(target.getFilesDir().toPath().resolve("a5-lan-rejection"));
            assertFalse("Only a private real evidence directory is allowed", Files.isSymbolicLink(out));
            String predecessor = args.getString("a5LanPriorRejectionId", "");
            if (confirmReplacement) verifyPriorRejection(out, predecessor, runId, source, port);
            Path run = Files.createDirectory(out.resolve(runId));
            activity = (MainActivity) runner.startActivitySync(new Intent(target, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            assertNotNull("Installed GlassNews did not open", activity);
            verifyFixtures();
            tab(SETTINGS);
            await("The accepted native SQLite app and offline launch setting are required",
                "document.querySelector(" + q(STORE) + ")?.textContent.includes('capacitor-sqlite')===true&&"
                + "[...document.querySelectorAll('button[role=switch][aria-checked=false]')].some(e=>"
                + "['冷启动 Wi-Fi 优先自动刷新','Wi-Fi auto-refresh on launch','起動時のWi-Fi優先自動更新',"
                + "'실행 시 Wi-Fi 우선 자동 새로고침'].includes(e.getAttribute('aria-label')))", 20);
            tap(OPEN);
            await("First finish both positive runs on this same fixture",
                visible(INPUT) + "&&" + completed(2) + "&&!document.querySelector('.gn-mobile-toast[role=status]')", 15);

            JSONObject before = history();
            int beforeCount = before.getInt("total");
            assertTrue("The capped history cannot prove an exact additional row", beforeCount >= 2 && beforeCount < 20);
            if (confirmReplacement) {
                assertTrue("A preceding ordinary replaced-session rejection is required",
                    bool(latestFailed(FINGERPRINT)));
            }
            requireScopedGuest();
            feedTransientInput(handoff, port);
            tap(SYNC); // Exactly one explicit user-facing action, no fallback or retry.
            String observed = confirmReplacement ? "COMPLETED" : awaitRefusalToast(phase);
            String terminal = confirmReplacement ? latestComplete()
                + "&&document.querySelector(" + q(INPUT) + ")?.value===''" : latestFailed(observed);
            await("The exact new terminal history entry did not appear after the foreground action",
                terminal + "&&(" + ALL_ROWS + ").length===" + (beforeCount + 1)
                + "&&" + completed(confirmReplacement ? 3 : 2)
                + "&&document.querySelector(" + q(SYNC) + ")?.disabled===false", 18);
            tap(CLOSE);
            await("The transient pairing field did not close", "!document.querySelector(" + q(INPUT) + ")", 10);
            verifyFixtures();
            requireScopedGuest();
            assertFalse("Only a consumed private handoff can be signed", Files.exists(handoff));
            JSONObject evidence = new JSONObject().put("runId", runId).put("sourceCommit", source).put("phase", phase)
                .put("result", confirmReplacement ? "COMPLETED_NEW_PAIRING" : "REJECTED_IN_UI")
                .put("observedKind", observed).put("attempts", 1).put("completedBefore", 2)
                .put("completedAfter", confirmReplacement ? 3 : 2).put("oneNewHistoryRow", true)
                .put("zeroItemsOnRejection", !confirmReplacement).put("sameTwoFixtureBookmarks", true)
                .put("samePinnedFixtureTracking", true).put("pairingFieldClosed", true)
                .put("expectedFixtureDestination", true).put("handoffConsumed", true)
                .put("verifiedFixturePort", Integer.parseInt(port))
                .put("nativeSocketTimeoutObserved", "LAN_TIMEOUT".equals(observed))
                .put("scope", "Android foreground UI only; host proof required separately");
            if (confirmReplacement) evidence.put("priorRejectionRunId", predecessor);
            Path report = run.resolve("receipt.json");
            byte[] bytes = evidence.toString(2).getBytes(StandardCharsets.UTF_8);
            Files.write(report, bytes, StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE);
            Bundle progress = new Bundle();
            String label = confirmReplacement ? "A5_LAN_REPLACEMENT_CONFIRM:" : "A5_LAN_REJECTION:";
            progress.putString("a5LanRejection", label + phase + ":" + runId + ":" + observed + ":" + sha256(bytes));
            runner.sendStatus(2, progress);
        } finally {
            Files.deleteIfExists(handoff);
            if (activity != null) runner.runOnMainSync(activity::finish);
        }
    }

    private void verifyFixtures() throws Exception {
        tab(LIBRARY);
        tap(id("library-seg-bookmarks"));
        await("The same two known successful-run bookmarks are not present exactly once",
            "document.querySelectorAll('main article h3').length===2&&" + exactTitle("W5 AVD sent from mobile")
                + "&&" + exactTitle("W5 AVD sent from desktop"), 20);
        tap(id("library-seg-trackings"));
        await("The original synthetic pinned tracking did not survive",
            exactTitle("W5 AVD synthetic tracking") + "&&[...document.querySelectorAll('main article h3')]"
                + ".some(e=>e.textContent.trim()==='W5 AVD synthetic tracking'&&"
                + "['置顶','Pin','固定','고정'].includes(e.closest('article')?.querySelector('button p')?.textContent.trim().split('·')[0].trim()))", 15);
    }

    private void requireScopedGuest() {
        assertEquals("The operator must already have approved the real foreground permission in the positive run",
            PackageManager.PERMISSION_GRANTED, target.checkSelfPermission(PERMISSION));
        ConnectivityManager manager = target.getSystemService(ConnectivityManager.class);
        assertNotNull("No reliable guest app connectivity state", manager);
        assertTrue("An active app default network is not authorized for local-only acceptance",
            manager.getActiveNetwork() == null);
    }

    private static void verifyPriorRejection(Path out, String previous, String current, String source, String port)
            throws Exception {
        assertTrue("The matching separate rejection must be independently identified",
            previous.matches("[0-9a-f]{32}") && !previous.equals(current));
        Path prevDir = out.resolve(previous);
        Path prev = prevDir.resolve("receipt.json");
        assertTrue("No matching local replacement rejection receipt",
            !Files.isSymbolicLink(prevDir) && Files.isRegularFile(prev, LinkOption.NOFOLLOW_LINKS) && Files.size(prev) < 4096);
        JSONObject evidence = new JSONObject(new String(Files.readAllBytes(prev), StandardCharsets.UTF_8));
        assertTrue("The recorded refusal is not from the same fixed candidate and declared synthetic endpoint",
            previous.equals(evidence.optString("runId")) && source.equals(evidence.optString("sourceCommit"))
            && "replaced-session".equals(evidence.optString("phase")) && "REJECTED_IN_UI".equals(evidence.optString("result"))
            && FINGERPRINT.equals(evidence.optString("observedKind")) && evidence.optInt("verifiedFixturePort") == Integer.parseInt(port));
    }

    private void feedTransientInput(Path handoff, String port) throws Exception {
        byte[] bytes = null;
        try {
            if (!Files.isRegularFile(handoff, LinkOption.NOFOLLOW_LINKS) || Files.size(handoff) > 2048) {
                throw new IOException("Expected only the bounded app-private fixture handoff");
            }
            bytes = Files.readAllBytes(handoff);
            assertTrue("Invalid private handoff length", bytes.length > 0 && bytes.length <= 2048);
            String value = new String(bytes, StandardCharsets.UTF_8).trim();
            assertTrue("The provided handoff is outside the single owned emulator alias and port", boundToFixture(value, port));
            assertTrue("The ordinary pairing field did not accept the prepared synthetic value",
                bool("(()=>{const e=document.querySelector(" + q(INPUT) + ");if(!e||e.disabled)return false;"
                    + "Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e," + q(value)
                    + ");e.dispatchEvent(new Event('input',{bubbles:true}));return true;})()"));
        } finally {
            if (bytes != null) Arrays.fill(bytes, (byte) 0);
            Files.deleteIfExists(handoff);
        }
    }

    private static boolean boundToFixture(String value, String port) {
        try {
            Uri u = Uri.parse(value);
            return u.isHierarchical() && "gnpair".equals(u.getScheme()) && "v1".equals(u.getAuthority())
                && u.getFragment() == null && "10.0.2.2".equals(u.getQueryParameter("host"))
                && port.equals(u.getQueryParameter("port"));
        } catch (RuntimeException invalid) { return false; }
    }

    private String awaitRefusalToast(String phase) throws Exception {
        String[] expected = "wrong-code".equals(phase) ? new String[]{"UNAUTHORIZED"}
            : "expired-session".equals(phase) ? new String[]{"LAN_IO_ERROR", "LAN_TIMEOUT"} : new String[]{FINGERPRINT};
        long deadline = SystemClock.uptimeMillis() + 20_000;
        while (SystemClock.uptimeMillis() < deadline) {
            for (String code : expected) {
                if (bool("(()=>{const s=document.querySelector('.gn-mobile-toast[role=status]')?.textContent.trim();"
                    + "return ['同步失败：','Sync failed: ','同期失敗：','동기화 실패: '].some(p=>s===p+" + q(code) + ");})()")) {
                    return code;
                }
            }
            SystemClock.sleep(100);
        }
        throw new AssertionError("The explicit attempt did not expose the expected safe failure category");
    }

    private JSONObject history() throws Exception {
        Object parsed = evaluate("(()=>{const rows=" + ALL_ROWS + ";return {total:rows.length};})()");
        assertTrue("The ordinary history is unavailable", parsed instanceof JSONObject);
        return (JSONObject) parsed;
    }

    private void tab(String selector) throws Exception {
        tap(selector);
        await("The ordinary tab did not become active", visible(selector + "[aria-current='page']"), 15);
    }

    private void tap(String selector) throws Exception {
        await("The required foreground action is unavailable", visible(selector)
            + "&&document.querySelector(" + q(selector) + ").disabled===false", 20);
        assertTrue("The single product action could not be activated",
            bool("(()=>{const e=document.querySelector(" + q(selector) + ");if(!e||e.disabled)return false;"
                + "e.scrollIntoView({block:'center',inline:'nearest'});const r=e.getBoundingClientRect();"
                + "if(!e.contains(document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2)))return false;"
                + "e.click();return true;})()"));
    }

    private void await(String message, String expression, int seconds) throws Exception {
        long deadline = SystemClock.uptimeMillis() + seconds * 1000L;
        while (SystemClock.uptimeMillis() < deadline) {
            if (bool(expression)) return;
            SystemClock.sleep(125);
        }
        throw new AssertionError(message);
    }

    private Object evaluate(String script) throws Exception {
        CountDownLatch latch = new CountDownLatch(1);
        AtomicReference<String> returned = new AtomicReference<>();
        runner.runOnMainSync(() -> {
            WebView view = activity.getBridge() == null ? null : activity.getBridge().getWebView();
            Uri url = view == null || view.getUrl() == null ? null : Uri.parse(view.getUrl());
            if (url == null || !activity.hasWindowFocus() || !"localhost".equals(url.getAuthority())
                || !("https".equals(url.getScheme()) || "http".equals(url.getScheme()))) { latch.countDown(); return; }
            view.evaluateJavascript(script, v -> { returned.set(v); latch.countDown(); });
        });
        return latch.await(1, TimeUnit.SECONDS) && returned.get() != null ? new JSONTokener(returned.get()).nextValue() : null;
    }

    private boolean bool(String expression) throws Exception {
        return Boolean.TRUE.equals(evaluate("Boolean(" + expression + ")"));
    }

    private static String completed(int count) {
        return "(" + ALL_ROWS + ").filter(r=>" + IS_LAN + "&&" + SUCCESS_STATUS + ").length===" + count;
    }
    private static String latestFailed(String code) {
        return "(()=>{const r=(" + ALL_ROWS + ")[0];return !!r&&" + IS_LAN + "&&" + FAILED_STATUS
            + "&&/^0(?:[^0-9]|$)/u.test(r[3])&&r[4]===" + q(code) + ";})()";
    }
    private static String latestComplete() {
        return "(()=>{const r=(" + ALL_ROWS + ")[0];return !!r&&" + IS_LAN + "&&" + SUCCESS_STATUS + ";})()";
    }
    private static String exactTitle(String value) {
        return "[...document.querySelectorAll('main article h3')].filter(e=>e.getClientRects().length>0"
            + "&&e.textContent.trim()===" + q(value) + ").length===1";
    }
    private static String phase() { return InstrumentationRegistry.getArguments().getString("a5LanRejectionPhase", ""); }
    private static String id(String value) { return "[data-testid='" + value + "']"; }
    private static String q(String s) { return JSONObject.quote(s); }
    private static String visible(String s) { return "(!!document.querySelector(" + q(s) + ")?.getClientRects().length)"; }
    private static String sha256(byte[] bytes) throws Exception {
        StringBuilder hex = new StringBuilder(64);
        for (byte b : MessageDigest.getInstance("SHA-256").digest(bytes)) {
            hex.append(String.format(Locale.ROOT, "%02x", b & 255));
        }
        return hex.toString();
    }
}

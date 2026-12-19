package com.glassnews.app.mobile;

import android.app.Instrumentation;
import android.app.job.JobScheduler;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.webkit.WebView;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONObject;
import org.json.JSONTokener;
import org.junit.Assume;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Standalone W5 fixture; never selected by a normal, unparameterized device run. */
@RunWith(AndroidJUnit4.class)
public final class GlassNewsMobilePublicReadTest {
    private static final String GATE = "window.__GN_W5_PUBLIC_PROBE_GATE";
    private static final String HN_THREAD = "https://news.ycombinator.com/item?id=43279239";
    private static final String BBC_TECH = "https://feeds.bbci.co.uk/news/technology/rss.xml";
    private static final String BBC_CHANNEL = "section[aria-label='BBC Sport']";
    private static final String BBC_ROW =
        "[...document.querySelectorAll('button span')].find(x=>x.textContent.trim()==='BBC Sport')?.closest('button')";
    private static final String COMMENTS = "[data-testid='mobile-comments-panel']";
    private static final String DISCOVER = "[data-testid='ecosystem-discover-url']";
    private static final String WIFI_TOGGLE = "button[aria-label='Wi-Fi auto-refresh on launch'][role='switch']";
    private static final String BG_TOGGLE = "[data-testid='bg-sync-enabled-toggle']";
    private static final String ONBOARDING = "[data-testid='mobile-onboarding-modal']";
    private static final long UI_MS = 20_000L;
    private static final long GO_MS = 110_000L;
    private static final long SAMPLE_MS = 18_000L;

    private final Instrumentation instrument = InstrumentationRegistry.getInstrumentation();
    private Context app;
    private ConnectivityManager network;
    private MainActivity activity;
    private WebView web;
    private File output;
    private String nonce, probe, commit, apkSha;
    private boolean triggered;
    private boolean ready;
    private boolean guardInstalled;
    private long startMs;
    private String startedUtc;

    private static final class NotRun extends Exception {
        final String reason;
        NotRun(String reason) { super(reason); this.reason = reason; }
    }

    @Test public void readsOnlyOneExplicitlyAuthorizedPublicItem() throws Exception {
        final Bundle args = InstrumentationRegistry.getArguments();
        probe = args.getString("a5PublicProbe", "");
        final String allow = args.getString("a5PublicGrant", "");
        if (probe.isEmpty() && allow.isEmpty()) {
            emit("A5_PUBLIC_NOT_RUN:no_opt_in");
            Assume.assumeTrue("NOT_RUN: public device sampling requires a separate explicit run.", false);
        }
        nonce = args.getString("a5RunId", "");
        commit = args.getString("a5PublicCommit", "");
        apkSha = args.getString("a5PublicApkSha256", "");
        try {
            require("one-scoped-public-get".equals(allow) && "owned-avd".equals(args.getString("a5Fixture")),
                "explicit_scope_or_fixture_missing");
            require(Arrays.asList("bbc-sport", "hn-thread", "bbc-technology-rss").contains(probe) &&
                nonce.matches("[0-9a-f]{32}") && commit.matches("[0-9a-f]{40}") && apkSha.matches("[0-9a-f]{64}"),
                "unrecognized_probe_or_nonce");
            app = instrument.getTargetContext();
            require("com.glassnews.app.mobile".equals(app.getPackageName()) &&
                (app.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0 &&
                Build.VERSION.SDK_INT == 37 &&
                Arrays.asList("ranchu", "goldfish").contains(Build.HARDWARE) &&
                Arrays.asList(Build.SUPPORTED_ABIS).contains("x86_64"),
                "not_the_expected_isolated_test_android");
            require(apkSha.equals(digest(new File(app.getApplicationInfo().sourceDir))), "installed_apk_digest_differs");
            network = app.getSystemService(ConnectivityManager.class);
            require(network != null, "network_state_unavailable");
            require(isOffline(), "guest_must_start_offline");

            openOutput();
            openApp();
            disableAutomaticWork();
            // The existing production transport remains untouched. This test-only page adapter
            // denies anything other than the first opted-in native request and observes its status.
            final String script;
            try (InputStream in = instrument.getContext().getAssets().open("a5-public-read-gate.js")) {
                script = new String(in.readAllBytes(), StandardCharsets.UTF_8);
            }
            require(evalBool(script + "(" + q(probe) + ")"), "native_transport_guard_unavailable");
            guardInstalled = true;

            shapeExistingUi();
            require(isOffline(), "network_changed_before_ready");
            JSONObject before = readObject(GATE + ".state()");
            JSONObject viewBefore = ui();
            require(before.optBoolean("installed") && before.optInt("otherBlocked") == 0 &&
                before.optInt("allowed") == 0 && viewBefore.optBoolean("ready") && viewBefore.optInt("count", -1) == 0,
                "scope_or_empty_baseline_unverified");
            // All needed local views and chunks are already open. Prevent renderer-level HTTP
            // or image loads while leaving the real checked native OkHttp bridge available.
            instrument.runOnMainSync(() -> web.getSettings().setBlockNetworkLoads(true));
            AtomicReference<Boolean> browserBlocked = new AtomicReference<>(false);
            instrument.runOnMainSync(() -> browserBlocked.set(web.getSettings().getBlockNetworkLoads()));
            require(browserBlocked.get(), "cannot_disable_browser_network_loads");
            JSONObject prepared = common("PREPARED_NOT_RUN")
                .put("wifiLaunchRefreshOff", true).put("backgroundJobsAbsent", true)
                .put("visibleBaselineCount", 0).put("browserNetworkLoadsBlocked", true)
                .put("actuallyClicked", false).put("nativeGetCount", 0).put("httpStatus", "UNKNOWN");
            File readyFile = seal("prepared.json", prepared);
            ready = true;
            emit("A5_PUBLIC_READY:" + nonce + ":" + probe + ":" + digest(readyFile));

            waitForOwnerGo();
            JSONObject arm = readObject(GATE + ".state()");
            require(arm.optBoolean("installed") && !arm.optBoolean("armed") &&
                arm.optInt("allowed") == 0 && arm.optInt("otherBlocked") == 0 &&
                ui().optBoolean("ready"), "selected_scope_changed_before_click");
            seal("attempt.json", common("AUTHORIZED_CLICK_PENDING"));
            startMs = SystemClock.elapsedRealtime();
            startedUtc = java.time.Instant.now().toString();
            // Arm and click together. In the READY/waiting window every native request is denied.
            require(evalBool("(()=>{const b=document.querySelector(" + q(actionSelector()) +
                ");if(!b||b.disabled||!b.getClientRects().length||!" + GATE + ".arm())return false;" +
                "b.click();return true})()"), "selected_control_missing_or_gate_not_armed");
            triggered = true;
            recordObserved();
        } catch (Exception | AssertionError issue) {
            // Only emit whitelisted internal classifications. No runtime error payload is copied
            // into the receipt or instrument output; a missing receipt must never count as green.
            final String name = issue instanceof NotRun ? ((NotRun) issue).reason : "unclassified_instrumentation_failure";
            if (output != null) {
                JSONObject failed = common(triggered ? "OBSERVATION_INCOMPLETE" : "NOT_RUN")
                    .put("reason", name).put("ready", ready).put("guardInstalled", guardInstalled)
                    .put("actuallyClicked", triggered).put("httpStatus", "UNKNOWN");
                File failure = seal("failure.json", failed);
                emit("A5_PUBLIC_INCOMPLETE:" + nonce + ":" + probe + ":" + digest(failure));
            } else {
                emit("A5_PUBLIC_NOT_RUN:" + name);
            }
            throw new AssertionError("A5 W5 public probe did not yield a supported retained sample: " + name);
        } finally {
            if (activity != null) instrument.runOnMainSync(activity::finish);
        }
    }

    private void openOutput() throws Exception {
        File files = app.getFilesDir().getCanonicalFile();
        File base = new File(files, "a5-public").getCanonicalFile();
        File run = new File(base, nonce).getCanonicalFile();
        File candidate = new File(run, probe).getCanonicalFile();
        require(files.equals(base.getParentFile()) && base.equals(run.getParentFile()) &&
            run.equals(candidate.getParentFile()) && !candidate.exists() && candidate.mkdirs(), "nonce_directory_not_fresh");
        output = candidate;
    }

    private void openApp() throws Exception {
        Intent launch = new Intent(app, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        activity = (MainActivity) instrument.startActivitySync(launch);
        long until = SystemClock.elapsedRealtime() + UI_MS;
        while (SystemClock.elapsedRealtime() < until && web == null) {
            instrument.runOnMainSync(() -> {
                if (activity.getBridge() != null) web = activity.getBridge().getWebView();
            });
            if (web == null) SystemClock.sleep(120L);
        }
        require(web != null, "app_webview_not_present");
        await("package_local_page_not_ready",
            "!!document.querySelector('[data-testid=mobile-tab-settings]')");
    }

    private void disableAutomaticWork() throws Exception {
        require(isOffline(), "network_became_active_during_preparation");
        require(evalBool(click("[data-testid='mobile-tab-settings']")), "settings_entry_missing");
        final String storeReady = "!!document.querySelector('[data-testid=mobile-storage-health-card]')" +
            " && !!document.querySelector('[data-testid=locale-btn-en-US]')";
        await("isolated_profile_initialization_missing",
            "!!document.querySelector(" + q(ONBOARDING) + ")||" + storeReady);
        if (evalBool("!!document.querySelector(" + q(ONBOARDING) + ")")) {
            await("offline_onboarding_control_not_ready", "!!document.querySelector('[data-testid=onboarding-skip]')");
            require(evalBool(click("[data-testid='onboarding-skip']")), "cannot_finish_synthetic_onboarding");
            await("offline_onboarding_not_closed", "!document.querySelector(" + q(ONBOARDING) + ")");
            require(evalBool(click("[data-testid='mobile-tab-settings']")), "settings_entry_after_onboarding_missing");
        }
        await("local_storage_not_ready", storeReady);
        await("locale_toggle_missing", "!!document.querySelector('[data-testid=locale-btn-en-US]')");
        require(evalBool(click("[data-testid='locale-btn-en-US']")), "cannot_select_fixture_locale");
        await("fixture_locale_not_ready", "document.documentElement.lang==='en-US'" +
            " && document.querySelector('[data-testid=locale-btn-en-US]')?.getAttribute('aria-pressed')==='true'");
        turnOff(WIFI_TOGGLE);
        turnOff(BG_TOGGLE);
        JobScheduler jobs = app.getSystemService(JobScheduler.class);
        require(jobs != null && jobs.getAllPendingJobs().stream()
            .noneMatch(job -> job.getService().getClassName().endsWith(".GlassNewsBgSyncJobService")),
            "app_background_job_still_scheduled");
        if ("bbc-sport".equals(probe)) {
            require(evalBool("(()=>{const b=[...document.querySelectorAll('button[aria-pressed]')]" +
                ".find(x=>x.textContent.trim()==='Global All');if(!b)return false;" +
                "if(b.getAttribute('aria-pressed')!=='true')b.click();return true})()"),
                "global_preset_control_missing");
            await("network_mode_selection_not_confirmed",
                "[...document.querySelectorAll('button[aria-pressed=true]')].some(x=>x.textContent.trim()==='Global All')");
        }
    }

    private void shapeExistingUi() throws Exception {
        if ("hn-thread".equals(probe)) {
            Intent share = new Intent(Intent.ACTION_SEND).setClass(app, MainActivity.class)
                .setType("text/plain").putExtra(Intent.EXTRA_TEXT, HN_THREAD)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            // Actual Android share-target path, fixed public text; no system clipboard.
            instrument.runOnMainSync(() -> app.startActivity(share));
        } else {
            require(evalBool(click("[data-testid='mobile-tab-channels']")), "channels_entry_missing");
            if ("bbc-sport".equals(probe)) {
                await("bbc_sport_channel_unavailable", "!!(" + BBC_ROW + ")");
                require(evalBool("(()=>{const b=" + BBC_ROW + ";if(!b)return false;b.click();return true})()"),
                    "channel_open_did_not_dispatch");
            } else {
                await("direct_rss_input_missing", "!!document.querySelector(" + q(DISCOVER) + ")");
                require(evalBool("(()=>{const f=document.querySelector(" + q(DISCOVER) + ");if(!f)return false;" +
                    "Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(f," + q(BBC_TECH) + ");" +
                    "f.dispatchEvent(new Event('input',{bubbles:true}));return true})()"), "cannot_fill_fixed_rss_input");
            }
        }
        await("selected_probe_ui_not_ready", "!!document.querySelector(" + q(actionSelector()) +
            ") && !document.querySelector(" + q(actionSelector()) + ").disabled");
    }

    private void turnOff(String selector) throws Exception {
        final String off = "document.querySelector(" + q(selector) + ")?.getAttribute('aria-checked')==='false'";
        await("automatic_work_settings_missing", "!!document.querySelector(" + q(selector) + ")");
        if (!evalBool(off)) require(evalBool(click(selector)), "automatic_work_toggle_unavailable");
        await("automatic_work_setting_still_enabled", off);
    }

    private String actionSelector() {
        if ("hn-thread".equals(probe)) return COMMENTS + " [data-testid='mobile-comments-toggle']";
        if ("bbc-sport".equals(probe)) return BBC_CHANNEL + " button[aria-label='Refresh']";
        return "[data-testid='mobile-ecosystem-card'] button[aria-label='RSS discovery']";
    }

    private JSONObject ui() throws Exception {
        final String section = "hn-thread".equals(probe) ? COMMENTS : "bbc-sport".equals(probe) ? BBC_CHANNEL
            : "[data-testid='mobile-ecosystem-card']";
        // No article/comment body, handles, secrets, URL parameters or toast text are returned.
        return readObject("(()=>{const p=document.querySelector(" + q(section) + "), b=document.querySelector(" +
            q(actionSelector()) + ");const kind=" + q(probe) + ";if(!p||!b)return {ready:false,count:0,settled:false};" +
            "const count=kind==='bbc-technology-rss'?p.querySelector(" + q(DISCOVER) + ")" +
            "?.parentElement.parentElement.querySelectorAll('ul>li').length:p.querySelectorAll('article').length;" +
            "const expected=kind!=='hn-thread'||b.textContent.trim()==='Load discussions on demand';" +
            "const completed=kind==='hn-thread'?[...p.querySelectorAll('button')].some(e=>e.textContent.trim()==='Refresh'):!b.disabled;" +
            "return {ready:expected&&!b.disabled,count:count??0,settled:completed}})()");
    }

    private void waitForOwnerGo() throws Exception {
        File marker = new File(output, "allow-online.txt");
        boolean matching = false;
        long until = SystemClock.elapsedRealtime() + GO_MS;
        while (SystemClock.elapsedRealtime() < until) {
            if (!matching && marker.isFile()) {
                require(output.equals(marker.getCanonicalFile().getParentFile()) && marker.length() < 100,
                    "invalid_online_marker_shape");
                String value;
                try (InputStream in = new FileInputStream(marker)) {
                    value = new String(in.readNBytes(100), StandardCharsets.UTF_8).trim();
                }
                require(("ALLOW:" + nonce + ":" + probe).equals(value), "online_marker_nonce_does_not_match");
                matching = true;
            }
            if (!matching) require(isOffline(), "network_enabled_before_explicit_marker");
            else if (hasValidatedInternet()) return;
            SystemClock.sleep(180L);
        }
        throw new NotRun(matching ? "no_validated_guest_public_network" : "owner_marker_not_received");
    }

    private void recordObserved() throws Exception {
        long until = startMs + SAMPLE_MS;
        JSONObject state = readObject(GATE + ".state()");
        JSONObject ui = ui();
        while (SystemClock.elapsedRealtime() < until && !(state.optBoolean("completed") && ui.optBoolean("settled"))) {
            SystemClock.sleep(125L);
            state = readObject(GATE + ".state()");
            ui = ui();
        }
        int allowed = state.optInt("allowed");
        int blocked = state.optInt("otherBlocked");
        int http = state.optInt("httpStatus", 0);
        int count = ui.optInt("count", 0);
        boolean completed = state.optBoolean("completed");
        boolean uiSettled = ui.optBoolean("settled");
        require(state.optBoolean("installed"), "native_gate_no_longer_installed");
        String outcome;
        if (allowed != 1) outcome = "NO_NATIVE_REQUEST_OBSERVED";
        else if (http == 304) outcome = "CACHE_ONLY";
        else if (http >= 300 && http < 400) outcome = "REDIRECT_NOT_FOLLOWED_BY_SCOPE";
        else if (http == 429) outcome = "RATE_LIMITED";
        else if (http == 401 || http == 403) outcome = "ACCESS_RESTRICTED";
        else if (http >= 400) outcome = "HTTP_ERROR";
        else if (completed && state.optBoolean("timedOut")) outcome = "TIMEOUT";
        else if (blocked > 0) outcome = "ADDITIONAL_REQUEST_NOT_FOLLOWED_BY_SCOPE";
        else if (!completed || !uiSettled) outcome = "OBSERVATION_DEADLINE";
        else if (http >= 200 && http < 300 && count > 0) outcome = "SUCCESS_WITH_ITEMS";
        else outcome = "EMPTY_OR_ERROR_UNKNOWN";

        File receipt = seal("receipt.json", common(outcome)
            .put("startedUtc", startedUtc).put("wallMs", SystemClock.elapsedRealtime() - startMs)
            .put("actuallyClicked", true).put("visibleBaselineCount", 0).put("visibleResultCount", count)
            .put("nativeGetCount", allowed).put("nativeReplyCompleted", completed).put("uiSettled", uiSettled)
            .put("httpStatus", http == 0 ? "UNKNOWN" : Integer.valueOf(http))
            .put("nonApprovedAppBridgeRequestsBlocked", blocked)
            .put("offlineReaderRequestSuppressed", state.optInt("offlineReaderSuppressed"))
            .put("scope", "Only the fixed first native GET is delegated, no redirects or other app requests. Not a statement about OS traffic."));
        emit("A5_PUBLIC_RESULT:" + nonce + ":" + probe + ":" + outcome + ":" + digest(receipt));
        require(allowed == 1, "no_exactly_matching_public_native_call");
    }

    private boolean isOffline() { return network.getActiveNetwork() == null; }
    private boolean hasValidatedInternet() {
        Network n = network.getActiveNetwork();
        NetworkCapabilities cap = n == null ? null : network.getNetworkCapabilities(n);
        return cap != null && cap.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
            cap.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
    }

    private JSONObject common(String result) throws Exception {
        return new JSONObject().put("schema", 1).put("result", result).put("testNonce", nonce)
            .put("commit", commit).put("apkSHA256", apkSha).put("probe", probe)
            .put("androidApi", Build.VERSION.SDK_INT).put("device", "isolated x86_64 AVD fixture");
    }

    private File seal(String filename, JSONObject data) throws Exception {
        final File file = new File(output, filename).getCanonicalFile();
        require(output.equals(file.getParentFile()) && file.createNewFile(), "evidence_filename_not_new");
        try (FileOutputStream stream = new FileOutputStream(file)) {
            stream.write((data.toString(2) + "\n").getBytes(StandardCharsets.UTF_8));
            stream.getFD().sync();
        }
        return file;
    }

    private void emit(String marker) {
        Bundle lines = new Bundle();
        lines.putString("a5PublicRead", marker);
        instrument.sendStatus(2, lines);
    }

    private void await(String reason, String predicate) throws Exception {
        long until = SystemClock.elapsedRealtime() + UI_MS;
        while (SystemClock.elapsedRealtime() < until) {
            if (evalBool(predicate)) return;
            SystemClock.sleep(120L);
        }
        throw new NotRun(reason);
    }

    private String evaluate(String js) throws Exception {
        AtomicReference<String> out = new AtomicReference<>();
        CountDownLatch latch = new CountDownLatch(1);
        instrument.runOnMainSync(() -> web.evaluateJavascript(
            "(function(){if(location.origin!=='https://localhost'&&location.origin!=='http://localhost')return null;return (" +
            js.trim() + ");})()", value -> { out.set(value); latch.countDown(); }));
        require(latch.await(1800, TimeUnit.MILLISECONDS), "webview_evaluation_deadline");
        return out.get();
    }
    private boolean evalBool(String js) throws Exception { return "true".equals(evaluate(js)); }
    private JSONObject readObject(String js) throws Exception {
        Object result = new JSONTokener(evaluate("JSON.stringify(" + js + ")")).nextValue();
        require(result instanceof String, "local_webview_observation_not_available");
        return new JSONObject((String) result);
    }
    private static String click(String selector) {
        return "(()=>{const b=document.querySelector(" + q(selector) + ");" +
            "if(!b||b.disabled||!b.getClientRects().length)return false;b.click();return true})()";
    }
    private static String q(String text) { return JSONObject.quote(text); }
    private static void require(boolean condition, String reason) throws NotRun { if (!condition) throw new NotRun(reason); }

    private static String digest(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] buf = new byte[65536];
            int read;
            while ((read = in.read(buf)) != -1) digest.update(buf, 0, read);
        }
        StringBuilder out = new StringBuilder(64);
        for (byte v : digest.digest()) out.append(Character.forDigit((v >> 4) & 15, 16)).append(Character.forDigit(v & 15, 16));
        return out.toString();
    }
}

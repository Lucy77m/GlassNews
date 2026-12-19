package com.glassnews.app.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.net.ConnectivityManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Process;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.webkit.WebView;
import androidx.core.content.FileProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.runner.lifecycle.ActivityLifecycleMonitor;
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry;
import androidx.test.runner.lifecycle.Stage;
import com.getcapacitor.Bridge;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;
import org.junit.Assume;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Live Android Settings / FileProvider check. Only the OS pick/share result is controlled. */
@RunWith(AndroidJUnit4.class)
public final class GlassNewsMobileFileInteropTest {
    private static final String IN = "desktop-backup.json";
    private static final String PACKAGE = "desktop-mobile.gnxfer";
    private static final String FIXTURE_INDEX = "desktop-fixtures.json";
    private static final String OUT = "mobile-backup.json";
    private static final String IMPORT_BUTTON = "Import Backup v4";
    private static final String EXPORT_BUTTON = "Export Sanitized Backup v4";
    private static final String DIRECT_TOAST = "Imported 2 compatible records, including 0 weekly reviews.";
    private static final String DIRECT = "W5 desktop v23 direct backup";
    private static final String MIGRATION = "W5 desktop v23 encrypted migration";
    private static final String SHARED = "W5 shared desktop record";
    private static final List<String> DIRECT_TITLES = List.of(DIRECT, SHARED);
    private static final List<String> ALL_TITLES = List.of(DIRECT, MIGRATION, SHARED);
    private static final Map<String, String> EXPECTED_URLS = Map.of(
        DIRECT, "https://example.org/w5-v23-backup",
        MIGRATION, "https://example.org/w5-v23-migration",
        SHARED, "https://example.org/w5-v23-shared");
    private static final int MAX_FILE_BYTES = 1024 * 1024;

    private final Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();
    private MainActivity activity;
    private WebView web;
    private Context target;
    private File input;
    private String runId;
    private enum Phase {
        PREFLIGHT("preflight"), FIXTURE_VALIDATION("fixture-validation"),
        FRESH_NATIVE_LIBRARY("fresh-native-library"), DESKTOP_DIRECT_FIRST("desktop-direct-first"),
        DESKTOP_DIRECT_REPEAT("desktop-direct-repeat"), DESKTOP_GNXFER_FIRST("desktop-gnxfer-first"),
        DESKTOP_GNXFER_REPEAT("desktop-gnxfer-repeat"), NATIVE_ACTIVITY_REOPEN("native-activity-reopen"),
        FOREGROUND_NATIVE_EXPORT("foreground-native-export"), NATIVE_EXPORT_FILE("native-export-file"),
        RECEIPT_SEAL("receipt-seal");

        final String tag;
        Phase(String tag) { this.tag = tag; }
    }

    private String phase = Phase.PREFLIGHT.tag;
    private final JSONArray events = new JSONArray();

    @Test
    public void isolatedDesktopMobileBackupRoundTripThroughSettings() throws Exception {
        Bundle args = InstrumentationRegistry.getArguments();
        Assume.assumeTrue("Requires an explicit W5 offline file interop run", "1".equals(args.getString("a5FileInterop")));
        runId = args.getString("a5RunId", "");
        String revision = args.getString("a5SourceCommit", "");
        String indexSha = args.getString("a5DesktopManifestSha256", "");
        String fixtureRunId = args.getString("a5FileFixtureRunId", "");
        assertTrue("Invalid run ID", runId.matches("[0-9a-f]{32}"));
        assertTrue("Invalid source revision", revision.matches("[0-9a-f]{40}"));
        assertTrue("Invalid independently pinned fixture-index SHA", indexSha.matches("[0-9a-f]{64}"));
        assertTrue("Invalid independent desktop fixture run ID", fixtureRunId.matches("[0-9a-f]{32}") && !fixtureRunId.equals(runId));
        status("A5_FILE_INTEROP_START:" + runId);
        enter(Phase.PREFLIGHT);
        target = instrumentation.getTargetContext();
        assertEquals("com.glassnews.app.mobile", target.getPackageName());
        assertTrue("Only the dedicated debuggable Android installation is eligible",
            (target.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        assertTrue("Expected emulator hardware", List.of("ranchu", "goldfish").contains(Build.HARDWARE));
        assertTrue("Expected approved x86_64 release image and native APIs",
            Arrays.asList(Build.SUPPORTED_ABIS).contains("x86_64") && Build.VERSION.SDK_INT >= 33);
        assertOffline();
        File parent = new File(target.getFilesDir(), "a5").getCanonicalFile();
        input = new File(parent, runId).getCanonicalFile();
        assertEquals("Run path must stay within app-private a5 fixtures", parent, input.getParentFile());
        assertTrue("Run fixtures were not staged by the operator", input.isDirectory());
        assertFalse("Do not reuse a previous result", file(OUT).exists()
            || file("interop-receipt.json").exists() || file("interop-failure.json").exists());

        try {
            enter(Phase.FIXTURE_VALIDATION);
            byte[] manifest = readFile(file(FIXTURE_INDEX), 8192);
            assertEquals("Wrong desktop fixture index", indexSha, digest(manifest));
            JSONObject index = json(manifest);
            assertEquals("Unexpected fixture index schema", 1, index.getInt("schema"));
            assertEquals("Expected fixture export from desktop SQLite v23", 23, index.getInt("desktopSchemaVersion"));
            assertFalse("Do not load an account or a vault fixture", index.getBoolean("credentialsIncluded"));
            byte[] direct = readFile(file(IN), MAX_FILE_BYTES);
            byte[] migration = readFile(file(PACKAGE), MAX_FILE_BYTES);
            assertEquals("Desktop Backup v4 digest mismatch", index.getString("desktopBackupSha256"), digest(direct));
            assertEquals("Desktop migration file digest mismatch", index.getString("desktopGnxferSha256"), digest(migration));
            assertDesktopShape(direct);
            String passphrase = new String(readFile(file("desktop-mobile-passphrase.txt"), 128), StandardCharsets.US_ASCII).trim();
            assertTrue("Expected a bounded synthetic passphrase file", passphrase.matches("[A-Za-z0-9-]{8,64}"));
            assertTrue("Invalid migration fixture size", migration.length <= 96 * 1024);

            enter(Phase.FRESH_NATIVE_LIBRARY);
            start();
            await("fresh-profile onboarding", () -> shown(testId("onboarding-skip")));
            tap(testId("onboarding-skip"));
            await("onboarding dismissal", () -> !shown(testId("onboarding-skip")));
            settings();
            tap(testId("locale-btn-en-US"));
            await("English settings", () -> yes("document.documentElement.lang==='en-US'"));
            assertNativeStore();
            checkLibrary(List.of());
            record("fresh-native-library", 0);

            enter(Phase.DESKTOP_DIRECT_FIRST);
            Uri mockPickerUri = stageFileProviderInput(direct);
            importDirect(mockPickerUri);
            checkLibrary(DIRECT_TITLES);
            record(phase, 2);

            enter(Phase.DESKTOP_DIRECT_REPEAT);
            importDirect(mockPickerUri);
            checkLibrary(DIRECT_TITLES);
            record(phase, 2);

            enter(Phase.DESKTOP_GNXFER_FIRST);
            importMigration(migration, passphrase, 1);
            checkLibrary(ALL_TITLES);
            record(phase, 3);

            enter(Phase.DESKTOP_GNXFER_REPEAT);
            importMigration(migration, passphrase, 2);
            checkLibrary(ALL_TITLES);
            record(phase, 3);

            enter(Phase.NATIVE_ACTIVITY_REOPEN);
            JSONObject nativeReopen = recreateNativeActivity();
            settings();
            assertNativeStore();
            checkLibrary(ALL_TITLES);
            record(phase, 3);

            enter(Phase.FOREGROUND_NATIVE_EXPORT);
            byte[] mobile = exportBackup();
            JSONObject payload = json(mobile);
            assertEquals("Expected actual mobile export format", "glassnews-backup", payload.getString("format"));
            assertEquals("Expected actual Backup v4 payload", 4, payload.getInt("schemaVersion"));
            assertEquals("Expected the Android mobile payload shape", "glassnews-mobile", payload.getString("source"));
            assertTrue("Expected sanitized mobile export", payload.getBoolean("secretFree"));
            assertBookmarks(payload.getJSONObject("data").getJSONArray("bookmarks"), ALL_TITLES);
            File exported = writeNew(OUT, mobile);
            record("native-export", 3);
            assertOffline();

            enter(Phase.RECEIPT_SEAL);
            JSONObject receipt = new JSONObject()
                .put("schema", 1).put("outcome", "PASS").put("runId", runId).put("sourceCommit", revision).put("fixtureRunId", fixtureRunId)
                .put("androidApi", Build.VERSION.SDK_INT).put("appId", target.getPackageName())
                .put("hardware", Build.HARDWARE).put("activeNetwork", "ABSENT")
                .put("driver", "capacitor-sqlite").put("desktopSchemaVersion", 23)
                .put("fixtureIndexSha256", indexSha).put("desktopBackupSha256", digest(direct))
                .put("desktopGnxferSha256", digest(migration)).put("desktopCredentialsIncluded", false)
                .put("events", events).put("nativeActivityReopen", nativeReopen)
                .put("exportedFilename", OUT).put("exportedBytes", exported.length())
                .put("exportedSha256", digest(mobile)).put("bookmarkTitles", new JSONArray(ALL_TITLES))
                .put("directPick", "User-facing Settings button + actual native WebView file chooser request; the OS pick result was supplied by the test.")
                .put("gnxferInput", "User-facing package text and passphrase controls; real foreground import on Android.")
                .put("exportHandoff", "User-facing Settings button + actual native SEND/READ FileProvider URI and bytes; chooser launch intercepted.")
                .put("limits", "No OS picker/chooser visual, external recipient, clipboard, hardware/real account, process death, or desktop import proven in this Android receipt.");
            File evidence = writeNew("interop-receipt.json", (receipt.toString(2) + "\n").getBytes(StandardCharsets.UTF_8));
            status("A5_FILE_INTEROP_PASS:" + runId + ":" + digest(readFile(evidence, 16384)));
        } catch (Exception | AssertionError failure) {
            JSONObject evidence = new JSONObject().put("runId", runId).put("outcome", "FAIL")
                .put("phase", phase).put("events", events).put("errorType", failure.getClass().getSimpleName());
            writeNew("interop-failure.json", (evidence.toString(2) + "\n").getBytes(StandardCharsets.UTF_8));
            throw failure;
        }
        // The isolated runner owns teardown after AndroidJUnit reports; do not finish the
        // last foreground Activity while it is still sealing the native export proof.
    }

    private void enter(Phase next) {
        phase = next.tag;
        status("A5_FILE_INTEROP_STAGE:" + runId + ":" + next.tag);
    }

    private void record(String event, int bookmarks) throws Exception {
        events.put(new JSONObject().put("phase", event).put("renderedBookmarks", bookmarks));
        status("A5_FILE_INTEROP_STEP:" + runId + ":" + event + ":" + bookmarks);
    }

    private void assertDesktopShape(byte[] direct) throws Exception {
        JSONObject fixture = json(direct);
        assertEquals(4, fixture.getInt("schemaVersion"));
        JSONObject data = fixture.getJSONObject("data");
        assertTrue("This test needs an actual desktop-shaped, bookmark-only fixture",
            !data.has("bookmarks") && (!data.has("settings") || data.isNull("settings"))
                && data.optJSONArray("feeds") != null && data.getJSONArray("feeds").length() == 0);
        assertBookmarks(data.getJSONObject("workspace").getJSONArray("savedArticles"), DIRECT_TITLES);
    }

    private static void assertBookmarks(JSONArray rows, List<String> expected) throws Exception {
        assertEquals("Wrong bookmark count", expected.size(), rows.length());
        Set<String> seen = new HashSet<>();
        for (int i = 0; i < rows.length(); i++) {
            JSONObject row = rows.getJSONObject(i);
            String title = row.getString("title");
            assertTrue("An unapproved bookmark title appeared", expected.contains(title));
            assertTrue("Duplicate bookmark title persisted", seen.add(title));
            assertTrue("Wrong title/URL pairing", EXPECTED_URLS.get(title).equals(row.getString("url")));
        }
    }

    private Uri stageFileProviderInput(byte[] contents) throws Exception {
        File exports = new File(target.getCacheDir(), "exports").getCanonicalFile();
        File dir = new File(exports, "a5-interop-" + runId).getCanonicalFile();
        assertEquals("Fixture copy outside product FileProvider test scope", exports, dir.getParentFile());
        assertTrue("Do not reuse a FileProvider fixture folder", !dir.exists() && dir.mkdirs());
        File leaf = new File(dir, IN);
        assertTrue("Do not replace a FileProvider test fixture", leaf.createNewFile());
        try (FileOutputStream stream = new FileOutputStream(leaf)) { stream.write(contents); }
        return FileProvider.getUriForFile(target, target.getPackageName() + ".fileprovider", leaf);
    }

    private void importDirect(Uri selected) throws Exception {
        assertOffline();
        settings();
        waitNoToast();
        assertTrue("Expected exactly one backup input in installed settings",
            yes("document.querySelectorAll('input[type=file][accept=\".json,application/json\"]').length===1"));
        // Return a URI from an app-private test copy to the real WebView Android file-result callback.
        Intent response = new Intent().setData(selected).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        response.setClipData(ClipData.newRawUri("", selected));
        CapturedActivity monitor = new CapturedActivity(PICKER_ACTIONS, response);
        instrumentation.addMonitor(monitor);
        try {
            tapText(IMPORT_BUTTON);
            await("Android WebView file chooser request", () -> monitor.seen.get() != null);
            assertEquals("Expected one chooser request from the file input", 1, monitor.requests.get());
            Intent picker = monitor.seen.get();
            assertTrue("Unexpected file-picker action", PICKER_ACTIONS.contains(picker.getAction()));
            assertTrue("File picker must request JSON or list it among its eligible MIME types",
                "application/json".equals(picker.getType()) || Arrays.asList(mimeTypes(picker)).contains("application/json"));
            waitToast("backup import", "s.startsWith(" + q(DIRECT_TOAST) + ")");
            assertEquals("Unexpected extra activity during import", 1, monitor.requests.get());
        } finally {
            instrumentation.removeMonitor(monitor);
        }
    }

    private static final Set<String> PICKER_ACTIONS = Set.of(Intent.ACTION_GET_CONTENT, Intent.ACTION_OPEN_DOCUMENT);

    private static String[] mimeTypes(Intent intent) {
        String[] types = intent.getStringArrayExtra(Intent.EXTRA_MIME_TYPES);
        return types != null ? types : new String[0];
    }

    private void importMigration(byte[] migration, String passphrase, int count) throws Exception {
        assertOffline();
        settings();
        waitNoToast();
        tap(testId("lan-transfer-open-btn"));
        await("real migration sheet", () -> shown(testId("mobile-lan-transfer-sheet")));
        assertTrue("The application must not opt into a credential snapshot",
            yes("document.querySelector(" + q(testId("lan-include-credentials-toggle")) + ")?.checked===false"));
        await("previous completed migration transactions", () -> completedHistory() == count - 1);
        fill(testId("lan-package-text"), new String(migration, StandardCharsets.UTF_8), "HTMLTextAreaElement");
        fill(testId("lan-passphrase-input"), passphrase, "HTMLInputElement");
        tap(testId("lan-import-btn"));
        waitToast("encrypted package import without credentials", "s.startsWith('Imported: 2 bookmarks') && s.endsWith('0 credentials')");
        await("completed migration transaction and cleared package controls", () ->
            completedHistory() == count && yes("document.querySelector(" + q(testId("lan-passphrase-input")) + ")?.value===''&&"
                + "document.querySelector(" + q(testId("lan-package-text")) + ")?.value===''"));
        tap(testId("lan-sheet-close"));
    }

    private int completedHistory() throws Exception {
        return ((Number) eval("[...document.querySelectorAll('[data-testid=\"lan-history-list\"] li')]"
            + ".filter(row=>row.textContent.includes('Package')&&row.textContent.includes('Completed')).length")).intValue();
    }

    private byte[] exportBackup() throws Exception {
        assertOffline();
        settings();
        waitNoToast();
        // Fail closed on unrelated fallback: no clipboard access and no Web Share surface.
        assertTrue("Could not install the isolated fallback guard", yes("(()=>{const n=navigator;"
            + "Object.defineProperty(window,'__a5FileFallbacks',{value:0,writable:true,configurable:true});"
            + "const blocked=()=>{window.__a5FileFallbacks++;return Promise.reject(new Error('W5 fallback blocked'));};"
            + "const clip={writeText:blocked};Object.defineProperty(n,'clipboard',{value:clip,configurable:true});"
            + "Object.defineProperty(n,'share',{value:blocked,configurable:true});return n.clipboard===clip&&n.share===blocked;})()"));
        CapturedActivity monitor = new CapturedActivity(Set.of(Intent.ACTION_CHOOSER), new Intent());
        long began = System.currentTimeMillis();
        instrumentation.addMonitor(monitor);
        try {
            tapText(EXPORT_BUTTON);
            await("native Android export chooser request", () -> monitor.seen.get() != null);
            assertEquals("Expected a single native handoff", 1, monitor.requests.get());
            Intent chooser = monitor.seen.get();
            assertEquals("Expected native share chooser boundary", Intent.ACTION_CHOOSER, chooser.getAction());
            Intent send = chooser.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class);
            assertNotNull("Native share must contain a file SEND intent", send);
            assertEquals(Intent.ACTION_SEND, send.getAction());
            assertTrue("Native share must only communicate a file stream", !send.hasExtra(Intent.EXTRA_TEXT)
                && send.getPackage() == null && send.getComponent() == null);
            assertTrue("Export must grant read-only access", (send.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION) != 0
                && (send.getFlags() & Intent.FLAG_GRANT_WRITE_URI_PERMISSION) == 0);
            Uri uri = send.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
            assertNotNull("Android FileProvider URI not supplied", uri);
            assertTrue("Unexpected authority or non-local content handoff",
                "content".equals(uri.getScheme()) && (target.getPackageName() + ".fileprovider").equals(uri.getAuthority())
                    && uri.getQuery() == null && uri.getFragment() == null);
            ClipData attachment = send.getClipData();
            assertTrue("The chooser did not attach its single FileProvider URI",
                attachment != null && attachment.getItemCount() == 1 && uri.equals(attachment.getItemAt(0).getUri()));
            String path = uri.getPath();
            assertTrue("Unexpected export cache path", path != null
                && path.matches("/exports/[0-9]{13}-glassnews-mobile-backup-v4\\.json"));
            long timestamp = Long.parseLong(path.substring("/exports/".length(), "/exports/".length() + 13));
            assertTrue("Do not accept an old exported file", timestamp >= began && timestamp <= System.currentTimeMillis());
            enter(Phase.NATIVE_EXPORT_FILE);
            byte[] data;
            assertOffline();
            try (InputStream stream = target.getContentResolver().openInputStream(uri)) {
                assertNotNull("FileProvider did not return a stream", stream);
                data = bounded(stream, MAX_FILE_BYTES);
            }
            // The test supplies RESULT_OK, not a recipient, so the production app can resolve its native result.
            waitToast("successful Android file handoff", "s==='Exported sanitized Backup v4'");
            assertEquals("Unexpected second handoff", 1, monitor.requests.get());
            assertTrue("Unexpected web/clipboard fallback", yes("window.__a5FileFallbacks===0"));
            return data;
        } finally {
            instrumentation.removeMonitor(monitor);
        }
    }

    /** Intercept only while one intentional in-app tap is active. No real chooser or other app launches. */
    private static final class CapturedActivity extends Instrumentation.ActivityMonitor {
        final AtomicReference<Intent> seen = new AtomicReference<>();
        final AtomicInteger requests = new AtomicInteger();
        private final Set<String> allowedActions;
        private final Intent response;

        CapturedActivity(Set<String> allowedActions, Intent response) {
            super();
            this.allowedActions = allowedActions;
            this.response = response;
        }

        @Override
        public Instrumentation.ActivityResult onStartActivity(Intent intent) {
            int count = requests.incrementAndGet();
            seen.compareAndSet(null, new Intent(intent));
            String action = intent.getAction();
            if (count == 1 && action != null && allowedActions.contains(action)) {
                return new Instrumentation.ActivityResult(Activity.RESULT_OK, response);
            }
            return new Instrumentation.ActivityResult(Activity.RESULT_CANCELED, new Intent());
        }
    }

    private void start() throws Exception {
        assertOffline();
        Intent launch = new Intent(target, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        activity = (MainActivity) instrumentation.startActivitySync(launch);
        assertNotNull(activity);
        await("packaged local WebView and app shell", () -> {
            AtomicReference<WebView> ref = new AtomicReference<>();
            instrumentation.runOnMainSync(() -> {
                Bridge bridge = activity.getBridge();
                WebView current = bridge != null ? bridge.getWebView() : null;
                if (current != null && local(current.getUrl())) ref.set(current);
            });
            web = ref.get();
            return web != null && yes("document.querySelector('#root .gn-mobile-shell')!==null");
        });
    }

    private JSONObject recreateNativeActivity() throws Exception {
        assertOffline();
        MainActivity previous = activity;
        WebView previousWeb = web;
        assertNotNull("The original Activity is required", previous);
        assertNotNull("The original local WebView is required", previousWeb);
        int processId = Process.myPid();
        AtomicInteger taskId = new AtomicInteger(-1);
        instrumentation.runOnMainSync(() -> {
            ActivityLifecycleMonitor lifecycle = ActivityLifecycleMonitorRegistry.getInstance();
            assertEquals("The original app Activity must be resumed", Stage.RESUMED, lifecycle.getLifecycleStageOf(previous));
            assertTrue("The original app Activity must own the window",
                previous.hasWindowFocus() && !previous.isFinishing() && !previous.isDestroyed());
            taskId.set(previous.getTaskId());
            assertTrue("Expected an existing Android task", taskId.get() >= 0);
            previous.recreate();
        });
        await("destroyed original and newly resumed local WebView in the same Android task", () -> {
            assertOffline();
            AtomicReference<MainActivity> replacement = new AtomicReference<>();
            AtomicReference<WebView> newWeb = new AtomicReference<>();
            instrumentation.runOnMainSync(() -> {
                ActivityLifecycleMonitor lifecycle = ActivityLifecycleMonitorRegistry.getInstance();
                if (!previous.isDestroyed() || lifecycle.getLifecycleStageOf(previous) != Stage.DESTROYED) return;
                for (Activity item : lifecycle.getActivitiesInStage(Stage.RESUMED)) {
                    if (!(item instanceof MainActivity) || item == previous || item.isFinishing()
                        || item.isDestroyed() || !item.hasWindowFocus()) continue;
                    assertEquals("Activity recreation must not start a different task", taskId.get(), item.getTaskId());
                    assertEquals("Activity recreation must keep the app process", processId, Process.myPid());
                    assertTrue("Activity recreation must keep the existing app instance",
                        previous.getApplication() == item.getApplication());
                    MainActivity resumed = (MainActivity) item;
                    Bridge bridge = resumed.getBridge();
                    WebView current = bridge == null ? null : bridge.getWebView();
                    if (current == null || current == previousWeb || !current.isShown()
                        || current.getWidth() <= 0 || current.getHeight() <= 0 || !local(current.getUrl())) continue;
                    assertNull("Only one newly resumed real app Activity can own the WebView", replacement.get());
                    replacement.set(resumed);
                    newWeb.set(current);
                }
            });
            if (replacement.get() == null) return false;
            activity = replacement.get();
            web = newWeb.get();
            return yes("document.querySelector('#root .gn-mobile-shell')!==null");
        });
        assertOffline();
        return new JSONObject().put("method", "Activity.recreate")
            .put("oldDestroyed", true).put("newResumed", true).put("freshLocalWebView", true)
            .put("sameTask", true).put("sameProcess", true);
    }

    private void settings() throws Exception {
        assertOffline();
        tap(testId("mobile-tab-settings"));
        await("installed settings content", () -> shown(testId("locale-btn-en-US")));
    }

    private void assertNativeStore() throws Exception {
        await("actual Capacitor SQLite driver, no web or memory fallback",
            () -> yes("document.querySelector('main')?.textContent.includes('Driver: capacitor-sqlite')===true"));
    }

    private void checkLibrary(List<String> expected) throws Exception {
        assertOffline();
        tap(testId("mobile-tab-library"));
        tap(testId("library-seg-bookmarks"));
        await("exact visible synthetic bookmark set", () -> {
            String test = "(()=>{const nodes=[...document.querySelectorAll('main article h3')];"
                + "const got=nodes.filter(e=>e.getClientRects().length>0).map(e=>e.textContent.trim()).sort();"
                + "return JSON.stringify(got)===JSON.stringify(" + new JSONArray(expected) + ".sort())"
                + "&&document.querySelector('[data-testid=\"library-seg-bookmarks\"]')?.textContent.trim()==="
                + q("Bookmarks (" + expected.size() + ")") + ";})()";
            return yes(test);
        });
    }

    private void fill(String selector, String value, String prototype) throws Exception {
        assertTrue("Could not populate the existing input control", yes("(()=>{const e=document.querySelector(" + q(selector)
            + ");if(!e||!e.getClientRects().length||e.disabled)return false;const val=" + q(value)
            + ";Object.getOwnPropertyDescriptor(" + prototype + ".prototype,'value').set.call(e,val);"
            + "e.dispatchEvent(new Event('input',{bubbles:true}));return e.value===val;})()"));
    }

    private void waitNoToast() throws Exception {
        await("previous transient status dismissed", () -> yes("!document.querySelector('.gn-mobile-toast')"));
    }

    private void waitToast(String what, String predicate) throws Exception {
        await(what, () -> yes("(()=>{const s=document.querySelector('.gn-mobile-toast')?.textContent.trim()??'';return "
            + predicate + ";})()"));
    }

    private static String testId(String id) {
        assertTrue("Invalid test identifier", id.matches("[A-Za-z0-9-]{1,100}"));
        return "[data-testid=\"" + id + "\"]";
    }

    private boolean shown(String css) throws Exception {
        return yes("Boolean(document.querySelector(" + q(css) + ")?.getClientRects().length)");
    }

    private void tapText(String text) throws Exception {
        tapNode("(()=>{const matches=[...document.querySelectorAll('main button')]"
            + ".filter(b=>b.textContent.trim()===" + q(text) + ");return matches.length===1?matches[0]:null;})()");
    }

    private void tap(String css) throws Exception { tapNode("document.querySelector(" + q(css) + ")"); }

    private void tapNode(String nodeExpression) throws Exception {
        AtomicReference<JSONObject> found = new AtomicReference<>();
        await("visible unobscured user control", () -> {
            Object result = eval("(()=>{const e=" + nodeExpression + ";if(!e||!e.getClientRects().length||e.disabled)return null;"
                + "e.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});const b=e.getBoundingClientRect();"
                + "const x=b.left+b.width/2,y=b.top+b.height/2;"
                + "return e.contains(document.elementFromPoint(x,y))?{x,y,vw:innerWidth,dpr:devicePixelRatio}:null;})()");
            if (!(result instanceof JSONObject)) return false;
            found.set((JSONObject) result);
            return true;
        });
        JSONObject p = found.get();
        int[] bounds = new int[5];
        instrumentation.runOnMainSync(() -> {
            web.getLocationOnScreen(bounds);
            bounds[2] = web.getWidth();
            bounds[3] = web.getHeight();
            bounds[4] = web.isShown() && activity.hasWindowFocus() && !activity.isFinishing() ? 1 : 0;
        });
        assertEquals("Android WebView must be the actual foreground window", 1, bounds[4]);
        double scale = bounds[2] / p.getDouble("vw");
        assertTrue("Invalid Android WebView pixel scale",
            Double.isFinite(scale) && scale >= 0.5 && scale <= 6 && Math.abs(scale - p.getDouble("dpr")) <= 0.2);
        float x = (float) (p.getDouble("x") * scale);
        float y = (float) (p.getDouble("y") * scale);
        assertTrue("Touch point outside the app window", x >= 0 && x < bounds[2] && y >= 0 && y < bounds[3]);
        long down = SystemClock.uptimeMillis();
        sendTouch(down, down, MotionEvent.ACTION_DOWN, bounds[0] + x, bounds[1] + y);
        SystemClock.sleep(50);
        sendTouch(down, SystemClock.uptimeMillis(), MotionEvent.ACTION_UP, bounds[0] + x, bounds[1] + y);
        instrumentation.waitForIdleSync();
    }

    private void sendTouch(long down, long now, int action, float x, float y) {
        MotionEvent event = MotionEvent.obtain(down, now, action, x, y, 0);
        try {
            event.setSource(InputDevice.SOURCE_TOUCHSCREEN);
            instrumentation.sendPointerSync(event);
        } finally {
            event.recycle();
        }
    }

    private boolean yes(String code) throws Exception { return Boolean.TRUE.equals(eval(code)); }

    private Object eval(String code) throws Exception {
        AtomicReference<String> raw = new AtomicReference<>();
        CountDownLatch done = new CountDownLatch(1);
        instrumentation.runOnMainSync(() -> {
            if (web == null || !local(web.getUrl())) {
                done.countDown();
                return;
            }
            web.evaluateJavascript(code, result -> { raw.set(result); done.countDown(); });
        });
        assertTrue("Local Android WebView did not answer", done.await(5, TimeUnit.SECONDS));
        assertNotNull("Only the installed local WebView may be inspected", raw.get());
        return new JSONTokener(raw.get()).nextValue();
    }

    private static boolean local(String address) {
        if (address == null) return false;
        Uri uri = Uri.parse(address);
        return "localhost".equals(uri.getHost()) && uri.getUserInfo() == null
            && ("https".equals(uri.getScheme()) || "http".equals(uri.getScheme()));
    }

    private static String q(String text) { return JSONObject.quote(text); }

    private interface Condition { boolean reached() throws Exception; }

    private void await(String name, Condition predicate) throws Exception {
        long deadline = SystemClock.uptimeMillis() + 25_000;
        while (SystemClock.uptimeMillis() < deadline) {
            if (predicate.reached()) return;
            SystemClock.sleep(100);
        }
        assertTrue("Timed out: " + name, false);
    }

    private void assertOffline() {
        ConnectivityManager net = target.getSystemService(ConnectivityManager.class);
        assertNotNull("Could not verify network containment", net);
        assertNull("No active guest network is allowed in this test", net.getActiveNetwork());
    }

    private File file(String leaf) throws Exception {
        assertTrue("Unexpected proof filename", leaf.matches("[a-z0-9-]{1,64}\\.[a-z]{1,8}"));
        File child = new File(input, leaf).getCanonicalFile();
        assertEquals("Proof file outside private run directory", input, child.getParentFile());
        return child;
    }

    private File writeNew(String leaf, byte[] bytes) throws Exception {
        File dest = file(leaf);
        assertTrue("A previous interop file must not be replaced", dest.createNewFile());
        try (FileOutputStream stream = new FileOutputStream(dest)) {
            stream.write(bytes);
            stream.getFD().sync();
        }
        return dest;
    }

    private static byte[] readFile(File known, int max) throws Exception {
        assertTrue("Missing or oversized synthetic proof file", known.isFile() && known.length() > 0 && known.length() <= max);
        try (InputStream stream = Files.newInputStream(known.toPath())) { return bounded(stream, max); }
    }

    private static byte[] bounded(InputStream stream, int max) throws Exception {
        byte[] bytes = stream.readNBytes(max + 1);
        assertTrue("Expected one bounded app-private file", bytes.length > 0 && bytes.length <= max);
        return bytes;
    }

    private static JSONObject json(byte[] bytes) throws Exception {
        return new JSONObject(new String(bytes, StandardCharsets.UTF_8));
    }

    private static String digest(byte[] bytes) throws Exception {
        char[] hex = "0123456789abcdef".toCharArray();
        StringBuilder hash = new StringBuilder(64);
        for (byte b : MessageDigest.getInstance("SHA-256").digest(bytes)) {
            hash.append(hex[(b & 0xff) >>> 4]).append(hex[b & 15]);
        }
        return hash.toString();
    }

    private void status(String line) {
        Bundle status = new Bundle();
        status.putString("a5FileInterop", line);
        instrumentation.sendStatus(2, status);
    }
}

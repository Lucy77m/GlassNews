package com.glassnews.app.mobile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Xml;
import android.util.AtomicFile;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import javax.net.ssl.HttpsURLConnection;
import org.xmlpull.v1.XmlPullParser;

/**
 * Stage A4 W4 — zero-third-party background digest probe on API 26+ {@link JobService}.
 *
 * Uses only built-in {@link android.app.job.JobScheduler} (persisted, optional unmetered-only,
 * battery-not-low) — no androidx.work, no WAKE_LOCK, never loads the UI layer, no Keystore access.
 * The sanitized non-secret config file `background_sync_config.json` is the only input;
 * matched items are appended to `background_sync_inbox.json` for the JS side to consume,
 * and a single batched summary notification is posted subject to quiet hours, daily cap
 * and Android 13+ notification permission.
 */
public class GlassNewsBgSyncJobService extends JobService {

    public static final int JOB_ID = 4201;
    public static final String CHANNEL_ID = "glassnews_background_digest";
    public static final int NOTIFICATION_ID = 42;
    public static final String CONFIG_FILENAME = "background_sync_config.json";
    static final String PREFS_NAME = "glassnews_bg_sync_v1";
    static final String PREFS_KEY_DAY = "notify_day";
    static final String PREFS_KEY_COUNT = "notify_count";

    private static final int CONNECT_TIMEOUT_MS = 8_000;
    private static final int READ_TIMEOUT_MS = 8_000;
    private static final int MAX_FEED_BYTES = 512 * 1024;
    private static final int MAX_ENTRIES_PER_FEED = 20;

    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor(r -> {
        Thread thread = new Thread(r, "glassnews-bg-sync");
        thread.setDaemon(true);
        return thread;
    });

    static final Object CONFIG_LOCK = new Object();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    // onStartJob, onStopJob, onDestroy and the completion handler all run on the main looper.
    private BackgroundProbeControl activeRun;
    private Future<?> activeTask;

    public static boolean scheduleOrCancel(Context context, BackgroundSyncConfigCodec.Config config) {
        if (context == null) return false;
        android.app.job.JobScheduler scheduler =
            (android.app.job.JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (scheduler == null) return false;
        boolean enable = config != null && config.enabled && !config.feeds.isEmpty();
        long intervalMs = enable ? Math.max(BackgroundSyncConfigCodec.MIN_INTERVAL_MINUTES, config.intervalMinutes) * 60_000L : 0L;
        int network = enable && config.wifiOnly ? JobInfo.NETWORK_TYPE_UNMETERED : JobInfo.NETWORK_TYPE_ANY;
        return BackgroundProbeControl.apply(enable, new BackgroundProbeControl.Scheduler() {
            public boolean pending() { return scheduler.getPendingJob(JOB_ID) != null; }
            public boolean matches() {
                JobInfo job = scheduler.getPendingJob(JOB_ID);
                return job != null && job.isPeriodic() && job.isPersisted() &&
                    job.getIntervalMillis() == intervalMs && job.isRequireBatteryNotLow() == config.batteryNotLow &&
                    job.getNetworkType() == network &&
                    job.getService().equals(new ComponentName(context, GlassNewsBgSyncJobService.class));
            }
            public void cancel() { scheduler.cancel(JOB_ID); }
            public boolean replace() {
                JobInfo.Builder builder = new JobInfo.Builder(JOB_ID, new ComponentName(context, GlassNewsBgSyncJobService.class));
                builder.setPersisted(true);
                builder.setPeriodic(intervalMs);
                builder.setRequiresBatteryNotLow(config.batteryNotLow);
                builder.setRequiredNetworkType(network);
                return scheduler.schedule(builder.build()) == android.app.job.JobScheduler.RESULT_SUCCESS;
            }
        });
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        stopActive();
        final BackgroundProbeControl run = new BackgroundProbeControl(SystemClock::elapsedRealtime, 45_000L);
        activeRun = run;
        activeTask = EXECUTOR.submit(() -> {
            try { runProbe(run); }
            catch (Exception ignored) { /* A bounded, interrupted or failed probe retries next interval. */ }
            finally {
                mainHandler.post(() -> {
                    if (activeRun != run) return;
                    activeRun = null; activeTask = null;
                    jobFinished(params, false);
                });
            }
        });
        return true;
    }

    private void stopActive() {
        if (activeRun != null) {
            Runnable abort = activeRun.stop();
            activeRun = null;
            if (activeTask != null) activeTask.cancel(true);
            activeTask = null;
            if (abort != null) {
                Thread release = new Thread(abort, "glassnews-bg-release");
                release.setDaemon(true); release.start();
            }
        }
    }

    @Override
    public boolean onStopJob(JobParameters params) { stopActive(); return false; }
    @Override
    public void onDestroy() { stopActive(); super.onDestroy(); }

    private void runProbe(BackgroundProbeControl run) throws Exception {
        run.check();
        BackgroundSyncConfigCodec.Config config = readConfig();
        if (config == null || !config.enabled || config.feeds.isEmpty()) {
            return;
        }
        Date now = new Date();
        String nowIso = java.time.Instant.ofEpochMilli(now.getTime()).toString();
        List<BackgroundSyncConfigCodec.InboxItem> newItems = new ArrayList<>();
        List<BackgroundSyncConfigCodec.InboxItem> notifyItems = new ArrayList<>();
        Set<String> seen = new HashSet<>();

        for (BackgroundSyncConfigCodec.Feed feed : config.feeds) {
            run.check();
            if (!BackgroundSyncConfigCodec.isPublicHttpsUrl(feed.url)) {
                continue;
            }
            List<FeedEntry> entries;
            try {
                entries = fetchAndParseFeed(feed.url, run);
            } catch (Exception ignored) {
                // One failing feed never blocks the other feeds.
                continue;
            }
            for (FeedEntry entry : entries) {
                run.check();
                if (entry == null || entry.link.isEmpty() || entry.title.isEmpty()) {
                    continue;
                }
                if (!BackgroundSyncConfigCodec.isPublicHttpsUrl(entry.link)) {
                    continue;
                }
                for (BackgroundSyncConfigCodec.Rule rule : config.rules) {
                    if (!BackgroundSyncConfigCodec.matchesRule(
                        rule,
                        entry.title,
                        entry.summary,
                        "",
                        "rss",
                        0
                    )) {
                        continue;
                    }
                    String dedupeKey = rule.id + "|" + entry.link;
                    if (seen.contains(dedupeKey)) {
                        continue;
                    }
                    seen.add(dedupeKey);
                    String itemId = "bg-" + UUID.nameUUIDFromBytes(dedupeKey.getBytes(StandardCharsets.UTF_8));
                    BackgroundSyncConfigCodec.InboxItem item =
                        new BackgroundSyncConfigCodec.InboxItem(
                            itemId,
                            rule.id,
                            entry.title,
                            entry.summary,
                            entry.link,
                            feed.title,
                            entry.publishedAt,
                            nowIso
                        );
                    if (!item.isValid()) {
                        continue;
                    }
                    newItems.add(item);
                    if (rule.notify) {
                        notifyItems.add(item);
                    }
                }
            }
        }

        if (!newItems.isEmpty()) {
            run.effect(() -> new GlassNewsBackgroundInbox(getFilesDir()).append(newItems));
        }
        run.effect(() -> maybeNotify(config, notifyItems, now));
    }

    private BackgroundSyncConfigCodec.Config readConfig() {
        synchronized (CONFIG_LOCK) {
            AtomicFile file = new AtomicFile(new File(getFilesDir(), CONFIG_FILENAME));
            try (FileInputStream in = file.openRead()) {
                byte[] bytes = readLimited(in, 256 * 1024);
                return bytes == null ? null : BackgroundSyncConfigCodec.parseConfig(new String(bytes, StandardCharsets.UTF_8));
            } catch (Exception ex) { return null; }
        }
    }

    private void maybeNotify(
        BackgroundSyncConfigCodec.Config config,
        List<BackgroundSyncConfigCodec.InboxItem> notifyItems,
        Date now
    ) {
        if (notifyItems.isEmpty()) {
            return;
        }
        if (!BackgroundSyncConfigCodec.canSendNotification(config, readTodayNotificationCount())) {
            return;
        }
        if (BackgroundSyncConfigCodec.isWithinQuietHours(config, now)) {
            return;
        }
        if (!hasNotificationPermission()) {
            return;
        }
        try {
            NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (manager == null) {
                return;
            }
            ensureNotificationChannel(manager);
            StringBuilder bigText = new StringBuilder();
            int maxLines = Math.min(3, notifyItems.size());
            for (int i = 0; i < maxLines; i++) {
                if (i > 0) {
                    bigText.append('\n');
                }
                bigText.append("• ").append(notifyItems.get(i).title);
            }
            Notification.Builder builder = new Notification.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_digest)
                .setContentTitle(getString(R.string.bg_sync_notification_title))
                .setContentText(getString(R.string.bg_sync_notification_body, notifyItems.size()))
                .setStyle(new Notification.BigTextStyle().bigText(bigText.toString()))
                .setAutoCancel(true)
                .setOnlyAlertOnce(true)
                .setContentIntent(buildContentIntent());
            manager.notify(NOTIFICATION_ID, builder.build());
            incrementTodayNotificationCount();
        } catch (Exception ignored) {
            // Notification failures are non-fatal; inbox items are already persisted.
        }
    }

    private boolean hasNotificationPermission() {
        if (Build.VERSION.SDK_INT < 33) {
            return true;
        }
        try {
            return checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED;
        } catch (Exception ex) {
            return false;
        }
    }

    private int readTodayNotificationCount() {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        String today = LocalDate.now().toString();
        if (!today.equals(prefs.getString(PREFS_KEY_DAY, ""))) {
            return 0;
        }
        return prefs.getInt(PREFS_KEY_COUNT, 0);
    }

    private void incrementTodayNotificationCount() {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        String today = LocalDate.now().toString();
        int count = readTodayNotificationCount() + 1;
        prefs.edit().putString(PREFS_KEY_DAY, today).putInt(PREFS_KEY_COUNT, count).apply();
    }

    private void ensureNotificationChannel(NotificationManager manager) {
        if (manager.getNotificationChannel(CHANNEL_ID) != null) {
            return;
        }
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            getString(R.string.bg_sync_channel_name),
            NotificationManager.IMPORTANCE_DEFAULT
        );
        channel.setShowBadge(false);
        manager.createNotificationChannel(channel);
    }

    private PendingIntent buildContentIntent() {
        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setAction(Intent.ACTION_MAIN);
        launchIntent.addCategory(Intent.CATEGORY_LAUNCHER);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(
            this,
            1,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private static List<FeedEntry> fetchAndParseFeed(String urlText, BackgroundProbeControl run) throws IOException {
        run.check();
        URL url = new URL(urlText);
        HttpURLConnection raw = (HttpURLConnection) url.openConnection();
        if (!(raw instanceof HttpsURLConnection)) {
            raw.disconnect();
            return new ArrayList<>();
        }
        HttpsURLConnection connection = (HttpsURLConnection) raw;
        try {
            run.track(connection::disconnect);
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(run.timeout(CONNECT_TIMEOUT_MS));
            connection.setReadTimeout(run.timeout(READ_TIMEOUT_MS));
            connection.setRequestMethod("GET");
            connection.setRequestProperty("User-Agent", "GlassNewsMobile/0.1.1 (BackgroundProbe)");
            connection.setRequestProperty(
                "Accept",
                "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.1"
            );
            int status = connection.getResponseCode();
            if (status != 200) {
                // Hard reject redirects (3xx) and errors — never follow to another host.
                return new ArrayList<>();
            }
            try (InputStream in = connection.getInputStream()) {
                byte[] body = readLimited(in, MAX_FEED_BYTES, run);
                if (body == null || body.length == 0) {
                    return new ArrayList<>();
                }
                return parseFeedXml(body);
            }
        } finally {
            run.untrack();
            try {
                connection.disconnect();
            } catch (Exception ignored) {
                // no-op
            }
        }
    }

    private static List<FeedEntry> parseFeedXml(byte[] body) {
        List<FeedEntry> entries = new ArrayList<>();
        try {
            XmlPullParser parser = Xml.newPullParser();
            parser.setInput(new ByteArrayInputStream(body), "UTF-8");
            boolean inItem = false;
            boolean inEntry = false;
            String currentTag = "";
            StringBuilder title = new StringBuilder();
            StringBuilder link = new StringBuilder();
            StringBuilder summary = new StringBuilder();
            StringBuilder published = new StringBuilder();
            StringBuilder atomHref = new StringBuilder();
            int event = parser.getEventType();
            while (event != XmlPullParser.END_DOCUMENT && entries.size() < MAX_ENTRIES_PER_FEED) {
                if (event == XmlPullParser.START_TAG) {
                    String name = parser.getName();
                    if ("item".equals(name)) {
                        inItem = true;
                        title.setLength(0);
                        link.setLength(0);
                        summary.setLength(0);
                        published.setLength(0);
                        atomHref.setLength(0);
                        currentTag = "";
                    } else if ("entry".equals(name)) {
                        inEntry = true;
                        title.setLength(0);
                        link.setLength(0);
                        summary.setLength(0);
                        published.setLength(0);
                        atomHref.setLength(0);
                        currentTag = "";
                    } else if (inItem || inEntry) {
                        currentTag = name;
                        if ("link".equals(name)) {
                            String href = parser.getAttributeValue(null, "href");
                            if (href != null && !href.trim().isEmpty()) {
                                String rel = parser.getAttributeValue(null, "rel");
                                if (atomHref.length() == 0 || rel == null || "alternate".equals(rel)) {
                                    atomHref.setLength(0);
                                    atomHref.append(href.trim());
                                }
                            }
                        }
                    }
                } else if (event == XmlPullParser.TEXT) {
                    if (inItem || inEntry) {
                        String text = parser.getText();
                        if (text != null && !text.isEmpty()) {
                            appendLimited(currentTag, title, link, summary, published, text);
                        }
                    }
                } else if (event == XmlPullParser.END_TAG) {
                    String name = parser.getName();
                    if (("item".equals(name) && inItem) || ("entry".equals(name) && inEntry)) {
                        String rawLink = atomHref.length() > 0 ? atomHref.toString() : link.toString();
                        String cleanTitle = cleanXmlText(title.toString(), 300);
                        String cleanLink = rawLink == null ? "" : rawLink.trim();
                        String cleanSummary = cleanXmlText(summary.toString(), 800);
                        String cleanPublished = cleanXmlText(published.toString(), 80);
                        if (!cleanTitle.isEmpty() && !cleanLink.isEmpty()) {
                            entries.add(new FeedEntry(cleanTitle, cleanLink, cleanSummary, cleanPublished));
                        }
                        inItem = false;
                        inEntry = false;
                        currentTag = "";
                    } else if (inItem || inEntry) {
                        currentTag = "";
                    }
                }
                event = parser.next();
            }
        } catch (Exception ignored) {
            // Malformed feeds simply yield the entries parsed so far.
        }
        return entries;
    }

    private static void appendLimited(
        String tag,
        StringBuilder title,
        StringBuilder link,
        StringBuilder summary,
        StringBuilder published,
        String text
    ) {
        if (tag == null) {
            return;
        }
        switch (tag) {
            case "title":
                if (title.length() < 1024) {
                    title.append(text);
                }
                break;
            case "link":
                if (link.length() < 1024) {
                    link.append(text);
                }
                break;
            case "description":
            case "summary":
            case "content":
                if (summary.length() < 4096) {
                    summary.append(text);
                }
                break;
            case "pubDate":
            case "published":
            case "updated":
                if (published.length() < 160) {
                    published.append(text);
                }
                break;
            default:
                break;
        }
    }

    private static String cleanXmlText(String raw, int maxLength) {
        if (raw == null) {
            return "";
        }
        String noTags = raw.replaceAll("<[^>]*>", " ");
        String decoded = noTags
            .replace("&amp;", "&")
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&quot;", "\"")
            .replace("&#39;", "'")
            .replace("&apos;", "'")
            .replace("&nbsp;", " ");
        String collapsed = decoded.replaceAll("\\s+", " ").trim();
        if (collapsed.length() <= maxLength) {
            return collapsed;
        }
        return collapsed.substring(0, maxLength);
    }

    private static byte[] readLimited(InputStream in, int maxBytes) throws IOException {
        return readLimited(in, maxBytes, null);
    }

    private static byte[] readLimited(InputStream in, int maxBytes, BackgroundProbeControl run) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int total = 0;
        int read;
        while (true) {
            if (run != null) run.check();
            read = in.read(buffer);
            if (read < 0) break;
            if (read == 0) {
                continue;
            }
            total += read;
            if (total > maxBytes) {
                return null;
            }
            out.write(buffer, 0, read);
        }
        return out.toByteArray();
    }

    private static final class FeedEntry {
        final String title;
        final String link;
        final String summary;
        final String publishedAt;

        FeedEntry(String title, String link, String summary, String publishedAt) {
            this.title = title;
            this.link = link;
            this.summary = summary;
            this.publishedAt = publishedAt;
        }
    }
}

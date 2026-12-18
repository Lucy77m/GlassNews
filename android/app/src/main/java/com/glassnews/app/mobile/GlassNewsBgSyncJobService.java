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
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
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
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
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
    public static final String INBOX_FILENAME = "background_sync_inbox.json";
    static final String PREFS_NAME = "glassnews_bg_sync_v1";
    static final String PREFS_KEY_DAY = "notify_day";
    static final String PREFS_KEY_COUNT = "notify_count";

    static final Object INBOX_LOCK = new Object();

    private static final int CONNECT_TIMEOUT_MS = 8_000;
    private static final int READ_TIMEOUT_MS = 8_000;
    private static final int MAX_FEED_BYTES = 512 * 1024;
    private static final int MAX_ENTRIES_PER_FEED = 20;

    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor(r -> {
        Thread thread = new Thread(r, "glassnews-bg-sync");
        thread.setDaemon(true);
        return thread;
    });

    /** Schedule or cancel the persisted probe job according to the sanitized config. */
    public static void scheduleOrCancel(Context context, BackgroundSyncConfigCodec.Config config) {
        if (context == null) {
            return;
        }
        try {
            android.app.job.JobScheduler scheduler =
                (android.app.job.JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (scheduler == null) {
                return;
            }
            scheduler.cancel(JOB_ID);
            if (config == null || !config.enabled || config.feeds.isEmpty()) {
                return;
            }
            JobInfo.Builder builder = new JobInfo.Builder(
                JOB_ID,
                new ComponentName(context, GlassNewsBgSyncJobService.class)
            );
            builder.setPersisted(true);
            long intervalMs = Math.max(
                BackgroundSyncConfigCodec.MIN_INTERVAL_MINUTES,
                config.intervalMinutes
            ) * 60_000L;
            builder.setPeriodic(intervalMs);
            builder.setRequiresBatteryNotLow(config.batteryNotLow);
            builder.setRequiredNetworkType(
                config.wifiOnly ? JobInfo.NETWORK_TYPE_UNMETERED : JobInfo.NETWORK_TYPE_ANY
            );
            scheduler.schedule(builder.build());
        } catch (Exception ignored) {
            // Scheduling failures never crash the app; the next foreground save retries.
        }
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        EXECUTOR.execute(() -> {
            try {
                runProbe();
            } catch (Exception ignored) {
                // Single-run failures are isolated; onStopJob/retries are not requested.
            } finally {
                jobFinished(params, false);
            }
        });
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return false;
    }

    private void runProbe() {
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
            if (!BackgroundSyncConfigCodec.isPublicHttpsUrl(feed.url)) {
                continue;
            }
            List<FeedEntry> entries;
            try {
                entries = fetchAndParseFeed(feed.url);
            } catch (Exception ignored) {
                // One failing feed never blocks the other feeds.
                continue;
            }
            for (FeedEntry entry : entries) {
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
            appendInbox(newItems);
        }
        maybeNotify(config, notifyItems, now);
    }

    private BackgroundSyncConfigCodec.Config readConfig() {
        File file = new File(getFilesDir(), CONFIG_FILENAME);
        if (!file.isFile()) {
            return null;
        }
        try (FileInputStream in = new FileInputStream(file)) {
            byte[] bytes = readLimited(in, 256 * 1024);
            if (bytes == null) {
                return null;
            }
            return BackgroundSyncConfigCodec.parseConfig(new String(bytes, StandardCharsets.UTF_8));
        } catch (Exception ex) {
            return null;
        }
    }

    private void appendInbox(List<BackgroundSyncConfigCodec.InboxItem> items) {
        synchronized (INBOX_LOCK) {
            try {
                File file = new File(getFilesDir(), INBOX_FILENAME);
                List<String> existing = readExistingInboxItems(file);
                JSONArray merged = new JSONArray();
                for (String raw : existing) {
                    try {
                        merged.put(new JSONObject(raw));
                    } catch (JSONException ignored) {
                        // drop corrupt existing rows
                    }
                }
                for (BackgroundSyncConfigCodec.InboxItem item : items) {
                    if (!item.isValid()) {
                        continue;
                    }
                    try {
                        merged.put(item.toJson());
                    } catch (JSONException ignored) {
                        // skip malformed entry
                    }
                }
                int start = Math.max(0, merged.length() - BackgroundSyncConfigCodec.MAX_INBOX_ITEMS);
                JSONArray trimmed = new JSONArray();
                for (int i = start; i < merged.length(); i++) {
                    trimmed.put(merged.optJSONObject(i));
                }
                JSONObject root = new JSONObject();
                root.put("items", trimmed);
                byte[] bytes = root.toString().getBytes(StandardCharsets.UTF_8);
                try (FileOutputStream out = new FileOutputStream(file)) {
                    out.write(bytes);
                    out.flush();
                }
            } catch (Exception ignored) {
                // Storage failures degrade honestly; next probe retries.
            }
        }
    }

    private static List<String> readExistingInboxItems(File file) {
        List<String> out = new ArrayList<>();
        if (!file.isFile()) {
            return out;
        }
        try (FileInputStream in = new FileInputStream(file)) {
            byte[] bytes = readLimited(in, 512 * 1024);
            if (bytes == null) {
                return out;
            }
            String text = new String(bytes, StandardCharsets.UTF_8).trim();
            if (text.isEmpty()) {
                return out;
            }
            JSONArray array;
            if (text.startsWith("[")) {
                array = new JSONArray(text);
            } else {
                JSONObject root = new JSONObject(text);
                array = root.optJSONArray("items");
            }
            if (array != null) {
                for (int i = 0; i < array.length(); i++) {
                    JSONObject item = array.optJSONObject(i);
                    if (item != null) {
                        out.add(item.toString());
                    }
                }
            }
        } catch (Exception ignored) {
            // Corrupt inbox is safely ignored and replaced with fresh items.
        }
        return out;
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

    private static List<FeedEntry> fetchAndParseFeed(String urlText) throws IOException {
        URL url = new URL(urlText);
        HttpURLConnection raw = (HttpURLConnection) url.openConnection();
        if (!(raw instanceof HttpsURLConnection)) {
            raw.disconnect();
            return new ArrayList<>();
        }
        HttpsURLConnection connection = (HttpsURLConnection) raw;
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(READ_TIMEOUT_MS);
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
                byte[] body = readLimited(in, MAX_FEED_BYTES);
                if (body == null || body.length == 0) {
                    return new ArrayList<>();
                }
                return parseFeedXml(body);
            }
        } finally {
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
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int total = 0;
        int read;
        while ((read = in.read(buffer)) >= 0) {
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

package com.glassnews.app.mobile;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Stage A4 W4 — pure Java codec/validator/matcher for the zero-dependency background
 * sync probe ({@link GlassNewsBgSyncJobService}).
 *
 * Zero Android framework dependencies (only org.json, mirrored on the JVM test classpath)
 * so JUnit 4 can verify config sanitization, SSRF validation, quiet hours across midnight,
 * keyword rule matching and notification gating directly on JVM.
 *
 * The config carries only non-secret values: feed URLs, interval, quiet hours, daily cap
 * and keyword rules. Any unknown/credential field is dropped by {@link Config#toJsonString()}.
 */
public final class BackgroundSyncConfigCodec {

    public static final String CONFIG_FILENAME = "background_sync_config.json";
    public static final String INBOX_FILENAME = "background_sync_inbox.json";
    public static final int VERSION = 1;

    public static final int MIN_INTERVAL_MINUTES = 15;
    public static final int MAX_INTERVAL_MINUTES = 720;
    public static final int MAX_FEEDS = 12;
    public static final int MAX_RULES = 20;
    public static final int MAX_KEYWORDS = 20;
    public static final int MAX_INBOX_ITEMS = 100;
    public static final int MAX_KEYWORD_LENGTH = 80;
    public static final int MAX_URL_LENGTH = 2048;

    public static final String DEFAULT_QUIET_START = "23:00";
    public static final String DEFAULT_QUIET_END = "07:00";

    private static final Pattern CLOCK_PATTERN = Pattern.compile("^([01]?\\d|2[0-3]):([0-5]\\d)$");
    private static final Pattern IPV4_PATTERN = Pattern.compile("^(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})$");
    private static final Pattern HOST_PATTERN = Pattern.compile("^[a-z0-9-]+(?:\\.[a-z0-9-]+)+$");
    private static final Pattern SCHEME_PATTERN = Pattern.compile("^[A-Za-z][A-Za-z0-9+.-]*:");

    private BackgroundSyncConfigCodec() {}

    public static final class Rule {
        public final String id;
        public final String name;
        public final String matchMode;
        public final List<String> keywords;
        public final List<String> excludeKeywords;
        public final List<String> categories;
        public final List<String> platforms;
        public final int minHeatIndex;
        public final boolean notify;

        public Rule(
            String id,
            String name,
            String matchMode,
            List<String> keywords,
            List<String> excludeKeywords,
            List<String> categories,
            List<String> platforms,
            int minHeatIndex,
            boolean notify
        ) {
            this.id = id;
            this.name = name;
            this.matchMode = "any".equals(matchMode) ? "any" : "all";
            this.keywords = keywords;
            this.excludeKeywords = excludeKeywords;
            this.categories = categories;
            this.platforms = platforms;
            this.minHeatIndex = minHeatIndex;
            this.notify = notify;
        }

        JSONObject toJson() throws JSONException {
            JSONObject json = new JSONObject();
            json.put("id", id);
            json.put("name", name);
            json.put("matchMode", matchMode);
            json.put("keywords", toJsonArray(keywords));
            json.put("excludeKeywords", toJsonArray(excludeKeywords));
            json.put("categories", toJsonArray(categories));
            json.put("platforms", toJsonArray(platforms));
            json.put("minHeatIndex", minHeatIndex);
            json.put("notify", notify);
            return json;
        }
    }

    public static final class Feed {
        public final String url;
        public final String title;

        public Feed(String url, String title) {
            this.url = url;
            this.title = title;
        }

        JSONObject toJson() throws JSONException {
            JSONObject json = new JSONObject();
            json.put("url", url);
            json.put("title", title);
            return json;
        }
    }

    public static final class Config {
        public final int version;
        public final String generatedAt;
        public final boolean enabled;
        public final int intervalMinutes;
        public final boolean wifiOnly;
        public final boolean batteryNotLow;
        public final boolean notificationsEnabled;
        public final String quietHoursStart;
        public final String quietHoursEnd;
        public final int dailyNotificationCap;
        public final List<Rule> rules;
        public final List<Feed> feeds;

        public Config(
            String generatedAt,
            boolean enabled,
            int intervalMinutes,
            boolean wifiOnly,
            boolean batteryNotLow,
            boolean notificationsEnabled,
            String quietHoursStart,
            String quietHoursEnd,
            int dailyNotificationCap,
            List<Rule> rules,
            List<Feed> feeds
        ) {
            this.version = VERSION;
            this.generatedAt = generatedAt;
            this.enabled = enabled;
            this.intervalMinutes = intervalMinutes;
            this.wifiOnly = wifiOnly;
            this.batteryNotLow = batteryNotLow;
            this.notificationsEnabled = notificationsEnabled;
            this.quietHoursStart = quietHoursStart;
            this.quietHoursEnd = quietHoursEnd;
            this.dailyNotificationCap = dailyNotificationCap;
            this.rules = rules;
            this.feeds = feeds;
        }

        /** Only whitelisted non-secret fields are ever serialized. */
        public String toJsonString() {
            JSONObject json = new JSONObject();
            try {
                json.put("version", version);
                json.put("generatedAt", generatedAt);
                json.put("enabled", enabled);
                json.put("intervalMinutes", intervalMinutes);
                json.put("wifiOnly", wifiOnly);
                json.put("batteryNotLow", batteryNotLow);
                json.put("notificationsEnabled", notificationsEnabled);
                json.put("quietHoursStart", quietHoursStart);
                json.put("quietHoursEnd", quietHoursEnd);
                json.put("dailyNotificationCap", dailyNotificationCap);
                JSONArray ruleArray = new JSONArray();
                for (Rule rule : rules) {
                    ruleArray.put(rule.toJson());
                }
                json.put("rules", ruleArray);
                JSONArray feedArray = new JSONArray();
                for (Feed feed : feeds) {
                    feedArray.put(feed.toJson());
                }
                json.put("feeds", feedArray);
            } catch (JSONException ignored) {
                // JSONObject.put never throws for primitive/list-free values handled above.
            }
            return json.toString();
        }
    }

    public static final class InboxItem {
        public final String id;
        public final String ruleId;
        public final String title;
        public final String summary;
        public final String url;
        public final String source;
        public final String publishedAt;
        public final String matchedAt;

        public InboxItem(
            String id,
            String ruleId,
            String title,
            String summary,
            String url,
            String source,
            String publishedAt,
            String matchedAt
        ) {
            this.id = sanitizeText(id, 160);
            this.ruleId = sanitizeText(ruleId, 120);
            this.title = sanitizeText(title, 300);
            this.summary = sanitizeText(summary, 1200);
            this.url = url == null ? "" : url.trim();
            this.source = sanitizeText(source, 60);
            this.publishedAt = sanitizeText(publishedAt, 80);
            this.matchedAt = sanitizeText(matchedAt, 40);
        }

        public boolean isValid() {
            return !title.isEmpty() && isPublicHttpsUrl(url);
        }

        JSONObject toJson() throws JSONException {
            JSONObject json = new JSONObject();
            if (!id.isEmpty()) {
                json.put("id", id);
            }
            if (!ruleId.isEmpty()) {
                json.put("ruleId", ruleId);
            }
            json.put("title", title);
            if (!summary.isEmpty()) {
                json.put("summary", summary);
            }
            json.put("url", url);
            if (!source.isEmpty()) {
                json.put("source", source);
            }
            if (!publishedAt.isEmpty()) {
                json.put("publishedAt", publishedAt);
            }
            if (!matchedAt.isEmpty()) {
                json.put("matchedAt", matchedAt);
            }
            return json;
        }
    }

    private static JSONArray toJsonArray(List<String> values) {
        JSONArray array = new JSONArray();
        for (String value : values) {
            array.put(value);
        }
        return array;
    }

    public static Config parseConfig(String rawJson) {
        if (rawJson == null || rawJson.trim().isEmpty()) {
            return null;
        }
        try {
            JSONObject json = new JSONObject(rawJson);
            if (json.optInt("version", 0) != VERSION) {
                return null;
            }
            String generatedAt = json.optString("generatedAt", "");
            if (generatedAt.length() > 60) {
                generatedAt = generatedAt.substring(0, 60);
            }
            boolean enabled = json.optBoolean("enabled", false);
            int intervalMinutes = clampInt(
                json.opt("intervalMinutes"),
                60,
                MIN_INTERVAL_MINUTES,
                MAX_INTERVAL_MINUTES
            );
            boolean wifiOnly = json.optBoolean("wifiOnly", true);
            boolean batteryNotLow = json.optBoolean("batteryNotLow", true);
            boolean notificationsEnabled = json.optBoolean("notificationsEnabled", true);
            String quietStart = cleanClock(json.optString("quietHoursStart", ""), DEFAULT_QUIET_START);
            String quietEnd = cleanClock(json.optString("quietHoursEnd", ""), DEFAULT_QUIET_END);
            int dailyCap = clampInt(json.opt("dailyNotificationCap"), 3, 1, 20);

            List<Rule> rules = new ArrayList<>();
            JSONArray ruleArray = json.optJSONArray("rules");
            if (ruleArray != null) {
                for (int i = 0; i < ruleArray.length() && rules.size() < MAX_RULES; i++) {
                    JSONObject item = ruleArray.optJSONObject(i);
                    if (item == null) {
                        continue;
                    }
                    Rule rule = parseRule(item);
                    if (rule != null) {
                        rules.add(rule);
                    }
                }
            }

            List<Feed> feeds = new ArrayList<>();
            Set<String> seenUrls = new HashSet<>();
            JSONArray feedArray = json.optJSONArray("feeds");
            if (feedArray != null) {
                for (int i = 0; i < feedArray.length() && feeds.size() < MAX_FEEDS; i++) {
                    JSONObject item = feedArray.optJSONObject(i);
                    if (item == null) {
                        continue;
                    }
                    String rawUrl = item.optString("url", "");
                    if (!isPublicHttpsUrl(rawUrl)) {
                        continue;
                    }
                    String normalizedUrl = rawUrl.trim();
                    if (seenUrls.contains(normalizedUrl)) {
                        continue;
                    }
                    seenUrls.add(normalizedUrl);
                    String title = sanitizeText(item.optString("title", ""), 80);
                    if (title.isEmpty()) {
                        title = hostOf(normalizedUrl);
                    }
                    feeds.add(new Feed(normalizedUrl, title));
                }
            }
            return new Config(
                generatedAt,
                enabled,
                intervalMinutes,
                wifiOnly,
                batteryNotLow,
                notificationsEnabled,
                quietStart,
                quietEnd,
                dailyCap,
                rules,
                feeds
            );
        } catch (JSONException ex) {
            return null;
        }
    }

    private static Rule parseRule(JSONObject item) {
        String id = sanitizeText(item.optString("id", ""), 120);
        if (id.isEmpty()) {
            return null;
        }
        String name = sanitizeText(item.optString("name", ""), 100);
        if (name.isEmpty()) {
            name = id;
        }
        String matchMode = "any".equalsIgnoreCase(item.optString("matchMode", "all")) ? "any" : "all";
        int minHeat = clampInt(item.opt("minHeatIndex"), 0, 0, 100);
        boolean notify = item.optBoolean("notify", false);
        return new Rule(
            id,
            name,
            matchMode,
            cleanStringList(item.optJSONArray("keywords"), MAX_KEYWORDS, MAX_KEYWORD_LENGTH),
            cleanStringList(item.optJSONArray("excludeKeywords"), MAX_KEYWORDS, MAX_KEYWORD_LENGTH),
            cleanStringList(item.optJSONArray("categories"), 8, 40),
            cleanStringList(item.optJSONArray("platforms"), 12, 40),
            minHeat,
            notify
        );
    }

    public static String buildInboxJson(List<InboxItem> items) {
        JSONArray array = new JSONArray();
        int count = 0;
        if (items != null) {
            for (InboxItem item : items) {
                if (item == null || !item.isValid()) {
                    continue;
                }
                if (count >= MAX_INBOX_ITEMS) {
                    break;
                }
                try {
                    array.put(item.toJson());
                    count += 1;
                } catch (JSONException ignored) {
                    // skip malformed entry
                }
            }
        }
        JSONObject root = new JSONObject();
        try {
            root.put("items", array);
        } catch (JSONException ignored) {
            // unreachable
        }
        return root.toString();
    }

    /** Clamp + sanitize a free-text field; newlines collapse to spaces. */
    public static String sanitizeText(String raw, int maxLength) {
        if (raw == null || maxLength <= 0) {
            return "";
        }
        String cleaned = raw.replace('\n', ' ').replace('\r', ' ').replace('\t', ' ').trim();
        if (cleaned.isEmpty()) {
            return "";
        }
        return cleaned.length() <= maxLength ? cleaned : cleaned.substring(0, maxLength);
    }

    /** Clean `HH:MM` clock; returns fallback when invalid. */
    public static String cleanClock(String raw, String fallback) {
        if (raw != null) {
            Matcher matcher = CLOCK_PATTERN.matcher(raw.trim());
            if (matcher.matches()) {
                int hour = Integer.parseInt(matcher.group(1));
                return String.format(Locale.ROOT, "%02d:%s", hour, matcher.group(2));
            }
        }
        return fallback;
    }

    /** Minutes since local midnight for `HH:MM`, or -1 when malformed. */
    public static int parseClockMinutes(String clock) {
        if (clock == null) {
            return -1;
        }
        Matcher matcher = CLOCK_PATTERN.matcher(clock.trim());
        if (!matcher.matches()) {
            return -1;
        }
        int hour = Integer.parseInt(matcher.group(1));
        int minute = Integer.parseInt(matcher.group(2));
        return hour * 60 + minute;
    }

    /** True when the minute-of-day falls in the quiet window, including windows crossing midnight. */
    public static boolean isWithinQuietHours(String startClock, String endClock, int minuteOfDay) {
        int start = parseClockMinutes(startClock);
        int end = parseClockMinutes(endClock);
        if (start < 0 || end < 0 || start == end || minuteOfDay < 0 || minuteOfDay >= 24 * 60) {
            return false;
        }
        if (start < end) {
            return minuteOfDay >= start && minuteOfDay < end;
        }
        return minuteOfDay >= start || minuteOfDay < end;
    }

    public static boolean isWithinQuietHours(String startClock, String endClock, java.util.Date now) {
        Calendar calendar = Calendar.getInstance();
        if (now != null) {
            calendar.setTime(now);
        }
        int minuteOfDay = calendar.get(Calendar.HOUR_OF_DAY) * 60 + calendar.get(Calendar.MINUTE);
        return isWithinQuietHours(startClock, endClock, minuteOfDay);
    }

    public static boolean isWithinQuietHours(Config config, java.util.Date now) {
        if (config == null) {
            return false;
        }
        return isWithinQuietHours(config.quietHoursStart, config.quietHoursEnd, now);
    }

    /**
     * Matches one text-based rule against a feed item. Categories/platforms/heat constraints
     * are honored when present; the RSS probe passes category="" / platform="rss" / heat=0.
     */
    public static boolean matchesRule(
        Rule rule,
        String title,
        String summary,
        String category,
        String platform,
        int heatIndex
    ) {
        if (rule == null) {
            return false;
        }
        if (rule.minHeatIndex > 0 && heatIndex < rule.minHeatIndex) {
            return false;
        }
        String cleanCategory = category == null ? "" : category.trim().toLowerCase(Locale.ROOT);
        if (!rule.categories.isEmpty() && !containsIgnoreCase(rule.categories, cleanCategory)) {
            return false;
        }
        String cleanPlatform = platform == null ? "" : platform.trim().toLowerCase(Locale.ROOT);
        if (!rule.platforms.isEmpty() && !containsIgnoreCase(rule.platforms, cleanPlatform)) {
            return false;
        }
        String haystack = ((title == null ? "" : title) + " " + (summary == null ? "" : summary))
            .toLowerCase(Locale.ROOT);
        for (String excluded : rule.excludeKeywords) {
            if (!excluded.isEmpty() && haystack.contains(excluded.toLowerCase(Locale.ROOT))) {
                return false;
            }
        }
        if (rule.keywords.isEmpty()) {
            return true;
        }
        if ("any".equals(rule.matchMode)) {
            for (String keyword : rule.keywords) {
                if (!keyword.isEmpty() && haystack.contains(keyword.toLowerCase(Locale.ROOT))) {
                    return true;
                }
            }
            return false;
        }
        for (String keyword : rule.keywords) {
            if (keyword.isEmpty() || !haystack.contains(keyword.toLowerCase(Locale.ROOT))) {
                return false;
            }
        }
        return true;
    }

    /** Daily-cap gate for the single batched summary notification. */
    public static boolean canSendNotification(Config config, int notificationsSentToday) {
        if (config == null || !config.notificationsEnabled || config.dailyNotificationCap <= 0) {
            return false;
        }
        return Math.max(0, notificationsSentToday) < config.dailyNotificationCap;
    }

    private static boolean containsIgnoreCase(List<String> values, String needle) {
        for (String value : values) {
            if (value != null && value.toLowerCase(Locale.ROOT).equals(needle)) {
                return true;
            }
        }
        return false;
    }

    private static int clampInt(Object raw, int fallback, int min, int max) {
        if (raw instanceof Number) {
            double value = ((Number) raw).doubleValue();
            if (Double.isNaN(value) || Double.isInfinite(value)) {
                return fallback;
            }
            int rounded = (int) Math.round(value);
            return Math.max(min, Math.min(max, rounded));
        }
        return fallback;
    }

    private static List<String> cleanStringList(JSONArray array, int maxItems, int maxLen) {
        List<String> out = new ArrayList<>();
        if (array == null) {
            return out;
        }
        Set<String> seen = new HashSet<>();
        for (int i = 0; i < array.length() && out.size() < maxItems; i++) {
            String raw = array.optString(i, "");
            String clean = sanitizeText(raw, maxLen);
            if (clean.isEmpty()) {
                continue;
            }
            String key = clean.toLowerCase(Locale.ROOT);
            if (seen.contains(key)) {
                continue;
            }
            seen.add(key);
            out.add(clean);
        }
        return out;
    }

    /**
     * Strict public-HTTPS SSRF guard for background feed URLs: rejects non-HTTPS, userinfo,
     * IPv6 literals, loopback/private/link-local/CGNAT/metadata IPv4 ranges and local hostnames.
     */
    public static boolean isPublicHttpsUrl(String rawUrl) {
        if (rawUrl == null) {
            return false;
        }
        String trimmed = rawUrl.trim();
        if (trimmed.isEmpty() || trimmed.length() > MAX_URL_LENGTH) {
            return false;
        }
        for (int i = 0; i < trimmed.length(); i++) {
            char c = trimmed.charAt(i);
            if (c <= 0x20 || c == 0x7f) {
                return false;
            }
        }
        if (!SCHEME_PATTERN.matcher(trimmed).lookingAt()) {
            return false;
        }
        final URI uri;
        try {
            uri = new URI(trimmed);
        } catch (URISyntaxException ex) {
            return false;
        }
        String scheme = uri.getScheme();
        if (scheme == null || !"https".equals(scheme.toLowerCase(Locale.ROOT))) {
            return false;
        }
        if (uri.getRawUserInfo() != null && !uri.getRawUserInfo().isEmpty()) {
            return false;
        }
        String authority = uri.getRawAuthority();
        if (authority != null && authority.indexOf('@') >= 0) {
            return false;
        }
        String host = uri.getHost();
        if (host == null) {
            return false;
        }
        int port = uri.getPort();
        if (port != -1 && (port < 1 || port > 65535)) {
            return false;
        }
        return isPublicHost(host);
    }

    private static boolean isPublicHost(String rawHost) {
        String host = rawHost.toLowerCase(Locale.ROOT).trim();
        if (host.startsWith("[") || host.endsWith("]") || host.indexOf(':') >= 0) {
            // IPv6 literals are rejected outright for the background probe.
            return false;
        }
        while (host.endsWith(".")) {
            host = host.substring(0, host.length() - 1);
        }
        if (host.isEmpty()) {
            return false;
        }
        if (
            "localhost".equals(host) ||
            host.endsWith(".localhost") ||
            host.endsWith(".local") ||
            host.endsWith(".internal") ||
            host.endsWith(".home.arpa")
        ) {
            return false;
        }
        Matcher ipv4 = IPV4_PATTERN.matcher(host);
        if (ipv4.matches()) {
            return isPublicIpv4(ipv4);
        }
        // Reject numeric-looking malformed IPs (e.g. 192.168.1 or 999.1.1.1) and single-label hosts.
        if (host.matches("^[0-9.]+$")) {
            return false;
        }
        if (!HOST_PATTERN.matcher(host).matches()) {
            return false;
        }
        String[] labels = host.split("\\.");
        for (String label : labels) {
            if (label.isEmpty() || label.startsWith("-") || label.endsWith("-")) {
                return false;
            }
        }
        return true;
    }

    private static boolean isPublicIpv4(Matcher ipv4) {
        int a = Integer.parseInt(ipv4.group(1));
        int b = Integer.parseInt(ipv4.group(2));
        int c = Integer.parseInt(ipv4.group(3));
        int d = Integer.parseInt(ipv4.group(4));
        if (a > 255 || b > 255 || c > 255 || d > 255) {
            return false;
        }
        if (a == 0 || a == 10 || a == 127) {
            return false;
        }
        if (a == 169 && b == 254) {
            return false;
        }
        if (a == 172 && b >= 16 && b <= 31) {
            return false;
        }
        if (a == 192 && b == 168) {
            return false;
        }
        if (a == 100 && b >= 64 && b <= 127) {
            return false;
        }
        if (a == 192 && b == 0 && (c == 0 || c == 2)) {
            return false;
        }
        if (a == 198 && (b == 18 || b == 19)) {
            return false;
        }
        if (a >= 224) {
            return false;
        }
        return true;
    }

    private static String hostOf(String url) {
        try {
            String host = new URI(url).getHost();
            return host == null ? "Feed" : sanitizeText(host, 80);
        } catch (URISyntaxException ex) {
            return "Feed";
        }
    }
}

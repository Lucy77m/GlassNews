package com.glassnews.app.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.util.Arrays;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

public class BackgroundSyncConfigCodecTest {

    private static String configJson() {
        return "{"
            + "\"version\":1,"
            + "\"generatedAt\":\"2026-12-18T10:00:00.000Z\","
            + "\"enabled\":true,"
            + "\"intervalMinutes\":60,"
            + "\"wifiOnly\":true,"
            + "\"batteryNotLow\":true,"
            + "\"notificationsEnabled\":true,"
            + "\"quietHoursStart\":\"23:00\","
            + "\"quietHoursEnd\":\"07:00\","
            + "\"dailyNotificationCap\":3,"
            + "\"apiKey\":\"sk-must-not-survive\","
            + "\"rules\":["
            + "{\"id\":\"rule-1\",\"name\":\"AI\",\"matchMode\":\"any\",\"keywords\":[\"AI\",\"RISC-V\"],"
            + "\"excludeKeywords\":[\"sponsor\"],\"categories\":[],\"platforms\":[],\"minHeatIndex\":0,\"notify\":true}"
            + "],"
            + "\"feeds\":["
            + "{\"url\":\"https://news.example.com/rss.xml\",\"title\":\"Example\"},"
            + "{\"url\":\"http://insecure.example.com/rss.xml\",\"title\":\"Bad scheme\"},"
            + "{\"url\":\"https://192.168.1.10/feed\",\"title\":\"Private\"},"
            + "{\"url\":\"https://news.example.com/rss.xml\",\"title\":\"Duplicate\"}"
            + "]"
            + "}";
    }

    @Test
    public void parsesSanitizesAndDropsCredentialAndUnsafeFields() {
        BackgroundSyncConfigCodec.Config config = BackgroundSyncConfigCodec.parseConfig(configJson());
        assertNotNull(config);
        assertEquals(1, config.version);
        assertEquals(60, config.intervalMinutes);
        assertTrue(config.enabled);
        assertTrue(config.wifiOnly);
        assertTrue(config.notificationsEnabled);
        assertEquals("23:00", config.quietHoursStart);
        assertEquals("07:00", config.quietHoursEnd);
        assertEquals(3, config.dailyNotificationCap);
        assertEquals(1, config.rules.size());
        assertEquals(1, config.feeds.size());
        assertEquals("https://news.example.com/rss.xml", config.feeds.get(0).url);
        String sanitized = config.toJsonString();
        assertFalse(sanitized.contains("apiKey"));
        assertFalse(sanitized.contains("sk-must-not-survive"));
        BackgroundSyncConfigCodec.Config roundTripped =
            BackgroundSyncConfigCodec.parseConfig(sanitized);
        assertNotNull(roundTripped);
        assertEquals(1, roundTripped.feeds.size());
        assertEquals("https://news.example.com/rss.xml", roundTripped.feeds.get(0).url);
    }

    @Test
    public void rejectsInvalidJsonAndUnknownVersions() {
        assertNull(BackgroundSyncConfigCodec.parseConfig(null));
        assertNull(BackgroundSyncConfigCodec.parseConfig(""));
        assertNull(BackgroundSyncConfigCodec.parseConfig("not-json{"));
        assertNull(BackgroundSyncConfigCodec.parseConfig("{\"version\":2,\"feeds\":[]}"));
    }

    @Test
    public void clampsIntervalCapAndRuleBounds() {
        String raw = "{"
            + "\"version\":1,\"enabled\":true,\"intervalMinutes\":1,"
            + "\"dailyNotificationCap\":999,"
            + "\"quietHoursStart\":\"25:99\",\"quietHoursEnd\":\"bad\","
            + "\"rules\":[{\"id\":\"r\",\"matchMode\":\"weird\",\"keywords\":[\"a\",\"A\",\"b\"],\"minHeatIndex\":500}],"
            + "\"feeds\":[]"
            + "}";
        BackgroundSyncConfigCodec.Config config = BackgroundSyncConfigCodec.parseConfig(raw);
        assertNotNull(config);
        assertEquals(BackgroundSyncConfigCodec.MIN_INTERVAL_MINUTES, config.intervalMinutes);
        assertEquals(20, config.dailyNotificationCap);
        assertEquals(BackgroundSyncConfigCodec.DEFAULT_QUIET_START, config.quietHoursStart);
        assertEquals(BackgroundSyncConfigCodec.DEFAULT_QUIET_END, config.quietHoursEnd);
        BackgroundSyncConfigCodec.Rule rule = config.rules.get(0);
        assertEquals("all", rule.matchMode);
        assertEquals(2, rule.keywords.size());
        assertEquals(100, rule.minHeatIndex);
    }

    @Test
    public void rejectsNonPublicNonHttpsAndPrivateFeedUrls() {
        assertTrue(BackgroundSyncConfigCodec.isPublicHttpsUrl("https://news.example.com/rss.xml"));
        assertTrue(BackgroundSyncConfigCodec.isPublicHttpsUrl("https://www.thepaper.cn/feed"));
        assertFalse(BackgroundSyncConfigCodec.isPublicHttpsUrl("http://news.example.com/rss.xml"));
        assertFalse(BackgroundSyncConfigCodec.isPublicHttpsUrl("ftp://news.example.com/rss.xml"));
        assertFalse(BackgroundSyncConfigCodec.isPublicHttpsUrl("file:///etc/passwd"));
        assertFalse(BackgroundSyncConfigCodec.isPublicHttpsUrl("https://localhost/feed"));
        assertFalse(BackgroundSyncConfigCodec.isPublicHttpsUrl("https://127.0.0.1/feed"));
        assertFalse(BackgroundSyncConfigCodec.isPublicHttpsUrl("https://10.0.0.1/feed"));
        assertFalse(BackgroundSyncConfigCodec.isPublicHttpsUrl("https://172.16.0.5/feed"));
        assertFalse(BackgroundSyncConfigCodec.isPublicHttpsUrl("https://192.168.1.2/feed"));
        assertFalse(BackgroundSyncConfigCodec.isPublicHttpsUrl("https://169.254.169.254/latest/meta-data/"));
        assertFalse(BackgroundSyncConfigCodec.isPublicHttpsUrl("https://100.64.0.1/feed"));
        assertFalse(BackgroundSyncConfigCodec.isPublicHttpsUrl("https://[::1]/feed"));
        assertFalse(BackgroundSyncConfigCodec.isPublicHttpsUrl("https://user:pass@news.example.com/feed"));
        assertFalse(BackgroundSyncConfigCodec.isPublicHttpsUrl("https://news.example.com/feed\r\nX-Injected: 1"));
        assertFalse(BackgroundSyncConfigCodec.isPublicHttpsUrl("https://intranet/feed"));
    }

    @Test
    public void evaluatesQuietHoursIncludingWindowsCrossingMidnight() {
        assertTrue(BackgroundSyncConfigCodec.isWithinQuietHours("23:00", "07:00", 23 * 60 + 30));
        assertTrue(BackgroundSyncConfigCodec.isWithinQuietHours("23:00", "07:00", 3 * 60));
        assertFalse(BackgroundSyncConfigCodec.isWithinQuietHours("23:00", "07:00", 7 * 60));
        assertFalse(BackgroundSyncConfigCodec.isWithinQuietHours("23:00", "07:00", 12 * 60));
        assertTrue(BackgroundSyncConfigCodec.isWithinQuietHours("12:00", "14:00", 12 * 60 + 1));
        assertFalse(BackgroundSyncConfigCodec.isWithinQuietHours("12:00", "14:00", 14 * 60));
        assertFalse(BackgroundSyncConfigCodec.isWithinQuietHours("23:00", "23:00", 23 * 60));
        assertFalse(BackgroundSyncConfigCodec.isWithinQuietHours("bad", "07:00", 60));
        assertEquals(23 * 60, BackgroundSyncConfigCodec.parseClockMinutes("23:00"));
        assertEquals(-1, BackgroundSyncConfigCodec.parseClockMinutes("7pm"));
    }

    @Test
    public void matchesKeywordRulesWithMatchModeExclusionsAndHeatFloor() {
        BackgroundSyncConfigCodec.Rule anyRule = new BackgroundSyncConfigCodec.Rule(
            "r-any",
            "Any",
            "any",
            Arrays.asList("AI", "RISC-V"),
            Arrays.asList("sponsor"),
            Arrays.asList(),
            Arrays.asList(),
            0,
            true
        );
        assertTrue(BackgroundSyncConfigCodec.matchesRule(anyRule, "New RISC-V laptop", "details", "", "rss", 0));
        assertTrue(BackgroundSyncConfigCodec.matchesRule(anyRule, "ai chips", "", "", "rss", 0));
        assertFalse(BackgroundSyncConfigCodec.matchesRule(anyRule, "AI launch", "sponsored by sponsor", "", "rss", 0));
        assertFalse(BackgroundSyncConfigCodec.matchesRule(anyRule, "Cooking tips", "", "", "rss", 0));

        BackgroundSyncConfigCodec.Rule allRule = new BackgroundSyncConfigCodec.Rule(
            "r-all",
            "All",
            "all",
            Arrays.asList("AI", "chip"),
            Arrays.asList(),
            Arrays.asList("tech"),
            Arrays.asList("rss"),
            50,
            false
        );
        assertFalse(BackgroundSyncConfigCodec.matchesRule(allRule, "AI chip", "summary", "tech", "rss", 49));
        assertTrue(BackgroundSyncConfigCodec.matchesRule(allRule, "AI chip", "summary", "tech", "rss", 50));
        assertFalse(BackgroundSyncConfigCodec.matchesRule(allRule, "AI chip", "summary", "sports", "rss", 90));
        assertFalse(BackgroundSyncConfigCodec.matchesRule(allRule, "AI only", "summary", "tech", "rss", 90));
        assertFalse(BackgroundSyncConfigCodec.matchesRule(null, "AI", "", "", "rss", 0));
    }

    @Test
    public void gatesBatchedNotificationsByCapAndToggle() {
        BackgroundSyncConfigCodec.Config base = BackgroundSyncConfigCodec.parseConfig(configJson());
        assertNotNull(base);
        assertTrue(BackgroundSyncConfigCodec.canSendNotification(base, 0));
        assertTrue(BackgroundSyncConfigCodec.canSendNotification(base, 2));
        assertFalse(BackgroundSyncConfigCodec.canSendNotification(base, 3));
        assertFalse(BackgroundSyncConfigCodec.canSendNotification(null, 0));

        String disabled = configJson().replace("\"notificationsEnabled\":true", "\"notificationsEnabled\":false");
        BackgroundSyncConfigCodec.Config off = BackgroundSyncConfigCodec.parseConfig(disabled);
        assertNotNull(off);
        assertFalse(BackgroundSyncConfigCodec.canSendNotification(off, 0));
    }

    @Test
    public void buildsSanitizedInboxJsonAndDropsUnsafeUrls() throws Exception {
        BackgroundSyncConfigCodec.InboxItem ok = new BackgroundSyncConfigCodec.InboxItem(
            "bg-1",
            "rule-1",
            "Chip update",
            "summary",
            "https://news.example.com/a",
            "Example",
            "2026-12-18T09:00:00.000Z",
            "2026-12-18T10:00:00.000Z"
        );
        BackgroundSyncConfigCodec.InboxItem unsafe = new BackgroundSyncConfigCodec.InboxItem(
            "bg-2",
            "rule-1",
            "Local thing",
            "",
            "https://192.168.1.2/private",
            "Evil",
            "",
            "2026-12-18T10:00:00.000Z"
        );
        List<BackgroundSyncConfigCodec.InboxItem> items = Arrays.asList(ok, unsafe);
        String json = BackgroundSyncConfigCodec.buildInboxJson(items);
        JSONObject root = new JSONObject(json);
        JSONArray array = root.optJSONArray("items");
        assertNotNull(array);
        assertEquals(1, array.length());
        assertEquals("https://news.example.com/a", array.optJSONObject(0).optString("url"));
        assertFalse(json.contains("192.168.1.2"));
        assertFalse(json.contains("Evil"));
        assertTrue(ok.isValid());
        assertFalse(unsafe.isValid());
    }
}

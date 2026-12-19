package com.glassnews.app.mobile;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Stage A4 W4 — pure Java codec/validator for the zero-permission front-page widget snapshot.
 *
 * Accepts only the compact non-secret snapshot produced by
 * `src/mobile/engine/widget-snapshot-service.ts` (R17 Top 3 headlines + generatedAt), hard-caps
 * every field and whitelists topic IDs before any data reaches an AppWidget RemoteViews or
 * a launch Intent.
 *
 * Zero Android framework dependencies (org.json only) so JUnit 4 can verify on JVM.
 */
public final class WidgetSnapshotCodec {

    public static final String PREFS_NAME = "glassnews_widget_v1";
    public static final String PREFS_KEY_SNAPSHOT = "snapshot_json";
    public static final String INTENT_ACTION = "com.glassnews.app.mobile.WIDGET_TOPIC";
    public static final String EXTRA_TOPIC_ID = "glassnews.widget.TOPIC_ID";

    public static final int MAX_STORIES = 3;
    public static final int MAX_HEADLINE_LENGTH = 120;
    public static final int MAX_TOPIC_ID_LENGTH = 120;

    private static final Pattern TOPIC_ID_PATTERN = Pattern.compile("^[A-Za-z0-9._:-]{1,120}$");
    private static final Pattern CATEGORY_PATTERN = Pattern.compile("^[a-z0-9_-]{0,20}$");

    private WidgetSnapshotCodec() {}

    public static final class Story {
        public final String topicId;
        public final String headline;
        public final String category;
        public final int heatIndex;
        public final int sourceCount;

        public Story(String topicId, String headline, String category, int heatIndex, int sourceCount) {
            this.topicId = topicId;
            this.headline = headline;
            this.category = category;
            this.heatIndex = heatIndex;
            this.sourceCount = sourceCount;
        }

        JSONObject toJson() throws JSONException {
            JSONObject json = new JSONObject();
            json.put("topicId", topicId);
            json.put("headline", headline);
            if (!category.isEmpty()) {
                json.put("category", category);
            }
            json.put("heatIndex", heatIndex);
            json.put("sourceCount", sourceCount);
            return json;
        }
    }

    public static final class Snapshot {
        public final String generatedAt;
        public final List<Story> stories;

        public Snapshot(String generatedAt, List<Story> stories) {
            this.generatedAt = generatedAt;
            this.stories = stories;
        }

        public String toJsonString() {
            JSONObject json = new JSONObject();
            try {
                json.put("generatedAt", generatedAt);
                JSONArray array = new JSONArray();
                for (Story story : stories) {
                    array.put(story.toJson());
                }
                json.put("stories", array);
            } catch (JSONException ignored) {
                // unreachable for whitelisted primitive fields
            }
            return json.toString();
        }
    }

    public static Snapshot parseSnapshot(String rawJson) {
        if (rawJson == null || rawJson.trim().isEmpty()) {
            return null;
        }
        try {
            JSONObject json = new JSONObject(rawJson);
            String generatedAt = json.optString("generatedAt", "").trim();
            if (!isValidIsoTimestamp(generatedAt)) {
                return null;
            }
            List<Story> stories = new ArrayList<>();
            Set<String> seenTopics = new HashSet<>();
            JSONArray array = json.optJSONArray("stories");
            if (array != null) {
                for (int i = 0; i < array.length() && stories.size() < MAX_STORIES; i++) {
                    JSONObject item = array.optJSONObject(i);
                    if (item == null) {
                        continue;
                    }
                    String topicId = item.optString("topicId", "").trim();
                    if (!isAllowedTopicId(topicId) || seenTopics.contains(topicId)) {
                        continue;
                    }
                    String headline = sanitizeHeadline(item.optString("headline", ""));
                    if (headline.isEmpty()) {
                        continue;
                    }
                    String category = item.optString("category", "").trim().toLowerCase(Locale.ROOT);
                    if (!CATEGORY_PATTERN.matcher(category).matches()) {
                        category = "";
                    }
                    int heat = clampInt(item.opt("heatIndex"), 0, 0, 100);
                    int sources = clampInt(item.opt("sourceCount"), 0, 0, 9999);
                    seenTopics.add(topicId);
                    stories.add(new Story(topicId, headline, category, heat, sources));
                }
            }
            return new Snapshot(generatedAt, stories);
        } catch (JSONException ex) {
            return null;
        }
    }

    public static boolean isValidIsoTimestamp(String raw) {
        if (raw == null || raw.length() < 20 || raw.length() > 40) {
            return false;
        }
        try {
            Instant.parse(raw.trim());
            return true;
        } catch (Exception ex) {
            return false;
        }
    }

    public static String sanitizeHeadline(String raw) {
        if (raw == null) {
            return "";
        }
        String collapsed = raw.replaceAll("\\s+", " ").trim();
        if (collapsed.isEmpty()) {
            return "";
        }
        return collapsed.length() <= MAX_HEADLINE_LENGTH
            ? collapsed
            : collapsed.substring(0, MAX_HEADLINE_LENGTH);
    }

    /** Strict topic-id whitelist shared by snapshot parsing, widget clicks and the WebView bridge. */
    public static boolean isAllowedTopicId(String topicId) {
        if (topicId == null) {
            return false;
        }
        String clean = topicId.trim();
        if (clean.isEmpty() || clean.length() > MAX_TOPIC_ID_LENGTH) {
            return false;
        }
        return TOPIC_ID_PATTERN.matcher(clean).matches();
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
}

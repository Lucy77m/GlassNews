package com.glassnews.app.mobile;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * Pure Java media playback state codec and validator for the zero-third-party
 * Android foreground media service (Stage A3 D7).
 *
 * Core validation/clamping helpers have zero Android framework dependencies so
 * JUnit 4 can verify them directly on JVM. The JSON (de)serialization helpers use
 * org.json from Android, with the Android JSON implementation on the local test classpath.
 */
public final class MediaPlaybackStateCodec {

    public static final String ACTION_PLAY = "play";
    public static final String ACTION_PAUSE = "pause";
    public static final String ACTION_PREV = "prev";
    public static final String ACTION_NEXT = "next";
    public static final String ACTION_STOP = "stop";
    /** Seek is delivered via MediaSession.Callback#onSeekTo as `seekTo:<milliseconds>`. */
    public static final String ACTION_SEEK_TO = "seekTo";

    public static final String KIND_ARTICLE = "article";
    public static final String KIND_PODCAST = "podcast";

    public static final int MAX_TITLE_LENGTH = 200;
    public static final int MAX_SUBTITLE_LENGTH = 200;
    public static final double MIN_RATE = 0.5d;
    public static final double MAX_RATE = 4.0d;
    public static final double MAX_POSITION_SEC = 86_400d;
    public static final double MAX_DURATION_SEC = 86_400d;

    private MediaPlaybackStateCodec() {}

    public static boolean isAllowedAction(String action) {
        return ACTION_PLAY.equals(action)
            || ACTION_PAUSE.equals(action)
            || ACTION_PREV.equals(action)
            || ACTION_NEXT.equals(action)
            || ACTION_STOP.equals(action);
    }

    /** Encode a validated seek position (milliseconds, clamped to [0, 86_400_000]) for JS transport. */
    public static String buildSeekToAction(long positionMs) {
        long clamped = Math.max(0L, Math.min((long) (MAX_POSITION_SEC * 1000d), positionMs));
        return ACTION_SEEK_TO + ":" + clamped;
    }

    /** Parse a `seekTo:<ms>` action; returns -1 when malformed or negative. */
    public static long parseSeekToPositionMs(String action) {
        if (action == null || !action.startsWith(ACTION_SEEK_TO + ":")) {
            return -1L;
        }
        String raw = action.substring(ACTION_SEEK_TO.length() + 1);
        if (raw.isEmpty() || raw.length() > 12) {
            return -1L;
        }
        for (int i = 0; i < raw.length(); i++) {
            if (!Character.isDigit(raw.charAt(i))) {
                return -1L;
            }
        }
        try {
            long ms = Long.parseLong(raw);
            long maxMs = (long) (MAX_POSITION_SEC * 1000d);
            return Math.min(ms, maxMs);
        } catch (NumberFormatException ex) {
            return -1L;
        }
    }

    /** Whitelists the five transport actions plus a well-formed `seekTo:<ms>` payload. */
    public static boolean isAllowedMediaAction(String action) {
        return isAllowedAction(action) || parseSeekToPositionMs(action) >= 0L;
    }

    public static boolean isAllowedKind(String kind) {
        return KIND_ARTICLE.equals(kind) || KIND_PODCAST.equals(kind);
    }

    /** Trim + hard-cap free text so oversized payloads can never bloat the lock-screen notification. */
    public static String sanitizeText(String raw, int maxLength) {
        if (raw == null || maxLength <= 0) {
            return "";
        }
        String cleaned = raw.replace('\n', ' ').replace('\r', ' ').trim();
        if (cleaned.isEmpty()) {
            return "";
        }
        return cleaned.length() <= maxLength ? cleaned : cleaned.substring(0, maxLength) + "…";
    }

    public static double clampRate(double rate) {
        if (Double.isNaN(rate) || Double.isInfinite(rate)) {
            return 1.0d;
        }
        return Math.min(MAX_RATE, Math.max(MIN_RATE, rate));
    }

    public static double clampSeconds(double value, double max) {
        if (Double.isNaN(value)) {
            return 0.0d;
        }
        return Math.min(max, Math.max(0.0d, value));
    }

    /** Immutable sanitized playback state shared between the plugin and the foreground service. */
    public static final class State {

        public final String title;
        public final String subtitle;
        public final boolean playing;
        public final double positionSec;
        public final double durationSec;
        public final double rate;
        public final String kind;

        public State(
            String title,
            String subtitle,
            boolean playing,
            double positionSec,
            double durationSec,
            double rate,
            String kind
        ) {
            this.title = sanitizeText(title, MAX_TITLE_LENGTH);
            this.subtitle = sanitizeText(subtitle, MAX_SUBTITLE_LENGTH);
            this.playing = playing;
            this.positionSec = clampSeconds(positionSec, MAX_POSITION_SEC);
            this.durationSec = clampSeconds(durationSec, MAX_DURATION_SEC);
            this.rate = clampRate(rate);
            this.kind = isAllowedKind(kind) ? kind : KIND_ARTICLE;
        }

        /** A state is only renderable when it carries a non-empty title. */
        public boolean isValid() {
            return !title.isEmpty();
        }

        /** Android MediaSession / PlaybackState / MediaMetadata all use milliseconds. */
        public long positionMs() {
            return Math.round(positionSec * 1000d);
        }

        public long durationMs() {
            return Math.round(durationSec * 1000d);
        }

        /** Runtime-only JSON helpers (org.json is stubbed on JVM unit tests). */
        public String toJsonString() {
            JSONObject json = new JSONObject();
            try {
                json.put("title", title);
                json.put("subtitle", subtitle);
                json.put("playing", playing);
                json.put("positionSec", positionSec);
                json.put("durationSec", durationSec);
                json.put("rate", rate);
                json.put("kind", kind);
            } catch (JSONException ignored) {
                // JSONObject.put never throws for String/boolean/double values.
            }
            return json.toString();
        }

        public static State fromJsonString(String raw) {
            if (raw == null || raw.isEmpty()) {
                return null;
            }
            try {
                JSONObject json = new JSONObject(raw);
                return new State(
                    json.optString("title", ""),
                    json.optString("subtitle", ""),
                    json.optBoolean("playing", false),
                    json.optDouble("positionSec", 0.0d),
                    json.optDouble("durationSec", 0.0d),
                    json.optDouble("rate", 1.0d),
                    json.optString("kind", KIND_ARTICLE)
                );
            } catch (JSONException ex) {
                return null;
            }
        }
    }
}

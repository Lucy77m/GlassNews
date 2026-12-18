package com.glassnews.app.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class MediaPlaybackStateCodecTest {

    @Test
    public void whitelistsExactlyFiveTransportActions() {
        assertTrue(MediaPlaybackStateCodec.isAllowedAction("play"));
        assertTrue(MediaPlaybackStateCodec.isAllowedAction("pause"));
        assertTrue(MediaPlaybackStateCodec.isAllowedAction("prev"));
        assertTrue(MediaPlaybackStateCodec.isAllowedAction("next"));
        assertTrue(MediaPlaybackStateCodec.isAllowedAction("stop"));
        // Anything else — including injection-looking payloads — must be rejected.
        assertFalse(MediaPlaybackStateCodec.isAllowedAction("PLAY"));
        assertFalse(MediaPlaybackStateCodec.isAllowedAction("seek"));
        assertFalse(MediaPlaybackStateCodec.isAllowedAction(""));
        assertFalse(MediaPlaybackStateCodec.isAllowedAction(null));
    }

    @Test
    public void whitelistsExactlyTwoKinds() {
        assertTrue(MediaPlaybackStateCodec.isAllowedKind("article"));
        assertTrue(MediaPlaybackStateCodec.isAllowedKind("podcast"));
        assertFalse(MediaPlaybackStateCodec.isAllowedKind("video"));
        assertFalse(MediaPlaybackStateCodec.isAllowedKind(null));
    }

    @Test
    public void sanitizesTextByTrimmingNewlinesAndCappingLength() {
        assertEquals("Hello GlassNews", MediaPlaybackStateCodec.sanitizeText("  Hello GlassNews\r\n", 50));
        assertEquals("", MediaPlaybackStateCodec.sanitizeText(null, 50));
        assertEquals("", MediaPlaybackStateCodec.sanitizeText("   \n  ", 50));
        String longText = new String(new char[300]).replace('\0', 'x');
        String capped = MediaPlaybackStateCodec.sanitizeText(longText, MediaPlaybackStateCodec.MAX_TITLE_LENGTH);
        assertEquals(MediaPlaybackStateCodec.MAX_TITLE_LENGTH + 1, capped.length());
        assertTrue(capped.endsWith("…"));
    }

    @Test
    public void clampsRateAndSecondsIntoSafeRanges() {
        assertEquals(1.0d, MediaPlaybackStateCodec.clampRate(Double.NaN), 0.0d);
        assertEquals(1.0d, MediaPlaybackStateCodec.clampRate(Double.POSITIVE_INFINITY), 0.0d);
        assertEquals(0.5d, MediaPlaybackStateCodec.clampRate(0.1d), 0.0d);
        assertEquals(4.0d, MediaPlaybackStateCodec.clampRate(9.9d), 0.0d);
        assertEquals(1.5d, MediaPlaybackStateCodec.clampRate(1.5d), 0.0d);
        assertEquals(0.0d, MediaPlaybackStateCodec.clampSeconds(-42d, 100d), 0.0d);
        assertEquals(100d, MediaPlaybackStateCodec.clampSeconds(999_999d, 100d), 0.0d);
        assertEquals(0.0d, MediaPlaybackStateCodec.clampSeconds(Double.NaN, 100d), 0.0d);
    }

    @Test
    public void stateConstructorNormalizesEveryField() {
        MediaPlaybackStateCodec.State state = new MediaPlaybackStateCodec.State(
            "  深夜快讯：全球科技动态\r\n",
            "GlassNews TTS",
            true,
            -5d,
            Double.POSITIVE_INFINITY,
            12.0d,
            "video"
        );
        assertEquals("深夜快讯：全球科技动态", state.title);
        assertEquals("GlassNews TTS", state.subtitle);
        assertTrue(state.playing);
        assertEquals(0.0d, state.positionSec, 0.0d);
        assertEquals(MediaPlaybackStateCodec.MAX_DURATION_SEC, state.durationSec, 0.0d);
        assertEquals(MediaPlaybackStateCodec.MAX_RATE, state.rate, 0.0d);
        // Unknown kinds degrade honestly to the article kind.
        assertEquals(MediaPlaybackStateCodec.KIND_ARTICLE, state.kind);
        assertTrue(state.isValid());
    }

    @Test
    public void emptyTitleStateIsInvalidAndNeverRendered() {
        MediaPlaybackStateCodec.State state = new MediaPlaybackStateCodec.State(
            "   ",
            null,
            false,
            0d,
            0d,
            1d,
            "podcast"
        );
        assertEquals("", state.title);
        assertFalse(state.isValid());
    }

    @Test
    public void jsonRoundTripPreservesSanitizedState() {
        MediaPlaybackStateCodec.State original = new MediaPlaybackStateCodec.State(
            "Episode 42 — Weekly Review",
            "GlassNews Podcast",
            true,
            120.5d,
            3600d,
            1.25d,
            "podcast"
        );
        MediaPlaybackStateCodec.State restored = MediaPlaybackStateCodec.State.fromJsonString(
            original.toJsonString()
        );
        assertEquals(original.title, restored.title);
        assertEquals(original.subtitle, restored.subtitle);
        assertEquals(original.playing, restored.playing);
        assertEquals(original.positionSec, restored.positionSec, 0.0d);
        assertEquals(original.durationSec, restored.durationSec, 0.0d);
        assertEquals(original.rate, restored.rate, 0.0d);
        assertEquals(original.kind, restored.kind);
    }

    @Test
    public void malformedJsonReturnsNullInsteadOfThrowing() {
        assertNull(MediaPlaybackStateCodec.State.fromJsonString(null));
        assertNull(MediaPlaybackStateCodec.State.fromJsonString(""));
        assertNull(MediaPlaybackStateCodec.State.fromJsonString("not-json{"));
    }

    @Test
    public void convertsSecondsToMillisecondsForMediaSessionAndMetadata() {
        MediaPlaybackStateCodec.State state = new MediaPlaybackStateCodec.State(
            "Milliseconds",
            "GlassNews Podcast",
            true,
            12.5d,
            3610.25d,
            1.5d,
            "podcast"
        );
        assertEquals(12500L, state.positionMs());
        assertEquals(3610250L, state.durationMs());
    }

    @Test
    public void encodesAndParsesSeekToActionWithStrictBounds() {
        assertEquals("seekTo:0", MediaPlaybackStateCodec.buildSeekToAction(-10L));
        assertEquals("seekTo:42500", MediaPlaybackStateCodec.buildSeekToAction(42500L));
        long capped = MediaPlaybackStateCodec.parseSeekToPositionMs(
            MediaPlaybackStateCodec.buildSeekToAction(Long.MAX_VALUE)
        );
        assertEquals((long) (MediaPlaybackStateCodec.MAX_POSITION_SEC * 1000d), capped);
        assertEquals(42500L, MediaPlaybackStateCodec.parseSeekToPositionMs("seekTo:42500"));
        assertEquals(-1L, MediaPlaybackStateCodec.parseSeekToPositionMs("seekTo:-1"));
        assertEquals(-1L, MediaPlaybackStateCodec.parseSeekToPositionMs("seekTo:abc"));
        assertEquals(-1L, MediaPlaybackStateCodec.parseSeekToPositionMs("seekTo:"));
        assertEquals(-1L, MediaPlaybackStateCodec.parseSeekToPositionMs(null));
        assertTrue(MediaPlaybackStateCodec.isAllowedMediaAction("seekTo:1000"));
        assertTrue(MediaPlaybackStateCodec.isAllowedMediaAction("play"));
        assertFalse(MediaPlaybackStateCodec.isAllowedMediaAction("seekTo:oops"));
        assertFalse(MediaPlaybackStateCodec.isAllowedMediaAction("seek"));
    }

    @Test
    public void seekToUsesMillisecondsAndRejectsOversizedOrNonAsciiPayloads() {
        assertEquals(86_400_000L, MediaPlaybackStateCodec.parseSeekToPositionMs("seekTo:999999999999"));
        assertEquals(-1L, MediaPlaybackStateCodec.parseSeekToPositionMs("seekTo:+1000"));
        assertEquals(-1L, MediaPlaybackStateCodec.parseSeekToPositionMs("seekTo:12.5"));
        assertEquals(-1L, MediaPlaybackStateCodec.parseSeekToPositionMs("seekTo:1234567890123"));
        assertFalse(MediaPlaybackStateCodec.isAllowedMediaAction("seekTo:-100"));
        assertEquals("seekTo:6050", MediaPlaybackStateCodec.buildSeekToAction(6_050L));
    }
}

package com.glassnews.app.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.util.Arrays;
import org.junit.Test;

public class WidgetSnapshotCodecTest {

    private static String snapshotJson() {
        return "{"
            + "\"generatedAt\":\"2026-12-18T10:00:00.000Z\","
            + "\"stories\":["
            + "{\"topicId\":\"topic-1\",\"headline\":\"  First   headline\\nwith lines  \",\"category\":\"tech\",\"heatIndex\":82,\"sourceCount\":6},"
            + "{\"topicId\":\"topic-2\",\"headline\":\"Second\",\"category\":\"BAD CATEGORY\",\"heatIndex\":500,\"sourceCount\":-3},"
            + "{\"topicId\":\"../evil\",\"headline\":\"Dropped because of topic id\"},"
            + "{\"topicId\":\"topic-3\",\"headline\":\"Third\"},"
            + "{\"topicId\":\"topic-4\",\"headline\":\"Fourth should be capped\"}"
            + "]"
            + "}";
    }

    @Test
    public void parsesAndSanitizesSnapshotWithStrictCaps() {
        WidgetSnapshotCodec.Snapshot snapshot = WidgetSnapshotCodec.parseSnapshot(snapshotJson());
        assertNotNull(snapshot);
        assertEquals("2026-12-18T10:00:00.000Z", snapshot.generatedAt);
        assertEquals(3, snapshot.stories.size());

        WidgetSnapshotCodec.Story first = snapshot.stories.get(0);
        assertEquals("topic-1", first.topicId);
        assertEquals("First headline with lines", first.headline);
        assertEquals("tech", first.category);
        assertEquals(82, first.heatIndex);
        assertEquals(6, first.sourceCount);

        WidgetSnapshotCodec.Story second = snapshot.stories.get(1);
        assertEquals("topic-2", second.topicId);
        assertEquals("", second.category);
        assertEquals(100, second.heatIndex);
        assertEquals(0, second.sourceCount);

        WidgetSnapshotCodec.Story third = snapshot.stories.get(2);
        assertEquals("topic-3", third.topicId);
        assertEquals("", third.category);
        assertEquals(0, third.heatIndex);
        assertEquals(0, third.sourceCount);
    }

    @Test
    public void capsHeadlineLengthAndDeduplicatesTopicIds() {
        String longHeadline = new String(new char[300]).replace('\0', 'x');
        String raw = "{"
            + "\"generatedAt\":\"2026-12-18T10:00:00.000Z\","
            + "\"stories\":["
            + "{\"topicId\":\"same\",\"headline\":\"" + longHeadline + "\"},"
            + "{\"topicId\":\"same\",\"headline\":\"Duplicate\"},"
            + "{\"topicId\":\"topic-2\",\"headline\":\"   \"}"
            + "]"
            + "}";
        WidgetSnapshotCodec.Snapshot snapshot = WidgetSnapshotCodec.parseSnapshot(raw);
        assertNotNull(snapshot);
        assertEquals(1, snapshot.stories.size());
        assertEquals(WidgetSnapshotCodec.MAX_HEADLINE_LENGTH, snapshot.stories.get(0).headline.length());
    }

    @Test
    public void rejectsInvalidJsonAndInvalidTimestampsAndAllowsEmptyStories() {
        assertNull(WidgetSnapshotCodec.parseSnapshot(null));
        assertNull(WidgetSnapshotCodec.parseSnapshot(""));
        assertNull(WidgetSnapshotCodec.parseSnapshot("not-json{"));
        assertNull(WidgetSnapshotCodec.parseSnapshot("{\"generatedAt\":\"not-a-date\",\"stories\":[]}"));
        assertNull(WidgetSnapshotCodec.parseSnapshot("{\"stories\":[]}"));

        WidgetSnapshotCodec.Snapshot empty = WidgetSnapshotCodec.parseSnapshot(
            "{\"generatedAt\":\"2026-12-18T10:00:00.000Z\",\"stories\":[]}"
        );
        assertNotNull(empty);
        assertTrue(empty.stories.isEmpty());
        assertTrue(empty.toJsonString().contains("\"stories\":[]"));
    }

    @Test
    public void whitelistsTopicIdsAndRoundTripsSanitizedJson() {
        assertTrue(WidgetSnapshotCodec.isAllowedTopicId("topic-1"));
        assertTrue(WidgetSnapshotCodec.isAllowedTopicId("a_b.c:d-e"));
        assertFalse(WidgetSnapshotCodec.isAllowedTopicId("../evil"));
        assertFalse(WidgetSnapshotCodec.isAllowedTopicId("has space"));
        assertFalse(WidgetSnapshotCodec.isAllowedTopicId(""));
        assertFalse(WidgetSnapshotCodec.isAllowedTopicId(null));
        assertFalse(WidgetSnapshotCodec.isAllowedTopicId(new String(new char[121]).replace('\0', 'a')));

        WidgetSnapshotCodec.Snapshot original = new WidgetSnapshotCodec.Snapshot(
            "2026-12-18T10:00:00.000Z",
            Arrays.asList(
                new WidgetSnapshotCodec.Story("topic-1", "Headline", "ai", 70, 4)
            )
        );
        WidgetSnapshotCodec.Snapshot restored = WidgetSnapshotCodec.parseSnapshot(original.toJsonString());
        assertNotNull(restored);
        assertEquals(1, restored.stories.size());
        assertEquals("topic-1", restored.stories.get(0).topicId);
        assertEquals("Headline", restored.stories.get(0).headline);
        assertEquals("ai", restored.stories.get(0).category);
        assertEquals(70, restored.stories.get(0).heatIndex);
        assertEquals(4, restored.stories.get(0).sourceCount);
    }
}

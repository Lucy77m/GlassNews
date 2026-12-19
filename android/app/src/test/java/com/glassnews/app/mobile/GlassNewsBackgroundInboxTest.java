package com.glassnews.app.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertThrows;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Test;

public class GlassNewsBackgroundInboxTest {
    private static BackgroundSyncConfigCodec.InboxItem item(int number) {
        return new BackgroundSyncConfigCodec.InboxItem(
            "bg-synthetic-" + number, "rules", "Title " + number, "Synthetic body",
            "https://example.com/articles/" + number, "Synthetic", "2026-12-18T00:00:00Z",
            "2026-12-18T00:00:00Z"
        );
    }

    @Test
    public void acknowledgePreservesItemAppendedAfterSnapshot() throws JSONException {
        String stored = GlassNewsBackgroundInbox.merge("{\"items\":[]}", List.of(item(1), item(2)));
        String appended = GlassNewsBackgroundInbox.merge(stored, List.of(item(2), item(3)));
        assertEquals(3, new JSONObject(appended).getJSONArray("items").length());
        String remaining = GlassNewsBackgroundInbox.excluding(appended, Set.of("bg-synthetic-1", "bg-synthetic-2"));
        JSONArray rows = new JSONObject(remaining).getJSONArray("items");
        assertEquals(1, rows.length());
        assertEquals("bg-synthetic-3", rows.getJSONObject(0).getString("id"));
    }

    @Test
    public void keepsTheExistingHundredEntryLimitAndDoesNotTruncateAcknowledgedBatch() throws JSONException {
        List<BackgroundSyncConfigCodec.InboxItem> incoming = new ArrayList<>();
        for (int i = 0; i <= BackgroundSyncConfigCodec.MAX_INBOX_ITEMS; ++i) incoming.add(item(i));
        String stored = GlassNewsBackgroundInbox.merge("[]", incoming);
        JSONArray rows = new JSONObject(stored).getJSONArray("items");
        assertEquals(100, rows.length());
        assertEquals("bg-synthetic-1", rows.getJSONObject(0).getString("id"));
        assertEquals("bg-synthetic-100", rows.getJSONObject(99).getString("id"));
        String remaining = GlassNewsBackgroundInbox.excluding(stored, Set.of("bg-synthetic-1"));
        assertEquals(99, new JSONObject(remaining).getJSONArray("items").length());
    }

    @Test
    public void malformedExistingInboxCannotBeReplacedByAnAppendOrAcknowledgement() {
        assertThrows(JSONException.class, () -> GlassNewsBackgroundInbox.merge("{", List.of(item(1))));
        assertThrows(JSONException.class, () -> GlassNewsBackgroundInbox.excluding("{", Set.of("bg-synthetic-1")));
    }
}

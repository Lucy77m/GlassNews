package com.glassnews.app.mobile;

import static org.junit.Assert.assertEquals;
import java.util.ArrayList;
import java.util.List;
import org.junit.Test;

public class MobileFeedbackFlowTest {
    @Test public void opensOnlyAfterCopy() {
        List<String> events = new ArrayList<>();
        assertEquals("opened", MobileFeedbackFlow.run(() -> events.add("copy"), () -> events.add("browser")));
        assertEquals(List.of("copy", "browser"), events);
    }

    @Test public void copyFailureNeverOpensExternalApp() {
        List<String> events = new ArrayList<>();
        assertEquals("copy_failed", MobileFeedbackFlow.run(() -> {
            events.add("copy");
            throw new SecurityException("clipboard unavailable");
        }, () -> events.add("browser")));
        assertEquals(List.of("copy"), events);
    }

    @Test public void noBrowserDoesNotEraseTruthfulCopySuccess() {
        List<String> events = new ArrayList<>();
        assertEquals("open_failed", MobileFeedbackFlow.run(() -> events.add("copy"), () -> {
            events.add("browser");
            throw new IllegalStateException("no browser resolved");
        }));
        assertEquals(List.of("copy", "browser"), events);
    }
}

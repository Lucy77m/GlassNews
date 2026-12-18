package com.glassnews.app.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class ShortcutActionParserTest {

    @Test
    public void whitelistsExactlyFourInternalActions() {
        assertTrue(ShortcutActionParser.isAllowedAction("front-page"));
        assertTrue(ShortcutActionParser.isAllowedAction("rumor-desk"));
        assertTrue(ShortcutActionParser.isAllowedAction("search"));
        assertTrue(ShortcutActionParser.isAllowedAction("library"));
        // No arbitrary external action can ever be dispatched into the WebView.
        assertFalse(ShortcutActionParser.isAllowedAction("settings"));
        assertFalse(ShortcutActionParser.isAllowedAction("front_page"));
        assertFalse(ShortcutActionParser.isAllowedAction("FRONT-PAGE"));
        assertFalse(ShortcutActionParser.isAllowedAction("http://evil.example"));
        assertFalse(ShortcutActionParser.isAllowedAction(""));
        assertFalse(ShortcutActionParser.isAllowedAction(null));
    }

    @Test
    public void parseActionTrimsAndNormalizesKnownActions() {
        assertEquals("front-page", ShortcutActionParser.parseAction("  front-page\r\n"));
        assertEquals("rumor-desk", ShortcutActionParser.parseAction("rumor-desk"));
        assertEquals("search", ShortcutActionParser.parseAction("\tsearch "));
        assertEquals("library", ShortcutActionParser.parseAction("library"));
    }

    @Test
    public void parseActionRejectsUnknownOrNullPayloads() {
        assertNull(ShortcutActionParser.parseAction(null));
        assertNull(ShortcutActionParser.parseAction(""));
        assertNull(ShortcutActionParser.parseAction("   "));
        assertNull(ShortcutActionParser.parseAction("javascript:alert(1)"));
        assertNull(ShortcutActionParser.parseAction("front-page;extra"));
        assertNull(ShortcutActionParser.parseAction("com.glassnews.app.mobile.OPEN_SHORTCUT"));
    }
}

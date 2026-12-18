package com.glassnews.app.mobile;

/**
 * Pure Java shortcut action parser with a strict internal whitelist (Stage A3 D7).
 * Zero Android framework dependencies so JUnit 4 can verify whitelisting on JVM.
 *
 * Strictly no arbitrary external URL injection surface — only the four internal
 * action IDs below can ever be dispatched into the WebView.
 */
public final class ShortcutActionParser {

    public static final String ACTION_FRONT_PAGE = "front-page";
    public static final String ACTION_RUMOR_DESK = "rumor-desk";
    public static final String ACTION_SEARCH = "search";
    public static final String ACTION_LIBRARY = "library";

    /** Intent extra carrying the whitelisted shortcut action id. */
    public static final String EXTRA_SHORTCUT_ACTION = "glassnews.shortcut.ACTION";

    private ShortcutActionParser() {}

    public static boolean isAllowedAction(String action) {
        return ACTION_FRONT_PAGE.equals(action)
            || ACTION_RUMOR_DESK.equals(action)
            || ACTION_SEARCH.equals(action)
            || ACTION_LIBRARY.equals(action);
    }

    /** Trim + whitelist-validate a raw action string; anything unknown → null. */
    public static String parseAction(String raw) {
        if (raw == null) {
            return null;
        }
        String trimmed = raw.trim();
        return isAllowedAction(trimmed) ? trimmed : null;
    }
}

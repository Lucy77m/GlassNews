package com.glassnews.app.mobile;

/** The clipboard must succeed before handing the public URL to a browser. */
final class MobileFeedbackFlow {
    private MobileFeedbackFlow() {}

    static String run(Runnable copy, Runnable openBrowser) {
        try {
            copy.run();
        } catch (RuntimeException unavailable) {
            return "copy_failed";
        }
        try {
            openBrowser.run();
            return "opened";
        } catch (RuntimeException noBrowser) {
            return "open_failed";
        }
    }
}

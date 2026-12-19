package com.glassnews.app.mobile;

import static org.junit.Assert.assertEquals;
import static com.glassnews.app.mobile.LocalNetworkAccessPolicy.Decision.ALLOW;
import static com.glassnews.app.mobile.LocalNetworkAccessPolicy.Decision.MANUAL_ACTION_REQUIRED;
import static com.glassnews.app.mobile.LocalNetworkAccessPolicy.Decision.REQUEST_PERMISSION;

import org.junit.Test;

public class LocalNetworkAccessPolicyTest {
    @Test
    public void promptsOnlyForExplicitRecognizedFlowsOnAndroid17WhenNotGranted() {
        assertEquals(REQUEST_PERMISSION, LocalNetworkAccessPolicy.decide(37, 37, "pairing", true, false));
        assertEquals(REQUEST_PERMISSION, LocalNetworkAccessPolicy.decide(37, 37, "webdav", true, false));
        assertEquals(ALLOW, LocalNetworkAccessPolicy.decide(37, 37, "webdav", true, true));
        assertEquals(MANUAL_ACTION_REQUIRED, LocalNetworkAccessPolicy.decide(37, 37, "webdav", false, false));
        assertEquals(MANUAL_ACTION_REQUIRED, LocalNetworkAccessPolicy.decide(37, 37, "webdav", false, true));
        assertEquals(MANUAL_ACTION_REQUIRED, LocalNetworkAccessPolicy.decide(37, 37, "other", true, true));
    }

    @Test
    public void doesNotAskForAPlatformPermissionBeforeItApplies() {
        assertEquals(ALLOW, LocalNetworkAccessPolicy.decide(35, 37, "webdav", false, false));
        assertEquals(ALLOW, LocalNetworkAccessPolicy.decide(37, 36, "pairing", true, false));
    }
}

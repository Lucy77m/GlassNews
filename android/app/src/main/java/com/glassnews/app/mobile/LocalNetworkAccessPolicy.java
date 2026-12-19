package com.glassnews.app.mobile;

/** Scope the Android 17 local-network permission to the two authorized foreground flows. */
public final class LocalNetworkAccessPolicy {
    public static final int FIRST_RESTRICTED_API = 37;
    public static final String MANIFEST_PERMISSION = "android.permission.ACCESS_LOCAL_NETWORK";
    public static final String ALIAS = "localNetwork";

    public enum Decision {
        ALLOW, REQUEST_PERMISSION, MANUAL_ACTION_REQUIRED
    }

    private LocalNetworkAccessPolicy() {}

    public static boolean isEnforced(int sdk, int targetSdk) {
        return sdk >= FIRST_RESTRICTED_API && targetSdk >= FIRST_RESTRICTED_API;
    }

    public static Decision decide(
        int sdk, int targetSdk, String scope, boolean userInitiated, boolean alreadyGranted
    ) {
        if (!isEnforced(sdk, targetSdk)) return Decision.ALLOW;
        if (!userInitiated || !("pairing".equals(scope) || "webdav".equals(scope))) {
            return Decision.MANUAL_ACTION_REQUIRED;
        }
        return alreadyGranted ? Decision.ALLOW : Decision.REQUEST_PERMISSION;
    }
}

package com.glassnews.app.mobile;

import android.content.Intent;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(GlassNewsVaultPlugin.class);
        registerPlugin(GlassNewsTtsPlugin.class);
        registerPlugin(GlassNewsShareTargetPlugin.class);
        registerPlugin(GlassNewsMediaPlugin.class);
        registerPlugin(GlassNewsAppShortcutsPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        GlassNewsShareTargetPlugin.dispatchIntent(getBridge(), getIntent());
        GlassNewsAppShortcutsPlugin.dispatchIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        GlassNewsShareTargetPlugin.dispatchIntent(getBridge(), intent);
        GlassNewsAppShortcutsPlugin.dispatchIntent(intent);
    }
}

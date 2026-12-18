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
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        GlassNewsShareTargetPlugin.dispatchIntent(getBridge(), getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        GlassNewsShareTargetPlugin.dispatchIntent(getBridge(), intent);
    }
}

package com.glassnews.app.mobile;

import android.content.Context;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Stage A3 D7 — zero-third-party lock-screen media controls plugin.
 * Only starts the foreground {@link GlassNewsMediaService} while TTS/podcast
 * playback is active; the service stops itself immediately on stop/finish and
 * never stays resident in the background.
 */
@CapacitorPlugin(name = "GlassNewsMedia")
public class GlassNewsMediaPlugin extends Plugin {

    @Override
    public void load() {
        super.load();
        GlassNewsMediaService.setMediaActionListener(
            action -> {
                if (action == null) {
                    return;
                }
                JSObject payload = new JSObject();
                payload.put("action", action);
                notifyListeners("mediaAction", payload);
            }
        );
    }

    @PluginMethod
    public void updateState(PluginCall call) {
        JSObject data = call.getData();
        if (data == null) {
            call.reject("media state payload required");
            return;
        }
        MediaPlaybackStateCodec.State state = new MediaPlaybackStateCodec.State(
            data.optString("title", ""),
            data.optString("subtitle", ""),
            data.optBoolean("playing", false),
            data.optDouble("positionSec", 0.0d),
            data.optDouble("durationSec", 0.0d),
            data.optDouble("rate", 1.0d),
            data.optString("kind", MediaPlaybackStateCodec.KIND_ARTICLE)
        );
        if (!state.isValid()) {
            call.reject("media state title must not be empty");
            return;
        }
        Context context = getContext();
        if (context == null) {
            call.reject("Android context unavailable");
            return;
        }
        GlassNewsMediaService.startOrUpdate(context, state);
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Context context = getContext();
        if (context != null) {
            GlassNewsMediaService.requestStop(context);
        }
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        GlassNewsMediaService.setMediaActionListener(null);
        Context context = getContext();
        if (context != null) {
            GlassNewsMediaService.requestStop(context);
        }
        super.handleOnDestroy();
    }
}

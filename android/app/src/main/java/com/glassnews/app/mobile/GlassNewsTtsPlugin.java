package com.glassnews.app.mobile;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Locale;
import java.util.UUID;

/**
 * Native Android TextToSpeech plugin with AudioManager audio focus handling.
 * Automatically pauses/stops playback and emits `focusLost` when interrupted by calls or other apps.
 */
@CapacitorPlugin(name = "GlassNewsTts")
public class GlassNewsTtsPlugin extends Plugin implements TextToSpeech.OnInitListener {

    private final Object ttsLock = new Object();
    private TextToSpeech textToSpeech;
    private boolean ttsReady = false;
    private boolean ttsInitFailed = false;
    private String currentUtteranceId = null;
    private PendingSpeak pendingSpeak = null;

    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private boolean hasAudioFocus = false;

    private static final class PendingSpeak {
        final String text;
        final float rate;
        final String lang;
        final String utteranceId;

        PendingSpeak(String text, float rate, String lang, String utteranceId) {
            this.text = text;
            this.rate = rate;
            this.lang = lang;
            this.utteranceId = utteranceId;
        }
    }

    private final AudioManager.OnAudioFocusChangeListener focusChangeListener = focusChange -> {
        if (
            focusChange == AudioManager.AUDIOFOCUS_LOSS ||
            focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT ||
            focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK
        ) {
            String interruptedId;
            synchronized (ttsLock) {
                interruptedId = currentUtteranceId;
                pendingSpeak = null;
                if (textToSpeech != null) {
                    try {
                        textToSpeech.stop();
                    } catch (Exception ignored) {
                        // Ignore stop errors during interruption
                    }
                }
            }
            abandonAudioFocus();
            emitTtsEvent("focusLost", interruptedId, null);
        }
    };

    @Override
    public void load() {
        super.load();
        ensureTtsInitialized();
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        ensureTtsInitialized();
        boolean available;
        synchronized (ttsLock) {
            available = !ttsInitFailed && (ttsReady || textToSpeech != null);
        }
        JSObject result = new JSObject();
        result.put("available", available);
        call.resolve(result);
    }

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text");
        if (text == null || text.trim().isEmpty()) {
            call.reject("TTS text must not be empty");
            return;
        }
        Double rawRate = call.getDouble("rate", 1.0);
        float clampedRate = clampRate(rawRate != null ? rawRate.floatValue() : 1.0f);
        String lang = call.getString("lang", "zh-CN");
        String utteranceId = call.getString("utteranceId");
        if (utteranceId == null || utteranceId.trim().isEmpty()) {
            utteranceId = "utt-" + UUID.randomUUID().toString();
        }

        ensureTtsInitialized();

        synchronized (ttsLock) {
            if (ttsInitFailed) {
                call.reject("Android TextToSpeech engine unavailable");
                return;
            }
            if (!ttsReady || textToSpeech == null) {
                pendingSpeak = new PendingSpeak(text, clampedRate, lang, utteranceId);
                JSObject result = new JSObject();
                result.put("utteranceId", utteranceId);
                call.resolve(result);
                return;
            }
        }

        boolean started = speakNow(text, clampedRate, lang, utteranceId);
        if (!started) {
            call.reject("Failed to start Android TextToSpeech playback");
            return;
        }
        JSObject result = new JSObject();
        result.put("utteranceId", utteranceId);
        call.resolve(result);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        synchronized (ttsLock) {
            pendingSpeak = null;
            currentUtteranceId = null;
            if (textToSpeech != null) {
                try {
                    textToSpeech.stop();
                } catch (Exception ignored) {
                    // Ignore stop errors
                }
            }
        }
        abandonAudioFocus();
        call.resolve();
    }

    @Override
    public void onInit(int status) {
        PendingSpeak queued = null;
        synchronized (ttsLock) {
            if (status == TextToSpeech.SUCCESS && textToSpeech != null) {
                ttsReady = true;
                ttsInitFailed = false;
                textToSpeech.setOnUtteranceProgressListener(
                    new UtteranceProgressListener() {
                        @Override
                        public void onStart(String utteranceId) {
                            emitTtsEvent("start", utteranceId, null);
                        }

                        @Override
                        public void onDone(String utteranceId) {
                            // Keep audio focus across consecutive paragraphs; focus is released on stop/error/destroy.
                            emitTtsEvent("done", utteranceId, null);
                        }

                        @Override
                        @Deprecated
                        public void onError(String utteranceId) {
                            abandonAudioFocus();
                            emitTtsEvent("error", utteranceId, "TTS playback error");
                        }

                        @Override
                        public void onError(String utteranceId, int errorCode) {
                            abandonAudioFocus();
                            emitTtsEvent("error", utteranceId, "TTS error code: " + errorCode);
                        }
                    }
                );
                queued = pendingSpeak;
                pendingSpeak = null;
            } else {
                ttsReady = false;
                ttsInitFailed = true;
                queued = pendingSpeak;
                pendingSpeak = null;
            }
        }

        if (queued != null) {
            if (ttsReady) {
                speakNow(queued.text, queued.rate, queued.lang, queued.utteranceId);
            } else {
                emitTtsEvent("error", queued.utteranceId, "Android TextToSpeech initialization failed");
            }
        }
    }

    @Override
    protected void handleOnDestroy() {
        synchronized (ttsLock) {
            pendingSpeak = null;
            currentUtteranceId = null;
            ttsReady = false;
            if (textToSpeech != null) {
                try {
                    textToSpeech.stop();
                    textToSpeech.shutdown();
                } catch (Exception ignored) {
                    // Ignore shutdown errors
                }
                textToSpeech = null;
            }
        }
        abandonAudioFocus();
        super.handleOnDestroy();
    }

    private void ensureTtsInitialized() {
        Context context = getContext();
        if (context == null) {
            return;
        }
        synchronized (ttsLock) {
            if (audioManager == null) {
                audioManager = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
            }
            if (textToSpeech == null && !ttsInitFailed) {
                try {
                    textToSpeech = new TextToSpeech(context.getApplicationContext(), this);
                } catch (Exception ex) {
                    ttsInitFailed = true;
                }
            }
        }
    }

    private boolean speakNow(String text, float rate, String lang, String utteranceId) {
        if (!requestAudioFocus()) {
            emitTtsEvent("focusLost", utteranceId, "Audio focus denied");
            return false;
        }
        synchronized (ttsLock) {
            if (textToSpeech == null || !ttsReady) {
                abandonAudioFocus();
                return false;
            }
            try {
                Locale locale = Locale.forLanguageTag(lang != null && !lang.isEmpty() ? lang : "zh-CN");
                if (locale != null && !locale.getLanguage().isEmpty()) {
                    textToSpeech.setLanguage(locale);
                }
                textToSpeech.setSpeechRate(rate);
                currentUtteranceId = utteranceId;
                int code = textToSpeech.speak(text, TextToSpeech.QUEUE_FLUSH, null, utteranceId);
                if (code != TextToSpeech.SUCCESS) {
                    abandonAudioFocus();
                    return false;
                }
                return true;
            } catch (Exception ex) {
                abandonAudioFocus();
                return false;
            }
        }
    }

    private boolean requestAudioFocus() {
        AudioManager manager;
        synchronized (ttsLock) {
            manager = audioManager;
        }
        if (manager == null) {
            return true;
        }
        AudioAttributes attrs = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build();
        AudioFocusRequest request = new AudioFocusRequest.Builder(
            AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK
        )
            .setAudioAttributes(attrs)
            .setOnAudioFocusChangeListener(focusChangeListener)
            .build();
        int granted = manager.requestAudioFocus(request);
        if (granted == AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
            synchronized (ttsLock) {
                audioFocusRequest = request;
                hasAudioFocus = true;
            }
            return true;
        }
        return false;
    }

    private void abandonAudioFocus() {
        AudioManager manager;
        AudioFocusRequest request;
        synchronized (ttsLock) {
            if (!hasAudioFocus || audioManager == null) {
                return;
            }
            manager = audioManager;
            request = audioFocusRequest;
            hasAudioFocus = false;
            audioFocusRequest = null;
        }
        if (request != null) {
            try {
                manager.abandonAudioFocusRequest(request);
            } catch (Exception ignored) {
                // Ignore audio focus release errors
            }
        }
    }

    private void emitTtsEvent(String type, String utteranceId, String message) {
        JSObject payload = new JSObject();
        payload.put("type", type);
        if (utteranceId != null) {
            payload.put("utteranceId", utteranceId);
        }
        if (message != null) {
            payload.put("message", message);
        }
        notifyListeners("ttsEvent", payload);
    }

    private static float clampRate(float rate) {
        if (Float.isNaN(rate) || Float.isInfinite(rate)) {
            return 1.0f;
        }
        return Math.min(2.0f, Math.max(0.8f, rate));
    }
}

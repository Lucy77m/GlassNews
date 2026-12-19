package com.glassnews.app.mobile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.drawable.Icon;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.IBinder;

/**
 * Zero-third-party Android foreground media service (Stage A3 D7).
 * Native {@link MediaSession} + {@link Notification.MediaStyle} with
 * {@link ServiceInfo#FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK}.
 *
 * Started only while TTS/podcast playback is active and stops itself immediately
 * on stop/finish ({@code stopForeground(STOP_FOREGROUND_REMOVE)} + {@code stopSelf()}),
 * never resident in background. {@code START_NOT_STICKY} guarantees the system never
 * restarts it on its own.
 */
public final class GlassNewsMediaService extends Service {

    public static final String CHANNEL_ID = "glassnews_media_playback";
    public static final int NOTIFICATION_ID = 41;

    static final String ACTION_SERVICE_UPDATE = "com.glassnews.app.mobile.media.UPDATE";
    static final String ACTION_SERVICE_STOP = "com.glassnews.app.mobile.media.STOP";
    static final String ACTION_SERVICE_MEDIA_BUTTON = "com.glassnews.app.mobile.media.MEDIA_BUTTON";
    static final String EXTRA_STATE_JSON = "glassnews.media.STATE_JSON";
    static final String EXTRA_MEDIA_ACTION = "glassnews.media.ACTION";

    /** Same-process bridge back to the Capacitor plugin; cleared on plugin destroy. */
    interface MediaActionListener {
        void onMediaAction(String action);
    }

    private static volatile MediaActionListener actionListener;

    static void setMediaActionListener(MediaActionListener listener) {
        actionListener = listener;
    }

    private MediaSession mediaSession;
    private BroadcastReceiver becomingNoisyReceiver;
    private boolean noisyReceiverRegistered = false;

    /** Start (or update) the foreground service with a sanitized playback state. */
    public static void startOrUpdate(Context context, MediaPlaybackStateCodec.State state) {
        if (context == null || state == null || !state.isValid()) {
            return;
        }
        Intent intent = new Intent(context, GlassNewsMediaService.class);
        intent.setAction(ACTION_SERVICE_UPDATE);
        intent.putExtra(EXTRA_STATE_JSON, state.toJsonString());
        try {
            context.startForegroundService(intent);
        } catch (Exception ignored) {
            // Some OEMs reject foreground service starts while the app is in the background;
            // in-app audio playback continues regardless — honest degradation, never a crash.
        }
    }

    /** Stop the service and remove its notification immediately. */
    public static void requestStop(Context context) {
        if (context == null) {
            return;
        }
        try {
            context.stopService(new Intent(context, GlassNewsMediaService.class));
        } catch (Exception ignored) {
            // no-op
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        ensureNotificationChannel();
        mediaSession = new MediaSession(this, "GlassNewsMediaSession");
        mediaSession.setCallback(
            new MediaSession.Callback() {
                @Override
                public void onPlay() {
                    dispatchAction(MediaPlaybackStateCodec.ACTION_PLAY);
                }

                @Override
                public void onPause() {
                    dispatchAction(MediaPlaybackStateCodec.ACTION_PAUSE);
                }

                @Override
                public void onSkipToPrevious() {
                    dispatchAction(MediaPlaybackStateCodec.ACTION_PREV);
                }

                @Override
                public void onSkipToNext() {
                    dispatchAction(MediaPlaybackStateCodec.ACTION_NEXT);
                }

                @Override
                public void onStop() {
                    dispatchAction(MediaPlaybackStateCodec.ACTION_STOP);
                }

                @Override
                public void onSeekTo(long posMs) {
                    if (posMs >= 0L) {
                        dispatchAction(MediaPlaybackStateCodec.buildSeekToAction(posMs));
                    }
                }
            }
        );
        mediaSession.setActive(true);
        registerBecomingNoisyReceiver();
    }

    /** Pause promptly when headphones are unplugged or Bluetooth audio disconnects. */
    private void registerBecomingNoisyReceiver() {
        if (noisyReceiverRegistered) {
            return;
        }
        becomingNoisyReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (intent != null && AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) {
                    dispatchAction(MediaPlaybackStateCodec.ACTION_PAUSE);
                }
            }
        };
        try {
            IntentFilter filter = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
            if (Build.VERSION.SDK_INT >= 33) {
                registerReceiver(becomingNoisyReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
            } else {
                registerReceiver(becomingNoisyReceiver, filter);
            }
            noisyReceiverRegistered = true;
        } catch (Exception ignored) {
            // Receiver registration is best-effort; playback still works without noisy handling.
        }
    }

    private void unregisterBecomingNoisyReceiver() {
        if (!noisyReceiverRegistered || becomingNoisyReceiver == null) {
            return;
        }
        try {
            unregisterReceiver(becomingNoisyReceiver);
        } catch (Exception ignored) {
            // no-op
        }
        noisyReceiverRegistered = false;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || intent.getAction() == null) {
            stopForegroundAndSelf();
            return START_NOT_STICKY;
        }
        String action = intent.getAction();
        if (ACTION_SERVICE_STOP.equals(action)) {
            stopForegroundAndSelf();
            return START_NOT_STICKY;
        }
        if (ACTION_SERVICE_MEDIA_BUTTON.equals(action)) {
            String mediaAction = intent.getStringExtra(EXTRA_MEDIA_ACTION);
            if (MediaPlaybackStateCodec.isAllowedAction(mediaAction)) {
                dispatchAction(mediaAction);
            }
            return START_NOT_STICKY;
        }
        if (ACTION_SERVICE_UPDATE.equals(action)) {
            try {
                MediaPlaybackStateCodec.State state = MediaPlaybackStateCodec.State.fromJsonString(
                    intent.getStringExtra(EXTRA_STATE_JSON)
                );
                if (state == null || !state.isValid()) {
                    // Complete the foreground handshake before retiring a malformed update.
                    startForegroundWithNotification(new Notification.Builder(this, CHANNEL_ID)
                        .setSmallIcon(R.drawable.ic_stat_media)
                        .setContentTitle(getString(R.string.media_channel_name))
                        .setOnlyAlertOnce(true).build());
                    stopForegroundAndSelf();
                    return START_NOT_STICKY;
                }
                startForegroundWithNotification(buildNotification(state));
                updateSessionMetadata(state);
            } catch (RuntimeException rejected) {
                // Foreground promotion may be denied after the caller goes into background.
                stopForegroundAndSelf();
            }
            return START_NOT_STICKY;
        }
        stopForegroundAndSelf();
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        unregisterBecomingNoisyReceiver();
        if (mediaSession != null) {
            try {
                mediaSession.setActive(false);
                mediaSession.release();
            } catch (Exception ignored) {
                // no-op
            }
            mediaSession = null;
        }
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }

    private void dispatchAction(String action) {
        MediaActionListener listener = actionListener;
        if (listener != null) {
            listener.onMediaAction(action);
        }
    }

    private void stopForegroundAndSelf() {
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    private void startForegroundWithNotification(Notification notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private void ensureNotificationChannel() {
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (manager == null || manager.getNotificationChannel(CHANNEL_ID) != null) {
            return;
        }
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            getString(R.string.media_channel_name),
            NotificationManager.IMPORTANCE_LOW
        );
        channel.setShowBadge(false);
        manager.createNotificationChannel(channel);
    }

    private void updateSessionMetadata(MediaPlaybackStateCodec.State state) {
        if (mediaSession == null) {
            return;
        }
        PlaybackState.Builder playback = new PlaybackState.Builder()
            .setActions(
                PlaybackState.ACTION_PLAY
                    | PlaybackState.ACTION_PAUSE
                    | PlaybackState.ACTION_PLAY_PAUSE
                    | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                    | PlaybackState.ACTION_SKIP_TO_NEXT
                    | PlaybackState.ACTION_STOP
            )
            .setState(
                state.playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                state.positionMs(),
                (float) state.rate
            );
        mediaSession.setPlaybackState(playback.build());
        MediaMetadata.Builder metadata = new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, state.title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, state.subtitle)
            .putLong(MediaMetadata.METADATA_KEY_DURATION, state.durationMs());
        mediaSession.setMetadata(metadata.build());
    }

    private Notification buildNotification(MediaPlaybackStateCodec.State state) {
        Notification.Builder builder = new Notification.Builder(this, CHANNEL_ID)
            .setContentTitle(state.title)
            .setContentText(state.subtitle)
            .setSmallIcon(R.drawable.ic_stat_media)
            .setOngoing(state.playing)
            .setOnlyAlertOnce(true)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setContentIntent(buildContentIntent())
            .setStyle(
                new Notification.MediaStyle()
                    .setMediaSession(mediaSession == null ? null : mediaSession.getSessionToken())
                    .setShowActionsInCompactView(0, 1, 2)
            );
        builder.addAction(
            buildMediaAction(
                MediaPlaybackStateCodec.ACTION_PREV,
                R.drawable.ic_media_prev,
                R.string.media_action_prev
            )
        );
        if (state.playing) {
            builder.addAction(
                buildMediaAction(
                    MediaPlaybackStateCodec.ACTION_PAUSE,
                    R.drawable.ic_media_pause,
                    R.string.media_action_pause
                )
            );
        } else {
            builder.addAction(
                buildMediaAction(
                    MediaPlaybackStateCodec.ACTION_PLAY,
                    R.drawable.ic_media_play,
                    R.string.media_action_play
                )
            );
        }
        builder.addAction(
            buildMediaAction(
                MediaPlaybackStateCodec.ACTION_NEXT,
                R.drawable.ic_media_next,
                R.string.media_action_next
            )
        );
        builder.addAction(
            buildMediaAction(
                MediaPlaybackStateCodec.ACTION_STOP,
                R.drawable.ic_media_stop,
                R.string.media_action_stop
            )
        );
        return builder.build();
    }

    private Notification.Action buildMediaAction(String mediaAction, int iconRes, int labelRes) {
        Intent intent = new Intent(this, GlassNewsMediaService.class);
        intent.setPackage(getPackageName());
        intent.setAction(ACTION_SERVICE_MEDIA_BUTTON);
        intent.putExtra(EXTRA_MEDIA_ACTION, mediaAction);
        PendingIntent pendingIntent = PendingIntent.getService(
            this,
            mediaAction.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        return new Notification.Action.Builder(
            Icon.createWithResource(this, iconRes),
            getString(labelRes),
            pendingIntent
        ).build();
    }

    private PendingIntent buildContentIntent() {
        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setAction(Intent.ACTION_MAIN);
        launchIntent.addCategory(Intent.CATEGORY_LAUNCHER);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(
            this,
            0,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }
}

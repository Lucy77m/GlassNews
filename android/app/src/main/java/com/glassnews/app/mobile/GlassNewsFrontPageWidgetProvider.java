package com.glassnews.app.mobile;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.view.View;
import android.widget.RemoteViews;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;

/**
 * Stage A4 W4 — zero-permission front-page home-screen widget provider.
 *
 * Renders the R17 front-page Top 3 snapshot pushed by
 * `src/mobile/engine/widget-snapshot-service.ts` via {@link GlassNewsWidgetPlugin}.
 * Pure broadsheet paper style, no WebView, no network, no extra permissions.
 * Each headline row launches MainActivity with a whitelisted topic-id Intent extra.
 */
public class GlassNewsFrontPageWidgetProvider extends AppWidgetProvider {

    private static final int[] STORY_CONTAINER_IDS = {
        R.id.widget_story_1,
        R.id.widget_story_2,
        R.id.widget_story_3,
    };
    private static final int[] STORY_TITLE_IDS = {
        R.id.widget_story_1_title,
        R.id.widget_story_2_title,
        R.id.widget_story_3_title,
    };
    private static final int[] STORY_INDEX_IDS = {
        R.id.widget_story_1_index,
        R.id.widget_story_2_index,
        R.id.widget_story_3_index,
    };
    private static final int[] STORY_META_IDS = {
        R.id.widget_story_1_meta,
        R.id.widget_story_2_meta,
        R.id.widget_story_3_meta,
    };

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        if (context == null || appWidgetManager == null || appWidgetIds == null) {
            return;
        }
        WidgetSnapshotCodec.Snapshot snapshot = readSnapshot(context);
        for (int appWidgetId : appWidgetIds) {
            RemoteViews views = buildRemoteViews(context, snapshot);
            appWidgetManager.updateAppWidget(appWidgetId, views);
        }
    }

    @Override
    public void onEnabled(Context context) {
        super.onEnabled(context);
        if (context != null) {
            updateAllWidgets(context);
        }
    }

    public static void updateAllWidgets(Context context) {
        if (context == null) {
            return;
        }
        try {
            AppWidgetManager manager = AppWidgetManager.getInstance(context);
            if (manager == null) {
                return;
            }
            ComponentName component = new ComponentName(context, GlassNewsFrontPageWidgetProvider.class);
            int[] ids = manager.getAppWidgetIds(component);
            if (ids == null || ids.length == 0) {
                return;
            }
            WidgetSnapshotCodec.Snapshot snapshot = readSnapshot(context);
            RemoteViews views = buildRemoteViews(context, snapshot);
            for (int id : ids) {
                manager.updateAppWidget(id, views);
            }
        } catch (Exception ignored) {
            // Widget updates are best-effort and never crash the app.
        }
    }

    public static WidgetSnapshotCodec.Snapshot readSnapshot(Context context) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(
                WidgetSnapshotCodec.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            return WidgetSnapshotCodec.parseSnapshot(
                prefs.getString(WidgetSnapshotCodec.PREFS_KEY_SNAPSHOT, "")
            );
        } catch (Exception ex) {
            return null;
        }
    }

    private static RemoteViews buildRemoteViews(Context context, WidgetSnapshotCodec.Snapshot snapshot) {
        RemoteViews views = new RemoteViews(
            context.getPackageName(),
            R.layout.widget_front_page
        );
        String updatedLabel = formatTimeLabel(snapshot == null ? null : snapshot.generatedAt);
        views.setTextViewText(R.id.widget_masthead, context.getString(R.string.widget_masthead));
        views.setTextViewText(
            R.id.widget_updated_at,
            context.getString(R.string.widget_updated_at, updatedLabel)
        );
        views.setOnClickPendingIntent(
            R.id.widget_root,
            buildOpenIntent(context, null, 0)
        );

        List<WidgetSnapshotCodec.Story> stories =
            snapshot == null ? java.util.Collections.emptyList() : snapshot.stories;
        boolean hasStories = !stories.isEmpty();
        views.setViewVisibility(R.id.widget_empty, hasStories ? View.GONE : View.VISIBLE);
        if (!hasStories) {
            views.setTextViewText(R.id.widget_empty_title, context.getString(R.string.widget_empty_title));
            views.setTextViewText(R.id.widget_empty_hint, context.getString(R.string.widget_empty_hint));
            views.setOnClickPendingIntent(
                R.id.widget_empty,
                buildOpenIntent(context, null, 10)
            );
        }
        for (int i = 0; i < STORY_CONTAINER_IDS.length; i++) {
            if (i < stories.size()) {
                WidgetSnapshotCodec.Story story = stories.get(i);
                views.setViewVisibility(STORY_CONTAINER_IDS[i], View.VISIBLE);
                views.setTextViewText(STORY_INDEX_IDS[i], String.valueOf(i + 1));
                views.setTextViewText(STORY_TITLE_IDS[i], story.headline);
                views.setTextViewText(STORY_META_IDS[i], buildMetaText(context, story));
                views.setOnClickPendingIntent(
                    STORY_CONTAINER_IDS[i],
                    buildOpenIntent(context, story.topicId, i + 1)
                );
            } else {
                views.setViewVisibility(STORY_CONTAINER_IDS[i], View.GONE);
            }
        }
        return views;
    }

    private static String buildMetaText(Context context, WidgetSnapshotCodec.Story story) {
        StringBuilder meta = new StringBuilder();
        if (!story.category.isEmpty()) {
            meta.append(story.category);
        }
        if (story.heatIndex > 0) {
            if (meta.length() > 0) {
                meta.append(" · ");
            }
            meta.append(context.getString(R.string.widget_heat_format, story.heatIndex));
        }
        return meta.toString();
    }

    private static String formatTimeLabel(String generatedAt) {
        DateTimeFormatter formatter = DateTimeFormatter
            .ofPattern("HH:mm", Locale.getDefault())
            .withZone(ZoneId.systemDefault());
        try {
            if (generatedAt != null && !generatedAt.isEmpty()) {
                return formatter.format(Instant.parse(generatedAt));
            }
        } catch (Exception ignored) {
            // fall back to current local time
        }
        return formatter.format(Instant.now());
    }

    private static PendingIntent buildOpenIntent(Context context, String topicId, int requestCode) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setAction(WidgetSnapshotCodec.INTENT_ACTION);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (topicId != null && WidgetSnapshotCodec.isAllowedTopicId(topicId)) {
            intent.putExtra(WidgetSnapshotCodec.EXTRA_TOPIC_ID, topicId.trim());
        }
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }
}

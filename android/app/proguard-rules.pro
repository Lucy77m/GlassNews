# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see:
#   http://developer.android.com/guide/developing/tools/proguard.html

# --- GlassNews Mobile (Stage A3 D8): R8 keep rules -------------------------
# Keep every app-native class: Capacitor plugins are registered reflectively
# from MainActivity, plugin methods are dispatched via @PluginMethod reflection,
# and GlassNewsMediaService is started via an explicit Intent from the plugin.
-keep class com.glassnews.app.mobile.** { *; }

# Capacitor annotations drive runtime reflection — never let R8 strip them.
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
}
-keep class com.glassnews.app.mobile.GlassNewsMediaService { *; }
-keep class com.glassnews.app.mobile.GlassNewsBgSyncJobService { *; }
-keep class com.glassnews.app.mobile.GlassNewsFrontPageWidgetProvider { *; }
-keep class com.glassnews.app.mobile.GlassNewsBgSyncPlugin { *; }
-keep class com.glassnews.app.mobile.GlassNewsLanTransferPlugin { *; }
-keep class com.glassnews.app.mobile.GlassNewsWidgetPlugin { *; }
-keep class com.glassnews.app.mobile.BackgroundSyncConfigCodec { *; }
-keep class com.glassnews.app.mobile.BackgroundSyncConfigCodec$** { *; }
-keep class com.glassnews.app.mobile.WidgetSnapshotCodec { *; }
-keep class com.glassnews.app.mobile.WidgetSnapshotCodec$** { *; }
-keep class com.glassnews.app.mobile.LanPinningVerifier { *; }
-keep class com.glassnews.app.mobile.MediaPlaybackStateCodec { *; }
-keep class com.glassnews.app.mobile.MediaPlaybackStateCodec$** { *; }
-keep class com.glassnews.app.mobile.ShortcutActionParser { *; }
-keep class com.glassnews.app.mobile.ShareUrlExtractor { *; }
-keep class com.glassnews.app.mobile.VaultCryptoCodec { *; }

# Preserve line numbers for readable release stack traces.
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

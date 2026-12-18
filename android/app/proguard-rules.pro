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
    @com.getcapacitor.annotation.PluginMethod <methods>;
}
-keep class com.glassnews.app.mobile.GlassNewsMediaService { *; }

# Preserve line numbers for readable release stack traces.
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  InMemoryMobileRepository,
  type MobileSourceRow,
  type MobileTopicRow,
} from '@/mobile/storage'
import {
  createMobileBgSyncBridge,
  type GlassNewsBgSyncPluginInterface,
} from '@/mobile/native/bg-sync-bridge'
import {
  createMobileLanTransferBridge,
  MobileLanTransferUnavailableError,
  type GlassNewsLanTransferPluginInterface,
} from '@/mobile/native/lan-transfer-bridge'
import {
  createMobileWidgetBridge,
  isMobileWidgetTopicId,
  type GlassNewsWidgetPluginInterface,
  type MobileWidgetBridge,
  type MobileWidgetSnapshot,
} from '@/mobile/native/widget-bridge'
import { buildMobileWidgetSnapshot, refreshMobileWidgetSnapshot } from '@/mobile/engine'

const ROOT = resolve(process.cwd())
const JAVA_DIR = join(ROOT, 'android', 'app', 'src', 'main', 'java', 'com', 'glassnews', 'app', 'mobile')
const TEST_DIR = join(ROOT, 'android', 'app', 'src', 'test', 'java', 'com', 'glassnews', 'app', 'mobile')
const RES_DIR = join(ROOT, 'android', 'app', 'src', 'main', 'res')

function read(rel: string): string {
  return readFileSync(join(ROOT, rel), 'utf8')
}

function readJava(name: string): string {
  return readFileSync(join(JAVA_DIR, name), 'utf8')
}

function makeSource(id: string, title: string): MobileSourceRow {
  const url = `https:/` + `/${'example.com'}/${id}`
  return {
    id,
    url,
    normalized_url: url,
    platform: 'rss',
    region: 'cn',
    detected_lang: 'en',
    title,
    excerpt: `Excerpt for ${title}`,
    author_handle: '',
    published_at: null,
    source_updated_at: null,
    captured_at: '2026-06-20T00:00:00.000Z',
    time_basis: 'unknown',
    category: 'tech',
    source_rank: 1,
    heat_raw: '100',
    network_tier: 'cn-direct',
    engagement_score: 50,
    is_ai_related: 0,
    ai_tags_json: '[]',
    culture_tags_json: '[]',
    source_label: 'Feed A',
    content_hash: id,
    raw_payload: '',
  }
}

function makeTopic(id: string, headline: string, heat: number): MobileTopicRow {
  return {
    id,
    headline,
    neutral_summary: '',
    category: 'tech',
    tags_json: '[]',
    heat_index: heat,
    temperature_gap_score: 0,
    temperature_gap_label: '',
    is_ai_related: 0,
    ai_tags_json: '[]',
    culture_tags_json: '[]',
    updated_at: '2026-06-20T00:00:00.000Z',
  }
}

describe('Mobile A4 native layer with A5 scoped local networking, codecs and front-page widget', () => {
  it('enforces the exact approved 7-permission manifest, 8 plugins, privacy flags and R8 keep rules', () => {
    const manifest = read('android/app/src/main/AndroidManifest.xml')
    const activePermissions = [...manifest.matchAll(/<uses-permission\b[^>]*>/g)]
      .map(([tag]) => tag)
      .filter((tag) => !tag.includes('tools:node="remove"'))
      .map((tag) => tag.match(/android:name="([^"]+)"/)?.[1])
    expect(activePermissions.sort()).toEqual([
      'android.permission.ACCESS_LOCAL_NETWORK',
      'android.permission.ACCESS_NETWORK_STATE',
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
      'android.permission.INTERNET',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.RECEIVE_BOOT_COMPLETED',
    ])
    for (const forbidden of [
      'CAMERA',
      'WAKE_LOCK',
      'VIBRATE',
      'USE_BIOMETRIC',
      'USE_FINGERPRINT',
      'READ_EXTERNAL_STORAGE',
      'REQUEST_INSTALL_PACKAGES',
      'DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION',
    ]) {
      expect(manifest).toContain(`.${forbidden}" tools:node="remove"`)
    }
    expect(manifest).toContain('android:allowBackup="false"')
    expect(manifest).toContain('android:usesCleartextTraffic="false"')
    expect(manifest).toContain('android:networkSecurityConfig="@xml/network_security_config"')
    expect(manifest).toContain('android:enableOnBackInvokedCallback="true"')
    expect(manifest).toContain('android:foregroundServiceType="mediaPlayback"')
    expect(manifest).toContain('.GlassNewsMediaService')
    expect(manifest).toContain('.GlassNewsBgSyncJobService')
    expect(manifest).toContain('android.permission.BIND_JOB_SERVICE')
    expect(manifest).toContain('.GlassNewsFrontPageWidgetProvider')
    expect(manifest).toContain('android.appwidget.action.APPWIDGET_UPDATE')
    expect(manifest).toContain('@xml/front_page_widget_info')
    expect(manifest).toContain('androidx.core.content.FileProvider')

    const networkSecurity = read('android/app/src/main/res/xml/network_security_config.xml')
    expect(networkSecurity).toContain('cleartextTrafficPermitted="false"')
    expect(networkSecurity).toContain('<certificates src="system" />')
    expect(networkSecurity).not.toContain('user')

    const capacitorConfig = read('capacitor.config.ts')
    expect(capacitorConfig).toContain('allowMixedContent: false')
    expect(capacitorConfig).toContain('webContentsDebuggingEnabled: false')
    expect(capacitorConfig).toContain("loggingBehavior: 'none'")
    expect(capacitorConfig).toMatch(/CapacitorHttp:\s*\{[\s\S]*enabled:\s*false/)

    const mainActivity = readJava('MainActivity.java')
    const superIdx = mainActivity.indexOf('super.onCreate(savedInstanceState)')
    expect(superIdx).toBeGreaterThan(0)
    for (const plugin of [
      'GlassNewsVaultPlugin',
      'GlassNewsTtsPlugin',
      'GlassNewsShareTargetPlugin',
      'GlassNewsMediaPlugin',
      'GlassNewsAppShortcutsPlugin',
      'GlassNewsBgSyncPlugin',
      'GlassNewsLanTransferPlugin',
      'GlassNewsWidgetPlugin',
    ]) {
      const idx = mainActivity.indexOf(`registerPlugin(${plugin}.class)`)
      expect(idx, plugin).toBeGreaterThan(0)
      expect(idx, plugin).toBeLessThan(superIdx)
    }
    expect(mainActivity).toContain('EdgeToEdge.enable(this)')
    expect(mainActivity).toContain('OnBackPressedCallback')
    expect(mainActivity).toContain('setOnApplyWindowInsetsListener')
    expect(mainActivity).toContain('--safe-area-inset-top')
    expect(mainActivity).toContain('--ime-height')
    expect(mainActivity).toContain('GlassNewsWidgetPlugin.dispatchIntent(intent)')

    const gradle = read('android/app/build.gradle')
    expect(gradle).toContain('versionCode 102')
    expect(gradle).toContain('versionName "0.1.1"')
    expect(gradle).not.toContain('androidx.work')
    expect(gradle).not.toContain('work-runtime')
    expect(gradle).toContain('androidTestImplementation "androidx.test.ext:junit:$androidxJunitVersion"')
    expect(gradle).toContain('androidTestImplementation "androidx.test.espresso:espresso-core:$androidxEspressoCoreVersion"')
    expect(read('android/variables.gradle')).toContain('minSdkVersion = 26')
    expect(read('android/variables.gradle')).toContain('compileSdkVersion = 37')

    const proguard = read('android/app/proguard-rules.pro')
    for (const className of [
      'GlassNewsMediaService',
      'GlassNewsBgSyncJobService',
      'GlassNewsFrontPageWidgetProvider',
      'GlassNewsBgSyncPlugin',
      'GlassNewsLanTransferPlugin',
      'GlassNewsWidgetPlugin',
      'BackgroundSyncConfigCodec',
      'WidgetSnapshotCodec',
      'LanPinningVerifier',
      'MediaPlaybackStateCodec',
    ]) {
      expect(proguard).toContain(className)
    }

    for (const localeDir of ['values', 'values-zh-rCN', 'values-ja', 'values-ko']) {
      const strings = read(`android/app/src/main/res/${localeDir}/strings.xml`)
      for (const key of [
        'bg_sync_channel_name',
        'bg_sync_notification_title',
        'bg_sync_notification_body',
        'widget_description',
        'widget_masthead',
        'widget_updated_at',
        'widget_empty_title',
        'widget_empty_hint',
        'widget_heat_format',
      ]) {
        expect(strings, `${localeDir}:${key}`).toContain(`name="${key}"`)
      }
    }

    // A2 includes the same seven permissions and keeps the eight-plugin baseline.
    const a2Static = read('tests/mobile-a2-interop-and-security.test.ts')
    for (const permission of [
      'android.permission.INTERNET',
      'android.permission.ACCESS_NETWORK_STATE',
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.RECEIVE_BOOT_COMPLETED',
      'android.permission.ACCESS_LOCAL_NETWORK',
    ]) {
      expect(a2Static).toContain(permission)
    }
    expect(a2Static).toContain('GlassNewsBgSyncPlugin')
    expect(a2Static).toContain('GlassNewsLanTransferPlugin')
    expect(a2Static).toContain('GlassNewsWidgetPlugin')
    const a3Native = read('tests/mobile-a3-native-vault-media-shortcuts.test.ts')
    expect(a3Native).toContain('webdav-sync-secret')
    expect(a3Native).toContain('android-shortcuts')
    expect(a3Native).toContain('MOBILE_BACKUP_FORMAT')
    expect(a3Native).toContain('resolveConflictAndRetryWebdavSync')
  })

  it('ships the zero-dependency background JobService, LAN pinning verifier, widget codec and JUnit coverage', () => {
    const bgCodec = readJava('BackgroundSyncConfigCodec.java')
    expect(bgCodec).toContain('public static boolean isPublicHttpsUrl')
    expect(bgCodec).toContain('public static boolean matchesRule')
    expect(bgCodec).toContain('public static boolean isWithinQuietHours')
    expect(bgCodec).toContain('public static boolean canSendNotification')
    expect(bgCodec).toContain('MAX_FEEDS = 12')
    expect(bgCodec).toContain('MAX_RULES = 20')
    expect(bgCodec).toContain('DEFAULT_QUIET_START = "23:00"')
    expect(bgCodec).toContain('DEFAULT_QUIET_END = "07:00"')

    const bgService = readJava('GlassNewsBgSyncJobService.java')
    expect(bgService).toContain('extends JobService')
    expect(bgService).toContain('JobInfo.Builder')
    expect(bgService).toContain('builder.setPersisted(true)')
    expect(bgService).toContain('builder.setPeriodic(intervalMs)')
    expect(bgService).toContain('builder.setRequiresBatteryNotLow(config.batteryNotLow)')
    expect(bgService).toContain('JobInfo.NETWORK_TYPE_UNMETERED')
    expect(bgService).toContain('JobInfo.NETWORK_TYPE_ANY')
    const publicClient = readJava('BoundHttpClient.java')
    expect(bgService).toContain('BoundHttpClient.newCall(target, request')
    expect(publicClient).toContain('.followRedirects(false).followSslRedirects(false)')
    expect(bgService).toContain('!"https".equals(target.uri.getScheme())')
    expect(bgService).toContain('run.track(call::cancel)')
    expect(bgService).toContain('XmlPullParser')
    expect(bgService).toContain('Notification.BigTextStyle')
    expect(bgService).toContain('manager.notify(NOTIFICATION_ID')
    expect(bgService).not.toMatch(/import\s+androidx\.work|androidx\.work\./)
    expect(bgService).not.toContain('WorkManager')
    expect(bgService).not.toContain('android.webkit.WebView')
    expect(bgService).not.toContain('android.security.keystore')

    const bgPlugin = readJava('GlassNewsBgSyncPlugin.java')
    expect(bgPlugin).toContain('@CapacitorPlugin(')
    expect(bgPlugin).toContain('name = "GlassNewsBgSync"')
    expect(bgPlugin).toContain('Manifest.permission.POST_NOTIFICATIONS')
    expect(bgPlugin).toContain('public void saveConfig')
    expect(bgPlugin).toContain('public void consumeInbox')
    expect(bgPlugin).toContain('public void ensureNotificationPermission')

    const pinning = readJava('LanPinningVerifier.java')
    expect(pinning).toContain('public final class LanPinningVerifier')
    expect(pinning).toContain('X509TrustManager')
    expect(pinning).toContain('createPinnedTrustManager')
    expect(pinning).toContain('matchesCertificateFingerprint')
    expect(pinning).toContain('isPrivateLanIpv4')
    expect(pinning).toContain('validateRequest')
    expect(pinning).toContain('MessageDigest.getInstance("SHA-256")')

    const lanPlugin = readJava('GlassNewsLanTransferPlugin.java')
    expect(lanPlugin).toMatch(/@CapacitorPlugin\(\s*name\s*=\s*"GlassNewsLanTransfer",\s*permissions\s*=\s*@Permission\(\s*alias\s*=\s*LocalNetworkAccessPolicy\.ALIAS,\s*strings\s*=\s*LocalNetworkAccessPolicy\.MANIFEST_PERMISSION\s*\)\s*\)/)
    expect(lanPlugin).toContain('setSSLSocketFactory(LanPinningVerifier.createPinnedSocketFactory(certFp))')
    expect(lanPlugin).toContain('connection.setInstanceFollowRedirects(false)')
    expect(lanPlugin).toContain('HTTP_REDIRECT_REJECTED')
    expect(lanPlugin).toContain('HEADER_NOT_ALLOWED')
    expect(lanPlugin).not.toContain('ALLOW_ALL_HOSTNAME_VERIFIER')
    expect(lanPlugin).not.toContain('http://')

    const widgetCodec = readJava('WidgetSnapshotCodec.java')
    expect(widgetCodec).toContain('MAX_STORIES = 3')
    expect(widgetCodec).toContain('INTENT_ACTION = "com.glassnews.app.mobile.WIDGET_TOPIC"')
    expect(widgetCodec).toContain('PREFS_NAME = "glassnews_widget_v1"')
    expect(widgetCodec).toContain('parseSnapshot')
    expect(widgetCodec).toContain('isAllowedTopicId')

    const widgetProvider = readJava('GlassNewsFrontPageWidgetProvider.java')
    expect(widgetProvider).toContain('extends AppWidgetProvider')
    expect(widgetProvider).toContain('new RemoteViews(')
    expect(widgetProvider).toContain('PendingIntent.FLAG_IMMUTABLE')
    expect(widgetProvider).toContain('R.layout.widget_front_page')
    expect(widgetProvider).not.toContain('INTERNET')

    const widgetPlugin = readJava('GlassNewsWidgetPlugin.java')
    expect(widgetPlugin).toContain('@CapacitorPlugin(name = "GlassNewsWidget")')
    expect(widgetPlugin).toContain('AtomicReference<String> PENDING_TOPIC')
    expect(widgetPlugin).toContain('hasListeners(EVENT_WIDGET_TOPIC)')

    const widgetLayout = read('android/app/src/main/res/layout/widget_front_page.xml')
    for (const id of ['widget_root', 'widget_story_1', 'widget_story_2', 'widget_story_3', 'widget_empty']) {
      expect(widgetLayout).toContain(`@+id/${id}`)
    }
    const widgetInfo = read('android/app/src/main/res/xml/front_page_widget_info.xml')
    expect(widgetInfo).toContain('android:targetCellWidth="4"')
    expect(widgetInfo).toContain('android:targetCellHeight="2"')
    expect(widgetInfo).toContain('android:resizeMode="horizontal|vertical"')
    expect(widgetInfo).toContain('@layout/widget_front_page')

    const mediaService = readJava('GlassNewsMediaService.java')
    expect(mediaService).toContain('onSeekTo(long posMs)')
    expect(mediaService).toContain('ACTION_AUDIO_BECOMING_NOISY')
    expect(mediaService).toContain('state.positionMs()')
    expect(mediaService).toContain('MediaMetadata.METADATA_KEY_DURATION')
    expect(readJava('MediaPlaybackStateCodec.java')).toContain('positionSec * 1000d')
    expect(readJava('GlassNewsTtsPlugin.java')).toContain('AudioManager.AUDIOFOCUS_GAIN')
    expect(readJava('GlassNewsTtsPlugin.java')).not.toContain('AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK')
    const shortcuts = readJava('GlassNewsAppShortcutsPlugin.java')
    expect(shortcuts).toContain('AtomicReference<String> PENDING_ACTION')
    expect(shortcuts).toContain('hasListeners(EVENT_SHORTCUT_ACTION)')
    expect(shortcuts).toContain('getActivity() == null')

    const shortcutsXml = read('android/app/src/main/res/xml/shortcuts.xml')
    for (const id of ['front-page', 'rumor-desk', 'search', 'library']) {
      expect(shortcutsXml).toContain(`android:shortcutId="${id}"`)
    }
    expect(shortcutsXml).toContain('com.glassnews.app.mobile.MainActivity')

    const junitFiles = [
      'BackgroundSyncConfigCodecTest.java',
      'LanPinningVerifierTest.java',
      'MediaPlaybackStateCodecTest.java',
      'WidgetSnapshotCodecTest.java',
      'VaultCryptoCodecTest.java',
      'ShortcutActionParserTest.java',
      'ShareUrlExtractorTest.java',
    ]
    for (const file of junitFiles) {
      const content = readFileSync(join(TEST_DIR, file), 'utf8')
      expect(content, file).toContain('@Test')
    }
    expect(readFileSync(join(TEST_DIR, 'BackgroundSyncConfigCodecTest.java'), 'utf8')).toContain('evaluatesQuietHoursIncludingWindowsCrossingMidnight')
    expect(readFileSync(join(TEST_DIR, 'LanPinningVerifierTest.java'), 'utf8')).toContain('pinnedTrustManagerRejectsInvalidFingerprintAndClientCerts')
    expect(readFileSync(join(TEST_DIR, 'MediaPlaybackStateCodecTest.java'), 'utf8')).toContain('convertsSecondsToMillisecondsForMediaSessionAndMetadata')
    expect(readFileSync(join(TEST_DIR, 'MediaPlaybackStateCodecTest.java'), 'utf8')).toContain('encodesAndParsesSeekToActionWithStrictBounds')
    expect(readFileSync(join(TEST_DIR, 'WidgetSnapshotCodecTest.java'), 'utf8')).toContain('parsesAndSanitizesSnapshotWithStrictCaps')

    const androidSmoke = read('android/app/src/androidTest/java/com/glassnews/app/mobile/GlassNewsMobileSmokeTest.java')
    expect(androidSmoke).toContain('package com.glassnews.app.mobile;')
    expect(androidSmoke).toContain('@RunWith(AndroidJUnit4.class)')
    expect(androidSmoke).toContain('onView(isAssignableFrom(WebView.class))')
    expect(androidSmoke).toContain('GET_PERMISSIONS')
    for (const plugin of [
      'GlassNewsVault',
      'GlassNewsTts',
      'GlassNewsShareTarget',
      'GlassNewsMedia',
      'GlassNewsAppShortcuts',
      'GlassNewsBgSync',
      'GlassNewsLanTransfer',
      'GlassNewsWidget',
    ]) {
      expect(androidSmoke).toContain(plugin)
    }
  })

  it('drives the background, LAN and widget native bridges with graceful web fallbacks', async () => {
    const unavailableBg = createMobileBgSyncBridge({ isNative: false })
    expect(unavailableBg.backend).toBe('unavailable')
    expect(await unavailableBg.saveConfig('{}')).toBe(false)
    expect(await unavailableBg.consumeInbox()).toBe('')
    expect(await unavailableBg.ensureNotificationPermission()).toBe(false)

    const bgUploads: string[] = []
    const bgPlugin: GlassNewsBgSyncPluginInterface = {
      saveConfig: async (options) => {
        bgUploads.push(options.configJson)
      },
      consumeInbox: async () => ({ itemsJson: '{"items":[{"title":"x"}]}' }),
      ensureNotificationPermission: async () => ({ granted: true }),
    }
    const bgBridge = createMobileBgSyncBridge({ isNative: true, plugin: bgPlugin })
    expect(bgBridge.backend).toBe('android-job-scheduler')
    expect(await bgBridge.saveConfig('{"version":1}')).toBe(true)
    expect(bgUploads).toEqual(['{"version":1}'])
    expect(await bgBridge.consumeInbox()).toBe('{"items":[{"title":"x"}]}')
    expect(await bgBridge.ensureNotificationPermission()).toBe(true)

    const failingBg = createMobileBgSyncBridge({
      isNative: true,
      plugin: {
        saveConfig: async () => {
          throw new Error('boom')
        },
        consumeInbox: async () => {
          throw new Error('boom')
        },
        ensureNotificationPermission: async () => {
          throw new Error('boom')
        },
      },
    })
    expect(await failingBg.saveConfig('{}')).toBe(false)
    expect(await failingBg.consumeInbox()).toBe('')
    expect(await failingBg.ensureNotificationPermission()).toBe(false)

    const unavailableLan = createMobileLanTransferBridge({ isNative: false })
    expect(unavailableLan.backend).toBe('unavailable')
    await expect(
      unavailableLan.request({ host: '192.168.1.2', port: 8443, certFp: 'a'.repeat(64), method: 'POST', path: '/v1/sync', body: '{}' }),
    ).rejects.toBeInstanceOf(MobileLanTransferUnavailableError)

    const lanRequests: unknown[] = []
    const lanPlugin: GlassNewsLanTransferPluginInterface = {
      request: async (request) => {
        lanRequests.push(request)
        return { status: 200, body: '{"ok":true}' }
      },
    }
    const lanBridge = createMobileLanTransferBridge({ isNative: true, plugin: lanPlugin })
    expect(lanBridge.backend).toBe('android-pinning')
    expect(
      await lanBridge.request({ host: '192.168.1.2', port: 8443, certFp: 'a'.repeat(64), method: 'POST', path: '/v1/sync', body: '{}' }),
    ).toEqual({ status: 200, body: '{"ok":true}' })
    expect(lanRequests).toHaveLength(1)
    const clampedLan = createMobileLanTransferBridge({
      isNative: true,
      plugin: { request: async () => ({ status: Number.NaN, body: null as unknown as string }) },
    })
    expect(
      await clampedLan.request({ host: '192.168.1.2', port: 8443, certFp: 'a'.repeat(64), method: 'GET', path: '/v1/sync', body: '' }),
    ).toEqual({ status: 0, body: '' })

    const unavailableWidget = createMobileWidgetBridge({ isNative: false })
    expect(unavailableWidget.backend).toBe('unavailable')
    expect(await unavailableWidget.updateSnapshot({ generatedAt: '2026-06-20T00:00:00.000Z', stories: [] })).toBe(false)
    expect(await unavailableWidget.consumePendingTopic()).toBeNull()
    expect(() => unavailableWidget.subscribe(() => {})()).not.toThrow()

    expect(isMobileWidgetTopicId('topic-1')).toBe(true)
    expect(isMobileWidgetTopicId('bad topic!')).toBe(false)
    expect(isMobileWidgetTopicId('')).toBe(false)

    const updatedSnapshots: MobileWidgetSnapshot[] = []
    const capture: { listener: ((event: { topicId: string | null }) => void) | null } = { listener: null }
    const removeListener = vi.fn(async () => {})
    const widgetPlugin: GlassNewsWidgetPluginInterface = {
      updateSnapshot: async ({ snapshotJson }) => {
        updatedSnapshots.push(JSON.parse(snapshotJson) as MobileWidgetSnapshot)
      },
      consumePendingTopic: async () => ({ topicId: 'topic-2' }),
      addListener: async (_eventName, listener) => {
        capture.listener = listener
        return { remove: removeListener }
      },
    }
    const widgetBridge = createMobileWidgetBridge({ isNative: true, plugin: widgetPlugin })
    expect(widgetBridge.backend).toBe('android-widget')
    expect(
      await widgetBridge.updateSnapshot({ generatedAt: '2026-06-20T00:00:00.000Z', stories: [{ topicId: 'topic-1', headline: 'H' }] }),
    ).toBe(true)
    expect(updatedSnapshots[0]?.stories[0]?.headline).toBe('H')
    expect(await widgetBridge.consumePendingTopic()).toBe('topic-2')
    const received: string[] = []
    const unsubscribe = widgetBridge.subscribe((topicId) => received.push(topicId))
    await new Promise((resolveWait) => setTimeout(resolveWait, 0))
    capture.listener?.({ topicId: 'topic-3' })
    capture.listener?.({ topicId: 'bad topic!' })
    capture.listener?.({ topicId: null })
    expect(received).toEqual(['topic-3'])
    unsubscribe()
    await new Promise((resolveWait) => setTimeout(resolveWait, 0))
    expect(removeListener).toHaveBeenCalled()
  })

  it('builds the R17 front-page Top-3 widget snapshot and pushes it to the native widget bridge', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    const emptySnapshot = await buildMobileWidgetSnapshot(repo, { now: new Date('2026-06-20T12:00:00.000Z') })
    expect(emptySnapshot).toEqual({ generatedAt: '2026-06-20T12:00:00.000Z', stories: [] })

    const now = new Date('2026-06-20T12:00:00.000Z')
    const sources: MobileSourceRow[] = []
    const topics: MobileTopicRow[] = []
    const links: Array<{ topic_id: string; source_id: string }> = []
    for (let i = 0; i < 4; i += 1) {
      sources.push(makeSource(`s-${i}`, `Source ${i}`))
      topics.push(makeTopic(`t-${i}`, i === 0 ? '  Headline   with   spaces  ' : `Headline ${i}`, 95 - i * 5))
      links.push({ topic_id: `t-${i}`, source_id: `s-${i}` })
    }
    await repo.upsertSources(sources)
    await repo.replaceTopicsAndLinks(topics, links)

    const snapshot = await buildMobileWidgetSnapshot(repo, { now })
    expect(snapshot.generatedAt).toBe(now.toISOString())
    expect(snapshot.stories).toHaveLength(3)
    expect(snapshot.stories[0]?.headline).toBe('Headline with spaces')
    expect(snapshot.stories.every((story) => story.sourceCount === 1)).toBe(true)
    expect(snapshot.stories.map((story) => story.topicId)).not.toContain('t-3')

    const pushed: MobileWidgetSnapshot[] = []
    const bridge: MobileWidgetBridge = {
      backend: 'android-widget',
      updateSnapshot: async (value) => {
        pushed.push(value)
        return true
      },
      consumePendingTopic: async () => null,
      subscribe: () => () => {},
    }
    const refreshed = await refreshMobileWidgetSnapshot(repo, { now, bridge })
    expect(refreshed.ok).toBe(true)
    expect(refreshed.pushed).toBe(true)
    expect(pushed).toHaveLength(1)
    expect(pushed[0]?.stories).toHaveLength(3)

    const failing = await refreshMobileWidgetSnapshot(repo, {
      now,
      bridge: { ...bridge, updateSnapshot: async () => false },
    })
    expect(failing.ok).toBe(true)
    expect(failing.pushed).toBe(false)
  })
})

import { isDeskPaper } from './desk-paper'
declare const __GN_MOBILE_WEB_PACKAGE_VERSION__: string | undefined

import { sanitizeSiteSelectors } from './sanitize-preferences'
import { sanitizeNavigationSettings } from '@/lib/category-preferences'
import { normalizeCategoryFilter, normalizeViewId } from '@/lib/workspace-filters'
import { resolvePaperThemeId } from '@/styles/palette'
import { sanitizeAutomationSettings } from '@/contracts/automation-settings'
import { sanitizeInterests } from '@/lib/interests'
import { isLanguagePreference } from '@/i18n/types'
import { DEFAULT_AGENT_PORT as AGENT_DEFAULT_PORT } from '@/contracts/agent'
import { DEFAULT_CAPTURE_SHORTCUT, type DesktopSettingsV1 as SettingsV1 } from './schema'
import { DEFAULT_SPLIT_RAIL_PERCENT, sanitizeSplitRailPercent, DEFAULT_UI_SCALE, sanitizeUiScale, MOTION_MODES, sanitizeSpotlightKeywords, sanitizeTtsSettings, sanitizeAutoBackupSettings, sanitizeScheduleSlots, sanitizeSmtpSettings, sanitizeLocalSyncSettings, sanitizeKeymap } from './sanitize-preferences'
import { TRANSLATION_ENGINE_MIGRATION_VERSION, DEFAULT_SETTINGS } from './constants'
import { asRecord, pickOne } from './settings-values'
import { validateAccelerator } from './accelerators'

import { sanitizeSources } from './sanitize-sources'
import { sanitizeByok } from './sanitize-providers'
import { sanitizeCategoryExclusions } from '@/core/personal-curation-key-pure'


export function sanitizeSettings(input: unknown): SettingsV1 {
  const root = asRecord(input)
  const app = asRecord(root.appearance)
  const rawAgentApi = asRecord(root.agentApi)
  const rawAgentPort = Number(rawAgentApi.port)
  const agentApi = {
    enabled: rawAgentApi.enabled === true,
    port: Number.isInteger(rawAgentPort) && rawAgentPort >= 1024 && rawAgentPort <= 65535 ? rawAgentPort : AGENT_DEFAULT_PORT,
    allowWrites: rawAgentApi.allowWrites === true,
    allowAiExecution: rawAgentApi.allowAiExecution === true,
    allowWebhookPush: rawAgentApi.allowWebhookPush === true,
  }
  const reading = asRecord(root.reading)
  const translation = asRecord(root.translation)
  const migrateTranslation = !(typeof translation.engineMigrationVersion === 'number' &&
    translation.engineMigrationVersion >= TRANSLATION_ENGINE_MIGRATION_VERSION)
  const exp = asRecord(root.export)
  const shortcuts = asRecord(root.shortcuts)
  const motion = asRecord(root.motion)
  const desktop = asRecord(root.desktop)
  const updates = asRecord(root.updates)
  const auto = asRecord(asRecord(root.maintenance).autoRetention)
  const storage = asRecord(root.storage)
  const reminders = asRecord(root.reminders)
  const briefing = asRecord(root.briefing)
  const vault = asRecord(root.vault)
  const mem = asRecord(root.sessionMemory)

  const sanitizeClockTime = (raw: unknown, fallback: string): string => {
    if (typeof raw !== 'string') return fallback
    const trimmed = raw.trim()
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed) ? trimmed : fallback
  }

  const sanitizeSubdirName = (raw: unknown, fallback: string): string => {
    if (typeof raw !== 'string') return fallback
    const cleaned = raw
      .trim()
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
      .replace(/^\.+|\.+$/g, '')
      .slice(0, 48)
    return cleaned || fallback
  }

  const rawShortcut =
    typeof shortcuts.globalCapture === 'string' ? shortcuts.globalCapture.trim() : ''
  const globalCapture = validateAccelerator(rawShortcut).valid
    ? rawShortcut
    : DEFAULT_CAPTURE_SHORTCUT

  const rawTemplate =
    typeof exp.filenameTemplate === 'string' && exp.filenameTemplate.trim()
      ? exp.filenameTemplate.trim().slice(0, 80)
      : DEFAULT_SETTINGS.export.filenameTemplate

  const navigation = sanitizeNavigationSettings(root.navigation)
  const automation = sanitizeAutomationSettings(root.automation)
  return {
    version: 1,
    navigation,
    agentApi,
    automation,
    appearance: {
      language: isLanguagePreference(app.language) ? app.language : DEFAULT_SETTINGS.appearance.language,
      followSystemDark: app.followSystemDark === true,
      preferredLightTheme: (() => {
        const resolved = resolvePaperThemeId(app.preferredLightTheme)
        return resolved === 'charcoal-ink' ? 'studio-white' : resolved
      })(),
      paperTheme: resolvePaperThemeId(app.paperTheme),
      ...(isDeskPaper(app.deskPaper) && { deskPaper: app.deskPaper }),
      ...(isDeskPaper(app.deskLightPaper) && app.deskLightPaper !== 'aubergine-butter' && { deskLightPaper: app.deskLightPaper }),
      ...(app.deskNightPaper === 'aubergine-butter' && { deskNightPaper: app.deskNightPaper }),
      sansFont: pickOne(app.sansFont, ['inter', 'system-sans'] as const, DEFAULT_SETTINGS.appearance.sansFont),
      serifFont: pickOne(
        app.serifFont,
        ['newsreader', 'system-serif', 'same-as-sans'] as const,
        DEFAULT_SETTINGS.appearance.serifFont,
      ),
      fontScale: pickOne(
        app.fontScale,
        [0.92, 1, 1.08, 1.18] as const,
        DEFAULT_SETTINGS.appearance.fontScale,
      ),
      bodyLeading: pickOne(
        app.bodyLeading,
        [1.6, 1.7, 1.85] as const,
        DEFAULT_SETTINGS.appearance.bodyLeading,
      ),
      measureCh: pickOne(
        app.measureCh,
        [60, 66, 72] as const,
        DEFAULT_SETTINGS.appearance.measureCh,
      ),
      density: pickOne(
        app.density,
        ['compact', 'standard', 'relaxed'] as const,
        DEFAULT_SETTINGS.appearance.density,
      ),
      sidebarDefault: pickOne(
        app.sidebarDefault,
        ['expanded', 'collapsed', 'remember'] as const,
        DEFAULT_SETTINGS.appearance.sidebarDefault,
      ),
      rightRailDefault: pickOne(
        app.rightRailDefault,
        ['expanded', 'collapsed', 'remember'] as const,
        DEFAULT_SETTINGS.appearance.rightRailDefault,
      ),
      startupView:
        app.startupView === 'last'
          ? 'last'
          : app.startupView === 'pulse' || app.startupView === 'realtime'
              ? 'realtime'
            : DEFAULT_SETTINGS.appearance.startupView,
      splitRailPercent:
        app.splitRailPercent === undefined
          ? DEFAULT_SPLIT_RAIL_PERCENT
          : sanitizeSplitRailPercent(app.splitRailPercent),
      uiScale: app.uiScale === undefined ? DEFAULT_UI_SCALE : sanitizeUiScale(app.uiScale),
      motion: pickOne(app.motion, MOTION_MODES, 'system'),
    },
    reminders: {
      inAppDueBanner: typeof reminders.inAppDueBanner === 'boolean' ? reminders.inAppDueBanner : DEFAULT_SETTINGS.reminders.inAppDueBanner,
      desktopNotifications: typeof reminders.desktopNotifications === 'boolean' ? reminders.desktopNotifications : DEFAULT_SETTINGS.reminders.desktopNotifications,
      notifyOnStartup: typeof reminders.notifyOnStartup === 'boolean' ? reminders.notifyOnStartup : DEFAULT_SETTINGS.reminders.notifyOnStartup,
      onlyPinnedTopics: typeof reminders.onlyPinnedTopics === 'boolean' ? reminders.onlyPinnedTopics : DEFAULT_SETTINGS.reminders.onlyPinnedTopics,
      mutedUntil: typeof reminders.mutedUntil === 'string' && reminders.mutedUntil.trim() && !Number.isNaN(Date.parse(reminders.mutedUntil))
        ? reminders.mutedUntil
        : DEFAULT_SETTINGS.reminders.mutedUntil,
      boostKeywordAlerts: typeof reminders.boostKeywordAlerts === 'boolean' ? reminders.boostKeywordAlerts : DEFAULT_SETTINGS.reminders.boostKeywordAlerts,
      watchedTopicAlerts: typeof reminders.watchedTopicAlerts === 'boolean' ? reminders.watchedTopicAlerts : DEFAULT_SETTINGS.reminders.watchedTopicAlerts,
      githubReleaseAlerts: typeof reminders.githubReleaseAlerts === 'boolean' ? reminders.githubReleaseAlerts : DEFAULT_SETTINGS.reminders.githubReleaseAlerts,
      dailyBriefingAlerts: typeof reminders.dailyBriefingAlerts === 'boolean' ? reminders.dailyBriefingAlerts : DEFAULT_SETTINGS.reminders.dailyBriefingAlerts,
      quietHoursEnabled: typeof reminders.quietHoursEnabled === 'boolean' ? reminders.quietHoursEnabled : DEFAULT_SETTINGS.reminders.quietHoursEnabled,
      quietHoursStart: sanitizeClockTime(reminders.quietHoursStart, DEFAULT_SETTINGS.reminders.quietHoursStart),
      quietHoursEnd: sanitizeClockTime(reminders.quietHoursEnd, DEFAULT_SETTINGS.reminders.quietHoursEnd),
    },
    briefing: {
      enabled: typeof briefing.enabled === 'boolean' ? briefing.enabled : DEFAULT_SETTINGS.briefing.enabled,
      scheduleTime: sanitizeClockTime(briefing.scheduleTime, DEFAULT_SETTINGS.briefing.scheduleTime),
      maxTopics:
        typeof briefing.maxTopics === 'number' && Number.isFinite(briefing.maxTopics)
          ? Math.min(16, Math.max(4, Math.round(briefing.maxTopics)))
          : DEFAULT_SETTINGS.briefing.maxTopics,
      autoOfflineOnGenerate:
        typeof briefing.autoOfflineOnGenerate === 'boolean'
          ? briefing.autoOfflineOnGenerate
          : DEFAULT_SETTINGS.briefing.autoOfflineOnGenerate,
      scheduleSlots: sanitizeScheduleSlots(briefing.scheduleSlots),
      smtp: sanitizeSmtpSettings(briefing.smtp),
    },
    sync: sanitizeLocalSyncSettings(root.sync),
    vault: {
      directory: typeof vault.directory === 'string' ? vault.directory.trim().slice(0, 512) : DEFAULT_SETTINGS.vault.directory,
      layout: pickOne(vault.layout, ['subfolders', 'flat'] as const, DEFAULT_SETTINGS.vault.layout),
      articlesDir: sanitizeSubdirName(vault.articlesDir, DEFAULT_SETTINGS.vault.articlesDir),
      briefingsDir: sanitizeSubdirName(vault.briefingsDir, DEFAULT_SETTINGS.vault.briefingsDir),
      topicsDir: sanitizeSubdirName(vault.topicsDir, DEFAULT_SETTINGS.vault.topicsDir),
      dossiersDir: sanitizeSubdirName(vault.dossiersDir, DEFAULT_SETTINGS.vault.dossiersDir ?? 'Dossiers'),
      siyuan: (() => {
        const rawSiyuan = asRecord(vault.siyuan)
        const rawBaseUrl =
          typeof rawSiyuan.baseUrl === 'string' && rawSiyuan.baseUrl.trim()
            ? rawSiyuan.baseUrl.trim().slice(0, 256)
            : 'http:' + '//127.0.0.1:6806'
        const rawBasePath =
          typeof rawSiyuan.basePath === 'string' && rawSiyuan.basePath.trim()
            ? rawSiyuan.basePath.trim().slice(0, 128)
            : '/GlassNews/Dossiers'
        return {
          enabled: rawSiyuan.enabled === true,
          baseUrl: rawBaseUrl,
          notebookId: typeof rawSiyuan.notebookId === 'string' ? rawSiyuan.notebookId.trim().slice(0, 64) : '',
          notebookName: typeof rawSiyuan.notebookName === 'string' ? rawSiyuan.notebookName.trim().slice(0, 128) : '',
          basePath: rawBasePath.startsWith('/') ? rawBasePath : `/${rawBasePath}`,
          hasTokenConfigured: rawSiyuan.hasTokenConfigured === true,
        }
      })(),
      conflictPolicy: pickOne(vault.conflictPolicy, ['update-owned', 'suffix'] as const, DEFAULT_SETTINGS.vault.conflictPolicy),
      includeBodyInExport:
        typeof vault.includeBodyInExport === 'boolean'
          ? vault.includeBodyInExport
          : DEFAULT_SETTINGS.vault.includeBodyInExport,
      includeTranslationInExport:
        typeof vault.includeTranslationInExport === 'boolean'
          ? vault.includeTranslationInExport
          : DEFAULT_SETTINGS.vault.includeTranslationInExport,
    },
    reading: {
      preferEditorialOverHotboard: reading.preferEditorialOverHotboard === true,
      defaultLens: pickOne(
        reading.defaultLens,
        ['dual', 'cn', 'en', 'facts'] as const,
        DEFAULT_SETTINGS.reading.defaultLens,
      ),
      liveWireSort: pickOne(
        reading.liveWireSort,
        ['heat', 'latest', 'gap'] as const,
        DEFAULT_SETTINGS.reading.liveWireSort,
      ),
      defaultDomain:
        reading.defaultDomain === 'last'
          ? 'last'
          : normalizeCategoryFilter(reading.defaultDomain),
      swarmStepHour: pickOne(
        reading.swarmStepHour,
        [6, 12] as const,
        DEFAULT_SETTINGS.reading.swarmStepHour,
      ),
      autoWebViewOnFallback:
        typeof reading.autoWebViewOnFallback === 'boolean'
          ? reading.autoWebViewOnFallback
          : DEFAULT_SETTINGS.reading.autoWebViewOnFallback,
      frontPageDefault: pickOne(
        reading.frontPageDefault,
        ['overview', 'article'] as const,
        DEFAULT_SETTINGS.reading.frontPageDefault ?? 'overview',
      ),
      hideUnverifiedRumorsInWire:
        typeof reading.hideUnverifiedRumorsInWire === 'boolean'
          ? reading.hideUnverifiedRumorsInWire
          : false,
      ...(typeof __GN_MOBILE_WEB_PACKAGE_VERSION__ === 'undefined' ? {
        calmMode: reading.calmMode === true,
        customSiteSelectors: sanitizeSiteSelectors(reading.customSiteSelectors),
        showDailyReviewInBriefing: reading.showDailyReviewInBriefing !== false,
        restoredTopicIds: Array.isArray(reading.restoredTopicIds)
          ? Array.from(new Set(reading.restoredTopicIds.filter((id): id is string => typeof id === 'string' && Boolean(id.trim())).map((id) => id.trim()))).slice(-200)
          : [],
        interests: sanitizeInterests(reading.interests),
        interestsPaused: reading.interestsPaused === true,
      } : {}),
      aiCircleIncludeBroadMentions:
        typeof reading.aiCircleIncludeBroadMentions === 'boolean'
          ? reading.aiCircleIncludeBroadMentions
          : DEFAULT_SETTINGS.reading.aiCircleIncludeBroadMentions ?? false,
      collapseSyndicatedReprints:
        typeof reading.collapseSyndicatedReprints === 'boolean'
          ? reading.collapseSyndicatedReprints
          : true,
      hiddenTopicIds: Array.isArray(reading.hiddenTopicIds)
        ? Array.from(new Set(reading.hiddenTopicIds.filter((id): id is string => typeof id === 'string' && Boolean(id.trim())).map((id) => id.trim()))).slice(0, 500)
        : [],
      categoryExclusions: sanitizeCategoryExclusions(reading.categoryExclusions),
      spotlightKeywords: sanitizeSpotlightKeywords(reading.spotlightKeywords),
      tts: sanitizeTtsSettings(reading.tts),
      recordHistory:
        typeof reading.recordHistory === 'boolean'
          ? reading.recordHistory
          : DEFAULT_SETTINGS.reading.recordHistory ?? true,
      includeDeepLinkInExports:
        typeof reading.includeDeepLinkInExports === 'boolean'
          ? reading.includeDeepLinkInExports
          : DEFAULT_SETTINGS.reading.includeDeepLinkInExports ?? true,
      onboardingDismissed:
        typeof reading.onboardingDismissed === 'boolean'
          ? reading.onboardingDismissed
          : DEFAULT_SETTINGS.reading.onboardingDismissed ?? false,
      readerFontFamily: pickOne(
        reading.readerFontFamily,
        ['serif', 'sans', 'mono'] as const,
        DEFAULT_SETTINGS.reading.readerFontFamily ?? 'serif',
      ),
      readerMeasure: pickOne(
        reading.readerMeasure,
        ['narrow', 'standard', 'wide'] as const,
        DEFAULT_SETTINGS.reading.readerMeasure ?? 'standard',
      ),
    },
    translation: {
      engineMigrationVersion: TRANSLATION_ENGINE_MIGRATION_VERSION,
      engine: migrateTranslation ? 'free-direct' : pickOne(
        translation.engine,
        ['free-direct', 'byok-llm', 'deepl'] as const,
        DEFAULT_SETTINGS.translation.engine,
      ),
      targetLang: pickOne(
        translation.targetLang,
        ['zh-CN', 'zh-TW', 'en', 'ja'] as const,
        DEFAULT_SETTINGS.translation.targetLang,
      ),
      displayMode: pickOne(
        translation.displayMode,
        ['bilingual', 'translated', 'original'] as const,
        DEFAULT_SETTINGS.translation.displayMode,
      ),
      style: pickOne(
        translation.style,
        ['editorial', 'literal'] as const,
        DEFAULT_SETTINGS.translation.style,
      ),
      autoTranslateListTitles: typeof translation.autoTranslateListTitles === 'boolean'
        ? translation.autoTranslateListTitles : DEFAULT_SETTINGS.translation.autoTranslateListTitles,
      autoTranslateOnOpen: migrateTranslation ? true :
        typeof translation.autoTranslateOnOpen === 'boolean'
          ? translation.autoTranslateOnOpen
          : DEFAULT_SETTINGS.translation.autoTranslateOnOpen,
      includeInMarkdownExport:
        typeof translation.includeInMarkdownExport === 'boolean'
          ? translation.includeInMarkdownExport
          : DEFAULT_SETTINGS.translation.includeInMarkdownExport,
      deeplTier: pickOne(
        translation.deeplTier,
        ['free', 'pro'] as const,
        DEFAULT_SETTINGS.translation.deeplTier,
      ),
      customGlossary:
        typeof translation.customGlossary === 'string'
          ? translation.customGlossary.replace(/\r\n/g, '\n').slice(0, 4000)
          : DEFAULT_SETTINGS.translation.customGlossary,
    },
    export: {
      defaultFormat: pickOne(
        exp.defaultFormat,
        ['poster', 'markdown'] as const,
        DEFAULT_SETTINGS.export.defaultFormat,
      ),
      posterScale: pickOne(exp.posterScale, [2, 3] as const, DEFAULT_SETTINGS.export.posterScale),
      includeSourceFooter:
        typeof exp.includeSourceFooter === 'boolean'
          ? exp.includeSourceFooter
          : DEFAULT_SETTINGS.export.includeSourceFooter,
      filenameTemplate: rawTemplate,
    },
    byok: sanitizeByok(root),
    sources: sanitizeSources(root),
    shortcuts: {
      globalCapture,
      keymap: sanitizeKeymap(shortcuts.keymap),
    },
    motion: {
      mode: pickOne(motion.mode, ['system', 'off'] as const, DEFAULT_SETTINGS.motion.mode),
    },
    desktop: {
      ...(typeof __GN_MOBILE_WEB_PACKAGE_VERSION__ === 'undefined' ? { lowLoadMode: desktop.lowLoadMode === true } : {}),
      closeBehavior: pickOne(
        desktop.closeBehavior,
        ['tray', 'quit'] as const,
        DEFAULT_SETTINGS.desktop.closeBehavior,
      ),
      trayHintShown:
        typeof desktop.trayHintShown === 'boolean'
          ? desktop.trayHintShown
          : DEFAULT_SETTINGS.desktop.trayHintShown,
      launchAtLogin:
        typeof desktop.launchAtLogin === 'boolean'
          ? desktop.launchAtLogin
          : DEFAULT_SETTINGS.desktop.launchAtLogin,
      startHiddenInTray:
        typeof desktop.startHiddenInTray === 'boolean'
          ? desktop.startHiddenInTray
          : DEFAULT_SETTINGS.desktop.startHiddenInTray,
      ...(desktop.trayResumeIntervalMin === 30 || desktop.trayResumeIntervalMin === 60
        ? { trayResumeIntervalMin: desktop.trayResumeIntervalMin }
        : {}),
      enableProtocolHandler:
        typeof desktop.enableProtocolHandler === 'boolean'
          ? desktop.enableProtocolHandler
          : DEFAULT_SETTINGS.desktop.enableProtocolHandler ?? true,
      ...(desktop.clipperBridge !== undefined
        ? {
            clipperBridge: (() => {
              const rawBridge = asRecord(desktop.clipperBridge)
              const rawPort = Number(rawBridge.port)
              const port = Number.isInteger(rawPort) && rawPort >= 1024 && rawPort <= 65535 ? rawPort : 47621
              return { enabled: rawBridge.enabled === true, port }
            })(),
          }
        : {}),
    },
    backup: {
      autoBackup: sanitizeAutoBackupSettings(asRecord(root.backup).autoBackup),
    },
    updates: {
      autoCheckOnStartup:
        typeof updates.autoCheckOnStartup === 'boolean'
          ? updates.autoCheckOnStartup
          : DEFAULT_SETTINGS.updates.autoCheckOnStartup,
      includePrerelease:
        typeof updates.includePrerelease === 'boolean'
          ? updates.includePrerelease
          : DEFAULT_SETTINGS.updates.includePrerelease,
    },
    maintenance: { autoRetention: {
      enabled: auto.enabled === true,
      keepDays: typeof auto.keepDays === 'number' && Number.isInteger(auto.keepDays) && auto.keepDays >= 1 && auto.keepDays <= 3650 ? auto.keepDays : 90,
    } },
    stability: { crashRecovery: asRecord(root.stability).crashRecovery !== false },
    storage: {
      retentionDays: pickOne(
        storage.retentionDays,
        [0, 7, 14, 30, 90] as const,
        DEFAULT_SETTINGS.storage.retentionDays,
      ),
      offlineMediaLimitMb: pickOne(
        storage.offlineMediaLimitMb,
        [100, 200, 500] as const,
        DEFAULT_SETTINGS.storage.offlineMediaLimitMb,
      ),
    },
    sessionMemory: {
      lastView: normalizeViewId(mem.lastView),
      lastDomain: normalizeCategoryFilter(mem.lastDomain),
      lastCustomTopicId: navigation.customTopics.find((rule) => rule.promotedToSidebar && rule.id === mem.lastCustomTopicId)?.id,
      lastSidebarCollapsed:
        typeof mem.lastSidebarCollapsed === 'boolean'
          ? mem.lastSidebarCollapsed
          : DEFAULT_SETTINGS.sessionMemory.lastSidebarCollapsed,
      lastRightRailCollapsed:
        typeof mem.lastRightRailCollapsed === 'boolean'
          ? mem.lastRightRailCollapsed
          : DEFAULT_SETTINGS.sessionMemory.lastRightRailCollapsed,
    },
  }
}

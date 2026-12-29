declare const __GN_MOBILE_WEB_PACKAGE_VERSION__: string | undefined

import { DEFAULT_CN_RSS_PRESETS, DEFAULT_GLOBAL_RSS_PRESETS } from '../contracts/desktop-rss-catalog'
import { sanitizeNavigationSettings } from '@/lib/category-preferences'
import { DEFAULT_AGENT_PORT as AGENT_DEFAULT_PORT } from '@/contracts/agent'
import { DEFAULT_CLIPPER_BRIDGE_SETTINGS } from '@/contracts/r37'
import { ALL_ADAPTER_CATALOG, DEFAULT_CAPTURE_SHORTCUT, type ModelProviderConfig, type DesktopSettingsV1 as SettingsV1 } from './schema'
import { DEFAULT_SPLIT_RAIL_PERCENT, DEFAULT_UI_SCALE, sanitizeTtsSettings, sanitizeAutoBackupSettings, sanitizeSearchProviderSettings, sanitizeSmtpSettings, sanitizeLocalSyncSettings, sanitizeEmbeddingRerankSettings } from './sanitize-preferences'

export const TRANSLATION_ENGINE_MIGRATION_VERSION = 1
export const RSS_CATALOG_VERSION = 5
export const RETIRED_RSS_PRESETS = new Map([
  ['chuapp', 'https://www.chuapp.com/feed'],
  ['coindesk', 'https://www.coindesk.com/arc/outboundfeeds/rss/'],
  ['nikkei-asia', 'https://asia.nikkei.com/rss/feed/nar'],
  ['hiphopdx', 'https://hiphopdx.com/rss/news.xml'],
  ['meituan-tech', 'https://tech.meituan.com/feed/'],
])

export { DEFAULT_CN_RSS_PRESETS, DEFAULT_GLOBAL_RSS_PRESETS } from '../contracts/desktop-rss-catalog'

export const DEFAULT_PROVIDERS: ModelProviderConfig[] = [
  {
    id: 'ollama-local',
    name: '本地 Ollama', // i18n-exempt: persisted provider name
    kind: 'ollama',
    baseUrl: 'http://127.0.0.1:11434',
    models: ['qwen4', 'qwen3.5:9b', 'gemma4:12b', 'translategemma:12b'],
    enabled: true,
  },
  {
    id: 'deepseek',
    name: 'DeepSeek API',
    kind: 'openai-compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    models: ['deepseek-flash', 'deepseek-v4-pro'],
    enabled: true,
  },
  {
    id: 'openai',
    name: 'OpenAI',
    kind: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    models: ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna'],
    enabled: true,
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    kind: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    models: ['claude-opus-5-5', 'claude-fable-5-2', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
    enabled: true,
  },
  {
    id: 'google-gemini',
    name: 'Google Gemini',
    kind: 'openai-compatible',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    models: ['gemini-4-carbon', 'gemini-4-neon', 'gemini-4-hydrogen'],
    enabled: true,
  },
]

export const DEFAULT_SETTINGS: SettingsV1 = {
  version: 1,
  navigation: sanitizeNavigationSettings(undefined),
  agentApi: {
    enabled: false,
    port: AGENT_DEFAULT_PORT,
    allowWrites: false,
    allowAiExecution: false,
    allowWebhookPush: false,
  },
  automation: { rules: [], webhooks: [] },
  appearance: {
    language: 'system',
    followSystemDark: false,
    preferredLightTheme: 'studio-white',
    paperTheme: 'studio-white',
    sansFont: 'inter',
    serifFont: 'newsreader',
    fontScale: 1,
    bodyLeading: 1.7,
    measureCh: 66,
    density: 'standard',
    sidebarDefault: 'expanded',
    rightRailDefault: 'expanded',
    startupView: 'realtime',
    splitRailPercent: DEFAULT_SPLIT_RAIL_PERCENT,
    uiScale: DEFAULT_UI_SCALE,
    motion: 'system',
  },
  reminders: {
    inAppDueBanner: true,
    desktopNotifications: false,
    notifyOnStartup: false,
    onlyPinnedTopics: false,
    mutedUntil: '',
    boostKeywordAlerts: true,
    watchedTopicAlerts: true,
    githubReleaseAlerts: true,
    dailyBriefingAlerts: true,
    quietHoursEnabled: true,
    quietHoursStart: '22:00',
    quietHoursEnd: '08:00',
  },
  briefing: {
    enabled: true,
    scheduleTime: '08:30',
    maxTopics: 8,
    autoOfflineOnGenerate: false,
    scheduleSlots: [],
    smtp: sanitizeSmtpSettings(undefined),
  },
  sync: sanitizeLocalSyncSettings(undefined),
  vault: {
    directory: '',
    layout: 'subfolders',
    articlesDir: 'Articles',
    briefingsDir: 'Briefings',
    topicsDir: 'Topics',
    dossiersDir: 'Dossiers',
    siyuan: {
      enabled: false,
      baseUrl: 'http:' + '//127.0.0.1:6806',
      notebookId: '',
      notebookName: '',
      basePath: '/GlassNews/Dossiers',
      hasTokenConfigured: false,
    },
    conflictPolicy: 'update-owned',
    includeBodyInExport: true,
    includeTranslationInExport: true,
  },
  reading: {
    preferEditorialOverHotboard: false,
    defaultLens: 'dual',
    liveWireSort: 'heat',
    defaultDomain: 'all',
    swarmStepHour: 6,
    autoWebViewOnFallback: false,
    frontPageDefault: 'overview',
    ...(typeof __GN_MOBILE_WEB_PACKAGE_VERSION__ === 'undefined' ? {
      calmMode: false,
      customSiteSelectors: {},
      showDailyReviewInBriefing: true,
      restoredTopicIds: [],
      interests: [],
      interestsPaused: false,
    } : {}),
    aiCircleIncludeBroadMentions: false,
    categoryExclusions: {},
    spotlightKeywords: [],
    tts: sanitizeTtsSettings(undefined),
    recordHistory: true,
    includeDeepLinkInExports: true,
    onboardingDismissed: false,
    readerFontFamily: 'serif',
    readerMeasure: 'standard',
  },
  translation: {
    engineMigrationVersion: TRANSLATION_ENGINE_MIGRATION_VERSION,
    engine: 'free-direct',
    targetLang: 'zh-CN',
    displayMode: 'bilingual',
    style: 'editorial',
    autoTranslateOnOpen: true,
    autoTranslateListTitles: true,
    includeInMarkdownExport: true,
    deeplTier: 'free',
    customGlossary: '',
  },
  export: {
    defaultFormat: 'poster',
    posterScale: 2,
    includeSourceFooter: true,
    filenameTemplate: '{id}-glassnews-{date}',
  },
  byok: {
    catalogVersion: 2,
    providers: DEFAULT_PROVIDERS,
    slots: {
      clusterModel: { providerId: 'ollama-local', model: 'qwen3.5:9b' },
      translateModel: { providerId: 'deepseek', model: 'deepseek-flash' },
      fastDebateModel: { providerId: 'deepseek', model: 'deepseek-v4-pro' },
      swarmAgentModel: { providerId: 'ollama-local', model: 'qwen4' },
      reportModel: { providerId: 'anthropic', model: 'claude-sonnet-5-5' },
    },
    debateMaxRounds: 2,
    interviewTokenBudget:4000,
    swarmTokenBudget: 16000,
    dossierTokenBudget: 6000,
    copilotTokenBudget: 6000,
    commentSynthesisTokenBudget: 4000,
    embeddingRerank: sanitizeEmbeddingRerankSettings(undefined),
  },
  sources: {
    rssCatalogVersion: RSS_CATALOG_VERSION,
    networkMode: 'cn-direct',
    enabledAdapters: Object.fromEntries(
      ALL_ADAPTER_CATALOG.map((item) => [item.id, item.defaultEnabled]),
    ),
    enabledPlatforms: {
      weibo: true,
      zhihu: true,
      bilibili: true,
      cls: true,
      x: true,
      reddit: true,
      hn: true,
      rss: true,
    },
    refreshIntervalMin: 30,
    externalRsshubUrl: '',
    cnRssPresets: DEFAULT_CN_RSS_PRESETS,
    globalRssPresets: DEFAULT_GLOBAL_RSS_PRESETS,
    customRssUrls: [],
    disabledCustomRssUrls: [],
    mutedKeywords: [],
    boostKeywords: [],
    demotedSources: [],
    mutedSources: [],
    customProxyUrl: '',
    sourceProxyModes: {},
    enabledSourcePacks: {},
    disabledPackSources: [],
    searchProviders: sanitizeSearchProviderSettings(undefined),
    clusterSensitivity: 'balanced',
  },
  shortcuts: {
    globalCapture: DEFAULT_CAPTURE_SHORTCUT,
    keymap: {},
  },
  motion: {
    mode: 'system',
  },
  desktop: {
    ...(typeof __GN_MOBILE_WEB_PACKAGE_VERSION__ === 'undefined' ? { lowLoadMode: false } : {}),
    closeBehavior: 'tray',
    trayHintShown: false,
    launchAtLogin: false,
    startHiddenInTray: false,
    enableProtocolHandler: true,
  },
  backup: {
    autoBackup: sanitizeAutoBackupSettings(undefined),
  },
  updates: {
    autoCheckOnStartup: true,
    includePrerelease: false,
  },
  maintenance: { autoRetention: { enabled: false, keepDays: 90 } },
  stability: { crashRecovery: true },
  storage: {
    retentionDays: 30,
    offlineMediaLimitMb: 200,
  },
  sessionMemory: {
    lastView: 'realtime',
    lastDomain: 'all',
    lastSidebarCollapsed: false,
    lastRightRailCollapsed: false,
  },
}

export function cloneDefaultSettings(): SettingsV1 {
  return structuredClone(DEFAULT_SETTINGS)
}

// R37：可选回环剪藏设置默认值。以不可枚举属性挂载，旧设置 JSON 与既有精确形状断言保持零变化。
if (typeof DEFAULT_SETTINGS.desktop.clipperBridge === 'undefined') {
  Object.defineProperty(DEFAULT_SETTINGS.desktop, 'clipperBridge', {
    value: DEFAULT_CLIPPER_BRIDGE_SETTINGS,
    enumerable: false,
    writable: false,
    configurable: false,
  })
}

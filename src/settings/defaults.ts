import { DEFAULT_CN_RSS_PRESETS, DEFAULT_GLOBAL_RSS_PRESETS } from '../contracts/rss-catalog'
import { sanitizeNavigationSettings } from '@/lib/category-preferences'
import { normalizeCategoryFilter, normalizeViewId } from '@/lib/workspace-filters'
import { resolvePaperThemeId } from '@/styles/palette'
import type { SourceProxyMode } from '@/contracts/source-routing'
import { sanitizeAutomationSettings } from '@/contracts/automation-settings'
import { SOURCE_PACKS, SOURCE_PACK_IDS, allPackSourceIds } from '@/contracts/source-packs'
import { isLanguagePreference } from '@/i18n/types'
import { tr } from '@/i18n/runtime'
import { DEFAULT_AGENT_PORT as AGENT_DEFAULT_PORT } from '@/contracts/agent'
import type {
  BroadsheetTtsEngine,
  BroadsheetTtsSettings,
  EditorialShortcutActionId,
  KeymapSettings,
  SearchProviderSettings,
  ShortcutActionId,
} from '@/contracts/r20'
import type {
  BriefingScheduleSlot,
  EmbeddingRerankSettings,
  LocalSyncSettings,
  SmtpSettings,
  WebdavSyncConfig,
} from '@/contracts/r21'
import type { AutoBackupCadence, AutoBackupSettings } from '@/contracts/r23'
import {
  ALL_ADAPTER_CATALOG,
  DEFAULT_CAPTURE_SHORTCUT,
  READING_PRESETS,
  type GlobalRssPreset,
  type ModelProviderConfig,
  type ReadingPresetId,
  type DesktopSettingsV1 as SettingsV1,
  type SlotKey,
  type SourcePlatformKey,
} from './schema'

export function sanitizeSourceProxyModes(raw: unknown): Record<string, SourceProxyMode> {
  const out: Record<string, SourceProxyMode> = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const trimmed = key.trim()
    if (!trimmed || trimmed.length > 2048) continue
    if (value === 'auto' || value === 'direct' || value === 'proxy') out[trimmed] = value
  }
  return out
}

export const DEFAULT_SPLIT_RAIL_PERCENT = 35
export const SPLIT_RAIL_PERCENT_MIN = 26
export const SPLIT_RAIL_PERCENT_MAX = 45

export function sanitizeSplitRailPercent(raw: unknown): number {
  const numeric = Number(raw)
  if (!Number.isFinite(numeric)) return DEFAULT_SPLIT_RAIL_PERCENT
  return Math.min(SPLIT_RAIL_PERCENT_MAX, Math.max(SPLIT_RAIL_PERCENT_MIN, Math.round(numeric)))
}

export const UI_SCALE_MIN = 90
export const UI_SCALE_MAX = 130
export const UI_SCALE_STEP = 5
export const DEFAULT_UI_SCALE = 100

/** 将界面缩放归一化到 90–130、步进 5 的合法档位。 */
export function sanitizeUiScale(raw: unknown): number {
  const numeric = Number(raw)
  if (!Number.isFinite(numeric)) return DEFAULT_UI_SCALE
  const stepped = Math.round(numeric / UI_SCALE_STEP) * UI_SCALE_STEP
  return Math.min(UI_SCALE_MAX, Math.max(UI_SCALE_MIN, stepped))
}

const MOTION_MODES = ['system', 'reduce', 'full'] as const

export function sanitizeSpotlightKeywords(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return Array.from(
    new Set(
      raw
        .filter((entry): entry is string => typeof entry === 'string')
        .map((entry) => entry.trim().slice(0, 40))
        .filter(Boolean),
    ),
  ).slice(0, 100)
}

const TTS_ENGINES: readonly BroadsheetTtsEngine[] = ['system', 'local-tts', 'openai-tts', 'edge-online']

export function sanitizeTtsSettings(raw: unknown): BroadsheetTtsSettings {
  const rec = asRecord(raw)
  const rateNum = Number(rec.rate)
  const rate = Number.isFinite(rateNum)
    ? Math.min(2, Math.max(0.8, Math.round(rateNum * 10) / 10))
    : 1
  const cleanUrl = (value: unknown) => (typeof value === 'string' ? value.trim().slice(0, 256) : '')
  const cleanText = (value: unknown, max = 80) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
  return {
    enabled: rec.enabled === true,
    engine: TTS_ENGINES.includes(rec.engine as BroadsheetTtsEngine)
      ? (rec.engine as BroadsheetTtsEngine)
      : 'system',
    rate,
    localBaseUrl: cleanUrl(rec.localBaseUrl),
    localVoice: cleanText(rec.localVoice),
    localModel: cleanText(rec.localModel),
    allowLanLocalTts: rec.allowLanLocalTts === true,
    cloudBaseUrl: cleanUrl(rec.cloudBaseUrl),
    cloudVoice: cleanText(rec.cloudVoice),
    cloudModel: cleanText(rec.cloudModel),
    edgeVoice: cleanText(rec.edgeVoice),
    edgeOnlineEnabled: rec.edgeOnlineEnabled === true,
    autoHighlight: rec.autoHighlight !== false,
    hasLocalKeyConfigured: rec.hasLocalKeyConfigured === true,
    hasCloudKeyConfigured: rec.hasCloudKeyConfigured === true,
  }
}

const AUTO_BACKUP_CADENCES: readonly AutoBackupCadence[] = ['daily', 'weekly']

export function sanitizeAutoBackupSettings(raw: unknown): AutoBackupSettings {
  const rec = asRecord(raw)
  const keepNum = Number(rec.keepCount)
  const keepCount = Number.isFinite(keepNum)
    ? Math.min(20, Math.max(3, Math.round(keepNum)))
    : 5
  const cadence = AUTO_BACKUP_CADENCES.includes(rec.cadence as AutoBackupCadence)
    ? (rec.cadence as AutoBackupCadence)
    : 'daily'
  const lastRunAt =
    typeof rec.lastRunAt === 'string' && rec.lastRunAt.trim() && !Number.isNaN(Date.parse(rec.lastRunAt))
      ? rec.lastRunAt
      : undefined
  return {
    enabled: rec.enabled === true,
    cadence,
    keepCount,
    ...(lastRunAt ? { lastRunAt } : {}),
  }
}

const SEARCH_PROVIDER_IDS = [
  'bing-news-rss',
  'google-news-rss',
  'custom-rss-template',
  'tavily',
  'brave',
  'deepseek-web',
  'custom-search-api',
] as const

export function sanitizeSearchProviderSettings(raw: unknown): SearchProviderSettings {
  const rec = asRecord(raw)
  const defaultProvider = SEARCH_PROVIDER_IDS.includes(rec.defaultProvider as (typeof SEARCH_PROVIDER_IDS)[number])
    ? (rec.defaultProvider as SearchProviderSettings['defaultProvider'])
    : 'bing-news-rss'
  return {
    defaultProvider,
    customTemplateUrl: typeof rec.customTemplateUrl === 'string' ? rec.customTemplateUrl.trim().slice(0, 512) : '',
    tavilyEnabled: rec.tavilyEnabled === true,
    braveEnabled: rec.braveEnabled === true,
    deepseekWebEnabled: rec.deepseekWebEnabled === true,
    customSearchEnabled: rec.customSearchEnabled === true,
    customSearchEndpoint: typeof rec.customSearchEndpoint === 'string' ? rec.customSearchEndpoint.trim().slice(0, 512) : '',
  }
}

const CLOCK_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/

export function sanitizeScheduleSlots(raw: unknown): BriefingScheduleSlot[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: BriefingScheduleSlot[] = []
  for (const item of raw) {
    const rec = asRecord(item)
    const id = typeof rec.id === 'string' ? rec.id.trim().slice(0, 48) : ''
    const time = typeof rec.time === 'string' ? rec.time.trim() : ''
    if (!id || seen.has(id) || !CLOCK_TIME_RE.test(time)) continue
    seen.add(id)
    const daysRaw = Array.isArray(rec.days) ? rec.days : [0, 1, 2, 3, 4, 5, 6]
    const days = Array.from(
      new Set(
        daysRaw
          .map((d) => Number(d))
          .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6),
      ),
    ).sort((a, b) => a - b)
    out.push({
      id,
      time,
      enabled: rec.enabled !== false,
      kind: rec.kind === 'weekly' ? 'weekly' : 'briefing',
      days: days.length > 0 ? days : [0, 1, 2, 3, 4, 5, 6],
      emailEnabled: rec.emailEnabled === true,
    })
    if (out.length >= 24) break
  }
  return out
}

export function sanitizeSmtpSettings(raw: unknown): SmtpSettings {
  const rec = asRecord(raw)
  const portNum = Number(rec.port)
  const port = Number.isInteger(portNum) && portNum >= 1 && portNum <= 65535 ? portNum : 587
  const to = Array.isArray(rec.to)
    ? Array.from(
        new Set(
          rec.to
            .filter((v): v is string => typeof v === 'string')
            .map((v) => v.trim().slice(0, 254))
            .filter((v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)),
        ),
      ).slice(0, 20)
    : []
  return {
    enabled: rec.enabled === true,
    host: typeof rec.host === 'string' ? rec.host.trim().slice(0, 253) : '',
    port,
    security: rec.security === 'starttls' ? 'starttls' : 'tls',
    username: typeof rec.username === 'string' ? rec.username.trim().slice(0, 254) : '',
    from: typeof rec.from === 'string' ? rec.from.trim().slice(0, 254) : '',
    to,
    subjectPrefix: typeof rec.subjectPrefix === 'string' ? rec.subjectPrefix.trim().slice(0, 60) : '[GlassNews]',
    hasPasswordConfigured: rec.hasPasswordConfigured === true,
  }
}

export function sanitizeWebdavConfig(raw: unknown): WebdavSyncConfig {
  const rec = asRecord(raw)
  return {
    url: typeof rec.url === 'string' ? rec.url.trim().slice(0, 512) : '',
    username: typeof rec.username === 'string' ? rec.username.trim().slice(0, 128) : '',
    remotePath: typeof rec.remotePath === 'string' ? rec.remotePath.trim().slice(0, 256) : '/glassnews-sync',
    allowLanSelfHosted: rec.allowLanSelfHosted === true,
    hasSecretConfigured: rec.hasSecretConfigured === true,
  }
}

export function sanitizeLocalSyncSettings(raw: unknown): LocalSyncSettings {
  const rec = asRecord(raw)
  return {
    enabled: rec.enabled === true,
    mode: rec.mode === 'webdav' ? 'webdav' : 'folder',
    folderPath: typeof rec.folderPath === 'string' ? rec.folderPath.trim().slice(0, 512) : '',
    webdav: sanitizeWebdavConfig(rec.webdav),
    passphraseProtected: rec.passphraseProtected === true,
    hasPassphraseConfigured: rec.hasPassphraseConfigured === true,
    deviceName: typeof rec.deviceName === 'string' ? rec.deviceName.trim().slice(0, 80) : '',
  }
}

export function sanitizeEmbeddingRerankSettings(raw: unknown): EmbeddingRerankSettings {
  const rec = asRecord(raw)
  const timeout = Number(rec.timeoutMs)
  return {
    enabled: rec.enabled === true,
    provider: rec.provider === 'openai' ? 'openai' : 'ollama',
    baseUrl: typeof rec.baseUrl === 'string' ? rec.baseUrl.trim().slice(0, 512) : '',
    model: typeof rec.model === 'string' ? rec.model.trim().slice(0, 120) : '',
    allowLan: rec.allowLan === true,
    timeoutMs: Number.isFinite(timeout) ? Math.min(30000, Math.max(1000, Math.round(timeout))) : 8000,
  }
}

const SHORTCUT_ACTION_IDS: readonly ShortcutActionId[] = [
  'openCopilot',
  'openPalette',
  'toggleTts',
  'nextTab',
  'closeTab',
  'toggleFind',
  'toggleSpotlight',
  'openQuickCapture',
  'cycleSplit',
]

const EDITORIAL_SHORTCUT_ACTION_IDS: readonly EditorialShortcutActionId[] = [
  'scrollToTop',
  'toggleDiscussions',
]

const EDITORIAL_NAMED_KEYS: Record<string, string> = {
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  arrowup: 'ArrowUp',
  arrowdown: 'ArrowDown',
  arrowleft: 'ArrowLeft',
  arrowright: 'ArrowRight',
  space: 'Space',
}

export function validateEditorialKey(raw: string): string | null {
  const trimmed = String(raw ?? '').trim().slice(0, 24)
  if (!trimmed) return null
  if (/^[a-zA-Z0-9]$/.test(trimmed)) return trimmed.toUpperCase()
  return EDITORIAL_NAMED_KEYS[trimmed.toLowerCase()] ?? null
}

export function sanitizeKeymap(raw: unknown): KeymapSettings {
  const rec = asRecord(raw)
  const out: KeymapSettings = {}
  for (const id of SHORTCUT_ACTION_IDS) {
    const value = rec[id]
    if (typeof value === 'string' && value.trim()) {
      const trimmed = value.trim().slice(0, 80)
      if (validateAccelerator(trimmed).valid) out[id] = trimmed
    }
  }
  for (const id of EDITORIAL_SHORTCUT_ACTION_IDS) {
    const value = rec[id]
    if (typeof value === 'string' && value.trim()) {
      const normalized = validateEditorialKey(value)
      if (normalized) out[id] = normalized
    }
  }
  return out
}

export const TRANSLATION_ENGINE_MIGRATION_VERSION = 1
export const RSS_CATALOG_VERSION = 4
const RETIRED_RSS_PRESETS = new Map([
  ['chuapp', 'https://www.chuapp.com/feed'],
  ['coindesk', 'https://www.coindesk.com/arc/outboundfeeds/rss/'],
])

export { DEFAULT_CN_RSS_PRESETS, DEFAULT_GLOBAL_RSS_PRESETS } from '../contracts/rss-catalog'

export const DEFAULT_PROVIDERS: ModelProviderConfig[] = [
  {
    id: 'ollama-local',
    name: '本地 Ollama',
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
    serifFont: 'same-as-sans',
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
    defaultLens: 'dual',
    liveWireSort: 'heat',
    defaultDomain: 'all',
    swarmStepHour: 6,
    autoWebViewOnFallback: false,
    frontPageDefault: 'overview',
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

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function pickOne<T extends string | number>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback
}

export function isValidHttpUrl(value: string): boolean {
  try {
    const u = new URL(value)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

export function isValidProxyUrl(value: string): boolean {
  try {
    const u = new URL(value.trim())
    const allowed = ['http:', 'https:', 'socks5:', 'socks4:']
    return allowed.includes(u.protocol) && Boolean(u.hostname)
  } catch {
    return false
  }
}

/** 内置模型目录版本：升级现役模型 ID 并补齐新增内置服务商时 +1。 */
export const MODEL_CATALOG_VERSION = 2

const SLOT_KEYS: SlotKey[] = [
  'clusterModel',
  'translateModel',
  'fastDebateModel',
  'swarmAgentModel',
  'reportModel',
]

/** 2026-12 退役模型 ID → 现役 ID（仅用于内置服务商的一次性迁移）。 */
const LEGACY_MODEL_MAP: Record<string, string> = {
  'deepseek-chat': 'deepseek-flash',
  'deepseek-v4-flash': 'deepseek-flash',
  'deepseek-reasoner': 'deepseek-v4-pro',
  'gpt-4.1': 'gpt-6.2-sol',
  'gpt-4o': 'gpt-6.2-sol',
  'gpt-4.1-mini': 'gpt-6-luna',
  'gpt-4o-mini': 'gpt-6-luna',
  'qwen2.5:14b': 'qwen4',
  'qwen2.5:7b': 'qwen3.5:9b',
  'llama3.1:8b': 'gemma4:12b',
}

function mapLegacyModelId(model: string): string {
  return LEGACY_MODEL_MAP[model] ?? model
}

/**
 * 旧配置（catalogVersion < 2）一次性无损升级：
 * - 仅重写内置 ollama-local / deepseek / openai 的退役模型 ID，自定义服务商原样保留；
 * - 补齐 Anthropic 与 Google Gemini 两家新增内置服务商；
 * - 同步升级 5 槽位中指向退役 ID 的模型名，但不改动 providerId（避免强行切走用户原服务商）。
 * 迁移只在 catalogVersion < 2 时触发，升级后用户手动删除内置服务商不会回弹复活。
 */
function migrateByokCatalog(byok: Record<string, unknown>): Record<string, unknown> {
  const rawProviders = Array.isArray(byok.providers) ? byok.providers : []
  const providers = rawProviders.map((item) => {
    const rec = asRecord(item)
    const id = typeof rec.id === 'string' ? rec.id.trim() : ''
    if (id !== 'ollama-local' && id !== 'deepseek' && id !== 'openai') return item

    let models = Array.isArray(rec.models)
      ? rec.models.map((m) => (typeof m === 'string' ? mapLegacyModelId(m.trim()) : m))
      : rec.models
    const next: Record<string, unknown> = { ...rec, models }

    if (id === 'openai') {
      if (next.name === 'OpenAI 兼容服务') next.name = 'OpenAI'
      if (Array.isArray(models)) {
        models = Array.from(
          new Set([...models.map(String), 'gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna']),
        )
        next.models = models
      }
    }
    if (id === 'ollama-local' && Array.isArray(models)) {
      next.models = Array.from(new Set([...models.map(String), 'translategemma:12b']))
    }
    return next
  })

  if (rawProviders.length > 0) {
    const existingIds = new Set(
      providers
        .map((item) => {
          const id = asRecord(item).id
          return typeof id === 'string' ? id.trim() : ''
        })
        .filter(Boolean),
    )
    for (const builtin of DEFAULT_PROVIDERS) {
      if (builtin.id !== 'anthropic' && builtin.id !== 'google-gemini') continue
      if (!existingIds.has(builtin.id)) {
        providers.push({ ...builtin, models: [...builtin.models] })
      }
    }
  }

  const rawSlots = asRecord(byok.slots)
  const slots: Record<string, unknown> = { ...rawSlots }
  for (const key of SLOT_KEYS) {
    const slot = asRecord(rawSlots[key])
    if (typeof slot.model !== 'string') continue
    const model = slot.model.trim()
    const migrated = mapLegacyModelId(model)
    if (migrated !== model) {
      slots[key] = { ...slot, model: migrated }
    }
  }

  return { ...byok, providers, slots, catalogVersion: MODEL_CATALOG_VERSION }
}

function sanitizeProviders(raw: unknown): ModelProviderConfig[] {
  if (!Array.isArray(raw)) {
    return DEFAULT_PROVIDERS.map((p) => ({ ...p, models: [...p.models] }))
  }
  const seen = new Set<string>()
  const cleaned: ModelProviderConfig[] = []
  for (const item of raw) {
    const rec = asRecord(item)
    const id = typeof rec.id === 'string' ? rec.id.trim() : ''
    const name = typeof rec.name === 'string' ? rec.name.trim() : ''
    const kind = pickOne(
      rec.kind,
      ['openai-compatible', 'anthropic', 'ollama'] as const,
      'openai-compatible',
    )
    const baseUrl = typeof rec.baseUrl === 'string' ? rec.baseUrl.trim() : ''
    if (!id || !name || seen.has(id) || !isValidHttpUrl(baseUrl)) continue
    seen.add(id)
    const models = Array.isArray(rec.models)
      ? Array.from(
          new Set(
            rec.models
              .map((m) => (typeof m === 'string' ? m.trim() : ''))
              .filter(Boolean),
          ),
        )
      : []
    cleaned.push({
      id,
      name,
      kind,
      baseUrl,
      models: models.length > 0 ? models : ['default-model'],
      enabled: typeof rec.enabled === 'boolean' ? rec.enabled : true,
    })
  }
  return cleaned.length > 0
    ? cleaned
    : DEFAULT_PROVIDERS.map((p) => ({ ...p, models: [...p.models] }))
}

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
  const rawByok = asRecord(root.byok)
  const sources = asRecord(root.sources)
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

  const rawCatalogVersion =
    typeof rawByok.catalogVersion === 'number' && Number.isFinite(rawByok.catalogVersion)
      ? rawByok.catalogVersion
      : 0
  const byok = rawCatalogVersion < MODEL_CATALOG_VERSION ? migrateByokCatalog(rawByok) : rawByok
  const catalogVersion = MODEL_CATALOG_VERSION

  const providers = sanitizeProviders(byok.providers)
  const providerMap = new Map(providers.map((p) => [p.id, p]))
  const fallbackProvider = providers[0]

  const rawSlots = asRecord(byok.slots)
  const slots = {} as SettingsV1['byok']['slots']
  for (const key of SLOT_KEYS) {
    const defaultSlot = DEFAULT_SETTINGS.byok.slots[key]
    const rawSlot = asRecord(rawSlots[key])
    const requestedProviderId =
      typeof rawSlot.providerId === 'string' ? rawSlot.providerId.trim() : defaultSlot.providerId
    const targetProvider =
      providerMap.get(requestedProviderId) ??
      providerMap.get(defaultSlot.providerId) ??
      fallbackProvider
    const requestedModel =
      typeof rawSlot.model === 'string' && rawSlot.model.trim()
        ? rawSlot.model.trim()
        : defaultSlot.model
    const model = targetProvider.models.includes(requestedModel)
      ? requestedModel
      : targetProvider.models[0] ?? requestedModel
    slots[key] = {
      providerId: targetProvider.id,
      model,
    }
  }

  const rawBudget =
    typeof byok.swarmTokenBudget === 'number' && Number.isFinite(byok.swarmTokenBudget)
      ? Math.round(byok.swarmTokenBudget)
      : DEFAULT_SETTINGS.byok.swarmTokenBudget
  const swarmTokenBudget = Math.min(100000, Math.max(4000, rawBudget))

  const rawPlatforms = asRecord(sources.enabledPlatforms)
  const platformKeys: SourcePlatformKey[] = [
    'weibo',
    'zhihu',
    'bilibili',
    'cls',
    'x',
    'reddit',
    'hn',
    'rss',
  ]
  const enabledPlatforms = {} as Record<SourcePlatformKey, boolean>
  for (const key of platformKeys) {
    enabledPlatforms[key] =
      typeof rawPlatforms[key] === 'boolean'
        ? rawPlatforms[key]
        : DEFAULT_SETTINGS.sources.enabledPlatforms[key]
  }

  const rawAdapters = asRecord(sources.enabledAdapters)
  const enabledAdapters: Record<string, boolean> = {}
  for (const adapter of ALL_ADAPTER_CATALOG) {
    const flag = rawAdapters[adapter.id]
    enabledAdapters[adapter.id] = typeof flag === 'boolean' ? flag : adapter.defaultEnabled
  }
  const rawEnabledPacks = asRecord(sources.enabledSourcePacks)
  const enabledSourcePacks: Partial<Record<(typeof SOURCE_PACK_IDS)[number], boolean>> = {}
  for (const pack of SOURCE_PACKS) {
    enabledSourcePacks[pack.id] = rawEnabledPacks[pack.id] === true
  }
  const validPackSourceIds = new Set(allPackSourceIds())
  const disabledPackSources = Array.isArray(sources.disabledPackSources)
    ? Array.from(new Set(sources.disabledPackSources.filter(
        (id): id is string => typeof id === 'string' && validPackSourceIds.has(id.trim()),
      ).map((id) => id.trim())))
    : []

  const networkMode = pickOne(
    sources.networkMode,
    ['cn-direct', 'global'] as const,
    DEFAULT_SETTINGS.sources.networkMode,
  )

  const sanitizeKeywordList = (rawList: unknown): string[] => {
    if (!Array.isArray(rawList)) return []
    const seen = new Set<string>()
    const out: string[] = []
    for (const item of rawList) {
      if (typeof item !== 'string') continue
      const trimmed = item.trim().slice(0, 60)
      if (!trimmed || seen.has(trimmed.toLowerCase())) continue
      seen.add(trimmed.toLowerCase())
      out.push(trimmed)
      if (out.length >= 100) break
    }
    return out
  }

  const mutedKeywords = sanitizeKeywordList(sources.mutedKeywords)
  const boostKeywords = sanitizeKeywordList(sources.boostKeywords)

  const rawCustomProxy =
    typeof sources.customProxyUrl === 'string' ? sources.customProxyUrl.trim() : ''
  const customProxyUrl = rawCustomProxy && isValidProxyUrl(rawCustomProxy) ? rawCustomProxy : ''

  const rawRsshub =
    typeof sources.externalRsshubUrl === 'string' ? sources.externalRsshubUrl.trim() : ''
  const externalRsshubUrl = rawRsshub && isValidHttpUrl(rawRsshub) ? rawRsshub : ''

  const sanitizeRssPresets = (
    rawList: unknown,
    fallbackList: GlobalRssPreset[],
  ): GlobalRssPreset[] => {
    if (!Array.isArray(rawList)) {
      return fallbackList.map((item) => ({ ...item }))
    }
    const seen = new Set<string>()
    const out: GlobalRssPreset[] = []
    for (const rawItem of rawList) {
      const rec = asRecord(rawItem)
      const url = typeof rec.url === 'string' ? rec.url.trim() : ''
      const label = typeof rec.label === 'string' ? rec.label.trim() : ''
      if (!url || !label || !isValidHttpUrl(url) || seen.has(url)) continue
      const category = pickOne(
        rec.category,
        ['ai', 'hot', 'tech', 'finance', 'society', 'culture', 'sports'] as const,
        'hot',
      )
      const id =
        typeof rec.id === 'string' && rec.id.trim()
          ? rec.id.trim()
          : `preset-${out.length + 1}`
      if (out.some(item => item.id === id)) continue
      seen.add(url)
      out.push({
        id,
        label: label.slice(0, 48),
        url,
        category,
        enabled: typeof rec.enabled === 'boolean' ? rec.enabled : true,
      })
      if (out.length >= 80) break
    }
    return out
  }

  const rawRssCatalogVersion =
    typeof sources.rssCatalogVersion === 'number' && Number.isFinite(sources.rssCatalogVersion)
      ? sources.rssCatalogVersion
      : 0
  function mergedPresets(raw: unknown, catalog: GlobalRssPreset[]) {
    let existing = sanitizeRssPresets(raw, catalog)
    if (rawRssCatalogVersion >= RSS_CATALOG_VERSION) return existing
    existing = existing.filter((item) => RETIRED_RSS_PRESETS.get(item.id) !== item.url)
    if (rawRssCatalogVersion === 3) return existing
    for (const preset of catalog) {
      if (existing.length >= 80) break
      if (!existing.some(item => item.id === preset.id || item.url === preset.url)) {
        existing.push({ ...preset })
      }
    }
    return existing
  }
  const cnRssPresets = mergedPresets(sources.cnRssPresets, DEFAULT_CN_RSS_PRESETS)
  const globalRssPresets = mergedPresets(sources.globalRssPresets, DEFAULT_GLOBAL_RSS_PRESETS)

  const customRssUrls = Array.isArray(sources.customRssUrls)
    ? Array.from(
        new Set(
          sources.customRssUrls
            .map((u) => (typeof u === 'string' ? u.trim() : ''))
            .filter((u) => u && isValidHttpUrl(u)),
        ),
      )
    : []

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
      collapseSyndicatedReprints:
        typeof reading.collapseSyndicatedReprints === 'boolean'
          ? reading.collapseSyndicatedReprints
          : true,
      hiddenTopicIds: Array.isArray(reading.hiddenTopicIds)
        ? Array.from(new Set(reading.hiddenTopicIds.filter((id): id is string => typeof id === 'string' && Boolean(id.trim())).map((id) => id.trim()))).slice(0, 500)
        : [],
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
    byok: {
      catalogVersion,
      providers,
      slots,
      debateMaxRounds: pickOne(
        byok.debateMaxRounds,
        [2, 3] as const,
        DEFAULT_SETTINGS.byok.debateMaxRounds,
      ),
      interviewTokenBudget: [2000,4000,8000].includes(Number(byok.interviewTokenBudget)) ? Number(byok.interviewTokenBudget) : 4000,
      swarmTokenBudget,
      dossierTokenBudget:
        typeof byok.dossierTokenBudget === 'number' && Number.isFinite(byok.dossierTokenBudget)
          ? Math.min(32000, Math.max(2000, Math.round(byok.dossierTokenBudget)))
          : DEFAULT_SETTINGS.byok.dossierTokenBudget ?? 6000,
      copilotTokenBudget:
        typeof byok.copilotTokenBudget === 'number' && Number.isFinite(byok.copilotTokenBudget)
          ? Math.min(32000, Math.max(1000, Math.round(byok.copilotTokenBudget)))
          : DEFAULT_SETTINGS.byok.copilotTokenBudget ?? 6000,
      commentSynthesisTokenBudget:
        typeof byok.commentSynthesisTokenBudget === 'number' && Number.isFinite(byok.commentSynthesisTokenBudget)
          ? Math.min(32000, Math.max(1000, Math.round(byok.commentSynthesisTokenBudget)))
          : DEFAULT_SETTINGS.byok.commentSynthesisTokenBudget ?? 4000,
      embeddingRerank: sanitizeEmbeddingRerankSettings(byok.embeddingRerank),
    },
    sources: {
      rssCatalogVersion: RSS_CATALOG_VERSION,
      networkMode,
      enabledAdapters,
      enabledPlatforms,
      refreshIntervalMin: pickOne(
        sources.refreshIntervalMin,
        [0, 30, 60] as const,
        DEFAULT_SETTINGS.sources.refreshIntervalMin,
      ),
      externalRsshubUrl,
      cnRssPresets,
      globalRssPresets,
      customRssUrls,
      disabledCustomRssUrls: Array.isArray(sources.disabledCustomRssUrls)
        ? customRssUrls.filter((url) => new Set(sources.disabledCustomRssUrls as unknown[]).has(url))
        : [],
      mutedKeywords,
      boostKeywords,
      customProxyUrl,
      sourceProxyModes: sanitizeSourceProxyModes(sources.sourceProxyModes),
      enabledSourcePacks,
      disabledPackSources,
      downweightedSources: Array.isArray(sources.downweightedSources)
        ? Array.from(new Set(sources.downweightedSources.filter((id): id is string => typeof id === 'string' && Boolean(id.trim())).map((id) => id.trim()))).slice(0, 200)
        : [],
      searchProviders: sanitizeSearchProviderSettings(sources.searchProviders),
      clusterSensitivity: pickOne(
        sources.clusterSensitivity,
        ['conservative', 'balanced', 'sensitive'] as const,
        DEFAULT_SETTINGS.sources.clusterSensitivity,
      ),
    },
    shortcuts: {
      globalCapture,
      keymap: sanitizeKeymap(shortcuts.keymap),
    },
    motion: {
      mode: pickOne(motion.mode, ['system', 'off'] as const, DEFAULT_SETTINGS.motion.mode),
    },
    desktop: {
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
      enableProtocolHandler:
        typeof desktop.enableProtocolHandler === 'boolean'
          ? desktop.enableProtocolHandler
          : DEFAULT_SETTINGS.desktop.enableProtocolHandler ?? true,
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

export function migrateSettings(raw: unknown): SettingsV1 {
  return sanitizeSettings(raw)
}

export function computeEffectiveMinFontPx(fontScale: number): number {
  const safeScale = Number.isFinite(fontScale) && fontScale > 0 ? fontScale : 1
  return Math.max(12, Math.round(12 * safeScale * 10) / 10)
}

export function detectActivePreset(appearance: SettingsV1['appearance']): ReadingPresetId | null {
  for (const preset of READING_PRESETS) {
    const p = preset.patch
    if (
      appearance.sansFont === p.sansFont &&
      appearance.serifFont === p.serifFont &&
      appearance.fontScale === p.fontScale &&
      appearance.bodyLeading === p.bodyLeading &&
      appearance.measureCh === p.measureCh &&
      appearance.density === p.density
    ) {
      return preset.id
    }
  }
  return null
}

export function formatExportFilename(
  template: string,
  ctx: { id: string; domain: string; ext: 'png' | 'md'; date?: Date },
): string {
  const now = ctx.date ?? new Date()
  const yyyy = now.getFullYear()
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const dd = String(now.getDate()).padStart(2, '0')
  const dateStr = `${yyyy}-${mm}-${dd}`
  const safeTemplate = template.trim() || DEFAULT_SETTINGS.export.filenameTemplate
  const replaced = safeTemplate
    .replaceAll('{id}', ctx.id)
    .replaceAll('{domain}', ctx.domain)
    .replaceAll('{date}', dateStr)
    .replaceAll('{format}', ctx.ext)

  const sanitized = replaced
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '')

  const stem = sanitized || `${ctx.id}-glassnews`
  const lower = stem.toLowerCase()
  const suffix = `.${ctx.ext}`
  return lower.endsWith(suffix) ? stem : `${stem}${suffix}`
}

const VALID_MODIFIERS = new Set(['commandorcontrol', 'ctrl', 'control', 'alt', 'shift', 'cmd', 'super', 'meta'])
const FORBIDDEN_MAIN_KEYS = new Set(['escape', 'esc', 'tab', 'enter', 'return', 'backspace', 'capslock'])

export function validateAccelerator(accelerator: string): { valid: boolean; reason?: string } {
  const trimmed = accelerator.trim()
  if (!trimmed) {
    return { valid: false, reason: tr('settings.shortcutRequired') }
  }
  const parts = trimmed.split('+').map((p) => p.trim()).filter(Boolean)
  if (parts.length < 2) {
    return { valid: false, reason: tr('settings.shortcutNeedModifier') }
  }
  const mods = parts.slice(0, -1)
  const mainKey = parts[parts.length - 1]
  if (!mods.every((m) => VALID_MODIFIERS.has(m.toLowerCase()))) {
    return { valid: false, reason: tr('settings.shortcutUnsupportedModifier') }
  }
  if (VALID_MODIFIERS.has(mainKey.toLowerCase()) || FORBIDDEN_MAIN_KEYS.has(mainKey.toLowerCase())) {
    return { valid: false, reason: tr('settings.shortcutInvalidMainKey') }
  }
  return { valid: true }
}

export function formatAcceleratorForDisplay(accelerator: string, isMac: boolean): string {
  const parts = accelerator
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean)
  const mapped = parts.map((part) => {
    const lower = part.toLowerCase()
    if (lower === 'commandorcontrol' || lower === 'cmdorctrl') {
      return isMac ? '⌘' : 'Ctrl'
    }
    if (lower === 'ctrl' || lower === 'control') return isMac ? '⌃' : 'Ctrl'
    if (lower === 'shift') return isMac ? '⇧' : 'Shift'
    if (lower === 'alt' || lower === 'option') return isMac ? '⌥' : 'Alt'
    if (lower === 'super' || lower === 'meta' || lower === 'cmd') return isMac ? '⌘' : 'Win'
    return part.length === 1 ? part.toUpperCase() : part
  })
  return isMac ? mapped.join(' ') : mapped.join(' + ')
}

export function matchesAcceleratorEvent(event: KeyboardEvent, accelerator: string): boolean {
  const parts = accelerator.split('+').map((p) => p.trim().toLowerCase()).filter(Boolean)
  if (parts.length < 2) return false
  const mainKey = parts[parts.length - 1]
  const mods = new Set(parts.slice(0, -1))

  const needCmdOrCtrl = mods.has('commandorcontrol') || mods.has('cmdorctrl')
  const needCtrl = mods.has('ctrl') || mods.has('control')
  const needMeta = mods.has('cmd') || mods.has('meta') || mods.has('super')
  const needShift = mods.has('shift')
  const needAlt = mods.has('alt') || mods.has('option')

  const hasCmdOrCtrl = event.ctrlKey || event.metaKey
  if (needCmdOrCtrl && !hasCmdOrCtrl) return false
  if (!needCmdOrCtrl && needCtrl !== event.ctrlKey) return false
  if (!needCmdOrCtrl && needMeta !== event.metaKey) return false
  if (needShift !== event.shiftKey) return false
  if (needAlt !== event.altKey) return false

  const keyLower = event.key.toLowerCase()
  if (mainKey === 'space') return keyLower === ' ' || event.code === 'Space'
  return keyLower === mainKey || event.code.toLowerCase() === `key${mainKey}`
}

function stripSecretsDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripSecretsDeep)
  if (!value || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (/^(api_?key|secret|token|password|credential)/i.test(k)) continue
    out[k] = stripSecretsDeep(v)
  }
  return out
}

export function serializeSettingsForExport(settings: SettingsV1): string {
  const sanitized = sanitizeSettings(settings)
  const exportPayload = stripSecretsDeep({
    ...sanitized,
    sessionMemory: DEFAULT_SETTINGS.sessionMemory,
  })
  return JSON.stringify(exportPayload, null, 2)
}

export function validateSettingsImportJson(
  rawText: string,
): { ok: true; settings: SettingsV1 } | { ok: false; error: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch {
    return { ok: false, error: tr('settings.invalidJsonConfig') }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: tr('settings.invalidConfigShape') }
  }
  const obj = parsed as Record<string, unknown>
  const hasKnownKey =
    obj.version === 1 ||
    'appearance' in obj ||
    'reading' in obj ||
    'translation' in obj ||
    'export' in obj ||
    'byok' in obj ||
    'sources' in obj ||
    'navigation' in obj ||
    'desktop' in obj ||
    'updates' in obj ||
    'storage' in obj ||
    'briefing' in obj ||
    'vault' in obj
  if (!hasKnownKey) {
    return { ok: false, error: tr('settings.noValidSettingsFound') }
  }
  const stripped = stripSecretsDeep(obj)
  return { ok: true, settings: migrateSettings(stripped) }
}

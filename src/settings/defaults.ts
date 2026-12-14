import { sanitizeNavigationSettings } from '@/lib/category-preferences'
import { normalizeCategoryFilter, normalizeViewId } from '@/lib/workspace-filters'
import { resolvePaperThemeId } from '@/styles/palette'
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

export const TRANSLATION_ENGINE_MIGRATION_VERSION = 1
export const RSS_CATALOG_VERSION = 3

export const DEFAULT_CN_RSS_PRESETS: GlobalRssPreset[] = [
  {
    id: 'chuapp',
    label: '触乐',
    url: 'https://www.chuapp.com/feed',
    category: 'culture',
    enabled: false,
  },
  {
    id: 'chinanews-sport',
    label: '中新网体育',
    url: 'https://www.chinanews.com.cn/rss/sports.xml',
    category: 'sports',
    enabled: true,
  },
  {
    id: 'ifanr',
    label: '爱范儿',
    url: 'https://www.ifanr.com/feed',
    category: 'ai',
    enabled: true,
  },
  {
    id: 'infoq-cn',
    label: 'InfoQ 中文',
    url: 'https://www.infoq.cn/feed',
    category: 'ai',
    enabled: true,
  },
  {
    id: 'yystv',
    label: '游研社',
    url: 'https://www.yystv.cn/rss/feed',
    category: 'culture',
    enabled: true,
  },
  {
    id: 'oschina',
    label: '开源中国资讯',
    url: 'https://www.oschina.net/news/rss',
    category: 'tech',
    enabled: false,
  },
  {
    id: 'gcores',
    label: '机核 GCORES',
    url: 'https://www.gcores.com/rss',
    category: 'culture',
    enabled: true,
  },
  {
    id: 'meituan-tech',
    label: '美团技术团队',
    url: 'https://tech.meituan.com/feed/',
    category: 'tech',
    enabled: false,
  },
  {
    id: 'ruanyifeng',
    label: '阮一峰科技周刊',
    url: 'https://www.ruanyifeng.com/blog/atom.xml',
    category: 'tech',
    enabled: false,
  },
]

export const DEFAULT_GLOBAL_RSS_PRESETS: GlobalRssPreset[] = [
  {
    id: 'pitchfork',
    label: 'Pitchfork',
    url: 'https://pitchfork.com/feed/feed-news/rss',
    category: 'culture',
    enabled: true,
  },
  {
    id: 'rolling-stone',
    label: 'Rolling Stone',
    url: 'https://www.rollingstone.com/music/music-news/feed/',
    category: 'culture',
    enabled: false,
  },
  {
    id: 'billboard',
    label: 'Billboard',
    url: 'https://www.billboard.com/feed/',
    category: 'culture',
    enabled: true,
  },
  {
    id: 'hiphopdx',
    label: 'HipHopDX',
    url: 'https://hiphopdx.com/rss/news.xml',
    category: 'culture',
    enabled: false,
  },
  {
    id: 'xxl',
    label: 'XXL',
    url: 'https://www.xxlmag.com/feed/',
    category: 'culture',
    enabled: false,
  },
  {
    id: 'nme',
    label: 'NME',
    url: 'https://www.nme.com/feed',
    category: 'culture',
    enabled: false,
  },
  {
    id: 'stereogum',
    label: 'Stereogum',
    url: 'https://www.stereogum.com/feed/',
    category: 'culture',
    enabled: false,
  },
  {
    id: 'consequence',
    label: 'Consequence',
    url: 'https://consequence.net/feed/',
    category: 'culture',
    enabled: false,
  },
  {
    id: 'tmz',
    label: 'TMZ',
    url: 'https://www.tmz.com/rss.xml',
    category: 'culture',
    enabled: true,
  },
  {
    id: 'variety',
    label: 'Variety',
    url: 'https://variety.com/feed/',
    category: 'culture',
    enabled: true,
  },
  {
    id: 'thr',
    label: 'THR',
    url: 'https://www.hollywoodreporter.com/feed/',
    category: 'culture',
    enabled: false,
  },
  {
    id: 'deadline',
    label: 'Deadline',
    url: 'https://deadline.com/feed/',
    category: 'culture',
    enabled: false,
  },
  {
    id: 'vulture',
    label: 'Vulture',
    url: 'https://feeds.feedburner.com/nymag/vulture',
    category: 'culture',
    enabled: false,
  },
  {
    id: 'ign',
    label: 'IGN',
    url: 'https://feeds.feedburner.com/ign/all',
    category: 'culture',
    enabled: false,
  },
  {
    id: 'polygon',
    label: 'Polygon',
    url: 'https://www.polygon.com/rss/index.xml',
    category: 'culture',
    enabled: false,
  },
  {
    id: 'kotaku',
    label: 'Kotaku',
    url: 'https://kotaku.com/rss',
    category: 'culture',
    enabled: false,
  },
  {
    id: 'eurogamer',
    label: 'Eurogamer',
    url: 'https://www.eurogamer.net/feed',
    category: 'culture',
    enabled: true,
  },
  {
    id: 'bbc-sport',
    label: 'BBC Sport',
    url: 'https://feeds.bbci.co.uk/sport/rss.xml',
    category: 'sports',
    enabled: true,
  },
  {
    id: 'cbs-sports',
    label: 'CBS Sports',
    url: 'https://www.cbssports.com/rss/headlines/',
    category: 'sports',
    enabled: true,
  },
  {
    id: 'bbc-football',
    label: 'BBC Football',
    url: 'https://feeds.bbci.co.uk/sport/football/rss.xml',
    category: 'sports',
    enabled: false,
  },
  {
    id: 'the-independent-sport',
    label: 'The Independent Sport',
    url: 'https://www.independent.co.uk/sport/rss',
    category: 'sports',
    enabled: false,
  },
  {
    id: 'yahoo-sports',
    label: 'Yahoo Sports',
    url: 'https://sports.yahoo.com/rss/',
    category: 'sports',
    enabled: true,
  },
  {
    id: 'marketwatch',
    label: 'MarketWatch',
    url: 'https://feeds.content.dowjones.io/public/rss/mw_topstories',
    category: 'finance',
    enabled: true,
  },
  {
    id: 'wsj-markets',
    label: 'WSJ Markets',
    url: 'https://feeds.content.dowjones.io/public/rss/RSSMarketsMain',
    category: 'finance',
    enabled: true,
  },
  {
    id: 'ft',
    label: 'FT',
    url: 'https://www.ft.com/rss/home',
    category: 'finance',
    enabled: false,
  },
  {
    id: 'coindesk',
    label: 'CoinDesk',
    url: 'https://www.coindesk.com/arc/outboundfeeds/rss/',
    category: 'finance',
    enabled: false,
  },
  {
    id: 'nikkei-asia',
    label: 'Nikkei Asia',
    url: 'https://asia.nikkei.com/rss/feed/nar',
    category: 'finance',
    enabled: true,
  },
  {
    id: 'guardian-world',
    label: 'Guardian World',
    url: 'https://www.theguardian.com/world/rss',
    category: 'society',
    enabled: true,
  },
  {
    id: 'al-jazeera',
    label: 'Al Jazeera',
    url: 'https://www.aljazeera.com/xml/rss/all.xml',
    category: 'society',
    enabled: true,
  },
  {
    id: 'nyt-world',
    label: 'NYT World',
    url: 'https://rss.nytimes.com/services/xml/rss/nyt/World.xml',
    category: 'society',
    enabled: false,
  },
  {
    id: 'dw-world',
    label: 'DW World',
    url: 'https://rss.dw.com/rdf/rss-en-world',
    category: 'society',
    enabled: false,
  },
  {
    id: 'abc-international',
    label: 'ABC International',
    url: 'https://abcnews.go.com/abcnews/internationalheadlines',
    category: 'society',
    enabled: false,
  },
  {
    id: 'google-trends-uk',
    label: 'Google Trends UK',
    url: 'https://trends.google.com/trending/rss?geo=GB',
    category: 'hot',
    enabled: false,
  },
  {
    id: 'google-trends-jp',
    label: 'Google Trends JP',
    url: 'https://trends.google.com/trending/rss?geo=JP',
    category: 'hot',
    enabled: false,
  },
  {
    id: 'bbc-top',
    label: 'BBC Top',
    url: 'https://feeds.bbci.co.uk/news/rss.xml',
    category: 'hot',
    enabled: true,
  },
  {
    id: 'google-news-us',
    label: 'Google News US',
    url: 'https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en',
    category: 'hot',
    enabled: true,
  },
  {
    id: 'openai-news',
    label: 'OpenAI News',
    url: 'https://openai.com/news/rss.xml',
    category: 'ai',
    enabled: true,
  },
  {
    id: 'deepmind-blog',
    label: 'Google DeepMind Blog',
    url: 'https://deepmind.google/blog/rss.xml',
    category: 'ai',
    enabled: true,
  },
  {
    id: 'google-ai-blog',
    label: 'Google AI Blog',
    url: 'https://blog.google/technology/ai/rss/',
    category: 'ai',
    enabled: true,
  },
  {
    id: 'huggingface-blog',
    label: 'Hugging Face Blog',
    url: 'https://huggingface.co/blog/feed.xml',
    category: 'ai',
    enabled: true,
  },
  {
    id: 'the-decoder',
    label: 'The Decoder',
    url: 'https://the-decoder.com/feed/',
    category: 'ai',
    enabled: false,
  },
  {
    id: 'mit-tr-ai',
    label: 'MIT Tech Review AI',
    url: 'https://www.technologyreview.com/topic/artificial-intelligence/feed',
    category: 'ai',
    enabled: false,
  },
  {
    id: 'simonwillison',
    label: 'Simon Willison Weblog',
    url: 'https://simonwillison.net/atom/everything/',
    category: 'ai',
    enabled: false,
  },
  {
    id: 'bbc-world',
    label: 'BBC World News',
    url: 'https://feeds.bbci.co.uk/news/world/rss.xml',
    category: 'society',
    enabled: true,
  },
  {
    id: 'bbc-tech',
    label: 'BBC Technology',
    url: 'https://feeds.bbci.co.uk/news/technology/rss.xml',
    category: 'tech',
    enabled: true,
  },
  {
    id: 'theverge',
    label: 'The Verge',
    url: 'https://www.theverge.com/rss/index.xml',
    category: 'tech',
    enabled: true,
  },
  {
    id: 'arstechnica',
    label: 'Ars Technica',
    url: 'https://feeds.arstechnica.com/arstechnica/index',
    category: 'tech',
    enabled: false,
  },
  {
    id: 'npr-news',
    label: 'NPR News',
    url: 'https://feeds.npr.org/1001/rss.xml',
    category: 'society',
    enabled: true,
  },
  {
    id: 'cnbc-world',
    label: 'CNBC World',
    url: 'https://www.cnbc.com/id/100727362/device/rss/rss.html',
    category: 'finance',
    enabled: true,
  },
]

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
  appearance: {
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
  },
  vault: {
    directory: '',
    layout: 'subfolders',
    articlesDir: 'Articles',
    briefingsDir: 'Briefings',
    topicsDir: 'Topics',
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
    swarmTokenBudget: 16000,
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
    mutedKeywords: [],
    boostKeywords: [],
    customProxyUrl: '',
    clusterSensitivity: 'balanced',
  },
  shortcuts: {
    globalCapture: DEFAULT_CAPTURE_SHORTCUT,
  },
  motion: {
    mode: 'system',
  },
  desktop: {
    closeBehavior: 'tray',
    trayHintShown: false,
    launchAtLogin: false,
    startHiddenInTray: false,
  },
  updates: {
    autoCheckOnStartup: true,
    includePrerelease: false,
  },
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
  return JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as SettingsV1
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
    const existing = sanitizeRssPresets(raw, catalog)
    if (rawRssCatalogVersion >= RSS_CATALOG_VERSION) return existing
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
  return {
    version: 1,
    navigation,
    appearance: {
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
    },
    vault: {
      directory: typeof vault.directory === 'string' ? vault.directory.trim().slice(0, 512) : DEFAULT_SETTINGS.vault.directory,
      layout: pickOne(vault.layout, ['subfolders', 'flat'] as const, DEFAULT_SETTINGS.vault.layout),
      articlesDir: sanitizeSubdirName(vault.articlesDir, DEFAULT_SETTINGS.vault.articlesDir),
      briefingsDir: sanitizeSubdirName(vault.briefingsDir, DEFAULT_SETTINGS.vault.briefingsDir),
      topicsDir: sanitizeSubdirName(vault.topicsDir, DEFAULT_SETTINGS.vault.topicsDir),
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
      swarmTokenBudget,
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
      mutedKeywords,
      boostKeywords,
      customProxyUrl,
      clusterSensitivity: pickOne(
        sources.clusterSensitivity,
        ['conservative', 'balanced', 'sensitive'] as const,
        DEFAULT_SETTINGS.sources.clusterSensitivity,
      ),
    },
    shortcuts: {
      globalCapture,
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
    return { valid: false, reason: '快捷键不能为空' }
  }
  const parts = trimmed.split('+').map((p) => p.trim()).filter(Boolean)
  if (parts.length < 2) {
    return { valid: false, reason: '至少需要一个修饰键（Ctrl/Alt/Shift）和一个主键' }
  }
  const mods = parts.slice(0, -1)
  const mainKey = parts[parts.length - 1]
  if (!mods.every((m) => VALID_MODIFIERS.has(m.toLowerCase()))) {
    return { valid: false, reason: '包含不支持的修饰键' }
  }
  if (VALID_MODIFIERS.has(mainKey.toLowerCase()) || FORBIDDEN_MAIN_KEYS.has(mainKey.toLowerCase())) {
    return { valid: false, reason: '请选择字母、数字或功能键作为主键' }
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
    return { ok: false, error: '配置文件不是有效的 JSON 格式' }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: '配置文件格式不正确' }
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
    return { ok: false, error: '未识别到有效的 GlassNews 设置项' }
  }
  const stripped = stripSecretsDeep(obj)
  return { ok: true, settings: migrateSettings(stripped) }
}

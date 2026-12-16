import type { NetworkMode, Platform, TopicCategory } from '@/contracts/glassnews'
import type {
  DeepLTier,
  TranslationDisplayMode,
  TranslationEngineKind,
  TranslationStyle,
  TranslationTargetLang,
} from '@/contracts/translation'
import type { CategoryFilter, ViewId } from '@/lib/workspace-filters'
import type { PaperThemeId } from '@/styles/palette'
import type { SourceProxyMode } from '@/contracts/source-routing'
import type { LanguagePreference } from '@/i18n/types'
import type { AgentApiSettings } from '@/contracts/agent'
import type { AutomationSettings } from '@/contracts/automation'
import type { SourcePackId } from '@/contracts/source-packs'

export type { PaperThemeId } from '@/styles/palette'

export type SettingsSectionId =
  | 'appearance'
  | 'reading'
  | 'byok'
  | 'sources'
  | 'automation'
  | 'agent'
  | 'shortcuts'
  | 'diagnostics'

export type ProviderKind = 'openai-compatible' | 'anthropic' | 'ollama'

export interface ModelProviderConfig {
  id: string
  name: string
  kind: ProviderKind
  baseUrl: string
  models: string[]
  enabled: boolean
}

export type SlotKey =
  | 'clusterModel'
  | 'translateModel'
  | 'fastDebateModel'
  | 'swarmAgentModel'
  | 'reportModel'

export type ReadingPresetId = 'deep-reading' | 'high-density' | 'presentation'

export type AdapterCatalogItem = {
  id: Platform
  label: string
  networkTier: NetworkMode
  defaultCategory: Exclude<TopicCategory, 'all'>
  defaultEnabled: boolean
  hasFullText: boolean
}

export type CNAdapterCatalogItem = AdapterCatalogItem

/* i18n-exempt-start: Chinese media/source brand names stay untranslated */
export const CN_ADAPTER_CATALOG: AdapterCatalogItem[] = [
  { id: 'cls', label: '财联社', networkTier: 'cn-direct', defaultCategory: 'finance', defaultEnabled: true, hasFullText: true },
  { id: 'thepaper', label: '澎湃新闻', networkTier: 'cn-direct', defaultCategory: 'society', defaultEnabled: true, hasFullText: true },
  { id: 'zhihu', label: '知乎热榜', networkTier: 'cn-direct', defaultCategory: 'hot', defaultEnabled: true, hasFullText: false },
  { id: 'weibo', label: '微博热搜', networkTier: 'cn-direct', defaultCategory: 'hot', defaultEnabled: true, hasFullText: false },
  { id: 'baidu', label: '百度热搜', networkTier: 'cn-direct', defaultCategory: 'hot', defaultEnabled: true, hasFullText: false },
  { id: 'toutiao', label: '今日头条', networkTier: 'cn-direct', defaultCategory: 'hot', defaultEnabled: true, hasFullText: false },
  { id: 'bilibili', label: 'B站热门', networkTier: 'cn-direct', defaultCategory: 'culture', defaultEnabled: true, hasFullText: false },
  { id: 'douyin', label: '抖音热点', networkTier: 'cn-direct', defaultCategory: 'hot', defaultEnabled: true, hasFullText: false },
  { id: 'ithome', label: 'IT之家', networkTier: 'cn-direct', defaultCategory: 'tech', defaultEnabled: true, hasFullText: true },
  { id: 'sspai', label: '少数派', networkTier: 'cn-direct', defaultCategory: 'tech', defaultEnabled: true, hasFullText: true },
  { id: 'juejin', label: '稀土掘金', networkTier: 'cn-direct', defaultCategory: 'tech', defaultEnabled: true, hasFullText: true },
  { id: 'qbitai', label: '量子位', networkTier: 'cn-direct', defaultCategory: 'ai', defaultEnabled: true, hasFullText: true },
  { id: 'aibase', label: 'AIbase 快讯', networkTier: 'cn-direct', defaultCategory: 'ai', defaultEnabled: true, hasFullText: true },
  { id: 'wallstreetcn', label: '华尔街见闻', networkTier: 'cn-direct', defaultCategory: 'finance', defaultEnabled: true, hasFullText: true },
  { id: 'qqnews', label: '腾讯新闻', networkTier: 'cn-direct', defaultCategory: 'society', defaultEnabled: true, hasFullText: true },
  { id: 'netease', label: '网易新闻', networkTier: 'cn-direct', defaultCategory: 'society', defaultEnabled: true, hasFullText: true },
  { id: 'kr36', label: '36氪快讯', networkTier: 'cn-direct', defaultCategory: 'tech', defaultEnabled: true, hasFullText: true },
  { id: 'jin10', label: '金十数据', networkTier: 'cn-direct', defaultCategory: 'finance', defaultEnabled: true, hasFullText: true },
  { id: 'gelonghui', label: '格隆汇', networkTier: 'cn-direct', defaultCategory: 'finance', defaultEnabled: false, hasFullText: true },
  { id: 'eastmoney', label: '东方财富', networkTier: 'cn-direct', defaultCategory: 'finance', defaultEnabled: false, hasFullText: true },
  { id: 'ifeng', label: '凤凰网', networkTier: 'cn-direct', defaultCategory: 'society', defaultEnabled: true, hasFullText: true },
  { id: 'chinanews', label: '中新网', networkTier: 'cn-direct', defaultCategory: 'society', defaultEnabled: false, hasFullText: true },
  { id: 'v2ex', label: 'V2EX', networkTier: 'cn-direct', defaultCategory: 'tech', defaultEnabled: false, hasFullText: true },
  { id: 'geekpark', label: '极客公园', networkTier: 'cn-direct', defaultCategory: 'tech', defaultEnabled: false, hasFullText: true },
  { id: 'tieba', label: '百度贴吧', networkTier: 'cn-direct', defaultCategory: 'culture', defaultEnabled: true, hasFullText: false },
  { id: 'dongqiudi', label: '懂球帝', networkTier: 'cn-direct', defaultCategory: 'sports', defaultEnabled: true, hasFullText: true },
  { id: 'hupu', label: '虎扑步行街', networkTier: 'cn-direct', defaultCategory: 'sports', defaultEnabled: true, hasFullText: true },
  { id: 'smzdm', label: '什么值得买', networkTier: 'cn-direct', defaultCategory: 'culture', defaultEnabled: false, hasFullText: true },
]

export const GLOBAL_ADAPTER_CATALOG: AdapterCatalogItem[] = [
  { id: 'googletrends', label: 'Google Trends US', networkTier: 'global', defaultCategory: 'hot', defaultEnabled: true, hasFullText: false },
  { id: 'hn', label: 'Hacker News', networkTier: 'global', defaultCategory: 'tech', defaultEnabled: true, hasFullText: true },
  { id: 'github', label: 'GitHub Trending', networkTier: 'global', defaultCategory: 'tech', defaultEnabled: true, hasFullText: true },
  { id: 'producthunt', label: 'Product Hunt', networkTier: 'global', defaultCategory: 'tech', defaultEnabled: true, hasFullText: false },
  { id: 'anthropic', label: 'Anthropic News', networkTier: 'global', defaultCategory: 'ai', defaultEnabled: true, hasFullText: true },
]

export const ALL_ADAPTER_CATALOG: AdapterCatalogItem[] = [
  ...CN_ADAPTER_CATALOG,
  ...GLOBAL_ADAPTER_CATALOG,
]
/* i18n-exempt-end */

export type { GlobalRssPreset } from '../contracts/rss-catalog'
import type { GlobalRssPreset } from '../contracts/rss-catalog'
import { tr } from '@/i18n/runtime'

export type RssPreset = GlobalRssPreset

export type SourcePlatformKey =
  | 'weibo'
  | 'zhihu'
  | 'bilibili'
  | 'cls'
  | 'x'
  | 'reddit'
  | 'hn'
  | 'rss'

export type BuiltInCategoryId = Exclude<TopicCategory, 'all'>

export interface CustomTopicRule {
  id: string
  label: string
  keywords: string[]
  excludeKeywords?: string[]
  scope: 'all' | BuiltInCategoryId
  promotedToSidebar: boolean
  createdAt: string
}

export interface NavigationSettings {
  categoryOrder: string[]
  pinnedCategories: string[]
  customTopics: CustomTopicRule[]
  hiddenBuiltInSubtags: Record<string, string[]>
  /** 频道置顶键：`adapter:<platform>` 或 `rss:<label>`，报摊与左栏目录共用。 */
  pinnedChannels: string[]
  /** true 代表已完成首次预置顶；用户清空后不再重复灌入。 */
  pinnedChannelsSeeded?: boolean
}

export type DesktopSettingsV1 = SettingsV1<'heat' | 'latest' | 'gap'>

// The frozen mobile view only supports the original two sort modes.
export interface SettingsV1<Sort extends 'heat' | 'latest' | 'gap' = 'heat' | 'gap'> {
  version: 1
  /** 本地 Agent / MCP 回环端点开关与门控（全部带默认值，兼容旧设置与备份 v4）。 */
  agentApi?: AgentApiSettings
  /** If-Then 规则与 9 通道 Webhook 非敏元数据（密钥仅存 safeStorage）。 */
  automation?: AutomationSettings
  appearance: {
    /** 界面语言偏好：system 跟随系统，或显式锁定 zh-CN / en-US / ja-JP / ko-KR。 */
    language?: LanguagePreference
    /** 跟随系统深浅色自动切换：暗色切到暖炭黑墨，亮色回到 preferredLightTheme（默认关闭）。 */
    followSystemDark?: boolean
    /** 跟随系统亮色时使用的亮色纸面（默认 studio-white，不含 charcoal-ink）。 */
    preferredLightTheme?: Exclude<PaperThemeId, 'charcoal-ink'>
    paperTheme: PaperThemeId
    sansFont: 'inter' | 'system-sans'
    serifFont: 'newsreader' | 'system-serif' | 'same-as-sans'
    fontScale: 0.92 | 1 | 1.08 | 1.18
    bodyLeading: 1.6 | 1.7 | 1.85
    measureCh: 60 | 66 | 72
    density: 'compact' | 'standard' | 'relaxed'
    sidebarDefault: 'expanded' | 'collapsed' | 'remember'
    rightRailDefault: 'expanded' | 'collapsed' | 'remember'
    startupView: 'realtime' | 'last'
  }
  reminders: {
    inAppDueBanner: boolean
    desktopNotifications: boolean
    notifyOnStartup: boolean
    onlyPinnedTopics: boolean
    mutedUntil: string
    boostKeywordAlerts: boolean
    watchedTopicAlerts: boolean
    githubReleaseAlerts: boolean
    dailyBriefingAlerts: boolean
    quietHoursEnabled: boolean
    quietHoursStart: string
    quietHoursEnd: string
  }
  briefing: {
    enabled: boolean
    scheduleTime: string
    maxTopics: number
    autoOfflineOnGenerate: boolean
  }
  vault: {
    directory: string
    layout: 'subfolders' | 'flat'
    articlesDir: string
    briefingsDir: string
    topicsDir: string
    conflictPolicy: 'update-owned' | 'suffix'
    includeBodyInExport: boolean
    includeTranslationInExport: boolean
  }
  reading: {
    defaultLens: 'dual' | 'cn' | 'en' | 'facts'
    liveWireSort: Sort
    defaultDomain: CategoryFilter | 'last'
    swarmStepHour: 6 | 12
    autoWebViewOnFallback: boolean
  }
  translation: {
    engineMigrationVersion?: number
    engine: TranslationEngineKind
    targetLang: TranslationTargetLang
    displayMode: TranslationDisplayMode
    style: TranslationStyle
    autoTranslateOnOpen: boolean
    autoTranslateListTitles: boolean
    includeInMarkdownExport: boolean
    deeplTier: DeepLTier
    customGlossary: string
  }
  export: {
    defaultFormat: 'poster' | 'markdown'
    posterScale: 2 | 3
    includeSourceFooter: boolean
    filenameTemplate: string
  }
  byok: {
    catalogVersion: number
    providers: ModelProviderConfig[]
    slots: Record<SlotKey, { providerId: string; model: string }>
    debateMaxRounds: 2 | 3
    swarmTokenBudget: number
    interviewTokenBudget: number
  }
  sources: {
    rssCatalogVersion?: number
    networkMode: NetworkMode
    enabledAdapters: Record<string, boolean>
    enabledPlatforms: Record<SourcePlatformKey, boolean>
    refreshIntervalMin: 0 | 30 | 60
    externalRsshubUrl: string
    cnRssPresets: RssPreset[]
    globalRssPresets: GlobalRssPreset[]
    customRssUrls: string[]
    disabledCustomRssUrls: string[]
    mutedKeywords: string[]
    boostKeywords: string[]
    customProxyUrl: string
    /** 单源路由偏好：key 为适配器 ID 或规范化 RSS URL，缺省 auto。 */
    sourceProxyModes?: Record<string, SourceProxyMode>
    /** 4 套可选专业源包开关（默认全部关闭，且仅在全球全源模式并入同步）。 */
    enabledSourcePacks?: Partial<Record<SourcePackId, boolean>>
    /** 源包内被用户单独禁用的源 ID（adapter id 或 pack feed id）。 */
    disabledPackSources?: string[]
    clusterSensitivity: 'conservative' | 'balanced' | 'sensitive'
  }
  shortcuts: {
    globalCapture: string
  }
  motion: {
    mode: 'system' | 'off'
  }
  desktop: {
    closeBehavior: 'tray' | 'quit'
    trayHintShown: boolean
    launchAtLogin: boolean
    startHiddenInTray: boolean
  }
  updates: {
    autoCheckOnStartup: boolean
    includePrerelease: boolean
  }
  storage: {
    retentionDays: 0 | 7 | 14 | 30 | 90
    offlineMediaLimitMb: 100 | 200 | 500
  }
  navigation: NavigationSettings
  sessionMemory: {
    lastView: ViewId
    lastCustomTopicId?: string
    lastDomain: CategoryFilter
    lastSidebarCollapsed: boolean
    lastRightRailCollapsed: boolean
  }
}

export type ReadingPreset = {
  id: ReadingPresetId
  label: string
  subtitle: string
  patch: Pick<
    SettingsV1['appearance'],
    'sansFont' | 'serifFont' | 'fontScale' | 'bodyLeading' | 'measureCh' | 'density'
  >
}

export const READING_PRESETS: ReadingPreset[] = [
  {
    id: 'deep-reading',
    get label() { return tr('settings.longAndIntensiveReading') },
    get subtitle() { return tr('settings.serifMix108Stretch') },
    patch: {
      sansFont: 'inter',
      serifFont: 'newsreader',
      fontScale: 1.08,
      bodyLeading: 1.85,
      measureCh: 66,
      density: 'relaxed',
    },
  },
  {
    id: 'high-density',
    get label() { return tr('settings.highDensityScanning') },
    get subtitle() { return tr('settings.swissSansSerif92Compact') },
    patch: {
      sansFont: 'inter',
      serifFont: 'same-as-sans',
      fontScale: 0.92,
      bodyLeading: 1.6,
      measureCh: 72,
      density: 'compact',
    },
  },
  {
    id: 'presentation',
    get label() { return tr('settings.projectionPresentation') },
    get subtitle() { return tr('settings.mixedSerifs118LargeCharacters') },
    patch: {
      sansFont: 'inter',
      serifFont: 'newsreader',
      fontScale: 1.18,
      bodyLeading: 1.7,
      measureCh: 60,
      density: 'relaxed',
    },
  },
]

export const SETTINGS_SECTIONS: Array<{ id: SettingsSectionId; label: string }> = [
  { id: 'appearance', get label() { return tr('section.appearance') } },
  { id: 'reading', get label() { return tr('section.reading') } },
  { id: 'byok', get label() { return tr('section.byok') } },
  { id: 'sources', get label() { return tr('section.sources') } },
  { id: 'automation', get label() { return tr('section.automation') } },
  { id: 'agent', get label() { return tr('section.agent') } },
  { id: 'shortcuts', get label() { return tr('section.shortcuts') } },
  { id: 'diagnostics', get label() { return tr('section.diagnostics') } },
]

export const DEFAULT_CAPTURE_SHORTCUT = 'CommandOrControl+Shift+G'

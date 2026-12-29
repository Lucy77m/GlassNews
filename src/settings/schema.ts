import type { DeskPaperId } from './desk-paper'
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
import type { SourcePackId } from '@/contracts/desktop-source-packs'
import type { SiyuanVaultSettings } from '@/contracts/dossier'
import type { InterestRule } from '@/contracts/r35'
import type { BroadsheetTtsSettings, KeymapSettings, SearchProviderSettings } from '@/contracts/r20'
import type {
  BriefingScheduleSlot,
  EmbeddingRerankSettings,
  LocalSyncSettings,
  SmtpSettings,
} from '@/contracts/r21'
import type {
  BackupSettings,
  ReaderFontFamily,
  ReaderMeasure,
} from '@/contracts/r23'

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

export { ALL_ADAPTER_CATALOG, CN_ADAPTER_CATALOG, GLOBAL_ADAPTER_CATALOG } from '../contracts/desktop-adapter-catalog'
export type { AdapterCatalogItem, CNAdapterCatalogItem } from '../contracts/desktop-adapter-catalog'

export type { GlobalRssPreset } from '../contracts/desktop-rss-catalog'
import type { GlobalRssPreset } from '../contracts/desktop-rss-catalog'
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
  personalTracks?: import('../contracts/progress').PersonalTrack[]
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
    /** 跟随系统深浅色自动切换：分别记住亮色和暗色纸面，暗色默认暖炭黑墨（默认关闭）。 */
    followSystemDark?: boolean
    /** 跟随系统亮色时使用的亮色纸面（默认 studio-white，不含 charcoal-ink）。 */
    preferredLightTheme?: Exclude<PaperThemeId, 'charcoal-ink'>
    paperTheme: PaperThemeId
    deskPaper?: DeskPaperId
    deskLightPaper?: DeskPaperId
    deskNightPaper?: DeskPaperId
    sansFont: 'inter' | 'system-sans'
    serifFont: 'newsreader' | 'system-serif' | 'same-as-sans'
    fontScale: 0.92 | 1 | 1.08 | 1.18
    bodyLeading: 1.6 | 1.7 | 1.85
    measureCh: 60 | 66 | 72
    density: 'compact' | 'standard' | 'relaxed'
    sidebarDefault: 'expanded' | 'collapsed' | 'remember'
    rightRailDefault: 'expanded' | 'collapsed' | 'remember'
    startupView: 'realtime' | 'last'
    /** R20：65/35 分栏比例（26–45，默认 35）；未设置时严格按 35% 渲染。 */
    splitRailPercent?: number
    /** R24：界面缩放百分比（90–130，步进 5，默认 100）；主进程按窗口宽度动态钳制，避免横向溢出。 */
    uiScale?: number
    /** R24：动效强度（system 跟随系统 prefers-reduced-motion / reduce 强制减弱 / full 始终完整），默认 system。 */
    motion?: 'system' | 'reduce' | 'full'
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
    /** R21：24h 多时段出版档位（晨报 / 周报，默认空数组 = 仅沿用 scheduleTime 单点）。 */
    scheduleSlots?: BriefingScheduleSlot[]
    /** R21：可选 SMTP 邮件投递配置（密码仅存 safeStorage `smtp-secret:default`）。 */
    smtp?: SmtpSettings
  }
  /** R21：Local-First 跨设备同步设置（凭据/口令仅存 safeStorage）。 */
  sync?: LocalSyncSettings
  vault: {
    directory: string
    layout: 'subfolders' | 'flat'
    articlesDir: string
    briefingsDir: string
    topicsDir: string
    /** R19：选题单导出子目录名（默认 Dossiers）。 */
    dossiersDir?: string
    /** R19：思源笔记可选本机回环直推配置（默认关闭，Token 独立存 safeStorage）。 */
    siyuan?: SiyuanVaultSettings
    conflictPolicy: 'update-owned' | 'suffix'
    includeBodyInExport: boolean
    includeTranslationInExport: boolean
  }
  reading: {
    preferEditorialOverHotboard?: boolean
    defaultLens: 'dual' | 'cn' | 'en' | 'facts'
    liveWireSort: Sort
    defaultDomain: CategoryFilter | 'last'
    swarmStepHour: 6 | 12
    autoWebViewOnFallback: boolean
    /** R17 实时热点头版默认：概览（五件事，默认）或直接精读。旧设置缺省按 overview 处理。 */
    frontPageDefault?: 'overview' | 'article'
    /** R18：在实时信息流中隐藏未证实传闻（默认 false，标徽仍可见）。 */
    hideUnverifiedRumorsInWire?: boolean
    /** R29：AI 圈是否纳入泛 AI 讨论（默认 false，仅默认展示硬核核心 AI）。 */
    calmMode?: boolean
    /** R34：是否在每日快报顶部显示今日高亮回顾轻入口（默认 true）。 */
    showDailyReviewInBriefing?: boolean
    customSiteSelectors?: Record<string, string>
    aiCircleIncludeBroadMentions?: boolean
    /** R18：在来源比较中自动折叠转载稿（默认 true）。 */
    collapseSyndicatedReprints?: boolean
    /** R18：用户一键“不再显示类似”隐藏的事件 ID 列表（本地可恢复）。 */
    hiddenTopicIds?: string[]
    /** R35：在实时热点中单独恢复、不再受静音规则影响的话题 ID（最近 200 条），默认空。 */
    restoredTopicIds?: string[]
    /** R35：用户明确点选的「想多看 / 少看」，最多 200 条，默认空；只调整实时热点的顺序。 */
    interests?: InterestRule[]
    interestsPaused?: boolean
    /** R30：按热点分类记录被移出的专题 ID（最近300条），默认空。 */
    categoryExclusions?: Record<string, string[]>
    /** R20：Spotlight 关心词列表（纯视觉轻标，不改变高亮偏移）。 */
    spotlightKeywords?: string[]
    /** R20：大报语音听读设置（默认 system 本机语音，云端/本地 TTS 需显式配置）。 */
    tts?: BroadsheetTtsSettings
    /** R23：本地记录最近阅读历史（默认 true；阅读历史绝不进入备份）。 */
    recordHistory?: boolean
    /** R23：Vault / 思源 / 大报 HTML / Webhook 导出附带 glassnews:// 回跳链（默认 true；公众号安全 HTML 永不附带）。 */
    includeDeepLinkInExports?: boolean
    /** R23：首页场景快配条是否已被用户跳过或永久关闭（默认 false）。 */
    onboardingDismissed?: boolean
    /** R23：精读正文字体风格热切（默认 serif）。 */
    readerFontFamily?: ReaderFontFamily
    /** R23：精读正文栏宽热切（默认 standard）。 */
    readerMeasure?: ReaderMeasure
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
    /** R19：选题单可选 AI 起纲/事实核查 Token 硬预算（默认 6000）。 */
    dossierTokenBudget?: number
    /** R20：情报副驾驶可选 BYOK/Ollama 追问 Token 硬预算（默认 6000）。 */
    copilotTokenBudget?: number
    /** R22：外部评论观点提炼可选 AI Token 硬预算（默认 4000）。 */
    commentSynthesisTokenBudget?: number
    /** R21：可选语义向量重排（默认关闭，仅边界对触发）。 */
    embeddingRerank?: EmbeddingRerankSettings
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
    /** R18：用户手动降权的高转载/低质信息源 key 列表（本地可恢复）。 */
    downweightedSources?: string[]
    /** R30：稳定来源键；不混用 R18 旧降权资料。 */
    demotedSources?: string[]
    mutedSources?: string[]
    /** R20：主题搜索源提供方设置（API Key 仅存 safeStorage，不在此处）。 */
    searchProviders?: SearchProviderSettings
    clusterSensitivity: 'conservative' | 'balanced' | 'sensitive'
  }
  shortcuts: {
    globalCapture: string
    /** R20：9 项高频热键自定义映射（未设置项使用默认键位）。 */
    keymap?: KeymapSettings
  }
  motion: {
    mode: 'system' | 'off'
  }
  desktop: {
    lowLoadMode?: boolean
    closeBehavior: 'tray' | 'quit'
    trayHintShown: boolean
    launchAtLogin: boolean
    startHiddenInTray: boolean
    /** Windows 托盘恢复自动同步时使用上一档；旧设置无值时使用默认间隔。 */
    trayResumeIntervalMin?: 30 | 60
    /** R23：非便携安装版是否注册 glassnews:// 协议处理器（默认 true；便携版恒不注册）。 */
    enableProtocolHandler?: boolean
    /** R37：可选本机回环剪藏接收端（默认关闭；配对 Token 仅存 safeStorage，不在此处）。 */
    clipperBridge?: { enabled: boolean; port: number }
  }
  /** R23：定时滚动本地自动备份（默认关闭，仅写零密钥 Backup v4）。 */
  backup?: BackupSettings
  updates: {
    autoCheckOnStartup: boolean
    includePrerelease: boolean
  }
  maintenance?: { autoRetention?: { enabled: boolean; keepDays: number } }
  stability?: { crashRecovery?: boolean }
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

import type { FeedSubscription, SourceAdapterStatus } from '@/contracts/backend'
import type { Platform, TopicCategory } from '@/contracts/glassnews'
import {
  CN_ADAPTER_CATALOG,
  GLOBAL_ADAPTER_CATALOG,
  type AdapterCatalogItem,
  type DesktopSettingsV1,
  type NavigationSettings,
} from '@/settings/schema'
import { resolveBuiltInCategoryOrder } from './category-preferences'
import { SOURCE_PACKS } from '@/contracts/desktop-source-packs'
import { getSourceCapabilitiesByUrl, type SourceCapability } from '@/contracts/desktop-source-directory'

export type ChannelCategory = Exclude<TopicCategory, 'all'>
export type ChannelRegion = 'cn' | 'global'
export type ChannelKind = 'hotboard' | 'media' | 'custom_rss'

export type ChannelEntryStatus = {
  lastError?: string | null
  lastSuccessAt?: string | null
  itemCount?: number
  lastSyncedAt?: string | null
  consecutiveFailures?: number
}

export type ChannelEntry = {
  /** 稳定键：`adapter:<platform>` / `rss:<label>` / `rss:<url>`，用于置顶与拖拽排序。 */
  key: string
  id: Platform
  label: string
  media?: string
  category: ChannelCategory
  /** 国内直连源 vs 全球全源追加源，报摊「全部/国内/海外」按此切换。 */
  region: ChannelRegion
  kind: ChannelKind
  /** 仅有真实 RSS 地址的频道（预设与自定义订阅）可单源刷新。 */
  feedUrl?: string
  feedId?: string
  /** 18px 首字徽章文案（1–2 字符），替代满屏绿点。 */
  badgeText: string
  hasError: boolean
  status?: ChannelEntryStatus
  lastUpdatedAt?: string | null
  itemCount: number
  /** 来自可选专业源包时的源包 ID。 */
  packId?: string
  /** R22 能力微标：公开评论 / 播客音频 / 纯净全文 / 官方发布。 */
  capabilities?: SourceCapability[]
}

export type ChannelGroup = {
  category: ChannelCategory
  channels: ChannelEntry[]
}

/** 首次升级预置顶的 6 个高频国内源（按当前已启用源过滤后再落盘）。 */
export const DEFAULT_PINNED_CHANNEL_KEYS = [
  'adapter:aibase',
  'adapter:zhihu',
  'adapter:cls',
  'adapter:ithome',
  'adapter:kr36',
  'adapter:thepaper',
]

export function adapterChannelKey(platform: Platform): string {
  return `adapter:${platform}`
}

export function rssChannelKey(labelOrUrl: string): string {
  return `rss:${labelOrUrl}`
}

/** 首字徽章：纯英文多词取词首字母，含中文取首个字符。 */
export function channelBadgeText(label: string): string {
  const trimmed = label.trim()
  if (!trimmed) return '·'
  const tokens = trimmed.split(/\s+/)
  const first = tokens[0] ?? ''
  const leading = first.match(/^[A-Za-z0-9]{1,2}/)
  if (leading && /^[A-Za-z0-9]/.test(first)) {
    const isAsciiWord = /^[A-Za-z0-9]+$/.test(first)
    if (isAsciiWord && tokens.length > 1 && /^[A-Za-z]/.test(tokens[1] ?? '')) {
      return (first[0] + tokens[1][0]).toUpperCase()
    }
    return leading[0].toUpperCase()
  }
  return Array.from(trimmed.replace(/\s+/g, '')).slice(0, 1).join('') || '·'
}

function entryFromAdapter(adapter: AdapterCatalogItem, status?: SourceAdapterStatus): ChannelEntry {
  const region: ChannelRegion = adapter.networkTier === 'global' ? 'global' : 'cn'
  return {
    key: adapterChannelKey(adapter.id),
    id: adapter.id,
    label: adapter.label,
    category: adapter.defaultCategory,
    region,
    kind: adapter.hasFullText ? 'media' : 'hotboard',
    badgeText: channelBadgeText(adapter.label),
    hasError: Boolean(status?.lastError),
    status,
    lastUpdatedAt: status?.lastSuccessAt ?? status?.lastSyncedAt ?? null,
    itemCount: status?.itemCount ?? 0,
    ...(adapter.hasFullText ? { capabilities: ['fulltext' as SourceCapability] } : {}),
  }
}

function entryFromPreset(
  preset: { label: string; url: string; category?: ChannelCategory },
  region: ChannelRegion,
  feed: FeedSubscription | undefined,
): ChannelEntry {
  const category = preset.category ?? (region === 'global' ? 'hot' : 'tech')
  const status: ChannelEntryStatus | undefined = feed && {
    ...feed,
    lastSuccessAt: feed.lastSuccessAt,
    lastSyncedAt: feed.lastSyncedAt,
  }
  const capabilityList = getSourceCapabilitiesByUrl(preset.url)
  return {
    key: rssChannelKey(preset.label),
    id: 'rss',
    label: preset.label,
    media: preset.label,
    category,
    region,
    kind: 'media',
    feedId: feed?.id,
    feedUrl: preset.url,
    badgeText: channelBadgeText(preset.label),
    hasError: Boolean(feed?.lastError),
    status,
    lastUpdatedAt: feed?.lastSyncedAt ?? null,
    itemCount: feed?.itemCount ?? 0,
    ...(capabilityList.length > 0 ? { capabilities: capabilityList } : {}),
  }
}

function entryFromCustomRss(url: string, feed: FeedSubscription | undefined): ChannelEntry {
  let label = url
  let hostname = url
  try {
    hostname = new URL(url).hostname
    label = hostname.replace(/^www\./, '')
  } catch {
    label = url.replace(/^https?:\/\//, '').split('/')[0] || url
  }
  const status: ChannelEntryStatus | undefined = feed && {
    ...feed,
    lastSuccessAt: feed.lastSuccessAt,
    lastSyncedAt: feed.lastSyncedAt,
  }
  const capabilityList = getSourceCapabilitiesByUrl(url)
  return {
    key: rssChannelKey(url),
    id: 'rss',
    label,
    media: feed?.title || hostname,
    category: 'hot',
    region: 'cn',
    kind: 'custom_rss',
    feedId: feed?.id,
    feedUrl: url,
    badgeText: channelBadgeText(label),
    hasError: Boolean(feed?.lastError),
    status,
    lastUpdatedAt: feed?.lastSyncedAt ?? null,
    itemCount: feed?.itemCount ?? 0,
    ...(capabilityList.length > 0 ? { capabilities: capabilityList } : {}),
  }
}

export type ChannelDirectoryModel = {
  /** 按分类分组的已启用频道（不含自定义订阅）。 */
  groups: ChannelGroup[]
  /** 内置公开频道。自定义订阅单独成组。 */
  entries: ChannelEntry[]
  /** 置顶频道（按用户排序，已自动剔除失效键）。 */
  pinned: ChannelEntry[]
  /** 用户自填 RSS，独立成「我的订阅」。 */
  customSubscriptions: ChannelEntry[]
}

export function buildChannelDirectory(
  settings: DesktopSettingsV1,
  adapterStatuses: SourceAdapterStatus[],
  feeds: FeedSubscription[] = [],
  query = '',
): ChannelDirectoryModel {
  const { sources } = settings
  const global = sources.networkMode === 'global'
  const adapters = global ? [...CN_ADAPTER_CATALOG, ...GLOBAL_ADAPTER_CATALOG] : CN_ADAPTER_CATALOG

  const adapterEntries = adapters
    .filter((adapter) => sources.enabledAdapters[adapter.id] ?? adapter.defaultEnabled)
    .map((adapter) => entryFromAdapter(
      adapter,
      adapterStatuses.find((status) => status.adapterId === adapter.id),
    ))

  const presets = [
    ...sources.cnRssPresets.map((preset) => ({ ...preset, region: 'cn' as ChannelRegion })),
    ...(global
      ? sources.globalRssPresets.map((preset) => ({ ...preset, region: 'global' as ChannelRegion }))
      : []),
  ].filter((preset) => preset.enabled)

  const feedByUrl = new Map(feeds.map((item) => [item.url, item]))
  const presetEntries: ChannelEntry[] = []
  for (const preset of presets) {
    if (presetEntries.some((entry) => entry.media === preset.label)) continue
    presetEntries.push(entryFromPreset(
      preset,
      preset.region,
      feedByUrl.get(preset.url),
    ))
  }

  const customSubscriptions = [...new Set(sources.customRssUrls.map((url) => url.trim()).filter(Boolean))]
    .map((url) => entryFromCustomRss(url, feeds.find((item) => item.url === url)))

  const enabledPacks = SOURCE_PACKS.filter(
    (pack) => sources.enabledSourcePacks?.[pack.id] === true && (global || pack.networkMode === 'cn-direct'),
  )
  const disabledPackSources = new Set(sources.disabledPackSources ?? [])
  const packAdapterEntries: ChannelEntry[] = enabledPacks.flatMap((pack) =>
    pack.adapters
      .filter((spec) => !disabledPackSources.has(spec.id))
      .map((spec) => {
        const catalogItem: AdapterCatalogItem = {
          id: spec.id,
          label: spec.label,
          networkTier: pack.networkMode,
          defaultCategory: spec.category,
          defaultEnabled: false,
          hasFullText: spec.hasFullText,
        }
        return {
          ...entryFromAdapter(catalogItem, adapterStatuses.find((status) => status.adapterId === spec.id)),
          packId: pack.id,
        }
      }))
  const packPresetEntries: ChannelEntry[] = enabledPacks.flatMap((pack) =>
    pack.feeds
      .filter((feed) => !disabledPackSources.has(feed.id))
      .filter((feed) => !presetEntries.some((entry) => entry.feedUrl === feed.url))
      .map((feed) => ({
        ...entryFromPreset(feed, pack.networkMode === 'global' ? 'global' : 'cn', feeds.find((item) => item.url === feed.url)),
        packId: pack.id,
      })))

  const entries = [...adapterEntries, ...packAdapterEntries, ...presetEntries, ...packPresetEntries]
  const keyword = query.trim().toLowerCase()
  const matches = (entry: ChannelEntry) =>
    !keyword || entry.label.toLowerCase().includes(keyword) || entry.id.includes(keyword)
  const ordered = resolveBuiltInCategoryOrder(settings.navigation)

  const groups = ordered
    .map((category) => ({
      category,
      channels: entries.filter((channel) => channel.category === category && matches(channel)),
    }))
    .filter((group) => group.channels.length > 0)

  return {
    groups,
    entries,
    pinned: resolvePinnedChannels([...entries, ...customSubscriptions], settings.navigation.pinnedChannels),
    customSubscriptions,
  }
}

/** 兼容旧调用：只要按分类分组的频道。 */
export function buildGroupedChannelDirectory(
  settings: DesktopSettingsV1,
  adapterStatuses: SourceAdapterStatus[],
  feeds: FeedSubscription[] = [],
  query = '',
): ChannelGroup[] {
  return buildChannelDirectory(settings, adapterStatuses, feeds, query).groups
}

export function resolvePinnedChannels(entries: ChannelEntry[], pinnedKeys: string[]): ChannelEntry[] {
  const byKey = new Map(entries.map((entry) => [entry.key, entry]))
  return pinnedKeys.flatMap((key) => {
    const entry = byKey.get(key)
    return entry ? [entry] : []
  })
}

/**
 * 首次升级预置顶：只在 `pinnedChannelsSeeded !== true` 时执行一次。
 * 用户清空置顶后写回 `pinnedChannelsSeeded: true`，永久不再回灌。
 */
export function seedPinnedChannels(
  navigation: NavigationSettings,
  enabledKeys: string[],
): NavigationSettings {
  if (navigation.pinnedChannelsSeeded === true) return navigation
  const enabled = new Set(enabledKeys)
  const candidates = navigation.pinnedChannels.length
    ? navigation.pinnedChannels
    : DEFAULT_PINNED_CHANNEL_KEYS
  return {
    ...navigation,
    pinnedChannels: candidates.filter((key) => enabled.has(key)),
    pinnedChannelsSeeded: true,
  }
}

export function togglePinnedChannel(navigation: NavigationSettings, key: string): NavigationSettings {
  const exists = navigation.pinnedChannels.includes(key)
  return {
    ...navigation,
    pinnedChannels: exists
      ? navigation.pinnedChannels.filter((item) => item !== key)
      : [...navigation.pinnedChannels, key].slice(-30),
    pinnedChannelsSeeded: true,
  }
}

/** 置顶区拖拽排序（仅同组内），用于左栏与报摊卡片墙。 */
export function reorderPinnedChannels(
  navigation: NavigationSettings,
  key: string,
  targetKey?: string,
  edge: 'before' | 'after' = 'after',
): NavigationSettings {
  if (key === targetKey || !navigation.pinnedChannels.includes(key)) return navigation
  const rest = navigation.pinnedChannels.filter((item) => item !== key)
  if (!targetKey) {
    return { ...navigation, pinnedChannels: [...rest, key], pinnedChannelsSeeded: true }
  }
  const index = rest.indexOf(targetKey)
  if (index < 0) return navigation
  const next = [...rest]
  next.splice(index + Number(edge === 'after'), 0, key)
  return { ...navigation, pinnedChannels: next, pinnedChannelsSeeded: true }
}

export type NewsstandFilter = 'pinned' | 'all' | ChannelCategory | 'mine'
export type NewsstandRegion = 'all' | ChannelRegion

/**
 * 左栏手风琴的默认展开口径：总览态全部收起；单源精读态只展开当前频道所在分类；
 * 关键词检索时交给组件临时全展开。
 */
export function resolveChannelAccordion(input: {
  mode: 'overview' | 'reader'
  activeCategory?: ChannelCategory
  searching?: boolean
}): ChannelCategory[] {
  if (input.searching || input.mode === 'overview' || !input.activeCategory) return []
  return [input.activeCategory]
}

/** All enabled sources across built-ins and subscriptions; pins are references, not extra sources. */
export function enabledNewsstandEntries(model: ChannelDirectoryModel): ChannelEntry[] {
  return [...new Map([...model.entries, ...model.customSubscriptions].map(entry => [entry.key, entry])).values()]
}

export function filterNewsstandChannels(
  model: ChannelDirectoryModel,
  filter: NewsstandFilter,
  region: NewsstandRegion = 'all',
): ChannelEntry[] {
  const byRegion = (entry: ChannelEntry) => region === 'all' || entry.region === region
  if (filter === 'mine') return model.customSubscriptions.filter(byRegion)
  if (filter === 'pinned') {
    // 置顶优先展示全部（不受区域切换影响会与用户预期冲突），因此同样遵守区域口径。
    return model.pinned.filter(byRegion)
  }
  const pool = filter === 'all' ? enabledNewsstandEntries(model) : model.entries.filter((entry) => entry.category === filter)
  return pool.filter(byRegion)
}

// A search or newsstand deep link names a specific article. Never substitute
// the first available feed or its leading story if the anchor has disappeared.
export function resolveActiveChannel(
  directory: ChannelDirectoryModel,
  target?: { channelKey?: string; platform?: Platform; sourceLabel?: string; sourceUrl?: string } | null,
) {
  const channels = [...directory.entries, ...directory.customSubscriptions]
  const byKey = channels.find((entry) => entry.key === target?.channelKey)
  if (byKey || (target?.channelKey && target.sourceUrl)) return byKey
  const match = channels.find((entry) =>
    entry.id === (target?.platform ?? 'cls') && entry.media === target?.sourceLabel,
  ) ?? channels.find((entry) => entry.id === target?.platform && !entry.media)
  return match ?? (target?.sourceUrl ? undefined : channels[0])
}

export function resolveChannelArticle<T extends { url: string }>(
  items: T[], visible: T[], selectedUrl: string | null, initialUrl?: string,
) {
  const missingTarget = Boolean(initialUrl && selectedUrl === initialUrl &&
    !items.some((item) => item.url === initialUrl))
  const selectedSource = missingTarget ? null :
    visible.find((item) => item.url === selectedUrl) ?? visible[0] ?? null
  return { selectedSource, missingTarget }
}

import type { BackendSyncAllOptions } from './backend'
import type { NetworkMode, TopicCategory } from './glassnews'
import { DEFAULT_CN_RSS_PRESETS, DEFAULT_GLOBAL_RSS_PRESETS } from './desktop-rss-catalog'
import { SOURCE_PACKS, isPackSourceDisabled } from './desktop-source-packs'
import { ALL_ADAPTER_CATALOG } from './desktop-adapter-catalog'

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}
function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function extractEnabledRssPresets(raw: unknown): Array<{
  url: string
  label?: string
  category?: Exclude<TopicCategory, 'all'>
}> {
  if (!Array.isArray(raw)) return []
  const result: Array<{ url: string; label?: string; category?: Exclude<TopicCategory, 'all'> }> = []
  for (const item of raw) {
    const rec = asRecord(item)
    if (rec.enabled !== true || typeof rec.url !== 'string' || !rec.url.trim()) continue
    result.push({
      url: rec.url.trim(),
      ...(typeof rec.label === 'string' && rec.label.trim() ? { label: rec.label.trim() } : {}),
      ...(typeof rec.category === 'string' && rec.category !== 'all'
        ? { category: rec.category as Exclude<TopicCategory, 'all'> }
        : {}),
    })
  }
  return result
}

export function buildSyncAllOptionsFromSettings(rawSettings: unknown): BackendSyncAllOptions {
  const root = asRecord(rawSettings)
  const sources = asRecord(root.sources)
  const networkMode: NetworkMode = sources.networkMode === 'global' ? 'global' : 'cn-direct'
  const enabledAdaptersObj = asRecord(sources.enabledAdapters)
  const enabledAdapterIds = ALL_ADAPTER_CATALOG.filter((item) =>
    (networkMode === 'global' || item.networkTier === 'cn-direct') &&
    (sources.enabledAdapters == null ? item.defaultEnabled : enabledAdaptersObj[item.id] === true))
    .map((item) => item.id)
  const cnRssFeeds = extractEnabledRssPresets(sources.cnRssPresets ?? DEFAULT_CN_RSS_PRESETS)
  const globalRssFeeds = networkMode === 'global' ? extractEnabledRssPresets(sources.globalRssPresets ?? DEFAULT_GLOBAL_RSS_PRESETS) : []
  const disabledRss = new Set(Array.isArray(sources.disabledCustomRssUrls) ? sources.disabledCustomRssUrls : [])
  const customRssUrls = Array.isArray(sources.customRssUrls)
    ? sources.customRssUrls.filter((u): u is string => typeof u === 'string' && Boolean(u.trim()) && !disabledRss.has(u))
    : []
  // R15/R22 可选专业源包：默认全部关闭；cn-direct 源包两种网络模式下启用即生效，global 源包仅全球全源模式并入；绝不静默改写网络模式。
  const enabledPacks = asRecord(sources.enabledSourcePacks)
  const disabledPackSources = Array.isArray(sources.disabledPackSources)
    ? sources.disabledPackSources.filter((id): id is string => typeof id === 'string')
    : []
  const enabledAdapterIdSet = new Set(enabledAdapterIds)
  for (const pack of SOURCE_PACKS) {
    if (enabledPacks[pack.id] !== true) continue
    if (pack.networkMode === 'global' && networkMode !== 'global') continue
    for (const adapter of pack.adapters) {
      if (isPackSourceDisabled(disabledPackSources, adapter.id)) continue
      if (!enabledAdapterIdSet.has(adapter.id)) {
        enabledAdapterIdSet.add(adapter.id)
        enabledAdapterIds.push(adapter.id)
      }
    }
    const targetFeeds = pack.networkMode === 'cn-direct' ? cnRssFeeds : globalRssFeeds
    for (const feed of pack.feeds) {
      if (isPackSourceDisabled(disabledPackSources, feed.id)) continue
      if (targetFeeds.some((item) => item.url === feed.url)) continue
      targetFeeds.push({ url: feed.url, label: feed.label, category: feed.category })
    }
  }
  return {
    networkMode,
    clusterSensitivity: sources.clusterSensitivity === 'conservative' || sources.clusterSensitivity === 'sensitive' ? sources.clusterSensitivity : 'balanced',
    enabledAdapterIds,
    ...(cnRssFeeds.length > 0 ? { cnRssFeeds } : {}),
    ...(globalRssFeeds.length > 0 ? { globalRssFeeds } : {}),
    customRssUrls,
    mutedKeywords: strings(sources.mutedKeywords),
    boostKeywords: strings(sources.boostKeywords),
    sourceRouting: {
      customProxyUrl: typeof sources.customProxyUrl === 'string' ? sources.customProxyUrl : '',
      sourceProxyModes: Object.fromEntries(
        Object.entries(asRecord(sources.sourceProxyModes)).filter((entry): entry is [string, 'auto' | 'direct' | 'proxy'] =>
          entry[1] === 'auto' || entry[1] === 'direct' || entry[1] === 'proxy'),
      ),
    },
  }
}


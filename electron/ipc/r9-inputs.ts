import type { Platform, TopicCategory } from '../../src/contracts/glassnews'
import type { ReclusterRecentOptions, SourceHealthProbeRequest } from '../../src/contracts/r9'
import { SOURCE_PACK_IDS, type SourcePackId } from '../../src/contracts/desktop-source-packs'
import { listRegisteredAdapters } from '../backend/sources/desktop-registry'
import { safeImageUrl } from '../backend/image-proxy'
import { asRecord } from '../desktop-settings'

const adapterIds = new Set<string>(listRegisteredAdapters().map((adapter) => adapter.id))
const categories = new Set<string>(['hot', 'tech', 'finance', 'society', 'culture', 'sports', 'ai'])
const packIds = new Set<string>(SOURCE_PACK_IDS)

function sanitizeEnabledPacks(value: unknown): Partial<Record<SourcePackId, boolean>> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const out: Partial<Record<SourcePackId, boolean>> = {}
  for (const [key, flag] of Object.entries(value as Record<string, unknown>)) {
    if (packIds.has(key) && typeof flag === 'boolean') out[key as SourcePackId] = flag
  }
  return Object.keys(out).length > 0 ? out : undefined
}

function safeUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 2048) return undefined
  try {
    safeImageUrl(value)
    return value
  } catch {
    return undefined
  }
}

export function sanitizeSourceProbe(input: unknown): SourceHealthProbeRequest {
  const raw = asRecord(input)
  const feedList = (value: unknown): SourceHealthProbeRequest['cnRssFeeds'] =>
    Array.isArray(value) ? value.slice(0, 80).flatMap((candidate) => {
      const feed = asRecord(candidate)
      const url = safeUrl(feed.url)
      if (!url) return []
      const category = typeof feed.category === 'string' && categories.has(feed.category)
        ? feed.category as Exclude<TopicCategory, 'all'> : undefined
      return [{
        url, category,
        id: typeof feed.id === 'string' ? feed.id.slice(0, 128) : undefined,
        label: typeof feed.label === 'string' ? feed.label.slice(0, 128) : undefined,
      }]
    }) : undefined
  return {
    scope: raw.scope === 'single' || raw.scope === 'failed-only' ? raw.scope : 'enabled',
    bypassCooldown: raw.bypassCooldown === true,
    networkMode: raw.networkMode === 'global' ? 'global' : 'cn-direct',
    targetType: raw.targetType === 'adapter' || raw.targetType === 'rss' ? raw.targetType : undefined,
    adapterId: typeof raw.adapterId === 'string' && adapterIds.has(raw.adapterId) ? raw.adapterId as Platform : undefined,
    feedUrl: safeUrl(raw.feedUrl),
    enabledAdapterIds: Array.isArray(raw.enabledAdapterIds)
      ? raw.enabledAdapterIds.slice(0, 100).filter((id): id is Platform => typeof id === 'string' && adapterIds.has(id))
      : undefined,
    cnRssFeeds: feedList(raw.cnRssFeeds),
    globalRssFeeds: feedList(raw.globalRssFeeds),
    customRssUrls: Array.isArray(raw.customRssUrls)
      ? raw.customRssUrls.slice(0, 80).map(safeUrl).filter((url): url is string => Boolean(url))
      : undefined,
    enabledSourcePacks: sanitizeEnabledPacks(raw.enabledSourcePacks),
    disabledPackSources: Array.isArray(raw.disabledPackSources)
      ? raw.disabledPackSources.slice(0, 200).filter((id): id is string => typeof id === 'string' && id.length <= 128)
      : undefined,
  }
}

export function sanitizeReclusterOptions(input: unknown): ReclusterRecentOptions {
  const raw = asRecord(input)
  return {
    windowHours: typeof raw.windowHours === 'number' && Number.isFinite(raw.windowHours)
      ? Math.min(72, Math.max(1, Math.floor(raw.windowHours))) : 72,
    clusterSensitivity: raw.clusterSensitivity === 'conservative' || raw.clusterSensitivity === 'sensitive'
      ? raw.clusterSensitivity : 'balanced',
  }
}

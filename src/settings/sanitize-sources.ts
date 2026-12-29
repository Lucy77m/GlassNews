import { DEFAULT_CN_RSS_PRESETS, DEFAULT_GLOBAL_RSS_PRESETS } from '../contracts/desktop-rss-catalog'
import type { SourceProxyMode } from '@/contracts/source-routing'
import { SOURCE_PACKS, SOURCE_PACK_IDS, allPackSourceIds } from '@/contracts/desktop-source-packs'
import { sanitizeCurationSourceKeys } from '@/core/personal-curation-key-pure'
import { ALL_ADAPTER_CATALOG, type GlobalRssPreset, type DesktopSettingsV1 as SettingsV1, type SourcePlatformKey } from './schema'
import { sanitizeSearchProviderSettings } from './sanitize-preferences'
import { RSS_CATALOG_VERSION, RETIRED_RSS_PRESETS, DEFAULT_SETTINGS } from './constants'
import { asRecord, pickOne, isValidHttpUrl, isValidProxyUrl } from './settings-values'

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
export function sanitizeSources(root: Record<string, unknown>): SettingsV1['sources'] {
  const sources = asRecord(root.sources)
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

  return {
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
    demotedSources: sanitizeCurationSourceKeys(sources.demotedSources),
    mutedSources: sanitizeCurationSourceKeys(sources.mutedSources),
    searchProviders: sanitizeSearchProviderSettings(sources.searchProviders),
    clusterSensitivity: pickOne(
      sources.clusterSensitivity,
      ['conservative', 'balanced', 'sensitive'] as const,
      DEFAULT_SETTINGS.sources.clusterSensitivity,
    ),
  }
}

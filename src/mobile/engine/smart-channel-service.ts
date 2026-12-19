/**
 * Stage A4 — Smart channels: user-defined rule channels over the local aggregated topic stream.
 * Zero-AI: purely deterministic keyword/category/platform/heat/rumor matching via shared core.
 */
import {
  filterSmartChannelCandidates,
  normalizeSmartChannelRumorFilter,
  type SmartChannelCandidate,
  type SmartChannelRuleInput,
  type SmartChannelRumorFilter,
} from '@/core'
import type {
  MobileRepository,
  MobileSmartChannelRow,
  MobileTopicRow,
  MobileTopicSourceRow,
  MobileSourceRow,
} from '@/mobile/storage'

export interface MobileSmartChannelInput {
  id?: string
  name: string
  includeKeywords?: string[]
  excludeKeywords?: string[]
  categories?: string[]
  platforms?: string[]
  minHeatIndex?: number
  rumorFilter?: SmartChannelRumorFilter | string
  sortOrder?: number
  enabled?: boolean
}

export interface MobileSmartChannel {
  id: string
  name: string
  includeKeywords: string[]
  excludeKeywords: string[]
  categories: string[]
  platforms: string[]
  minHeatIndex: number
  rumorFilter: SmartChannelRumorFilter
  sortOrder: number
  enabled: boolean
  createdAt: string
  updatedAt: string
}

export interface MobileSmartChannelStreamItem {
  topicId: string
  headline: string
  neutralSummary: string
  category: string
  heatIndex: number
  updatedAt: string
  rumorState: string
  platforms: string[]
  sourceCount: number
}

export interface MobileSmartChannelStreamResult {
  channel: MobileSmartChannel
  items: MobileSmartChannelStreamItem[]
  totalMatched: number
  evaluatedCount: number
  generatedAt: string
}

const MAX_KEYWORDS = 40
const MAX_KEYWORD_LENGTH = 80

function newChannelId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `channel-${crypto.randomUUID()}`
  }
  return `channel-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function parseJsonStringArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((v): v is string => typeof v === 'string')
  } catch {
    return []
  }
}

function normalizeKeywordList(values: unknown): string[] {
  if (!Array.isArray(values)) return []
  const seen = new Set<string>()
  for (const raw of values) {
    if (typeof raw !== 'string') continue
    const clean = raw.trim().slice(0, MAX_KEYWORD_LENGTH)
    if (!clean) continue
    const key = clean.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    if (seen.size >= MAX_KEYWORDS) break
  }
  return Array.from(seen).map((lower) => {
    const original = (values as unknown[]).find(
      (v) => typeof v === 'string' && v.trim().slice(0, MAX_KEYWORD_LENGTH).toLowerCase() === lower,
    )
    return typeof original === 'string' ? original.trim().slice(0, MAX_KEYWORD_LENGTH) : lower
  })
}

function normalizeTokenList(values: unknown): string[] {
  if (!Array.isArray(values)) return []
  const seen = new Set<string>()
  for (const raw of values) {
    if (typeof raw !== 'string') continue
    const clean = raw.trim().toLowerCase().slice(0, 40)
    if (!clean) continue
    seen.add(clean)
    if (seen.size >= 30) break
  }
  return Array.from(seen)
}

function rowToChannel(row: MobileSmartChannelRow): MobileSmartChannel {
  return {
    id: row.id,
    name: row.name,
    includeKeywords: parseJsonStringArray(row.include_keywords_json),
    excludeKeywords: parseJsonStringArray(row.exclude_keywords_json),
    categories: parseJsonStringArray(row.categories_json),
    platforms: parseJsonStringArray(row.platforms_json),
    minHeatIndex: Number.isFinite(Number(row.min_heat_index)) ? Number(row.min_heat_index) : 0,
    rumorFilter: normalizeSmartChannelRumorFilter(row.rumor_filter),
    sortOrder: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : 0,
    enabled: row.enabled === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function smartChannelToRuleInput(channel: MobileSmartChannel): SmartChannelRuleInput {
  return {
    includeKeywords: channel.includeKeywords,
    excludeKeywords: channel.excludeKeywords,
    categories: channel.categories,
    platforms: channel.platforms,
    minHeatIndex: channel.minHeatIndex,
    rumorFilter: channel.rumorFilter,
  }
}

export async function listMobileSmartChannels(repo: MobileRepository): Promise<MobileSmartChannel[]> {
  const rows = await repo.listSmartChannels()
  return rows.map(rowToChannel)
}

export async function getMobileSmartChannel(
  repo: MobileRepository,
  id: string,
): Promise<MobileSmartChannel | null> {
  const row = await repo.getSmartChannel(id)
  return row ? rowToChannel(row) : null
}

export async function saveMobileSmartChannel(
  repo: MobileRepository,
  input: MobileSmartChannelInput,
  nowIso: string = new Date().toISOString(),
): Promise<{ ok: boolean; channel?: MobileSmartChannel; error?: string }> {
  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 80) : ''
  if (!name) return { ok: false, error: 'Smart channel name is required' }
  const id = typeof input.id === 'string' && input.id.trim() ? input.id.trim().slice(0, 120) : newChannelId()
  const prior = input.id ? await repo.getSmartChannel(id) : null
  const includeKeywords = normalizeKeywordList(input.includeKeywords)
  const excludeKeywords = normalizeKeywordList(input.excludeKeywords)
  const categories = normalizeTokenList(input.categories)
  const platforms = normalizeTokenList(input.platforms)
  const minHeatRaw = Number(input.minHeatIndex ?? 0)
  const minHeatIndex = Number.isFinite(minHeatRaw) ? Math.max(0, Math.min(100, Math.round(minHeatRaw))) : 0
  const rumorFilter = normalizeSmartChannelRumorFilter(input.rumorFilter)
  const sortOrderRaw = Number(input.sortOrder ?? prior?.sort_order ?? 0)
  const sortOrder = Number.isFinite(sortOrderRaw) ? Math.round(sortOrderRaw) : 0

  const row: MobileSmartChannelRow = {
    id,
    name,
    include_keywords_json: JSON.stringify(includeKeywords),
    exclude_keywords_json: JSON.stringify(excludeKeywords),
    categories_json: JSON.stringify(categories),
    platforms_json: JSON.stringify(platforms),
    min_heat_index: minHeatIndex,
    rumor_filter: rumorFilter,
    sort_order: sortOrder,
    enabled: input.enabled === undefined ? (prior ? prior.enabled : 1) : input.enabled ? 1 : 0,
    created_at: prior?.created_at ?? nowIso,
    updated_at: nowIso,
  }
  await repo.upsertSmartChannel(row)
  await repo.clearTombstone('smart_channel', id)
  return { ok: true, channel: rowToChannel(row) }
}

export async function deleteMobileSmartChannel(
  repo: MobileRepository,
  id: string,
  nowIso: string = new Date().toISOString(),
): Promise<{ ok: boolean }> {
  const cleanId = typeof id === 'string' ? id.trim() : ''
  if (!cleanId) return { ok: false }
  const existing = await repo.getSmartChannel(cleanId)
  if (!existing) return { ok: true }
  await repo.deleteSmartChannel(cleanId)
  const deviceId = await repo.getOrCreateDeviceId()
  await repo.recordTombstone({
    entity_kind: 'smart_channel',
    entity_id: cleanId,
    deleted_at: nowIso,
    device_id: deviceId,
  })
  return { ok: true }
}

function parseStringArrayJson(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []
  } catch {
    return []
  }
}

function topicToCandidate(
  topic: MobileTopicRow,
  linksByTopic: Map<string, MobileTopicSourceRow[]>,
  sourcesById: Map<string, MobileSourceRow>,
  rumorState: string,
): SmartChannelCandidate & { __topic: MobileTopicRow; __platforms: string[]; __sourceCount: number } {
  const links = linksByTopic.get(topic.id) ?? []
  const sources: Array<{ platform?: string; sourceLabel?: string; title?: string; excerpt?: string }> = []
  const platforms = new Set<string>()
  for (const link of links) {
    const src = sourcesById.get(link.source_id)
    if (!src) continue
    platforms.add(src.platform)
    if (src.source_label) platforms.add(src.source_label)
    sources.push({
      platform: src.platform,
      sourceLabel: src.source_label,
      title: src.title,
      excerpt: src.excerpt,
    })
  }
  const tags = parseStringArrayJson(topic.tags_json)
  return {
    id: topic.id,
    headline: topic.headline,
    neutralSummary: topic.neutral_summary,
    tags,
    category: topic.category,
    isAiRelated: topic.is_ai_related === 1,
    heatIndex: topic.heat_index,
    platforms: Array.from(platforms),
    sources,
    rumorState,
    __topic: topic,
    __platforms: Array.from(platforms),
    __sourceCount: links.length,
  }
}

export async function buildMobileSmartChannelStream(
  repo: MobileRepository,
  channelOrId: string | MobileSmartChannel,
  options: { limit?: number; now?: Date } = {},
): Promise<{ ok: boolean; result?: MobileSmartChannelStreamResult; error?: string }> {
  const channel =
    typeof channelOrId === 'string' ? await getMobileSmartChannel(repo, channelOrId) : channelOrId
  if (!channel) return { ok: false, error: 'Smart channel not found' }
  if (!channel.enabled) {
    return {
      ok: true,
      result: {
        channel,
        items: [],
        totalMatched: 0,
        evaluatedCount: 0,
        generatedAt: (options.now ?? new Date()).toISOString(),
      },
    }
  }

  const [topics, links, sources, rumorStates] = await Promise.all([
    repo.listTopics(),
    repo.listTopicSources(),
    repo.listSources(),
    repo.listTopicRumorStates(),
  ])
  const linksByTopic = new Map<string, MobileTopicSourceRow[]>()
  for (const link of links) {
    const list = linksByTopic.get(link.topic_id)
    if (list) list.push(link)
    else linksByTopic.set(link.topic_id, [link])
  }
  const sourcesById = new Map(sources.map((s) => [s.id, s]))
  const rumorByTopic = new Map(rumorStates.map((r) => [r.topic_id, r.effective_state]))
  const candidates = topics.map((topic) =>
    topicToCandidate(topic, linksByTopic, sourcesById, rumorByTopic.get(topic.id) ?? 'none'),
  )
  const matched = filterSmartChannelCandidates(smartChannelToRuleInput(channel), candidates)
  const limitRaw = Number(options.limit ?? 60)
  const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(200, Math.floor(limitRaw))) : 60
  const items: MobileSmartChannelStreamItem[] = matched
    .slice()
    .sort((a, b) => (b.heatIndex ?? 0) - (a.heatIndex ?? 0) || (b.id ?? '').localeCompare(a.id ?? ''))
    .slice(0, limit)
    .map((candidate) => ({
      topicId: candidate.id ?? '',
      headline: candidate.headline,
      neutralSummary: candidate.neutralSummary ?? '',
      category: candidate.category ?? '',
      heatIndex: Number(candidate.heatIndex ?? 0),
      updatedAt: candidate.__topic.updated_at,
      rumorState: candidate.rumorState ?? 'none',
      platforms: candidate.__platforms,
      sourceCount: candidate.__sourceCount,
    }))

  return {
    ok: true,
    result: {
      channel,
      items,
      totalMatched: matched.length,
      evaluatedCount: candidates.length,
      generatedAt: (options.now ?? new Date()).toISOString(),
    },
  }
}

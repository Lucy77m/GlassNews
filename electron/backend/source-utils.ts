import { createHash } from 'node:crypto'
import type { AiEntityTag, NetworkMode, Platform, RegionTag, SentimentPolarity, SourceItem } from '../../src/contracts/glassnews'
import { classifyAiCircle, normalizeAiCircleTier } from '../../src/lib/ai-circle'
import { inferTopicCategory } from './clustering'
import { computeLifecycleBadges } from './lifecycle'
import { getDatabase, type DbRow } from './database'
import { type FeedEntry } from './feed-parser'
import { safeImageUrl } from './image-proxy'
import { resolveReportTime } from './time-provenance'
import type { RawFeedItem, SourceCategory } from './sources/types'

export function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 20)
}

export function normalizeFeedUrl(raw: string): string {
  const parsed = new URL(raw.trim())
  parsed.hash = ''
  parsed.hostname = parsed.hostname.toLowerCase()
  return parsed.toString()
}

import { canonicalizeArticleUrl as normalizeUrl } from './source-canonical'
export { normalizeUrl }

export function safeUrl(raw: string): URL {
  return safeImageUrl(raw)
}

export function detectLanguage(text: string): 'zh' | 'en' {
  return /[\u3400-\u9fff]/.test(text) ? 'zh' : 'en'
}

export function resolveSensitivityThreshold(mode?: 'conservative' | 'balanced' | 'sensitive'): number {
  if (mode === 'conservative') return 0.34
  if (mode === 'sensitive') return 0.18
  return 0.24
}

export function inferSentiment(text: string): SentimentPolarity {
  const positive =
    /(增长|提升|突破|利好|加速|大涨|创新高|推出|领先)|\b(?:win|gain|gains|surge|surges|rally|breakthrough|beat|beats|upgrade|strong|improve|improved|positive|launch|launches|released|open-source|pay off)\b/i.test(
      text,
    )
  const negative =
    /(争议|风险|下滑|担忧|失败|暴跌|停产|裁员|调查|起诉|封杀|禁令|制裁|警告|宕机)|\b(?:backlash|risk|risks|weak|concern|concerns|controversy|plunge|plunges|crash|slump|ban|banned|lawsuit|layoff|layoffs|breach|outage|warning|warn|criticize|crisis|strike|blast|killed)\b/i.test(
      text,
    )
  return positive && negative ? 'mixed' : positive ? 'positive' : negative ? 'negative' : 'neutral'
}

export interface FeedSyncMeta {
  region?: RegionTag
  networkTier?: NetworkMode
  defaultCategory?: SourceCategory
  sourceLabel?: string
  sensitivity?: number
}

export function sourceFromEntry(
  entry: FeedEntry,
  feedUrl: string,
  capturedAt = new Date().toISOString(),
  meta?: FeedSyncMeta,
  sourceRank = 1,
): SourceItem {
  const url = entry.url ? normalizeUrl(entry.url) : normalizeUrl(feedUrl)
  const text = `${entry.title} ${entry.excerpt}`
  const lang = detectLanguage(text)
  const defaultCat = meta?.defaultCategory ?? 'hot'
  const category = inferTopicCategory(text, defaultCat)
  const sourceLabel = meta?.sourceLabel || new URL(feedUrl).hostname
  const aiMeta = classifyAiCircle({
    title: entry.title,
    excerpt: entry.excerpt,
    category: defaultCat,
    platform: 'rss',
    sourceLabel,
  })
  const time = resolveReportTime({ platform: 'rss', declaredPublishedAt: entry.publishedAt, capturedAt })
  return {
    id: `src_${hash(`${entry.id ?? ''}|${url}|${entry.title}|${entry.publishedAt ?? ''}`)}`,
    platform: 'rss',
    region: meta?.region ?? (lang === 'zh' ? 'cn' : 'en'),
    detectedLang: lang,
    title: entry.title,
    excerpt: entry.excerpt || entry.title,
    url,
    authorHandle: entry.author || undefined,
    sourceRank,
    sourceLabel,
    publishedAt: time.publishedAt,
    timeBasis: time.timeBasis,
    ...(time.sourceUpdatedAt ? { sourceUpdatedAt: time.sourceUpdatedAt } : {}),
    capturedAt,
    engagementScore: 0,
    sentiment: inferSentiment(text),
    category,
    isAiRelated: aiMeta.isAiRelated || category === 'ai',
    aiCircleTier: aiMeta.tier,
    aiTags: aiMeta.aiTags,
    networkTier: meta?.networkTier ?? (lang === 'zh' ? 'cn-direct' : 'global'),
    ...(entry.commentRssUrl ? { commentRssUrl: entry.commentRssUrl } : {}),
  }
}

export function sourceFromRawItem(
  raw: RawFeedItem,
  platform: Platform,
  region: RegionTag,
  networkTier: NetworkMode,
  defaultCategory: SourceCategory,
  capturedAt: string,
): SourceItem {
  const url = normalizeUrl(raw.url)
  const excerpt = (raw.excerpt ?? '').trim() || raw.title
  const text = `${raw.title} ${excerpt}`
  const lang = detectLanguage(text)
  const category = inferTopicCategory(text, defaultCategory)
  const aiMeta = classifyAiCircle({
    title: raw.title,
    excerpt,
    category: defaultCategory,
    platform,
    sourceLabel: (raw as { sourceLabel?: string }).sourceLabel,
  })
  const stableKey = raw.externalId ? `${platform}|${raw.externalId}` : `${platform}|${url}|${raw.title}`
  const time = resolveReportTime({
    platform,
    declaredPublishedAt: raw.publishedAt,
    declaredUpdatedAt: raw.sourceUpdatedAt,
    capturedAt,
  })
  return {
    id: `src_${hash(stableKey)}`,
    platform,
    region,
    detectedLang: lang,
    title: raw.title,
    excerpt,
    url,
    authorHandle: raw.authorHandle,
    publishedAt: time.publishedAt,
    timeBasis: time.timeBasis,
    ...(time.sourceUpdatedAt ? { sourceUpdatedAt: time.sourceUpdatedAt } : {}),
    capturedAt,
    engagementScore: raw.engagementScore ?? 0,
    sentiment: inferSentiment(text),
    category,
    isAiRelated: aiMeta.isAiRelated || category === 'ai',
    aiCircleTier: aiMeta.tier,
    aiTags: aiMeta.aiTags,
    sourceRank: raw.sourceRank,
    heatRaw: raw.heatRaw,
    networkTier,
    ...(raw.externalId ? { externalItemId: raw.externalId } : {}),
    ...(raw.commentRssUrl ? { commentRssUrl: raw.commentRssUrl } : {}),
  }
}

export function parseAiTagsJson(raw: unknown): AiEntityTag[] {
  if (typeof raw !== 'string' || !raw.trim()) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? (parsed.filter((item) => typeof item === 'string') as AiEntityTag[]) : []
  } catch {
    return []
  }
}

export function sourceFromRow(row: DbRow): SourceItem {
  const aiTags = parseAiTagsJson(row.ai_tags_json)
  const storedTier = normalizeAiCircleTier(row.ai_circle_tier)
  const isAiRelated = Boolean(row.is_ai_related) || row.category === 'ai'
  const aiCircleTier = storedTier ?? (isAiRelated ? 'core' : 'none')
  const firstSeenAt = row.first_seen_at ? String(row.first_seen_at) : undefined
  const lastSeenAt = row.last_seen_at ? String(row.last_seen_at) : undefined
  const consecutiveRuns = row.consecutive_runs == null ? 1 : Number(row.consecutive_runs)
  const bestRank = row.best_rank == null ? undefined : Number(row.best_rank)
  const prevRank = row.prev_rank == null ? undefined : Number(row.prev_rank)
  const rankDelta = row.rank_delta == null ? undefined : Number(row.rank_delta)
  const lifecycleBadges = firstSeenAt || lastSeenAt
    ? computeLifecycleBadges({ firstSeenAt, lastSeenAt, consecutiveRuns, rankDelta })
    : []
  return {
    id: String(row.id),
    sourceLabel: row.source_label ? String(row.source_label) : undefined,
    platform: row.platform as Platform,
    region: row.region as RegionTag,
    detectedLang: row.detected_lang ? String(row.detected_lang) : undefined,
    title: String(row.title),
    excerpt: String(row.excerpt),
    url: String(row.url),
    authorHandle: row.author_handle ? String(row.author_handle) : undefined,
    publishedAt: String(row.published_at),
    timeBasis: (row.time_basis === 'source-published' || row.time_basis === 'source-updated' ? row.time_basis : 'unknown'),
    ...(row.source_updated_at ? { sourceUpdatedAt: String(row.source_updated_at) } : {}),
    capturedAt: String(row.captured_at),
    engagementScore: Number(row.engagement_score),
    sentiment: row.sentiment as SentimentPolarity,
    cultureTags: JSON.parse(String(row.culture_tags_json ?? '[]')),
    category: row.category ? (String(row.category) as SourceCategory) : undefined,
    isAiRelated,
    aiCircleTier,
    ...(aiTags.length > 0 ? { aiTags } : {}),
    sourceRank: row.source_rank == null ? undefined : Number(row.source_rank),
    heatRaw: row.heat_raw ? String(row.heat_raw) : undefined,
    networkTier: row.network_tier ? (String(row.network_tier) as NetworkMode) : undefined,
    articleCached: Boolean(row.article_cached),
    ...(firstSeenAt ? { firstSeenAt } : {}),
    ...(lastSeenAt ? { lastSeenAt } : {}),
    consecutiveRuns,
    ...(bestRank != null ? { bestRank } : {}),
    ...(prevRank != null ? { prevRank } : {}),
    ...(rankDelta != null ? { rankDelta } : {}),
    lifecycleBadges,
    ...(row.audio_url ? { audioUrl: String(row.audio_url) } : {}),
    ...(row.audio_mime ? { audioMime: String(row.audio_mime) } : {}),
    ...(row.audio_duration_sec != null ? { audioDurationSec: Number(row.audio_duration_sec) } : {}),
    ...(row.external_item_id ? { externalItemId: String(row.external_item_id) } : {}),
    ...(row.comment_rss_url ? { commentRssUrl: String(row.comment_rss_url) } : {}),
  }
}

export function db() {
  return getDatabase()
}

export async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = []
  let index = 0

  async function next(): Promise<void> {
    while (index < items.length) {
      const current = index
      index += 1
      const item = items[current]
      if (item !== undefined) {
        results[current] = await worker(item)
        if (index < items.length) await new Promise<void>(resolve => setImmediate(resolve))
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(limit, Math.max(1, items.length)) }, () => next()),
  )
  return results
}

// Keep network waits outside SQLite transactions. A failed publisher rolls back only its batch.
export function savePublisherBatch<T>(work: () => T): T {
  const database = db()
  database.exec('BEGIN IMMEDIATE')
  try {
    const result = work()
    database.exec('COMMIT')
    return result
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
}

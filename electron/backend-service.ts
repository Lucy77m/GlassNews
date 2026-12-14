import { detectCultureSubtags } from '../src/lib/culture-subtags'
import { createHash } from 'node:crypto'
import type {
  ArticleDocument,
  BackendAdapterSyncResult,
  BackendCaptureInput,
  BackendCaptureResult,
  BackendChangeRecord,
  BackendChannelItemsQuery,
  BackendChannelPreviewsQuery,
  BackendChannelPreviewsResult,
  BackendDebateInput,
  BackendDebateResult,
  BackendDebateRun,
  BackendErrorCode,
  BackendFeedSource,
  BackendReadArticleInput,
  BackendSearchHit,
  BackendSearchQuery,
  BackendSnapshotRecord,
  BackendSyncAllOptions,
  BackendSyncAllResult,
  BackendSyncResult,
  BackendSyncStatus,
  BackendTopicDetail,
  BackendTopicRefreshResult,
  FeedSubscription,
  SourceAdapterStatus,
} from '../src/contracts/backend'
import type {
  AiEntityTag,
  NetworkMode,
  Platform,
  RegionTag,
  SentimentPolarity,
  SourceItem,
  TopicCluster,
  TopicDomainTheme,
} from '../src/contracts/glassnews'
import { detectAiCircleMetadata } from '../src/lib/ai-circle'
import { readDecryptedCredential } from './settings-service'
import { readAndCacheArticle } from './backend/article-reader'
import {
  applyKeywordFilterToSources,
  categoryToDomainTheme,
  computeClusterHeat,
  computeSparkline,
  inferTopicCategory,
  pickBestMatchingTopic,
} from './backend/clustering'
import { closeDatabase, getDatabase, type DbRow } from './backend/database'
import { parseDebateOutput } from './backend/debate-parser'
import { parseFeedXml, type FeedEntry } from './backend/feed-parser'
import { proxyImage, safeImageUrl } from './backend/image-proxy'
import { readOfflineMediaDataUrl } from './backend/offline-media'
import { fetchText, getBackendFetch, type FetchLike } from './backend/net-client'
import {
  buildDebateProviderPayload,
  classifyProviderError,
  extractProviderText,
  readProviderErrorDetail,
} from './backend/provider'
import { getAdapterById, listRegisteredAdapters } from './backend/sources/registry'
import type { AdapterContext, RawFeedItem, SourceCategory } from './backend/sources/types'

export { parseFeedXml } from './backend/feed-parser'

const feedPayloadCache = new Map<string, string>()
const SYNC_CONCURRENCY_LIMIT = 6

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 20)
}

function normalizeUrl(raw: string): string {
  const parsed = new URL(raw.trim())
  parsed.hash = ''
  parsed.hostname = parsed.hostname.toLowerCase()
  return parsed.toString()
}

function safeUrl(raw: string): URL {
  return safeImageUrl(raw)
}

function detectLanguage(text: string): 'zh' | 'en' {
  return /[\u3400-\u9fff]/.test(text) ? 'zh' : 'en'
}

function resolveSensitivityThreshold(mode?: 'conservative' | 'balanced' | 'sensitive'): number {
  if (mode === 'conservative') return 0.34
  if (mode === 'sensitive') return 0.18
  return 0.24
}

function inferSentiment(text: string): SentimentPolarity {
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

function publishedAt(value: string | undefined, fallback: string): string {
  const parsed = value ? Date.parse(value) : NaN
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : fallback
}

interface FeedSyncMeta {
  region?: RegionTag
  networkTier?: NetworkMode
  defaultCategory?: SourceCategory
  sourceLabel?: string
  sensitivity?: number
}

function sourceFromEntry(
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
  const aiMeta = detectAiCircleMetadata(text, defaultCat)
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
    sourceLabel: meta?.sourceLabel || new URL(feedUrl).hostname,
    publishedAt: publishedAt(entry.publishedAt, capturedAt),
    capturedAt,
    engagementScore: 0,
    sentiment: inferSentiment(text),
    category,
    isAiRelated: aiMeta.isAiRelated || category === 'ai',
    aiTags: aiMeta.aiTags,
    networkTier: meta?.networkTier ?? (lang === 'zh' ? 'cn-direct' : 'global'),
  }
}

function sourceFromRawItem(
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
  const aiMeta = detectAiCircleMetadata(text, defaultCategory)
  const stableKey = raw.externalId ? `${platform}|${raw.externalId}` : `${platform}|${url}|${raw.title}`
  return {
    id: `src_${hash(stableKey)}`,
    platform,
    region,
    detectedLang: lang,
    title: raw.title,
    excerpt,
    url,
    authorHandle: raw.authorHandle,
    publishedAt: publishedAt(raw.publishedAt, capturedAt),
    capturedAt,
    engagementScore: raw.engagementScore ?? 0,
    sentiment: inferSentiment(text),
    category,
    isAiRelated: aiMeta.isAiRelated || category === 'ai',
    aiTags: aiMeta.aiTags,
    sourceRank: raw.sourceRank,
    heatRaw: raw.heatRaw,
    networkTier,
  }
}

function db() {
  return getDatabase()
}

function loadMatchCandidates() {
  const database = db()
  const rows = database
    .prepare('SELECT id, headline, neutral_summary, updated_at FROM topics ORDER BY updated_at DESC, id ASC')
    .all() as DbRow[]
  const urlRows = database
    .prepare('SELECT ts.topic_id, s.url FROM topic_sources ts JOIN sources s ON s.id = ts.source_id')
    .all() as DbRow[]
  const urlsByTopic = new Map<string, string[]>()
  for (const urlRow of urlRows) {
    const tid = String(urlRow.topic_id)
    const list = urlsByTopic.get(tid) ?? []
    list.push(String(urlRow.url))
    urlsByTopic.set(tid, list)
  }
  return rows.map((row) => ({
    id: String(row.id),
    headline: String(row.headline),
    neutralSummary: String(row.neutral_summary),
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
    sourceUrls: urlsByTopic.get(String(row.id)) ?? [],
  }))
}

type MatchCandidates = ReturnType<typeof loadMatchCandidates>

function ensureTopicForSource(source: SourceItem, sensitivity: number, candidates: MatchCandidates): string {
  const database = db()
  const best = pickBestMatchingTopic(source, candidates, sensitivity)
  if (best) return best.id

  const basis = `${source.title} ${source.excerpt}`
  const id = `topic_${hash(`${source.platform}|${basis}`)}`
  const category = source.category ?? inferTopicCategory(basis, 'hot')
  const aiMeta = detectAiCircleMetadata(basis, category)
  const isAiRelated = Boolean(source.isAiRelated || category === 'ai' || aiMeta.isAiRelated)
  const aiTags = Array.from(new Set([...(source.aiTags ?? []), ...aiMeta.aiTags]))
  const theme = categoryToDomainTheme(category)
  const tags = [category, ...(theme && theme !== category ? [theme] : [])]
  database
    .prepare(
      `INSERT OR IGNORE INTO topics
        (id, headline, neutral_summary, domain_theme, category, is_ai_related, ai_tags_json, tags_json, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
    )
    .run(
      id,
      source.title,
      source.excerpt,
      theme ?? null,
      category,
      isAiRelated ? 1 : 0,
      JSON.stringify(aiTags),
      JSON.stringify(tags),
      computeClusterHeat([source]),
      '等待更多中英文信号',
      JSON.stringify([computeClusterHeat([source])]),
      new Date().toISOString(),
    )
  candidates.unshift({ id, headline: source.title, neutralSummary: source.excerpt,
    updatedAt: source.publishedAt, sourceUrls: [] })
  return id
}

function parseAiTagsJson(raw: unknown): AiEntityTag[] {
  if (typeof raw !== 'string' || !raw.trim()) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? (parsed.filter((item) => typeof item === 'string') as AiEntityTag[]) : []
  } catch {
    return []
  }
}

function sourceFromRow(row: DbRow): SourceItem {
  const aiTags = parseAiTagsJson(row.ai_tags_json)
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
    capturedAt: String(row.captured_at),
    engagementScore: Number(row.engagement_score),
    sentiment: row.sentiment as SentimentPolarity,
    cultureTags: JSON.parse(String(row.culture_tags_json ?? '[]')),
    category: row.category ? (String(row.category) as SourceCategory) : undefined,
    isAiRelated: Boolean(row.is_ai_related) || row.category === 'ai',
    ...(aiTags.length > 0 ? { aiTags } : {}),
    sourceRank: row.source_rank == null ? undefined : Number(row.source_rank),
    heatRaw: row.heat_raw ? String(row.heat_raw) : undefined,
    networkTier: row.network_tier ? (String(row.network_tier) as NetworkMode) : undefined,
    articleCached: Boolean(row.article_cached),
  }
}

function sourcesForTopic(topicId: string): SourceItem[] {
  return (
    db()
      .prepare(
        'SELECT s.* FROM sources s JOIN topic_sources ts ON ts.source_id = s.id WHERE ts.topic_id = ? ORDER BY s.published_at DESC, s.id ASC',
      )
      .all(topicId) as DbRow[]
  ).map(sourceFromRow)
}

function avg(items: SourceItem[]): number {
  return items.length
    ? items.reduce(
        (sum, item) => sum + (item.sentiment === 'positive' ? 1 : item.sentiment === 'negative' ? -1 : 0),
        0,
      ) / items.length
    : 0
}

function saveSource(
  source: SourceItem,
  rawPayload: unknown,
  preferredTopicId?: string,
  stableDedupe = false,
  sensitivity = 0.24,
  batch?: MatchCandidates,
): { inserted: boolean; topicId: string } {
  const database = db()
  const label = source.sourceLabel || getAdapterById(source.platform)?.label
  const tagsJson = JSON.stringify(detectCultureSubtags(source.title + ' ' + source.excerpt, label))
  const contentHash = stableDedupe
    ? hash(`${source.platform}|${source.id}|${source.url}|${source.title}`)
    : hash(`${source.url}|${source.title}|${source.publishedAt}|${source.excerpt}`)
  const existing =
    (database.prepare('SELECT id FROM sources WHERE content_hash = ?').get(contentHash) as DbRow | undefined) ??
    (database.prepare('SELECT id FROM sources WHERE id = ?').get(source.id) as DbRow | undefined)

  const existingId = existing ? String(existing.id) : null
  const effectiveSourceId = existingId ?? source.id

  const existingTopicLink = existingId
    ? (database
        .prepare('SELECT topic_id FROM topic_sources WHERE source_id = ? LIMIT 1')
        .get(existingId) as DbRow | undefined)
    : undefined

  const topicId =
    preferredTopicId && database.prepare('SELECT id FROM topics WHERE id = ?').get(preferredTopicId)
      ? preferredTopicId
      : existingTopicLink
        ? String(existingTopicLink.topic_id)
        : ensureTopicForSource(source, sensitivity, batch ?? loadMatchCandidates())

  if (existingId) {
    database
      .prepare(
        `UPDATE sources
         SET source_label = ?, culture_tags_json = ?, excerpt = ?, captured_at = ?, engagement_score = ?, source_rank = ?, heat_raw = ?, category = COALESCE(?, category), is_ai_related = ?, ai_tags_json = ?, network_tier = COALESCE(?, network_tier), raw_payload = ?
         WHERE id = ?`,
      )
      .run(
        label ?? null, tagsJson,
        source.excerpt,
        source.capturedAt ?? new Date().toISOString(),
        source.engagementScore,
        source.sourceRank ?? null,
        source.heatRaw ?? null,
        source.category ?? null,
        source.isAiRelated ? 1 : 0,
        JSON.stringify(source.aiTags ?? []),
        source.networkTier ?? null,
        JSON.stringify(rawPayload),
        existingId,
      )
  } else {
    database
      .prepare(
        `INSERT OR IGNORE INTO sources
          (id, url, platform, region, detected_lang, title, excerpt, author_handle, published_at, captured_at, engagement_score, sentiment, content_hash, raw_payload, category, is_ai_related, ai_tags_json, source_rank, heat_raw, network_tier, article_cached, source_label, culture_tags_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        source.id,
        source.url,
        source.platform,
        source.region,
        source.detectedLang ?? null,
        source.title,
        source.excerpt,
        source.authorHandle ?? null,
        source.publishedAt,
        source.capturedAt ?? new Date().toISOString(),
        source.engagementScore,
        source.sentiment,
        contentHash,
        JSON.stringify(rawPayload),
        source.category ?? null,
        source.isAiRelated ? 1 : 0,
        JSON.stringify(source.aiTags ?? []),
        source.sourceRank ?? null,
        source.heatRaw ?? null,
        source.networkTier ?? null,
        source.articleCached ? 1 : 0,
        label ?? null, tagsJson,
      )
  }

  database
    .prepare('INSERT OR IGNORE INTO topic_sources(topic_id, source_id) VALUES (?, ?)')
    .run(topicId, effectiveSourceId)

  batch?.find(candidate => candidate.id === topicId)?.sourceUrls.push(source.url)
  return { inserted: !existingId, topicId }
}

function updateMetrics(topicId: string): void {
  const database = db()
  const existingTopic = database
    .prepare('SELECT sparkline_json, category FROM topics WHERE id = ?')
    .get(topicId) as DbRow | undefined
  const sources = sourcesForTopic(topicId)
  const latest = sources[0]
  if (!latest) return

  const cn = sources.filter((item) => item.region === 'cn')
  const en = sources.filter((item) => item.region === 'en')
  const hasCrossLang = cn.length > 0 && en.length > 0
  const cnAvg = avg(cn)
  const enAvg = avg(en)
  const gap = hasCrossLang ? Math.round(Math.abs(cnAvg - enAvg) * 100) : 0
  const heat = computeClusterHeat(sources)
  const leadSource = hasCrossLang
    ? [...cn].sort((a, b) => (a.sourceRank ?? 999) - (b.sourceRank ?? 999) || b.engagementScore - a.engagementScore)[0] ?? latest
    : latest
  const gapLabel = !hasCrossLang
    ? '等待更多中英文信号'
    : gap >= 25
      ? cnAvg > enAvg
        ? '中文偏乐观 · 英文更审慎'
        : '英文偏乐观 · 中文更审慎'
      : gap > 0
        ? `中文与英文情绪差 ${gap} 分`
        : '中英文同题共振 · 情绪接近'
  let prevSparkline: number[] | undefined
  try {
    prevSparkline = existingTopic?.sparkline_json
      ? (JSON.parse(String(existingTopic.sparkline_json)) as number[])
      : undefined
  } catch {
    prevSparkline = undefined
  }
  const sparkline = computeSparkline(sources, prevSparkline)
  const combinedText = sources.map((s) => `${s.title} ${s.excerpt}`).join(' ')
  const fallbackCategory = (existingTopic?.category as SourceCategory | undefined) ?? latest.category ?? 'hot'
  const category = inferTopicCategory(combinedText, fallbackCategory)
  const detectedAi = detectAiCircleMetadata(combinedText, category)
  const isAiRelated = Boolean(
    category === 'ai' ||
      detectedAi.isAiRelated ||
      sources.some((s) => s.isAiRelated || s.category === 'ai'),
  )
  const aiTags = Array.from(
    new Set([...detectedAi.aiTags, ...sources.flatMap((s) => s.aiTags ?? [])]),
  )
  const theme = categoryToDomainTheme(category)

  database
    .prepare(
      `UPDATE topics
       SET headline = ?, neutral_summary = ?, domain_theme = ?, culture_tags_json = ?, category = ?, is_ai_related = ?, ai_tags_json = ?, heat_index = ?, temperature_gap_score = ?, temperature_gap_label = ?, sparkline_json = ?, updated_at = ?
       WHERE id = ?`,
    )
    .run(
      leadSource.title,
      leadSource.excerpt,
      theme ?? null,
      JSON.stringify([...new Set(sources.flatMap(s => s.cultureTags ?? []))]),
      category,
      isAiRelated ? 1 : 0,
      JSON.stringify(aiTags),
      heat,
      gap,
      gapLabel,
      JSON.stringify(sparkline),
      latest.publishedAt,
      topicId,
    )
}

function snapshotFromRow(row: DbRow): BackendSnapshotRecord {
  return {
    id: String(row.id),
    topicId: String(row.topic_id),
    trigger: String(row.trigger) as BackendSnapshotRecord['trigger'],
    createdAt: String(row.created_at),
    heatIndex: Number(row.heat_index),
    temperatureGapScore: Number(row.temperature_gap_score),
    cnSentimentAvg: Number(row.cn_sentiment_avg),
    enSentimentAvg: Number(row.en_sentiment_avg),
    sourceIds: JSON.parse(String(row.source_ids_json)) as string[],
    dominantNarrative: String(row.dominant_narrative),
  }
}

function latestSnapshot(topicId: string): BackendSnapshotRecord | null {
  const row = db()
    .prepare('SELECT * FROM topic_snapshots WHERE topic_id = ? ORDER BY created_at DESC, id DESC LIMIT 1')
    .get(topicId) as DbRow | undefined
  return row ? snapshotFromRow(row) : null
}

function writeSnapshot(topicId: string, trigger: BackendSnapshotRecord['trigger']): void {
  const database = db()
  const topic = database.prepare('SELECT * FROM topics WHERE id = ?').get(topicId) as DbRow | undefined
  if (!topic) return
  const sources = sourcesForTopic(topicId)
  const now = new Date().toISOString()
  const ids = sources.map((source) => source.id).sort()
  const cn = sources.filter((item) => item.region === 'cn')
  const en = sources.filter((item) => item.region === 'en')
  const snapshot: BackendSnapshotRecord = {
    id: `snapshot_${hash(`${topicId}|${trigger}|${now}|${ids.join(',')}`)}`,
    topicId,
    trigger,
    createdAt: now,
    heatIndex: Number(topic.heat_index),
    temperatureGapScore: Number(topic.temperature_gap_score),
    cnSentimentAvg: avg(cn),
    enSentimentAvg: avg(en),
    sourceIds: ids,
    dominantNarrative: String(topic.neutral_summary),
  }
  const previous = latestSnapshot(topicId)
  if (
    previous &&
    previous.heatIndex === snapshot.heatIndex &&
    previous.temperatureGapScore === snapshot.temperatureGapScore &&
    previous.cnSentimentAvg === snapshot.cnSentimentAvg &&
    previous.enSentimentAvg === snapshot.enSentimentAvg &&
    previous.dominantNarrative === snapshot.dominantNarrative &&
    previous.sourceIds.join('|') === snapshot.sourceIds.join('|')
  ) {
    return
  }

  database
    .prepare(
      'INSERT OR IGNORE INTO topic_snapshots (id, topic_id, trigger, created_at, heat_index, temperature_gap_score, cn_sentiment_avg, en_sentiment_avg, source_ids_json, dominant_narrative) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      snapshot.id,
      topicId,
      trigger,
      now,
      snapshot.heatIndex,
      snapshot.temperatureGapScore,
      snapshot.cnSentimentAvg,
      snapshot.enSentimentAvg,
      JSON.stringify(ids),
      snapshot.dominantNarrative,
    )

  if (!previous || previous.id === snapshot.id) return

  const previousSourceIds = new Set(previous.sourceIds)
  const added = ids.filter((id) => !previousSourceIds.has(id))
  const heatDelta = snapshot.heatIndex - previous.heatIndex
  const gapDelta = snapshot.temperatureGapScore - previous.temperatureGapScore
  const changes: Array<Omit<BackendChangeRecord, 'id'>> = []
  if (added.length) {
    changes.push({
      topicId,
      fromSnapshotId: previous.id,
      toSnapshotId: snapshot.id,
      kind: 'new_sources',
      summary: `新增 ${added.length} 条信源`,
      beforeValue: `${previous.sourceIds.length} 条`,
      afterValue: `${ids.length} 条`,
      magnitude: added.length,
      direction: 'up',
      sourceIds: added,
      evidenceQuality: 'anchored',
      createdAt: now,
    })
  }
  if (heatDelta) {
    changes.push({
      topicId,
      fromSnapshotId: previous.id,
      toSnapshotId: snapshot.id,
      kind: 'volume_shift',
      summary: `热度${heatDelta > 0 ? '上升' : '下降'} ${Math.abs(heatDelta)} 分`,
      beforeValue: String(previous.heatIndex),
      afterValue: String(snapshot.heatIndex),
      magnitude: Math.abs(heatDelta),
      direction: heatDelta > 0 ? 'up' : 'down',
      sourceIds: added,
      evidenceQuality: added.length ? 'anchored' : 'insufficient',
      createdAt: now,
    })
  }
  if (gapDelta) {
    changes.push({
      topicId,
      fromSnapshotId: previous.id,
      toSnapshotId: snapshot.id,
      kind: 'temperature_shift',
      summary: `中英文情绪差${gapDelta > 0 ? '扩大' : '收窄'} ${Math.abs(gapDelta)} 分`,
      beforeValue: String(previous.temperatureGapScore),
      afterValue: String(snapshot.temperatureGapScore),
      magnitude: Math.abs(gapDelta),
      direction: gapDelta > 0 ? 'up' : 'down',
      sourceIds: added,
      evidenceQuality: added.length ? 'anchored' : 'insufficient',
      createdAt: now,
    })
  }
  for (const change of changes) {
    const id = `change_${hash(JSON.stringify(change))}`
    database
      .prepare(
        'INSERT OR IGNORE INTO topic_changes (id, topic_id, from_snapshot_id, to_snapshot_id, kind, summary, before_value, after_value, magnitude, direction, source_ids_json, evidence_quality, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        id,
        change.topicId,
        change.fromSnapshotId,
        change.toSnapshotId,
        change.kind,
        change.summary,
        change.beforeValue ?? null,
        change.afterValue ?? null,
        change.magnitude ?? null,
        change.direction ?? null,
        JSON.stringify(change.sourceIds),
        change.evidenceQuality,
        change.createdAt,
      )
  }
}

function buildPlatformStances(items: SourceItem[]) {
  if (items.length === 0) return []
  const byPlatform = new Map<string, SourceItem[]>()
  for (const item of items) {
    const key = item.platform === 'rss' ? 'rss:' + item.sourceLabel : item.platform
    const group = byPlatform.get(key) ?? []
    group.push(item)
    byPlatform.set(key, group)
  }

  return [...byPlatform.values()]
    .map((group) => {
      const lead = group[0]
      return {
        platform: lead.platform,
        sourceLabel: lead.platform === 'rss' ? lead.sourceLabel : undefined,
        region: lead.region,
        sentimentScore: avg(group) * 0.6,
        heatShare: (group.length / Math.max(1, items.length)) * 100,
        stanceSummary: lead.excerpt || lead.title,
        representativeQuotes: group.slice(0, 2).map((source) => ({
          text: source.excerpt || source.title,
          sourceId: source.id,
          url: source.url,
        })),
      }
    })
    .slice(0, 5)
}

function clusterFromRow(row: DbRow): TopicCluster {
  const sources = sourcesForTopic(String(row.id))
  const cn = sources.filter((s) => s.region === 'cn')
  const en = sources.filter((s) => s.region === 'en')
  const aiTags = Array.from(
    new Set([...parseAiTagsJson(row.ai_tags_json), ...sources.flatMap((s) => s.aiTags ?? [])]),
  )
  const isAiRelated = Boolean(
    row.is_ai_related || row.category === 'ai' || sources.some((s) => s.isAiRelated || s.category === 'ai'),
  )
  return {
    id: String(row.id),
    headline: String(row.headline),
    neutralSummary: String(row.neutral_summary),
    domainTheme: (row.domain_theme || undefined) as TopicDomainTheme | undefined,
    cultureTags: JSON.parse(String(row.culture_tags_json ?? '[]')),
    category: row.category ? (String(row.category) as SourceCategory) : undefined,
    isAiRelated,
    ...(aiTags.length > 0 ? { aiTags } : {}),
    tags: JSON.parse(String(row.tags_json)) as string[],
    heatIndex: Number(row.heat_index),
    temperatureGapScore: Number(row.temperature_gap_score),
    temperatureGapLabel: String(row.temperature_gap_label),
    sparkline24h: JSON.parse(String(row.sparkline_json)) as number[],
    cnStances: buildPlatformStances(cn),
    enStances: buildPlatformStances(en),
    sources,
    hasDebate: Boolean(row.has_debate),
    hasSwarm: Boolean(row.has_swarm),
    updatedAt: String(row.updated_at),
  }
}

export function initializeBackend(workspacePayload?: unknown): void {
  const database = db()
  if (
    workspacePayload &&
    typeof workspacePayload === 'object' &&
    !database.prepare('SELECT payload FROM workspace_state WHERE id = 1').get()
  ) {
    database
      .prepare('INSERT INTO workspace_state(id, payload, updated_at) VALUES (1, ?, ?)')
      .run(JSON.stringify(workspacePayload), new Date().toISOString())
  }
}

export function readBackendWorkspace(): unknown | null {
  const row = db().prepare('SELECT payload FROM workspace_state WHERE id = 1').get() as DbRow | undefined
  if (!row || typeof row.payload !== 'string') return null
  return JSON.parse(row.payload) as unknown
}

export function writeBackendWorkspace(payload: unknown): void {
  db()
    .prepare('INSERT OR REPLACE INTO workspace_state(id, payload, updated_at) VALUES (1, ?, ?)')
    .run(JSON.stringify(payload), new Date().toISOString())
}

export function listBackendFeeds(): FeedSubscription[] {
  return (db().prepare("SELECT feeds.*, (SELECT COUNT(*) FROM sources WHERE platform='rss' AND source_label=feeds.title) AS item_count FROM feeds ORDER BY url").all() as DbRow[]).map((row) => ({
    id: String(row.id),
    url: String(row.url),
    itemCount: Number(row.item_count),
    title: row.title ? String(row.title) : undefined,
    enabled: Boolean(row.enabled),
    lastSyncedAt: row.last_synced_at ? String(row.last_synced_at) : undefined,
    lastError: row.last_error ? String(row.last_error) : undefined,
  }))
}

export function listBackendSyncStatus(): BackendSyncStatus[] {
  return listBackendFeeds().map((feed) => ({
    feedId: feed.id,
    url: feed.url,
    lastSyncedAt: feed.lastSyncedAt,
    lastError: feed.lastError,
  }))
}

export function listBackendClusters(): TopicCluster[] {
  return (
    db()
      .prepare(
        `SELECT t.* FROM topics t
         WHERE EXISTS (SELECT 1 FROM topic_sources ts WHERE ts.topic_id = t.id)
         ORDER BY t.heat_index DESC, t.updated_at DESC`,
      )
      .all() as DbRow[]
  ).map(clusterFromRow)
}

export function listBackendSnapshots(topicId?: string): BackendSnapshotRecord[] {
  const rows = topicId
    ? db().prepare('SELECT * FROM topic_snapshots WHERE topic_id = ? ORDER BY created_at DESC').all(topicId)
    : db().prepare('SELECT * FROM topic_snapshots ORDER BY created_at DESC').all()
  return (rows as DbRow[]).map(snapshotFromRow)
}

export function listBackendChanges(topicId?: string): BackendChangeRecord[] {
  const rows = topicId
    ? db().prepare('SELECT * FROM topic_changes WHERE topic_id = ? ORDER BY created_at DESC').all(topicId)
    : db().prepare('SELECT * FROM topic_changes ORDER BY created_at DESC').all()
  return (rows as DbRow[]).map((row) => ({
    id: String(row.id),
    topicId: String(row.topic_id),
    fromSnapshotId: String(row.from_snapshot_id),
    toSnapshotId: String(row.to_snapshot_id),
    kind: String(row.kind) as BackendChangeRecord['kind'],
    summary: String(row.summary),
    beforeValue: row.before_value ? String(row.before_value) : undefined,
    afterValue: row.after_value ? String(row.after_value) : undefined,
    magnitude: row.magnitude == null ? undefined : Number(row.magnitude),
    direction: row.direction ? (String(row.direction) as BackendChangeRecord['direction']) : undefined,
    sourceIds: JSON.parse(String(row.source_ids_json)) as string[],
    evidenceQuality: String(row.evidence_quality) as BackendChangeRecord['evidenceQuality'],
    createdAt: String(row.created_at),
    readAt: row.read_at ? String(row.read_at) : undefined,
  }))
}

export function getBackendTopicDetail(topicId: string): BackendTopicDetail | null {
  const row = db().prepare('SELECT * FROM topics WHERE id = ?').get(topicId) as DbRow | undefined
  if (!row) return null
  const cluster = clusterFromRow(row)
  return { cluster, snapshots: listBackendSnapshots(topicId), changes: listBackendChanges(topicId) }
}

export async function refreshBackendTopic(
  topicId: string,
  urls: string[],
): Promise<BackendTopicRefreshResult> {
  const syncResults = await syncBackendFeeds(urls)
  const detail = getBackendTopicDetail(topicId)
  return {
    ok: Boolean(detail) && syncResults.every((result) => result.ok),
    detail: getBackendTopicDetail(topicId) ?? detail ?? undefined,
    syncResults,
    error: detail ? undefined : '议题不存在',
  }
}

function debateRunFromRow(row: DbRow): BackendDebateRun {
  return {
    id: String(row.id),
    topicId: String(row.topic_id),
    providerId: String(row.provider_id),
    providerKind: String(row.provider_kind) as BackendDebateInput['kind'],
    model: String(row.model),
    status: String(row.status) as BackendDebateRun['status'],
    startedAt: String(row.started_at),
    completedAt: row.completed_at ? String(row.completed_at) : undefined,
    durationMs: row.duration_ms == null ? undefined : Number(row.duration_ms),
    output: row.output_json ? (JSON.parse(String(row.output_json)) as BackendDebateRun['output']) : undefined,
    errorCode: row.error_code ? (String(row.error_code) as BackendErrorCode) : undefined,
    errorMessage: row.error_message ? String(row.error_message) : undefined,
  }
}

export function listBackendDebateRuns(topicId?: string): BackendDebateRun[] {
  const rows = topicId
    ? db().prepare('SELECT * FROM debate_runs WHERE topic_id = ? ORDER BY started_at DESC').all(topicId)
    : db().prepare('SELECT * FROM debate_runs ORDER BY started_at DESC').all()
  return (rows as DbRow[]).map(debateRunFromRow)
}

export function getBackendDebateRun(runId: string): BackendDebateRun | null {
  const row = db().prepare('SELECT * FROM debate_runs WHERE id = ?').get(runId) as DbRow | undefined
  return row ? debateRunFromRow(row) : null
}

export async function runBackendDebate(input: BackendDebateInput): Promise<BackendDebateResult> {
  const detail = getBackendTopicDetail(input.clusterId)
  if (!detail) return { ok: false, status: 'failed', errorCode: 'topic_missing', error: '议题不存在' }
  const startedAt = new Date().toISOString()
  const runId = `debate_${hash(`${input.clusterId}|${input.providerId}|${input.model}|${startedAt}`)}`
  db()
    .prepare(
      'INSERT INTO debate_runs(id, topic_id, provider_id, provider_kind, model, status, started_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .run(runId, input.clusterId, input.providerId, input.kind, input.model, 'running', startedAt)

  const finish = (
    result: BackendDebateResult,
    status: Exclude<BackendDebateRun['status'], 'running'>,
    code?: BackendErrorCode,
  ): BackendDebateResult => {
    const completedAt = new Date().toISOString()
    const duration = Math.max(0, Date.parse(completedAt) - Date.parse(startedAt))
    db()
      .prepare(
        'UPDATE debate_runs SET status = ?, completed_at = ?, duration_ms = ?, output_json = ?, error_code = ?, error_message = ? WHERE id = ?',
      )
      .run(
        status,
        completedAt,
        duration,
        result.output ? JSON.stringify(result.output) : null,
        code ?? result.errorCode ?? null,
        result.error ?? null,
        runId,
      )
    return { ...result, runId, status, durationMs: duration }
  }

  const secret = input.kind === 'ollama' ? null : readDecryptedCredential(input.providerId)
  if (input.kind !== 'ollama' && !secret) {
    return finish(
      { ok: false, errorCode: 'credential_missing', error: '未找到已加密保存的模型密钥' },
      'failed',
      'credential_missing',
    )
  }

  const request = buildDebateProviderPayload(input, detail.cluster, secret ?? undefined)
  const timeoutMs = input.kind === 'ollama' ? 120_000 : 90_000
  const send = (body: Record<string, unknown>) =>
    getBackendFetch(request.endpoint)(request.endpoint, {
      method: 'POST',
      headers: request.headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
  try {
    let response = await send(request.body)
    // 部分 OpenAI 兼容网关不认 response_format，返回 400 时自动去掉该字段重试一次。
    if (response.status === 400 && input.kind === 'openai-compatible' && 'response_format' in request.body) {
      const retryBody = { ...request.body }
      delete retryBody.response_format
      response = await send(retryBody)
    }
    if (!response.ok) {
      const detailText = await readProviderErrorDetail(response, secret)
      return finish(
        {
          ok: false,
          errorCode: 'provider_request',
          error: `模型服务返回状态 ${response.status}${detailText ? `：${detailText}` : ''}`,
        },
        'failed',
        'provider_request',
      )
    }
    const payload = await response.json()
    const raw = extractProviderText(input.kind, payload)
    let output: BackendDebateResult['output'] | null
    try {
      output = parseDebateOutput(raw, detail.cluster, input)
    } catch (error) {
      if (error instanceof Error && error.message === 'invalid_citation') {
        return finish(
          { ok: false, errorCode: 'invalid_citation', error: '模型引用了当前议题之外的信源' },
          'failed',
          'invalid_citation',
        )
      }
      throw error
    }
    if (!output) {
      return finish(
        { ok: false, errorCode: 'invalid_json', error: '模型输出未通过 JSON 或来源引用校验' },
        'failed',
        'invalid_json',
      )
    }
    return finish({ ok: true, modelUsed: input.model, clusterId: input.clusterId, output }, 'completed')
  } catch (error) {
    return finish(
      {
        ok: false,
        errorCode: classifyProviderError(error),
        error: error instanceof Error ? error.message : '多方研判请求失败',
      },
      'failed',
      classifyProviderError(error),
    )
  }
}

export async function proxyBackendImage(
  rawUrl: string,
): Promise<{ ok: boolean; dataUrl?: string; contentType?: string; error?: string }> {
  const localHit = readOfflineMediaDataUrl(rawUrl)
  if (localHit) {
    return localHit
  }
  return proxyImage(rawUrl, getBackendFetch(rawUrl))
}

async function fetchFeed(url: string): Promise<string> {
  const parsed = safeUrl(url)
  const cacheKey = parsed.toString()
  let failure: unknown
  const deadline = Date.now() + 10_000
  for (const delay of [0, 250, 750]) {
    if (Date.now() + delay >= deadline) break
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay))
    try {
      const text = await fetchText(parsed.toString(), {
        retries: 0,
        timeoutMs: Math.max(1, deadline - Date.now()),
        maxBytes: 4_000_000,
        headers: {
          Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.1',
        },
      })
      feedPayloadCache.set(cacheKey, text)
      return text
    } catch (error) {
      failure = error
      if (error instanceof Error && /Body is unusable/i.test(error.message) && feedPayloadCache.has(cacheKey)) {
        return feedPayloadCache.get(cacheKey)!
      }
      if (error instanceof Error && /返回状态 4\d\d|超过 .* 限制|不能访问|仅支持/.test(error.message)) {
        break
      }
    }
  }
  throw failure instanceof Error ? failure : new Error('订阅同步失败')
}

// Keep network waits outside SQLite transactions. A failed publisher rolls back only its batch.
function savePublisherBatch<T>(work: () => T): T {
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

export async function syncBackendFeed(
  url: string,
  meta?: FeedSyncMeta,
): Promise<BackendSyncResult> {
  const normalized = url.trim()
  if (!normalized) {
    return { ok: false, imported: 0, updated: 0, clusters: Number(db().prepare('SELECT COUNT(*) AS n FROM topics').get()?.n ?? 0), error: '订阅地址为空' }
  }
  let canonical: string
  try {
    canonical = normalizeUrl(safeUrl(normalized).toString())
  } catch (error) {
    return {
      ok: false,
      imported: 0,
      updated: 0,
      clusters: Number(db().prepare('SELECT COUNT(*) AS n FROM topics').get()?.n ?? 0),
      error: error instanceof Error ? error.message : '订阅地址无效',
    }
  }
  const feedId = `feed_${hash(canonical)}`
  const database = db()
  database
    .prepare('INSERT OR IGNORE INTO feeds(id, url, title, enabled) VALUES (?, ?, ?, 1)')
    .run(feedId, canonical, meta?.sourceLabel ?? null)
  try {
    const entries = parseFeedXml(await fetchFeed(canonical))
    if (!entries.length) throw new Error('未解析到 RSS/Atom 条目')
    return savePublisherBatch(() => {
      let imported = 0
      const affected = new Set<string>()
      const nowIso = new Date().toISOString()
      const candidates = loadMatchCandidates()
      const limitedEntries = entries.slice(0, 30)
      for (const [idx, entry] of limitedEntries.entries()) {
        const result = saveSource(
          sourceFromEntry(entry, canonical, nowIso, meta, idx + 1),
          entry,
          undefined,
          false,
          meta?.sensitivity ?? 0.24,
          candidates,
        )
        affected.add(result.topicId)
        if (result.inserted) imported += 1
      }
      for (const topicId of affected) {
        updateMetrics(topicId)
        writeSnapshot(topicId, 'feed_sync')
      }
      database
        .prepare('UPDATE feeds SET last_synced_at = ?, last_error = NULL, title = COALESCE(?, title) WHERE id = ?')
        .run(new Date().toISOString(), meta?.sourceLabel ?? null, feedId)
      return {
        ok: true,
        feedId,
        imported,
        updated: limitedEntries.length - imported,
        clusters: Number(db().prepare('SELECT COUNT(*) AS n FROM topics').get()?.n ?? 0),
      }
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : '订阅同步失败'
    database.prepare('UPDATE feeds SET last_error = ? WHERE id = ?').run(message, feedId)
    return {
      ok: false,
      feedId,
      imported: 0,
      updated: 0,
      clusters: Number(db().prepare('SELECT COUNT(*) AS n FROM topics').get()?.n ?? 0),
      error: message,
    }
  }
}

export async function syncBackendFeeds(urls: string[], singleSource?: BackendFeedSource): Promise<BackendSyncResult[]> {
  const targets = [...new Set(urls.map((url) => url.trim()).filter(Boolean))]
  const label = typeof singleSource?.sourceLabel === 'string' ? singleSource.sourceLabel.trim().slice(0, 200) : ''
  const networkTier = singleSource?.networkTier === 'global' ? 'global' : 'cn-direct'
  const category = singleSource?.category
  const meta: FeedSyncMeta | undefined = targets.length === 1 && label ? {
    sourceLabel: label,
    region: networkTier === 'global' ? 'en' : 'cn',
    networkTier,
    defaultCategory: category && ['ai', 'hot', 'tech', 'finance', 'society', 'culture', 'sports'].includes(category) ? category : 'hot',
  } : undefined
  return runWithConcurrency(targets, SYNC_CONCURRENCY_LIMIT, (url) => syncBackendFeed(url, meta))
}

export async function captureBackendSource(input: BackendCaptureInput): Promise<BackendCaptureResult> {
  const raw = input.rawInput.trim()
  if (!raw) return { ok: false, error: '素材内容为空' }
  const rawUrl = input.url?.trim() || raw.match(/https?:\/\/\S+/i)?.[0]
  const url = rawUrl ? normalizeUrl(safeUrl(rawUrl).toString()) : `manual://${hash(raw)}`
  const title = input.title?.trim() || raw.split(/\r?\n/)[0].slice(0, 180) || '手动导入素材'
  const excerpt = input.excerpt?.trim() || raw.replace(rawUrl ?? '', '').trim().slice(0, 1200) || title
  const now = new Date().toISOString()
  const lang = detectLanguage(`${title} ${excerpt}`)
  const category = inferTopicCategory(`${title} ${excerpt}`, 'hot')
  const aiMeta = detectAiCircleMetadata(`${title} ${excerpt}`, category)
  const source: SourceItem = {
    id: `src_${hash(`${url}|${title}|${excerpt}`)}`,
    platform: 'manual',
    region: lang === 'zh' ? 'cn' : 'en',
    detectedLang: lang,
    title,
    excerpt,
    url,
    publishedAt: now,
    capturedAt: now,
    engagementScore: 0,
    sentiment: inferSentiment(`${title} ${excerpt}`),
    category,
    isAiRelated: aiMeta.isAiRelated || category === 'ai',
    aiTags: aiMeta.aiTags,
    networkTier: lang === 'zh' ? 'cn-direct' : 'global',
  }
  const result = saveSource(source, { rawInput: raw, manual: true }, input.clusterId)
  updateMetrics(result.topicId)
  writeSnapshot(result.topicId, 'source_captured')
  return {
    ok: true,
    source,
    cluster: listBackendClusters().find((item) => item.id === result.topicId),
  }
}

export function listBackendAdapterStatuses(networkMode?: NetworkMode): SourceAdapterStatus[] {
  const database = db()
  const stateRows = database.prepare('SELECT * FROM source_adapters_state').all() as DbRow[]
  const stateMap = new Map<string, DbRow>(stateRows.map((row) => [String(row.adapter_id), row]))

  return listRegisteredAdapters(networkMode).map((adapter) => {
    const state = stateMap.get(adapter.id)
    return {
      adapterId: adapter.id,
      label: adapter.label,
      networkTier: adapter.networkTier,
      defaultCategory: adapter.defaultCategory,
      enabled: state ? Boolean(state.enabled) : adapter.defaultEnabled,
      hasFullText: adapter.hasFullText,
      lastSyncedAt: state?.last_synced_at ? String(state.last_synced_at) : undefined,
      lastSuccessAt: state?.last_success_at ? String(state.last_success_at) : undefined,
      lastError: state?.last_error ? String(state.last_error) : undefined,
      consecutiveFailures: state ? Number(state.consecutive_failures) : 0,
      itemCount: state ? Number(state.item_count) : 0,
    }
  })
}

export async function syncBackendAdapter(
  adapterId: Platform,
  options: AdapterContext & { sensitivity?: number } = {},
): Promise<BackendAdapterSyncResult> {
  const started = Date.now()
  const adapter = getAdapterById(adapterId)
  if (!adapter) {
    return {
      adapterId,
      ok: false,
      imported: 0,
      updated: 0,
      itemCount: 0,
      durationMs: 0,
      error: `未找到适配器 ${adapterId}`,
    }
  }

  const database = db()
  const nowIso = new Date().toISOString()
  const existingState = database
    .prepare('SELECT consecutive_failures, enabled FROM source_adapters_state WHERE adapter_id = ?')
    .get(adapter.id) as DbRow | undefined

  try {
    const rawItems = await adapter.fetchItems(options)
    if (rawItems.length === 0) {
      throw new Error(`${adapter.label} 返回 0 条数据`)
    }

    return savePublisherBatch(() => {
      let imported = 0
      const affectedTopics = new Set<string>()
      const candidates = loadMatchCandidates()
      for (const raw of rawItems.slice(0, 60)) {
        const source = sourceFromRawItem(
          raw,
          adapter.id,
          adapter.region,
          adapter.networkTier,
          adapter.defaultCategory,
          nowIso,
        )
        const saved = saveSource(
          source,
          raw.rawPayload ?? raw,
          undefined,
          true,
          options.sensitivity ?? 0.24,
          candidates,
        )
        affectedTopics.add(saved.topicId)
        if (saved.inserted) imported += 1
      }

      for (const topicId of affectedTopics) {
        updateMetrics(topicId)
        writeSnapshot(topicId, 'feed_sync')
      }

      database
        .prepare(
          `INSERT OR REPLACE INTO source_adapters_state
            (adapter_id, enabled, network_tier, last_synced_at, last_success_at, last_error, consecutive_failures, item_count)
           VALUES (?, ?, ?, ?, ?, NULL, 0, ?)`,
        )
        .run(
          adapter.id,
          existingState ? Number(existingState.enabled) : adapter.defaultEnabled ? 1 : 0,
          adapter.networkTier,
          nowIso,
          nowIso,
          rawItems.length,
        )

      return {
        adapterId: adapter.id,
        ok: true,
        imported,
        updated: Math.max(0, rawItems.length - imported),
        itemCount: rawItems.length,
        durationMs: Date.now() - started,
      }
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : `${adapter.label} 同步失败`
    const failures = Number(existingState?.consecutive_failures ?? 0) + 1
    database
      .prepare(
        `INSERT INTO source_adapters_state
          (adapter_id, enabled, network_tier, last_synced_at, last_success_at, last_error, consecutive_failures, item_count)
         VALUES (?, ?, ?, ?, NULL, ?, ?, 0)
         ON CONFLICT(adapter_id) DO UPDATE SET
           last_synced_at = excluded.last_synced_at,
           last_error = excluded.last_error,
           consecutive_failures = ?`,
      )
      .run(
        adapter.id,
        existingState ? Number(existingState.enabled) : adapter.defaultEnabled ? 1 : 0,
        adapter.networkTier,
        nowIso,
        message,
        failures,
        failures,
      )

    return {
      adapterId: adapter.id,
      ok: false,
      imported: 0,
      updated: 0,
      itemCount: 0,
      durationMs: Date.now() - started,
      error: message,
    }
  }
}

async function runWithConcurrency<T, R>(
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
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(limit, Math.max(1, items.length)) }, () => next()),
  )
  return results
}

export async function syncBackendAll(
  options: BackendSyncAllOptions & AdapterContext & { sensitivity?: number } = {},
): Promise<BackendSyncAllResult> {
  const networkMode: NetworkMode = options.networkMode ?? 'cn-direct'
  const sensitivity = options.sensitivity ?? resolveSensitivityThreshold(options.clusterSensitivity)
  const registered = listRegisteredAdapters(networkMode)
  const enabledSet = options.enabledAdapterIds ? new Set(options.enabledAdapterIds) : null
  const targets = registered.filter((adapter) =>
    enabledSet ? enabledSet.has(adapter.id) : adapter.defaultEnabled,
  )


  const feeds: Array<{url: string; meta: FeedSyncMeta}> = []
  for (const url of new Set(options.customRssUrls?.map(url => url.trim()).filter(Boolean))) {
    feeds.push({url, meta: {sensitivity}})
  }
  for (const feed of options.cnRssFeeds ?? []) {
    feeds.push({url: feed.url, meta: {region: 'cn', networkTier: 'cn-direct', defaultCategory: feed.category ?? 'tech', sourceLabel: feed.label, sensitivity}})
  }
  if (networkMode === 'global') {
    for (const feed of options.globalRssFeeds ?? []) {
      feeds.push({url: feed.url, meta: {region: 'en', networkTier: 'global', defaultCategory: feed.category ?? 'hot', sourceLabel: feed.label, sensitivity}})
    }
  }
  // Share one six-slot queue. Slow adapters must not block the first RSS request.
  const tasks = [
    ...targets.map(adapter => () => syncBackendAdapter(adapter.id, {
      fetchImpl: options.fetchImpl, timeoutMs: options.timeoutMs,
      retries: options.retries, now: options.now, sensitivity,
    })),
    ...feeds.map(feed => () => syncBackendFeed(feed.url, feed.meta)),
  ]
  const results = await runWithConcurrency(tasks, SYNC_CONCURRENCY_LIMIT, async task => await task())
  const settled = results.filter((r): r is BackendAdapterSyncResult => 'adapterId' in r)
  const feedResults = results.filter((r): r is BackendSyncResult => !('adapterId' in r))

  const totalImported =
    settled.reduce((sum, item) => sum + item.imported, 0) +
    feedResults.reduce((sum, item) => sum + item.imported, 0)

  const clusters = (db().prepare('SELECT COUNT(*) as cnt FROM topics').get() as DbRow | undefined)?.cnt
  const anyOk = settled.some((r) => r.ok) || feedResults.some((r) => r.ok)

  return {
    ok: anyOk,
    networkMode,
    syncedAt: new Date().toISOString(),
    adapterResults: settled,
    feedResults,
    totalImported,
    clusters: Number(clusters ?? 0),
  }
}

export function listBackendChannelItems(query: BackendChannelItemsQuery = {}): SourceItem[] {
  const conditions: string[] = []
  const params: Array<string | number> = []

  if (query.sourceLabel) {
    conditions.push('source_label = ?')
    params.push(query.sourceLabel)
  }
  if (query.networkMode === 'cn-direct') conditions.push("COALESCE(network_tier, 'cn-direct') <> 'global'")
  if (query.platform) {
    conditions.push('platform = ?')
    params.push(query.platform)
  }
  if (query.category && query.category !== 'all') {
    if (query.category === 'ai') {
      conditions.push("(category = 'ai' OR is_ai_related = 1)")
    } else {
      conditions.push('category = ?')
      params.push(query.category)
    }
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
  const sql = `SELECT * FROM sources ${where} ORDER BY COALESCE(source_rank, 9999) ASC, published_at DESC, captured_at DESC`
  const rows = db().prepare(sql).all(...params) as DbRow[]
  const items = rows.map(sourceFromRow)
  const filtered = applyKeywordFilterToSources(items, query.mutedKeywords, query.boostKeywords)
  const offset = Math.max(0, query.offset ?? 0)
  const limit = Math.max(1, Math.min(200, query.limit ?? 60))
  const page = filtered.slice(offset, offset + limit)
  if (offset === 0 && query.anchorUrl && !page.some((item) => item.url === query.anchorUrl)) {
    const anchor = filtered.find((item) => item.url === query.anchorUrl)
    if (anchor) return [...page.slice(0, limit - 1), anchor]
  }
  return page
}

/**
 * 报摊总览卡片墙：一次 SQLite 查询批量返回各频道 Top N，避免逐源 IPC 瀑布。
 * 只按请求里的频道过滤，不做全表扫描后的丢弃。
 */
export function listBackendChannelPreviews(
  query: BackendChannelPreviewsQuery = { channels: [] },
): BackendChannelPreviewsResult {
  const targets = (Array.isArray(query.channels) ? query.channels : []).filter((item) => typeof item?.platform === 'string')
  const generatedAt = new Date().toISOString()
  if (!targets.length) return { previews: [], generatedAt }

  const limit = Math.max(1, Math.min(10, Number.isFinite(query.limit) ? Math.floor(query.limit!) : 5))
  const normalize = (words?: string[]) => JSON.stringify(
    Array.isArray(words) ? words.filter((word) => typeof word === 'string').map((word) => word.trim().toLowerCase()).filter(Boolean) : [],
  )
  const rows = db().prepare(`
    WITH channels AS (
      SELECT key AS target, json_extract(value, '$.platform') AS platform,
             json_extract(value, '$.sourceLabel') AS label
        FROM json_each(?)
    ), matched AS MATERIALIZED (
      SELECT c.target, s.id, s.published_at, s.captured_at, gn_casefold(s.title || ' ' || s.excerpt) AS searchable
        FROM channels c JOIN sources s ON s.platform = c.platform
       WHERE (c.label IS NULL OR c.label = '' OR s.source_label = c.label)
         AND (? = 0 OR COALESCE(s.network_tier, 'cn-direct') <> 'global')
    ), totals AS (
      SELECT target, COUNT(*) AS item_count, MAX(published_at) AS latest FROM matched GROUP BY target
    ), eligible AS (
      SELECT id, target, published_at, captured_at,
             EXISTS (SELECT 1 FROM json_each(?) WHERE instr(m.searchable, value) > 0) AS boosted
        FROM matched m
       WHERE NOT EXISTS (SELECT 1 FROM json_each(?) WHERE instr(m.searchable, value) > 0)
    ), ranked AS (
      SELECT *, ROW_NUMBER() OVER (
        PARTITION BY target ORDER BY boosted DESC, published_at DESC, captured_at DESC, id ASC
      ) AS ordering FROM eligible
    )
    SELECT s.*, c.target, COALESCE(t.item_count, 0) AS item_count, t.latest, r.boosted
      FROM channels c LEFT JOIN totals t ON t.target = c.target
      LEFT JOIN ranked r ON r.target = c.target AND r.ordering <= ?
      LEFT JOIN sources s ON s.id = r.id
     ORDER BY c.target, r.ordering
  `).all(JSON.stringify(targets), Number(query.networkMode === 'cn-direct'),
    normalize(query.boostKeywords), normalize(query.mutedKeywords), limit) as DbRow[]
  const byChannel = new Map<number, { items: SourceItem[]; count: number; latest: string | null }>()
  for (const row of rows) {
    const index = Number(row.target)
    const bucket = byChannel.get(index) ?? { items: [], count: Number(row.item_count), latest: row.latest ? String(row.latest) : null }
    if (row.id) bucket.items.push({ ...sourceFromRow(row), ...(row.boosted ? { boosted: true } : {}) })
    byChannel.set(index, bucket)
  }

  const previews = targets.map((target, index) => {
    const bucket = byChannel.get(index)!
    return {
      platform: target.platform,
      sourceLabel: target.sourceLabel,
      items: bucket.items,
      itemCount: bucket.count,
      lastUpdatedAt: bucket.latest || null,
      ...(bucket.count === 0 ? { error: '本地暂无该源缓存条目' } : {}),
    }
  })

  return { previews, generatedAt }
}

export async function readBackendArticle(
  input: BackendReadArticleInput,
  options: { fetchImpl?: FetchLike; retries?: number; timeoutMs?: number } = {},
): Promise<ArticleDocument> {
  return readAndCacheArticle(input, options)
}

function escapeSqlLike(term: string): string {
  return term.replace(/[\\%_]/g, '\\$&')
}

export function searchBackendLocal(query: BackendSearchQuery): BackendSearchHit[] {
  const raw = query.query.trim()
  if (!raw) return []

  const terms = raw.split(/\s+/).filter(Boolean).slice(0, 6)
  if (terms.length === 0) return []

  const limit = Math.max(1, Math.min(100, query.limit ?? 30))
  const database = db()
  const hits: BackendSearchHit[] = []

  const topicClauses = terms.map(
    () => "(headline || ' ' || neutral_summary || ' ' || tags_json) LIKE ? ESCAPE '\\'",
  )
  const topicParams: Array<string | number> = terms.map((t) => `%${escapeSqlLike(t)}%`)
  if (query.category && query.category !== 'all') {
    if (query.category === 'ai') {
      topicClauses.push("(category = 'ai' OR is_ai_related = 1)")
    } else {
      topicClauses.push('category = ?')
      topicParams.push(query.category)
    }
  }
  if (!query.platform) {
    const topicRows = database
      .prepare(
        `SELECT id, headline, neutral_summary, category, updated_at FROM topics WHERE ${topicClauses.join(' AND ')} ORDER BY heat_index DESC, updated_at DESC LIMIT ?`,
      )
      .all(...topicParams, limit) as DbRow[]

    for (const row of topicRows) {
      hits.push({
        kind: 'topic',
        id: String(row.id),
        topicId: String(row.id),
        category: row.category ? (String(row.category) as SourceCategory) : undefined,
        title: String(row.headline),
        snippet: String(row.neutral_summary).slice(0, 180),
        updatedAt: String(row.updated_at),
      })
    }
  }

  const sourceClauses = terms.map(
    () => "(s.title || ' ' || s.excerpt || ' ' || COALESCE(s.author_handle, '') || ' ' || COALESCE(s.source_label, '')) LIKE ? ESCAPE '\\'",
  )
  const sourceParams: Array<string | number> = terms.map((t) => `%${escapeSqlLike(t)}%`)
  if (query.platform) {
    sourceClauses.push('s.platform = ?')
    sourceParams.push(query.platform)
  }
  if (query.category && query.category !== 'all') {
    if (query.category === 'ai') {
      sourceClauses.push("(s.category = 'ai' OR s.is_ai_related = 1)")
    } else {
      sourceClauses.push('s.category = ?')
      sourceParams.push(query.category)
    }
  }
  const sourceRows = database
    .prepare(
      `SELECT s.id, s.platform, s.source_label, s.category, s.title, s.excerpt, s.url, s.published_at, ts.topic_id
       FROM sources s
       LEFT JOIN topic_sources ts ON ts.source_id = s.id
       WHERE ${sourceClauses.join(' AND ')}
       ORDER BY s.published_at DESC
       LIMIT ?`,
    )
    .all(...sourceParams, limit) as DbRow[]

  for (const row of sourceRows) {
    hits.push({
      kind: 'source',
      id: String(row.id),
      sourceId: String(row.id),
      topicId: row.topic_id ? String(row.topic_id) : undefined,
      platform: String(row.platform) as Platform,
      sourceLabel: row.source_label ? String(row.source_label) : undefined,
      category: row.category ? (String(row.category) as SourceCategory) : undefined,
      title: String(row.title),
      snippet: String(row.excerpt).slice(0, 180),
      url: String(row.url),
      updatedAt: String(row.published_at),
    })
  }

  const articleClauses = [
    "status = 'ok'",
    ...terms.map(() => "(title || ' ' || plain_text) LIKE ? ESCAPE '\\'"),
  ]
  const articleParams: Array<string | number> = terms.map((t) => `%${escapeSqlLike(t)}%`)
  const articleRows = database
    .prepare(
      `SELECT url_hash, url, title, excerpt, plain_text, fetched_at
       FROM article_cache
       WHERE ${articleClauses.join(' AND ')}
       ORDER BY fetched_at DESC
       LIMIT ?`,
    )
    .all(...articleParams, limit) as DbRow[]

  for (const row of articleRows) {
    hits.push({
      kind: 'article',
      id: String(row.url_hash),
      title: String(row.title),
      snippet: String(row.excerpt || row.plain_text).slice(0, 180),
      url: String(row.url),
      updatedAt: String(row.fetched_at),
    })
  }

  return hits.slice(0, limit)
}

export function closeBackend(): void {
  closeDatabase()
  feedPayloadCache.clear()
}

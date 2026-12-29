import type { DatabaseSync, StatementSync } from 'node:sqlite'
import { detectCultureSubtags } from '../../src/lib/culture-subtags'
import type { BackendCaptureInput, BackendCaptureResult, BackendTopicDetail } from '../../src/contracts/backend'
import type { AiCircleTier, SourceItem, TopicCluster, TopicDomainTheme } from '../../src/contracts/glassnews'
import { classifyAiCircle, normalizeAiCircleTier, resolveTopicAiCircle } from '../../src/lib/ai-circle'
import { CandidateIndex, categoryToDomainTheme, computeClusterHeat, computeSparkline, inferTopicCategory, type ClusterMatchCandidate, type ClusterMatchSource } from './clustering'
import { resolveEmbeddingRerankRuntime, type EmbeddingRerankRuntimeOptions, type EmbeddingRerankQuota } from './embedding-rerank-runtime'
import { computeEmbeddingRerank } from './embedding-reranker'
import { stripWireBoilerplate } from './clustering-ontology'
import { loadLocalTranslationIndex } from '../translation-service'
import { type DbRow } from './database'
import { getAdapterById } from './sources/desktop-registry'
import type { SourceCategory } from './sources/types'
import { hash, normalizeUrl, safeUrl, detectLanguage, inferSentiment, parseAiTagsJson, sourceFromRow, db, savePublisherBatch } from './source-utils'
import { computeClusterLifecycleBadges, platformKeyOf } from './lifecycle'
import { avg, writeSnapshot, listBackendSnapshots, listBackendChanges } from './snapshots'
import { resolveCurationTopicId } from './topic-curation'
import { loadRssCurationSourceKeys, withRssCurationSourceKeys } from './curation-source-identity'

export const TOPIC_WRITE_BATCH_SIZE = 256

export function* topicIdBatches(values: Iterable<string>): Generator<string[]> {
  let batch: string[] = []
  for (const value of values) {
    batch.push(value)
    if (batch.length === TOPIC_WRITE_BATCH_SIZE) { yield batch; batch = [] }
  }
  if (batch.length) yield batch
}

export function clusterMatchSource(source: SourceItem): ClusterMatchSource {
  return {
    title: source.title, excerpt: source.excerpt, publishedAt: source.publishedAt,
    url: source.url, publisher: source.sourceLabel || source.platform,
  }
}

export function loadMatchCandidates(windowHours = 72, now = Date.now(), includeIds: ReadonlySet<string> = new Set()) {
  const database = db()
  const since = new Date(now - windowHours * 3_600_000).toISOString()
  const candidates = new Map<string, ClusterMatchCandidate & { id: string; representatives: ClusterMatchSource[]; sourceUrls: string[] }>()
  const read = (row: DbRow) => {
    const id = String(row.id)
    let match = candidates.get(id)
    if (!match) {
      match = { id, headline: String(row.headline), neutralSummary: String(row.neutral_summary),
        updatedAt: String(row.updated_at), sourceUrls: [], representatives: [] }
      candidates.set(id, match)
    }
    if (!row.url) return
    match.sourceUrls.push(String(row.url))
    const publisher = String(row.source_label || row.platform || '')
    if (match.representatives.length < 4 && !match.representatives.some((item) => item.publisher === publisher)) {
      match.representatives.push({ publisher, title: String(row.title), excerpt: String(row.excerpt),
        publishedAt: String(row.published_at), url: String(row.url) })
    }
  }
  const query = `SELECT t.id, t.headline, t.neutral_summary, t.updated_at, s.url, s.title, s.excerpt,
      s.platform, s.source_label, s.published_at
    FROM topics t LEFT JOIN topic_sources ts ON ts.topic_id = t.id
    LEFT JOIN sources s ON s.id = ts.source_id`
  const order = 'ORDER BY t.updated_at DESC, t.id ASC, s.published_at DESC, s.id ASC'
  for (const row of database.prepare(`${query} WHERE t.updated_at >= ? ${order}`).iterate(since)) read(row)
  const missing = [...includeIds].filter((id) => !candidates.has(id))
  if (missing.length) {
    // Keep the prior caller order for extra protected topics (URL tie-breaks
    // depend on insertion order in CandidateIndex).
    const loadProtected = database.prepare(`${query} JOIN json_each(?) requested ON t.id = requested.value
      ORDER BY requested.key, s.published_at DESC, s.id ASC`)
    for (const batch of topicIdBatches(missing)) {
      for (const row of loadProtected.iterate(JSON.stringify(batch))) read(row)
    }
  }
  return new CandidateIndex([...candidates.values()], loadLocalTranslationIndex(), windowHours)
}

type MatchCandidates = ReturnType<typeof loadMatchCandidates>

const INSERT_TOPIC = `INSERT OR IGNORE INTO topics
  (id, headline, neutral_summary, domain_theme, category, is_ai_related, ai_circle_tier, ai_tags_json, tags_json, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`

export function prepareTopicAssignment(database: DatabaseSync) {
  let insert: StatementSync | undefined
  return (source: SourceItem, sensitivity: number, candidates: MatchCandidates, forceId?: string) =>
    ensureTopic(source, sensitivity, candidates, forceId, () => insert ??= database.prepare(INSERT_TOPIC))
}

export function ensureTopicForSource(source: SourceItem, sensitivity: number, candidates: MatchCandidates, forceId?: string): string {
  return ensureTopic(source, sensitivity, candidates, forceId, () => db().prepare(INSERT_TOPIC))
}

function ensureTopic(
  source: SourceItem, sensitivity: number, candidates: MatchCandidates, forceId: string | undefined, insert: () => StatementSync,
): string {
  const best = candidates.match(clusterMatchSource(source), sensitivity)
  if (best && !forceId) return best.id

  const basis = `${source.title} ${source.excerpt}`
  const id = forceId ?? `topic_${hash(`${source.platform}|${source.id}|${basis}`)}`
  const category = source.category ?? inferTopicCategory(basis, 'hot')
  const headline = stripWireBoilerplate(source.title) || source.title
  const aiResolved = resolveTopicAiCircle({
    headline,
    summary: source.excerpt,
    category,
    sources: [{ ...source, category, aiCircleTier: source.aiCircleTier }],
  })
  const aiCircleTier: AiCircleTier = aiResolved.tier
  const isAiRelated = aiCircleTier !== 'none'
  const aiTags = Array.from(new Set([...(source.aiTags ?? []), ...aiResolved.aiTags]))
  const theme = categoryToDomainTheme(category)
  const tags = [category, ...(theme && theme !== category ? [theme] : [])]
  insert().run(
      id,
      headline,
      source.excerpt,
      theme ?? null,
      category,
      isAiRelated ? 1 : 0,
      aiCircleTier,
      JSON.stringify(aiTags),
      JSON.stringify(tags),
      computeClusterHeat([source]),
      '等待更多中英文信号',
      JSON.stringify([computeClusterHeat([source])]),
      new Date().toISOString(),
    )
  candidates.upsert({ id, headline: source.title, neutralSummary: source.excerpt,
    updatedAt: source.publishedAt, sourceUrls: [source.url], representatives: [clusterMatchSource(source)] })
  return id
}

export interface EmbeddingReconcileOptions extends EmbeddingRerankRuntimeOptions {
  threshold?: number
  windowHours?: number
  maxCandidatesPerSource?: number
  candidates?: CandidateIndex
}

export interface EmbeddingReconcileSummary {
  enabled: boolean
  checked: number
  applied: number
  moved: number
  fallbacks: number
  calls: number
}

function prepareRerankMove(database: DatabaseSync) {
  const exists = database.prepare('SELECT 1 FROM topics WHERE id = ?')
  const protectsTopic = database.prepare(`
    SELECT EXISTS (SELECT 1 FROM progress_receipts WHERE topic_id = :topic_id)
      OR EXISTS (SELECT 1 FROM evidence_exclusions WHERE topic_id = :topic_id)
      OR EXISTS (SELECT 1 FROM topic_rumor_state WHERE topic_id = :topic_id AND user_override_state IS NOT NULL)
      OR EXISTS (SELECT 1 FROM dossier_items WHERE entity_id = :topic_id AND item_kind = 'topic') AS protected
  `)
  const unlink = database.prepare('DELETE FROM topic_sources WHERE source_id = ?')
  const attach = database.prepare('INSERT OR IGNORE INTO topic_sources (topic_id, source_id) VALUES (?, ?)')
  const deleteEmpty = database.prepare('DELETE FROM topics WHERE id = ? AND NOT EXISTS (SELECT 1 FROM topic_sources WHERE topic_id = ?)')
  const update = prepareTopicMetrics(database)
  return (sourceId: string, fromTopicId: string | null, toTopicId: string): boolean => {
    if (fromTopicId === toTopicId || !exists.get(toTopicId)) return false
    // Re-read protection after the asynchronous model response, not at batch start.
    const protectedFrom = fromTopicId && Boolean(protectsTopic.get({ ':topic_id': fromTopicId })?.protected)
    return savePublisherBatch(() => {
      unlink.run(sourceId)
      attach.run(toTopicId, sourceId)
      if (fromTopicId && !protectedFrom) deleteEmpty.run(fromTopicId, fromTopicId)
      update(toTopicId)
      if (fromTopicId && exists.get(fromTopicId)) update(fromTopicId)
      return true
    })
  }
}

// Quota and tie-breaking depend on order. Pull only the next candidate after settlement.
function visitSerially<T>(items: readonly T[], visit: (item: T) => Promise<void | false>): Promise<void> {
  const iterator = items.values()
  function next(): Promise<void> {
    const item = iterator.next()
    if (item.done) return Promise.resolve()
    return visit(item.value).then((result) => result === false ? undefined : next())
  }
  return next()
}

/**
 * R26 可选 Embedding 灰区重排：仅对词法未强命中（灰区/新建）的已入库来源，
 * 用显式启用的 Embedding 端点评估其他候选专题；未启用时零网络零开销。
 */
export async function reconcileEmbeddingReranks(
  sourceIds: readonly string[],
  options: EmbeddingReconcileOptions = {},
): Promise<EmbeddingReconcileSummary> {
  const summary: EmbeddingReconcileSummary = { enabled: false, checked: 0, applied: 0, moved: 0, fallbacks: 0, calls: 0 }
  if (!sourceIds.length) return summary
  const runtime = await resolveEmbeddingRerankRuntime(options)
  const settings = runtime.settings
  if (!settings?.enabled) return summary
  summary.enabled = true
  const threshold = options.threshold ?? 0.24
  const database = db()
  const candidates = options.candidates ?? loadMatchCandidates(options.windowHours ?? 72, options.now?.() ?? Date.now())
  const uniqueIds = [...new Set(sourceIds)].sort()
  const bySource = database.prepare(`
    SELECT s.*, ts.topic_id FROM sources AS s
    LEFT JOIN topic_sources AS ts ON ts.source_id = s.id
    WHERE s.id = ? LIMIT 1
  `)
  const linkedSources = database.prepare('SELECT COUNT(*) AS n FROM topic_sources WHERE topic_id = ?')
  let move: ReturnType<typeof prepareRerankMove> | undefined
  await visitSerially(uniqueIds, async (sourceId) => {
    if (runtime.quota.remaining() <= 0) return false
    const row = bySource.get(sourceId) as DbRow | undefined
    if (!row) return
    const source = sourceFromRow(row)
    const currentTopicId = row.topic_id ? String(row.topic_id) : null
    // 已强命中的多来源专题不参与重排；仅单来源/新建来源（灰区）值得付出向量调用成本。
    const lexical = candidates.match(clusterMatchSource(source), threshold)
    if (lexical && lexical.score >= threshold && currentTopicId) {
      const linkedCount = linkedSources.get(currentTopicId)
      if (Number(linkedCount?.n ?? 0) > 1) return
    }
    const grays = candidates.findGrayZoneCandidates(clusterMatchSource(source), {
      threshold,
      low: 0.14,
      high: 0.36,
      excludeIds: currentTopicId ? new Set([currentTopicId]) : undefined,
      limit: options.maxCandidatesPerSource ?? 3,
    })
    if (!grays.length) return
    summary.checked += 1
    const best = { id: null as string | null, score: -Infinity }
    await visitSerially(grays, async (gray) => {
      if (!runtime.quota.tryConsume()) return false
      summary.calls += 1
      let result
      try {
        result = await computeEmbeddingRerank(
          `${source.title} ${source.excerpt}`.trim(),
          `${gray.headline} ${gray.neutralSummary}`.trim(),
          gray.lexicalScore,
          {
            settings,
            apiKey: runtime.apiKey,
            fetchImpl: options.fetchImpl,
            db: options.db ?? database,
            now: options.now,
            timeoutMs: options.timeoutMs,
          },
        )
      } catch {
        result = { applied: false as const, reason: 'error' as const }
      }
      if (result.applied && typeof result.score === 'number') {
        summary.applied += 1
        if (result.score >= threshold && result.score > best.score) {
          best.id = gray.id
          best.score = result.score
        }
      } else {
        summary.fallbacks += 1
      }
    })
    if (best.id && (move ??= prepareRerankMove(database))(sourceId, currentTopicId, best.id)) summary.moved += 1
  })
  return summary
}

export function sourcesForTopic(topicId: string): SourceItem[] {
  return (
    db()
      .prepare(
        'SELECT s.* FROM sources s JOIN topic_sources ts ON ts.source_id = s.id WHERE ts.topic_id = ? ORDER BY s.published_at DESC, s.id ASC',
      )
      .all(topicId) as DbRow[]
  ).map(sourceFromRow)
}

export function saveSource(
  source: SourceItem,
  rawPayload: unknown,
  preferredTopicId?: string,
  stableDedupe = false,
  sensitivity = 0.24,
  batch?: MatchCandidates,
): { inserted: boolean; changed: boolean; topicId: string; sourceId: string; priorTitle?: string } {
  const database = db()
  const label = source.sourceLabel || getAdapterById(source.platform)?.label
  const tagsJson = JSON.stringify(detectCultureSubtags(source.title + ' ' + source.excerpt, label))
  const rssPublished = source.platform === 'rss' && rawPayload && typeof rawPayload === 'object' &&
    'publishedAt' in rawPayload && typeof rawPayload.publishedAt === 'string' &&
    Number.isFinite(Date.parse(rawPayload.publishedAt))
    ? source.publishedAt : null
  const contentHash = stableDedupe
    ? hash(`${source.platform}|${source.id}|${source.url}|${source.title}`)
    : hash(`${source.url}|${source.title}|${source.publishedAt}|${source.excerpt}`)
  const existingColumns = 'id, title, url, source_label, culture_tags_json, excerpt, engagement_score, source_rank, heat_raw, category, is_ai_related, ai_circle_tier, ai_tags_json, network_tier, published_at, time_basis, source_updated_at, external_item_id, comment_rss_url'
  const existing =
    (database.prepare(`SELECT ${existingColumns} FROM sources WHERE content_hash = ?`).get(contentHash) as DbRow | undefined) ??
    (database.prepare(`SELECT ${existingColumns} FROM sources WHERE id = ?`).get(source.id) as DbRow | undefined)

  const existingId = existing ? String(existing.id) : null
  const effectiveSourceId = existingId ?? source.id
  const nextLabel = label ?? null
  const nextCategory = source.category ?? (existing?.category == null ? null : String(existing.category))
  const nextNetworkTier = source.networkTier ?? (existing?.network_tier == null ? null : String(existing.network_tier))
  const nextPublishedAt = rssPublished ?? (existing?.published_at == null ? null : String(existing.published_at))
  const nextTimeBasis = source.timeBasis ?? (existing?.time_basis == null ? 'unknown' : String(existing.time_basis))
  const nextSourceUpdatedAt = source.sourceUpdatedAt ?? (existing?.source_updated_at == null ? null : String(existing.source_updated_at))
  const nextExternalItemId = source.externalItemId ?? (existing?.external_item_id == null ? null : String(existing.external_item_id))
  const nextCommentRssUrl = source.commentRssUrl ?? (existing?.comment_rss_url == null ? null : String(existing.comment_rss_url))
  const nullishText = (value: unknown) => (value == null ? null : String(value))
  const nullableNumber = (value: unknown) => (value == null ? null : Number(value))
  const nextAiTier = resolveTopicAiCircle({
    headline: source.title,
    summary: source.excerpt,
    category: nextCategory ?? source.category,
    sources: [{ ...source, category: nextCategory ?? source.category, sourceLabel: label ?? source.sourceLabel }],
  }).tier
  const nextIsAiRelated = nextAiTier !== 'none' || source.isAiRelated === true
  const changed = Boolean(existing) && (
    nullishText(existing?.source_label) !== nextLabel ||
    nullishText(existing?.culture_tags_json) !== tagsJson ||
    String(existing?.title ?? '') !== source.title ||
    String(existing?.url ?? '') !== source.url ||
    String(existing?.excerpt ?? '') !== String(source.excerpt ?? '') ||
    Number(existing?.engagement_score ?? 0) !== Number(source.engagementScore ?? 0) ||
    nullableNumber(existing?.source_rank) !== (source.sourceRank ?? null) ||
    nullishText(existing?.heat_raw) !== (source.heatRaw ?? null) ||
    nullishText(existing?.category) !== nextCategory ||
    Number(existing?.is_ai_related ?? 0) !== (nextIsAiRelated ? 1 : 0) ||
    nullishText(existing?.ai_circle_tier) !== nextAiTier ||
    nullishText(existing?.ai_tags_json) !== JSON.stringify(source.aiTags ?? []) ||
    nullishText(existing?.network_tier) !== nextNetworkTier ||
    nullishText(existing?.published_at) !== nextPublishedAt ||
    nullishText(existing?.time_basis) !== nextTimeBasis ||
    nullishText(existing?.source_updated_at) !== nextSourceUpdatedAt ||
    nullishText(existing?.external_item_id) !== nextExternalItemId ||
    nullishText(existing?.comment_rss_url) !== nextCommentRssUrl
  )

  const existingTopicLink = existingId
    ? (database
        .prepare('SELECT topic_id FROM topic_sources WHERE source_id = ? LIMIT 1')
        .get(existingId) as DbRow | undefined)
    : undefined

  let topicId =
    preferredTopicId && database.prepare('SELECT id FROM topics WHERE id = ?').get(preferredTopicId)
      ? preferredTopicId
      : existingTopicLink
        ? String(existingTopicLink.topic_id)
        : ensureTopicForSource(source, sensitivity, batch ?? loadMatchCandidates())

  // 人工合并/拆分纠偏优先：命中活动纠偏时强制落到目标 topic（保真不被重算覆盖）。
  const curatedTopicId = resolveCurationTopicId(database, topicId, effectiveSourceId)
  if (curatedTopicId && database.prepare('SELECT id FROM topics WHERE id = ?').get(curatedTopicId)) {
    topicId = curatedTopicId
  }

  if (existingId) {
    if (changed) {
      database
        .prepare(
          `UPDATE sources
           SET title = ?, url = ?, source_label = ?, culture_tags_json = ?, excerpt = ?, captured_at = ?, engagement_score = ?, source_rank = ?, heat_raw = ?, category = COALESCE(?, category), is_ai_related = ?, ai_circle_tier = ?, ai_tags_json = ?, network_tier = COALESCE(?, network_tier), raw_payload = ?, published_at = COALESCE(?, published_at), time_basis = ?, source_updated_at = COALESCE(?, source_updated_at), external_item_id = COALESCE(?, external_item_id), comment_rss_url = COALESCE(?, comment_rss_url)
           WHERE id = ?`,
        )
        .run(
          source.title, source.url, nextLabel, tagsJson,
          source.excerpt,
          source.capturedAt ?? new Date().toISOString(),
          source.engagementScore,
          source.sourceRank ?? null,
          source.heatRaw ?? null,
          source.category ?? null,
          nextIsAiRelated ? 1 : 0,
          nextAiTier,
          JSON.stringify(source.aiTags ?? []),
          source.networkTier ?? null,
          JSON.stringify(rawPayload),
          rssPublished,
          nextTimeBasis,
          source.sourceUpdatedAt ?? null,
          source.externalItemId ?? null,
          source.commentRssUrl ?? null,
          existingId,
        )
    } else {
      database
        .prepare('UPDATE sources SET captured_at = ? WHERE id = ?')
        .run(source.capturedAt ?? new Date().toISOString(), existingId)
    }
  } else {
    database
      .prepare(
        `INSERT OR IGNORE INTO sources
          (id, url, platform, region, detected_lang, title, excerpt, author_handle, published_at, captured_at, engagement_score, sentiment, content_hash, raw_payload, category, is_ai_related, ai_circle_tier, ai_tags_json, source_rank, heat_raw, network_tier, article_cached, source_label, culture_tags_json, first_seen_at, last_seen_at, consecutive_runs, best_rank, time_basis, source_updated_at, external_item_id, comment_rss_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
          nextIsAiRelated ? 1 : 0,
          nextAiTier,
          JSON.stringify(source.aiTags ?? []),
        source.sourceRank ?? null,
        source.heatRaw ?? null,
        source.networkTier ?? null,
        source.articleCached ? 1 : 0,
        label ?? null, tagsJson,
        source.capturedAt ?? new Date().toISOString(),
        source.capturedAt ?? new Date().toISOString(),
        1,
        source.sourceRank ?? null,
        nextTimeBasis,
        source.sourceUpdatedAt ?? null,
        source.externalItemId ?? null,
        source.commentRssUrl ?? null,
      )
  }

  database
    .prepare('INSERT OR IGNORE INTO topic_sources(topic_id, source_id) VALUES (?, ?)')
    .run(topicId, effectiveSourceId)

  batch?.appendSource(topicId, clusterMatchSource(source))
  return { inserted: !existingId, changed, topicId, sourceId: effectiveSourceId, priorTitle: existing ? String(existing.title) : undefined }
}

const SHORT_HEADLINE_PLATFORMS = new Set(['weibo', 'douyin', 'baidu', 'googletrends'])

export function selectRepresentativeSource(sources: SourceItem[]): SourceItem | undefined {
  const chinese = sources.filter((source) => source.region === 'cn')
  const candidates = chinese.length && chinese.length < sources.length ? chinese : sources
  const quality = (source: SourceItem) => {
    const cleaned = stripWireBoilerplate(source.title)
    const chinese = /[\u3400-\u9fff]/.test(cleaned)
    const inRange = chinese ? cleaned.length >= 12 && cleaned.length <= 48 : cleaned.length >= 28 && cleaned.length <= 110
    const fullText = source.articleCached || source.platform === 'rss' || getAdapterById(source.platform)?.hasFullText
    return (inRange ? 5 : 0) + (fullText ? 3 : 0) -
      (SHORT_HEADLINE_PLATFORMS.has(source.platform) ? 4 : 0) - (cleaned !== source.title.trim() ? 4 : 0)
  }
  return [...candidates].sort((a, b) => quality(b) - quality(a) ||
    (a.sourceRank ?? 999) - (b.sourceRank ?? 999) ||
    Date.parse(b.publishedAt) - Date.parse(a.publishedAt) || a.id.localeCompare(b.id))[0]
}

const WRITE_TOPIC_METRICS = `UPDATE topics
  SET headline = ?, neutral_summary = ?, domain_theme = ?, culture_tags_json = ?, category = ?, is_ai_related = ?, ai_circle_tier = ?, ai_tags_json = ?, heat_index = ?, temperature_gap_score = ?, temperature_gap_label = ?, sparkline_json = ?, updated_at = ?
  WHERE id = ?`

function prepareTopicMetrics(database: DatabaseSync) {
  const metadata = database.prepare('SELECT sparkline_json, category FROM topics WHERE id = ?')
  const list = database.prepare(
    'SELECT s.* FROM sources s JOIN topic_sources ts ON ts.source_id = s.id WHERE ts.topic_id = ? ORDER BY s.published_at DESC, s.id ASC',
  )
  const write = database.prepare(WRITE_TOPIC_METRICS)
  return (topicId: string) => writeTopicMetrics(write, topicId, metadata.get(topicId), list.all(topicId).map(sourceFromRow))
}

export function updateMetrics(topicId: string): void {
  prepareTopicMetrics(db())(topicId)
}

/** Read a bounded topic/source join for each chunk while retaining the exact old metrics computation. */
export function updateTopicMetricsBatch(database: DatabaseSync, topicIds: Iterable<string>): void {
  const read = database.prepare(`
    SELECT t.id AS metric_topic_id, t.sparkline_json AS metric_sparkline, t.category AS metric_category, s.*
    FROM topics t JOIN topic_sources ts ON ts.topic_id = t.id JOIN sources s ON s.id = ts.source_id
    WHERE t.id IN (SELECT value FROM json_each(?))
    ORDER BY t.id ASC, s.published_at DESC, s.id ASC
  `)
  const write = database.prepare(WRITE_TOPIC_METRICS)
  for (const ids of topicIdBatches(topicIds)) {
    const topics = new Map<string, { metadata: DbRow; sources: SourceItem[] }>()
    for (const row of read.iterate(JSON.stringify(ids))) {
      const id = String(row.metric_topic_id)
      let entry = topics.get(id)
      if (!entry) {
        entry = { metadata: { sparkline_json: row.metric_sparkline, category: row.metric_category }, sources: [] }
        topics.set(id, entry)
      }
      entry.sources.push(sourceFromRow(row))
    }
    // Preserve the same write order as the original caller iteration.
    for (const id of ids) {
      const entry = topics.get(id)
      if (entry) writeTopicMetrics(write, id, entry.metadata, entry.sources)
    }
  }
}

function writeTopicMetrics(write: StatementSync, topicId: string, existingTopic: DbRow | undefined, sources: SourceItem[]): void {
  const latest = sources[0]
  if (!latest) return

  const cn = sources.filter((item) => item.region === 'cn')
  const en = sources.filter((item) => item.region === 'en')
  const hasCrossLang = cn.length > 0 && en.length > 0
  const cnAvg = avg(cn)
  const enAvg = avg(en)
  const gap = hasCrossLang ? Math.round(Math.abs(cnAvg - enAvg) * 100) : 0
  const heat = computeClusterHeat(sources)
  const leadSource = selectRepresentativeSource(sources) ?? latest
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
  const headline = stripWireBoilerplate(leadSource.title) || leadSource.title
  const aiCircle = resolveTopicAiCircle({
    headline,
    summary: leadSource.excerpt,
    category,
    sources,
  })
  const aiCircleTier: AiCircleTier =
    aiCircle.tier === 'none' && category === 'ai' ? 'core' : aiCircle.tier
  const isAiRelated = aiCircleTier !== 'none'
  const aiTags = aiCircle.aiTags
  const theme = categoryToDomainTheme(category)

  write.run(
      headline,
      leadSource.excerpt,
      theme ?? null,
      JSON.stringify([...new Set(sources.flatMap(s => s.cultureTags ?? []))]),
      category,
      isAiRelated ? 1 : 0,
      aiCircleTier,
      JSON.stringify(aiTags),
      heat,
      gap,
      gapLabel,
      JSON.stringify(sparkline),
      latest.publishedAt,
      topicId,
    )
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

function clusterFromRow(row: DbRow, sources: SourceItem[]): TopicCluster {
  const cn = sources.filter((s) => s.region === 'cn')
  const en = sources.filter((s) => s.region === 'en')
  const aiTags = Array.from(
    new Set([...parseAiTagsJson(row.ai_tags_json), ...sources.flatMap((s) => s.aiTags ?? [])]),
  )
  const storedTier = normalizeAiCircleTier(row.ai_circle_tier)
  let aiCircleTier: AiCircleTier
  if (storedTier === 'core' || storedTier === 'broad') {
    aiCircleTier = storedTier
  } else if (row.category === 'ai') {
    aiCircleTier = 'core'
  } else if (storedTier === 'none') {
    aiCircleTier = 'none'
  } else {
    const resolved = resolveTopicAiCircle({
      headline: String(row.headline ?? ''),
      summary: String(row.neutral_summary ?? ''),
      category: row.category ? String(row.category) : undefined,
      sources,
    })
    aiCircleTier = resolved.tier !== 'none' ? resolved.tier : (row.is_ai_related ? 'core' : 'none')
  }
  const isAiRelated = aiCircleTier !== 'none'
  const platformCount = new Set(sources.map((source) => platformKeyOf(source.platform, source.sourceLabel))).size
  const seenTimes = sources
    .map((source) => Date.parse(source.firstSeenAt ?? source.capturedAt ?? source.publishedAt))
    .filter((value) => Number.isFinite(value))
  const firstSeenAt = seenTimes.length > 0 ? new Date(Math.min(...seenTimes)).toISOString() : undefined
  const maxRankDelta = Math.max(0, ...sources.map((source) => Number(source.rankDelta ?? 0)))
  const lifecycleBadges = computeClusterLifecycleBadges(
    {
      firstSeenAt,
      sources: sources.map((source) => ({
        platform: source.platform,
        sourceLabel: source.sourceLabel,
        firstSeenAt: source.firstSeenAt,
        lastSeenAt: source.lastSeenAt,
        consecutiveRuns: source.consecutiveRuns,
        rankDelta: source.rankDelta,
        publishedAt: source.publishedAt,
      })),
    },
  )
  return {
    id: String(row.id),
    headline: String(row.headline),
    neutralSummary: String(row.neutral_summary),
    domainTheme: (row.domain_theme || undefined) as TopicDomainTheme | undefined,
    cultureTags: JSON.parse(String(row.culture_tags_json ?? '[]')),
    category: row.category ? (String(row.category) as SourceCategory) : undefined,
    isAiRelated,
    aiCircleTier,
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
    firstSeenAt,
    platformCount,
    maxRankDelta,
    lifecycleBadges,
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

/** `since`（ISO 时间）只取此后更新过的话题。 */
export function listBackendClusters(page?:{offset:number;limit:number}, database: DatabaseSync = db(), since = ''): TopicCluster[] {
  const rows=database.prepare(`SELECT t.* FROM topics t
    WHERE EXISTS (SELECT 1 FROM topic_sources ts WHERE ts.topic_id=t.id)
      AND (?1 = '' OR julianday(t.updated_at) >= julianday(?1))
    ORDER BY t.heat_index DESC,t.updated_at DESC,t.id LIMIT ?2 OFFSET ?3`).all(since,page?.limit??-1,page?.offset??0)
  const sourceRows = database.prepare(`SELECT ts.topic_id,s.* FROM topic_sources ts JOIN sources s ON s.id=ts.source_id
      WHERE ts.topic_id IN (SELECT value FROM json_each(?)) ORDER BY s.published_at DESC,s.id`).all(JSON.stringify(rows.map(r=>r.id)))
  const members = loadRssCurationSourceKeys(database, sourceRows.map(({ id, platform }) => ({ id: String(id), platform: String(platform) })))
  const grouped = new Map<string, SourceItem[]>()
  for (const row of sourceRows) {
    const key = String(row.topic_id)
    const items = grouped.get(key) ?? []
    items.push(withRssCurationSourceKeys(sourceFromRow(row), members))
    grouped.set(key, items)
  }
  return rows.map(row=>clusterFromRow(row,grouped.get(String(row.id))??[]))
}

export function getBackendTopicDetail(topicId: string): BackendTopicDetail | null {
  const database = db()
  const row = database.prepare('SELECT * FROM topics WHERE id = ?').get(topicId) as DbRow | undefined
  if (!row) return null
  const sources = sourcesForTopic(topicId)
  const members = loadRssCurationSourceKeys(database, sources)
  const cluster = clusterFromRow(row, sources.map((source) => withRssCurationSourceKeys(source, members)))
  return { cluster, snapshots: listBackendSnapshots(topicId), changes: listBackendChanges(topicId) }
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
  const aiMeta = classifyAiCircle({ title, excerpt, category, platform: 'manual' })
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
    aiCircleTier: aiMeta.tier,
    aiTags: aiMeta.aiTags,
    networkTier: lang === 'zh' ? 'cn-direct' : 'global',
  }
  let target = input.clusterId
  if (input.targetMode === 'existing' && (!target || !db().prepare('SELECT 1 FROM topics WHERE id=?').get(target)))
    return {ok:false,error:'目标专题不存在，请重新选择'}
  if (input.targetMode === 'new') {
    target = ensureTopicForSource(source,1,loadMatchCandidates(), 'topic_'+crypto.randomUUID())
  }
  const result = saveSource(source, { rawInput: raw, manual: true }, target)
  source.id = result.sourceId
  updateMetrics(result.topicId)
  if (input.targetMode === 'new') db().prepare('UPDATE topics SET headline=?,domain_theme=COALESCE(?,domain_theme) WHERE id=?').run(title,input.domainTheme??null,result.topicId)
  writeSnapshot(result.topicId, 'source_captured')
  return {
    ok: true,
    source,
    topicId: result.topicId, sourceId: result.sourceId,
    cluster: getBackendTopicDetail(result.topicId)?.cluster,
  }
}

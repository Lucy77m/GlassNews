import { selectRepresentativeSource } from './source-ranking'
import { stripWireBoilerplate } from './clustering-ontology'
import { sourceFromRow } from './source-utils'
import { withoutMergedTopics } from './merged-topics'
import type { DatabaseSync } from 'node:sqlite'
import type { TimeBasis } from '../../src/contracts/glassnews'
import type {
  RumorDomain,
  RumorEvidenceQuote,
  RumorListQuery,
  RumorListResult,
  RumorOverrideInput,
  RumorSignal,
  RumorState,
  TopicRumorItem,
} from '../../src/contracts/provenance'
import {
  computeTopicProvenanceRecords,
  saveSourceProvenanceRecords,
  type ProvenanceSourceInput,
} from './provenance'
import {
  RUMOR_NEUTRAL_DISCLAIMER,
  classifyRumorDomain,
  classifySourceRumorSignal,
  resolveRumorTransition,
  type RumorSignalItem,
} from '../../src/core/rumor-pure'

export { RUMOR_NEUTRAL_DISCLAIMER, classifyRumorDomain, classifySourceRumorSignal }

/* 传闻信号识别、领域分类与事件级状态聚合已移至 `src/core/rumor-pure` 并在此复用。 */

/**
 * 计算并落盘单个事件的 `source_provenance` 与 `topic_rumor_state`（幂等且保留用户手动覆写）。
 */
export function computeAndStoreTopicProvenanceAndRumor(
  db: DatabaseSync,
  topicId: string,
  nowIso = new Date().toISOString(),
): { autoState: RumorState; rumorDomain: RumorDomain } | null {
  const topicRow = db.prepare(
    'SELECT id, headline, neutral_summary, category FROM topics WHERE id = ?',
  ).get(topicId) as Record<string, unknown> | undefined
  if (!topicRow) return null

  const sourceRows = db.prepare(`
    SELECT s.*
    FROM topic_sources ts
    JOIN sources s ON s.id = ts.source_id
    WHERE ts.topic_id = ?
    ORDER BY COALESCE(s.published_at, s.captured_at) ASC, s.id ASC
  `).all(topicId) as Array<Record<string, unknown>>

  const sources: ProvenanceSourceInput[] = sourceRows.map((row) => ({
    id: String(row.id),
    url: String(row.url ?? ''),
    platform: String(row.platform ?? ''),
    sourceLabel: row.source_label ? String(row.source_label) : undefined,
    title: String(row.title ?? ''),
    excerpt: String(row.excerpt ?? ''),
    publishedAt: row.published_at ? String(row.published_at) : undefined,
    capturedAt: row.captured_at ? String(row.captured_at) : undefined,
    timeBasis: (String(row.time_basis ?? 'unknown') as TimeBasis),
    articleCached: Number(row.article_cached ?? 0) === 1,
  }))

  const provRecords = computeTopicProvenanceRecords(topicId, sources, classifySourceRumorSignal, nowIso)
  saveSourceProvenanceRecords(db, provRecords)

  if (sources.length > 1) {
    const reprints = new Set(provRecords.filter(item => item.isReprint).map(item => item.sourceId))
    const lead = selectRepresentativeSource(sourceRows.map(row => ({
      ...sourceFromRow(row), isReprint: reprints.has(String(row.id)),
    })))
    if (lead) db.prepare('UPDATE topics SET headline=?, neutral_summary=? WHERE id=?')
      .run(stripWireBoilerplate(lead.title) || lead.title, lead.excerpt || lead.title, topicId)
  }

  const excludedRows = db.prepare(
    'SELECT source_id FROM evidence_exclusions WHERE topic_id = ?',
  ).all(topicId) as Array<Record<string, unknown>>
  const excludedSet = new Set(excludedRows.map((r) => String(r.source_id)))

  const active = provRecords
    .map((rec, idx) => ({ rec, src: sources[idx] }))
    .filter(({ src }) => !excludedSet.has(src.id))

  const marketItems = active.filter((x) => x.rec.rumorSignal === 'market_signal')
  const rumorItems = active.filter((x) => x.rec.rumorSignal === 'rumor')
  const confirmItems = active.filter((x) => x.rec.rumorSignal === 'confirmed')
  const debunkItems = active.filter((x) => x.rec.rumorSignal === 'debunked')
  const disputedItems = active.filter((x) => x.rec.rumorSignal === 'disputed')

  const signalItems: RumorSignalItem[] = active.map(({ rec, src }) => ({
    sourceId: src.id,
    title: src.title,
    signal: rec.rumorSignal,
    ...(rec.rumorSnippet ? { rumorSnippet: rec.rumorSnippet } : {}),
    ...(src.capturedAt ? { capturedAt: src.capturedAt } : {}),
    ...(src.publishedAt ? { publishedAt: src.publishedAt } : {}),
  }))

  const { autoState, beforeSourceId, beforeSnippet, afterSourceId, afterSnippet, transitionedAt } =
    resolveRumorTransition(signalItems, nowIso)

  const rumorDomain = classifyRumorDomain(
    String(topicRow.category ?? 'hot'),
    String(topicRow.headline ?? ''),
    String(topicRow.neutral_summary ?? ''),
  )

  db.prepare(`
    INSERT INTO topic_rumor_state (
      topic_id, rumor_domain, auto_state, before_source_id, before_snippet,
      after_source_id, after_snippet, transitioned_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(topic_id) DO UPDATE SET
      rumor_domain = excluded.rumor_domain,
      auto_state = excluded.auto_state,
      before_source_id = excluded.before_source_id,
      before_snippet = excluded.before_snippet,
      after_source_id = excluded.after_source_id,
      after_snippet = excluded.after_snippet,
      transitioned_at = excluded.transitioned_at,
      updated_at = excluded.updated_at
  `).run(
    topicId,
    rumorDomain,
    autoState,
    beforeSourceId,
    beforeSnippet,
    afterSourceId,
    afterSnippet,
    transitionedAt,
    nowIso,
  )
  queueRumorDocument(db, topicId)

  return { autoState, rumorDomain }
}

/** The search text shows the state itself, which can change while the topic stays the same. */
function queueRumorDocument(db: DatabaseSync, topicId: string): void {
  db.prepare("INSERT OR IGNORE INTO index_pending (doc_id, kind, entity_id) VALUES ('rumor:' || ?, 'rumor', ?)").run(topicId, topicId)
}

/** 批量回填或刷新指定事件集合的溯源与传闻状态。 */
export function refreshProvenanceForTopics(db: DatabaseSync, topicIds: Iterable<string>, nowIso = new Date().toISOString()): number {
  let count = 0
  for (const id of topicIds) {
    if (computeAndStoreTopicProvenanceAndRumor(db, id, nowIso)) count += 1
  }
  return count
}

/** 本地用户手动覆写某事件的传闻状态（传入 state=null 还原自动判定）。 */
export function setTopicRumorOverride(db: DatabaseSync, input: RumorOverrideInput, nowIso = new Date().toISOString()): boolean {
  const exists = db.prepare('SELECT id, headline, neutral_summary, category FROM topics WHERE id = ?').get(input.topicId) as Record<string, unknown> | undefined
  if (!exists) return false

  const rowExists = db.prepare('SELECT 1 FROM topic_rumor_state WHERE topic_id = ?').get(input.topicId)
  if (!rowExists) {
    computeAndStoreTopicProvenanceAndRumor(db, input.topicId, nowIso)
  }

  if (input.state === null) {
    db.prepare(`
      UPDATE topic_rumor_state
      SET user_override_state = NULL, user_override_note = NULL, user_override_at = NULL, updated_at = ?
      WHERE topic_id = ?
    `).run(nowIso, input.topicId)
  } else {
    db.prepare(`
      UPDATE topic_rumor_state
      SET user_override_state = ?, user_override_note = ?, user_override_at = ?, updated_at = ?
      WHERE topic_id = ?
    `).run(input.state, input.note?.trim() || null, nowIso, nowIso, input.topicId)
  }
  queueRumorDocument(db, input.topicId)
  return true
}

function chunked<T>(items: T[], size = 300): T[][] {
  const chunks: T[][] = []
  for (let index = 0; index < items.length; index += size) chunks.push(items.slice(index, index + size))
  return chunks
}

function buildEvidenceQuote(
  row: Record<string, unknown> | undefined,
  sourceId: string | null | undefined,
  snippet: string | null | undefined,
  excludedSet: Set<string>,
): RumorEvidenceQuote | undefined {
  if (!sourceId || excludedSet.has(sourceId) || !row) return undefined
  const timeBasis = String(row.time_basis ?? 'unknown') as TimeBasis
  const trusted = timeBasis === 'source-published' || timeBasis === 'source-updated'
  return {
    sourceId: String(row.id),
    label: String(row.source_label ?? row.platform ?? ''),
    platform: String(row.platform ?? ''),
    url: String(row.url ?? ''),
    title: String(row.title ?? ''),
    snippet: String(snippet ?? row.title ?? ''),
    observedAt: String(row.captured_at ?? row.published_at ?? ''),
    publishedAt: trusted && row.published_at ? String(row.published_at) : undefined,
    timeBasis,
  }
}

/** 列出传闻观察室条目（支持 6 档领域、5 态筛选、时间窗口与关键词搜索，扣除转载重复）。 */
export function listRumorTopics(db: DatabaseSync, query: RumorListQuery = {}, now = new Date()): RumorListResult {
  const hours = Math.max(1, Math.min(720, Number(query.hours ?? 72)))
  const limit = Math.max(1, Math.min(200, Number(query.limit ?? 60)))
  const sinceIso = new Date(now.getTime() - hours * 3_600_000).toISOString()
  const searchLower = (query.search ?? '').trim().toLowerCase()

  const rows = db.prepare(`
    SELECT r.topic_id, r.rumor_domain, r.auto_state, r.user_override_state, r.user_override_note,
           r.user_override_at, r.before_source_id, r.before_snippet, r.after_source_id,
           r.after_snippet, r.transitioned_at, r.updated_at,
           t.headline, t.neutral_summary, t.category
    FROM topic_rumor_state r
    JOIN topics t ON t.id = r.topic_id
    WHERE COALESCE(r.user_override_state, r.auto_state) <> 'none'
      AND r.updated_at >= ? AND ${withoutMergedTopics(db, 'r.topic_id')}
    ORDER BY r.updated_at DESC, r.topic_id ASC
    LIMIT 400
  `).all(sinceIso) as Array<Record<string, unknown>>

  const countsByStatus: RumorListResult['countsByStatus'] = {
    unverified: 0,
    confirmed: 0,
    debunked: 0,
    disputed: 0,
    market_signal: 0,
  }
  const countsByDomain: RumorListResult['countsByDomain'] = {
    'tech-ai': 0,
    'finance-biz': 0,
    society: 0,
    'ent-gossip': 0,
    sports: 0,
    general: 0,
  }

  const allItems: TopicRumorItem[] = []
  const topicIds = rows.map((row) => String(row.topic_id)).filter(Boolean)

  // 批量取排除项、来源统计与证据来源，避免逐行 N+1 同步查询。
  const exclusionsByTopic = new Map<string, Set<string>>()
  for (const chunk of chunked(topicIds)) {
    if (chunk.length === 0) continue
    try {
      const placeholders = chunk.map(() => '?').join(',')
      const exclRows = db.prepare(
        `SELECT topic_id, source_id FROM evidence_exclusions WHERE topic_id IN (${placeholders})`,
      ).all(...chunk) as Array<Record<string, unknown>>
      for (const entry of exclRows) {
        const topicId = String(entry.topic_id)
        const set = exclusionsByTopic.get(topicId) ?? new Set<string>()
        set.add(String(entry.source_id))
        exclusionsByTopic.set(topicId, set)
      }
    } catch {
      // 旧版 schema 缺 evidence_exclusions 表时按无排除处理
    }
  }

  const statsByTopic = new Map<string, Array<Record<string, unknown>>>()
  for (const chunk of chunked(topicIds)) {
    if (chunk.length === 0) continue
    try {
      const placeholders = chunk.map(() => '?').join(',')
      const srcRows = db.prepare(`
        SELECT ts.topic_id, ts.source_id, s.url, COALESCE(s.source_label, s.platform) AS label,
               COALESCE(p.reprint_group_key, ts.source_id) AS grp,
               COALESCE(p.is_reprint, 0) AS is_reprint
        FROM topic_sources ts
        JOIN sources s ON s.id = ts.source_id
        LEFT JOIN source_provenance p ON p.source_id = ts.source_id
        WHERE ts.topic_id IN (${placeholders})
      `).all(...chunk) as Array<Record<string, unknown>>
      for (const entry of srcRows) {
        const topicId = String(entry.topic_id)
        const list = statsByTopic.get(topicId) ?? []
        list.push(entry)
        statsByTopic.set(topicId, list)
      }
    } catch {
      // 旧版 schema 缺 provenance 表时统计按空处理
    }
  }

  const evidenceSourceIds = new Set<string>()
  for (const row of rows) {
    if (row.before_source_id) evidenceSourceIds.add(String(row.before_source_id))
    if (row.after_source_id) evidenceSourceIds.add(String(row.after_source_id))
  }
  const evidenceSources = new Map<string, Record<string, unknown>>()
  for (const chunk of chunked([...evidenceSourceIds])) {
    if (chunk.length === 0) continue
    try {
      const placeholders = chunk.map(() => '?').join(',')
      const sourceRows = db.prepare(`
        SELECT id, url, platform, source_label, title, captured_at, published_at, time_basis
        FROM sources WHERE id IN (${placeholders})
      `).all(...chunk) as Array<Record<string, unknown>>
      for (const sourceRow of sourceRows) evidenceSources.set(String(sourceRow.id), sourceRow)
    } catch {
      // 来源表不可用时证据留空
    }
  }

  for (const row of rows) {
    const topicId = String(row.topic_id)
    const excludedSet = exclusionsByTopic.get(topicId) ?? new Set<string>()
    const autoState = String(row.auto_state ?? 'none') as RumorState
    const userOverrideState = row.user_override_state ? (String(row.user_override_state) as RumorState) : undefined
    const beforeSourceId = row.before_source_id ? String(row.before_source_id) : null
    const afterSourceId = row.after_source_id ? String(row.after_source_id) : null
    const beforeEvidence = buildEvidenceQuote(
      beforeSourceId ? evidenceSources.get(beforeSourceId) : undefined,
      beforeSourceId,
      row.before_snippet ? String(row.before_snippet) : null,
      excludedSet,
    )
    const afterEvidence = buildEvidenceQuote(
      afterSourceId ? evidenceSources.get(afterSourceId) : undefined,
      afterSourceId,
      row.after_snippet ? String(row.after_snippet) : null,
      excludedSet,
    )

    const resolvedAuto: RumorState =
      (autoState === 'confirmed' || autoState === 'debunked') && row.before_source_id && (!beforeEvidence || !afterEvidence)
        ? 'unverified'
        : autoState
    const effectiveState = userOverrideState ?? resolvedAuto
    if (effectiveState === 'none') continue

    const rumorDomain = (String(row.rumor_domain ?? 'general') as RumorDomain)
    const headline = String(row.headline ?? '')
    const summary = String(row.neutral_summary ?? '')

    if (searchLower && !headline.toLowerCase().includes(searchLower) && !summary.toLowerCase().includes(searchLower)) {
      continue
    }

    countsByStatus[effectiveState] += 1
    countsByDomain[rumorDomain] += 1

    if (query.domain && query.domain !== 'all' && rumorDomain !== query.domain) continue
    if (query.status && query.status !== 'all' && effectiveState !== query.status) continue

    const srcRows = (statsByTopic.get(topicId) ?? []).filter(
      (s) => !excludedSet.has(String(s.source_id)),
    )
    const groups = new Set(srcRows.map((s) => String(s.grp)))
    const reprintCollapsedCount = srcRows.filter((s) => Number(s.is_reprint) === 1).length
    const firstSrc = srcRows[0]

    allItems.push({
      topicId,
      headline,
      summary,
      category: String(row.category ?? 'hot'),
      rumorDomain,
      autoState: resolvedAuto,
      effectiveState,
      userOverrideState,
      userOverrideNote: row.user_override_note ? String(row.user_override_note) : undefined,
      userOverrideAt: row.user_override_at ? String(row.user_override_at) : undefined,
      independentSourceCount: groups.size,
      totalSourceCount: srcRows.length,
      reprintCollapsedCount,
      beforeEvidence,
      afterEvidence,
      transitionedAt: row.transitioned_at ? String(row.transitioned_at) : undefined,
      updatedAt: String(row.updated_at ?? ''),
      topUrl: firstSrc ? String(firstSrc.url) : undefined,
      topSourceLabel: firstSrc ? String(firstSrc.label) : undefined,
    })
  }

  return {
    generatedAt: now.toISOString(),
    disclaimer: RUMOR_NEUTRAL_DISCLAIMER,
    total: allItems.length,
    countsByStatus,
    countsByDomain,
    items: allItems.slice(0, limit),
  }
}

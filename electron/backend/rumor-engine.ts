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
  RUMOR_NEUTRAL_DISCLAIMER,
  computeTopicProvenanceRecords,
  saveSourceProvenanceRecords,
  type ProvenanceSourceInput,
} from './provenance'

const RUMOR_CUE_PATTERN = /网传|据传|传闻|爆料|疑似|小道消息|知情人士透露|消息人士称|传言|瓜田|被曝|或将|rumou?r|leak(?:ed|s)?|allegedly|reportedly|unconfirmed|insider\s+(?:says|claims|reports)|speculation/i
const CONFIRMED_CUE_PATTERN = /官宣|官方确认|官方证实|正式宣布|已证实|实锤|确认属实|officially\s+announced|officially\s+confirmed|confirmed\s+by|is\s+official/i
const DEBUNKED_CUE_PATTERN = /辟谣|官方否认|否认称|不实消息|系谣言|假消息|回应称不属实|澄清无此事|纯属谣言|已辟谣|debunked|false\s+claim|denied\s+rumou?r|refutes?\s+claim|hoax|fake\s+news|not\s+true/i

function extractMatchingSnippet(title: string, excerpt: string, pattern: RegExp): string {
  const parts = `${title}。${excerpt}`.split(/[。！？!?；;\n]+/).map((s) => s.trim()).filter(Boolean)
  for (const part of parts) {
    if (pattern.test(part)) return part.slice(0, 180)
  }
  return title.slice(0, 180)
}

/** 确定性单条来源传闻信号识别（Zero-AI）。 */
export function classifySourceRumorSignal(source: ProvenanceSourceInput): {
  signal: RumorSignal
  snippet?: string
} {
  if (source.platform === 'polymarket') {
    return { signal: 'market_signal', snippet: (source.excerpt || source.title).slice(0, 180) }
  }
  const text = `${source.title} ${source.excerpt}`
  const hasDebunk = DEBUNKED_CUE_PATTERN.test(text)
  const hasConfirm = CONFIRMED_CUE_PATTERN.test(text)
  const hasRumor = RUMOR_CUE_PATTERN.test(text)

  if (hasDebunk && hasConfirm) {
    return { signal: 'disputed', snippet: extractMatchingSnippet(source.title, source.excerpt, DEBUNKED_CUE_PATTERN) }
  }
  if (hasDebunk) {
    return { signal: 'debunked', snippet: extractMatchingSnippet(source.title, source.excerpt, DEBUNKED_CUE_PATTERN) }
  }
  if (hasConfirm) {
    return { signal: 'confirmed', snippet: extractMatchingSnippet(source.title, source.excerpt, CONFIRMED_CUE_PATTERN) }
  }
  if (hasRumor) {
    return { signal: 'rumor', snippet: extractMatchingSnippet(source.title, source.excerpt, RUMOR_CUE_PATTERN) }
  }
  return { signal: 'none' }
}

const DOMAIN_RULES: Array<{ domain: RumorDomain; pattern: RegExp }> = [
  { domain: 'sports', pattern: /转会|伤病|换帅|季后赛|英超|西甲|欧冠|国足|主帅|球员|nba|nfl|mlb|ufc|f1|transfer|injury|coach|playoff/i },
  { domain: 'ent-gossip', pattern: /明星|演员|歌手|导演|塌房|恋情|离婚|撤档|综艺|剧集|票房|游戏|主机|手游|吃瓜|瓜田|celebrity|box office|movie|album|casting|console|gaming/i },
  { domain: 'tech-ai', pattern: /ai|大模型|芯片|手机|苹果|华为|小米|英伟达|开源|算力|机器人|自动驾驶|openai|anthropic|claude|gpt|gemini|nvidia|iphone|macbook|semiconductor|gpu/i },
  { domain: 'finance-biz', pattern: /融资|估值|并购|收购|裁员|财报|营收|降息|加息|利率|上市|ipo|股价|银行|房贷|merger|acquisition|layoff|valuation|funding|earnings|fed|stock/i },
  { domain: 'society', pattern: /地铁|高校|社保|医保|票价|政策|停运|停服|交通|食品安全|警方|通报|官方回应|subway|university|policy|police|public/i },
]

/** 泛领域 6 档传闻分类（tech-ai / finance-biz / society / ent-gossip / sports / general）。 */
export function classifyRumorDomain(category: string, title: string, excerpt = ''): RumorDomain {
  const cat = category.toLowerCase()
  const text = `${title} ${excerpt}`
  if (cat === 'sports') return 'sports'
  if (cat === 'ai' || cat === 'tech') return 'tech-ai'
  if (cat === 'finance') return 'finance-biz'
  if (cat === 'culture') return 'ent-gossip'
  for (const rule of DOMAIN_RULES) {
    if (rule.pattern.test(text)) return rule.domain
  }
  if (cat === 'society') return 'society'
  return 'general'
}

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
    SELECT s.id, s.url, s.platform, s.source_label, s.title, s.excerpt,
           s.published_at, s.captured_at, s.time_basis, s.article_cached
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

  let autoState: RumorState = 'none'
  let beforeSourceId: string | null = null
  let beforeSnippet: string | null = null
  let afterSourceId: string | null = null
  let afterSnippet: string | null = null
  let transitionedAt: string | null = null

  if (marketItems.length > 0 && rumorItems.length === 0 && confirmItems.length === 0 && debunkItems.length === 0) {
    autoState = 'market_signal'
    beforeSourceId = marketItems[0].src.id
    beforeSnippet = marketItems[0].rec.rumorSnippet ?? marketItems[0].src.title
  } else if (disputedItems.length > 0 || (confirmItems.length > 0 && debunkItems.length > 0)) {
    autoState = 'disputed'
    beforeSourceId = (rumorItems[0] ?? confirmItems[0] ?? disputedItems[0])?.src.id ?? null
    beforeSnippet = (rumorItems[0] ?? confirmItems[0] ?? disputedItems[0])?.rec.rumorSnippet ?? null
    afterSourceId = (debunkItems[debunkItems.length - 1] ?? disputedItems[disputedItems.length - 1])?.src.id ?? null
    afterSnippet = (debunkItems[debunkItems.length - 1] ?? disputedItems[debunkItems.length - 1])?.rec.rumorSnippet ?? null
    transitionedAt = (debunkItems[debunkItems.length - 1] ?? disputedItems[0])?.src.capturedAt ?? nowIso
  } else if (rumorItems.length > 0 && debunkItems.length > 0) {
    autoState = 'debunked'
    const before = rumorItems[0]
    const after = debunkItems[debunkItems.length - 1]
    beforeSourceId = before.src.id
    beforeSnippet = before.rec.rumorSnippet ?? before.src.title
    afterSourceId = after.src.id
    afterSnippet = after.rec.rumorSnippet ?? after.src.title
    transitionedAt = after.src.capturedAt ?? after.src.publishedAt ?? nowIso
  } else if (rumorItems.length > 0 && confirmItems.length > 0) {
    autoState = 'confirmed'
    const before = rumorItems[0]
    const after = confirmItems[confirmItems.length - 1]
    beforeSourceId = before.src.id
    beforeSnippet = before.rec.rumorSnippet ?? before.src.title
    afterSourceId = after.src.id
    afterSnippet = after.rec.rumorSnippet ?? after.src.title
    transitionedAt = after.src.capturedAt ?? after.src.publishedAt ?? nowIso
  } else if (rumorItems.length > 0) {
    autoState = 'unverified'
    beforeSourceId = rumorItems[0].src.id
    beforeSnippet = rumorItems[0].rec.rumorSnippet ?? rumorItems[0].src.title
  } else if (debunkItems.length > 0) {
    // 单条辟谣报道（无先前入库传闻，但明确辟谣）归为 debunked 以便观察室可检索，无 beforeSourceId 故不进头版双向变化位
    autoState = 'debunked'
    afterSourceId = debunkItems[debunkItems.length - 1].src.id
    afterSnippet = debunkItems[debunkItems.length - 1].rec.rumorSnippet ?? debunkItems[debunkItems.length - 1].src.title
    transitionedAt = debunkItems[debunkItems.length - 1].src.capturedAt ?? nowIso
  }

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

  return { autoState, rumorDomain }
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
  return true
}

function loadEvidenceQuote(
  db: DatabaseSync,
  topicId: string,
  sourceId: string | null | undefined,
  snippet: string | null | undefined,
  excludedSet: Set<string>,
): RumorEvidenceQuote | undefined {
  if (!sourceId || excludedSet.has(sourceId)) return undefined
  const row = db.prepare(`
    SELECT id, url, platform, source_label, title, captured_at, published_at, time_basis
    FROM sources WHERE id = ?
  `).get(sourceId) as Record<string, unknown> | undefined
  if (!row) return undefined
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
      AND r.updated_at >= ?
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
  const exclStmt = db.prepare('SELECT source_id FROM evidence_exclusions WHERE topic_id = ?')
  const statsStmt = db.prepare(`
    SELECT ts.source_id, s.url, COALESCE(s.source_label, s.platform) AS label,
           COALESCE(p.reprint_group_key, ts.source_id) AS grp,
           COALESCE(p.is_reprint, 0) AS is_reprint
    FROM topic_sources ts
    JOIN sources s ON s.id = ts.source_id
    LEFT JOIN source_provenance p ON p.source_id = ts.source_id
    WHERE ts.topic_id = ?
  `)

  for (const row of rows) {
    const topicId = String(row.topic_id)
    const excludedSet = new Set((exclStmt.all(topicId) as Array<Record<string, unknown>>).map((e) => String(e.source_id)))
    const autoState = String(row.auto_state ?? 'none') as RumorState
    const userOverrideState = row.user_override_state ? (String(row.user_override_state) as RumorState) : undefined
    const beforeEvidence = loadEvidenceQuote(db, topicId, row.before_source_id ? String(row.before_source_id) : null, row.before_snippet ? String(row.before_snippet) : null, excludedSet)
    const afterEvidence = loadEvidenceQuote(db, topicId, row.after_source_id ? String(row.after_source_id) : null, row.after_snippet ? String(row.after_snippet) : null, excludedSet)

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

    const srcRows = (statsStmt.all(topicId) as Array<Record<string, unknown>>).filter(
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

import type { DatabaseSync } from 'node:sqlite'
import type {
  EntityProfileCoverage,
  EntityProfileDailyPoint,
  EntityProfileDifferenceSummary,
  EntityProfileResult,
  EntityProfileRumorSummary,
  EntityProfileTopicRef,
} from '../../src/contracts/r23'
import { BILINGUAL_ENTITY_GROUPS } from './clustering-ontology'
import { getDatabase, type DbRow } from './database'
import { getTopicCoverage } from './library-qa'
import { withoutMergedTopics } from './merged-topics'
import { listTopicRevisions, type ReportRevisionRow } from './report-history'
import { diffRevisionPair, type RevisionInput } from './report-diff'

export interface EntityProfileQuery {
  entity: string
  days?: 7 | 30
}

const MAX_TOPICS = 200
const MAX_DIFF_SCAN = 40
const MAX_COVERAGE_SCAN = 30
const DAY_MS = 24 * 60 * 60 * 1000

function clampText(value: unknown, maxLen: number): string {
  return String(value ?? '').trim().slice(0, maxLen)
}

function escapeLike(raw: string): string {
  return raw.replace(/[\\%_]/g, '\\$&')
}

/** 汇总与实体相关的跨语别名（来自固定本体表），用于零 AI 匹配。 */
function resolveEntityAliases(entity: string): string[] {
  const needle = entity.toLowerCase()
  const out = new Set<string>([entity])
  for (const group of BILINGUAL_ENTITY_GROUPS) {
    const haystack = [group.id, ...group.enAliases, ...group.zhAliases].map((value) => value.toLowerCase())
    if (haystack.includes(needle) || haystack.some((alias) => alias.includes(needle))) {
      out.add(group.id)
      for (const alias of [...group.enAliases, ...group.zhAliases]) {
        if (alias.trim()) out.add(alias.trim())
      }
    }
  }
  return [...out]
}

function buildDayBuckets(days: 7 | 30, nowMs: number): Map<string, EntityProfileDailyPoint> {
  const buckets = new Map<string, EntityProfileDailyPoint>()
  for (let i = days - 1; i >= 0; i -= 1) {
    const day = new Date(nowMs - i * DAY_MS).toISOString().slice(0, 10)
    buckets.set(day, { day, topicCount: 0, sourceCount: 0, heat: 0 })
  }
  return buckets
}

function mapRevision(row: ReportRevisionRow): RevisionInput {
  return {
    id: row.id,
    topicId: row.topicId,
    sourceId: row.sourceId,
    label: row.board,
    observedAt: row.observedAt,
    title: row.title,
    excerpt: row.excerpt,
    url: row.url,
    publishedAt: row.publishedAt,
    timeBasis: row.timeBasis,
  }
}

function computeDifferences(
  db: DatabaseSync,
  topics: EntityProfileTopicRef[],
): EntityProfileDifferenceSummary {
  const summary: EntityProfileDifferenceSummary = { total: 0, numeric: 0, date: 0, status: 0, samples: [] }
  for (const topic of topics.slice(0, MAX_DIFF_SCAN)) {
    let revisions: ReportRevisionRow[]
    try {
      revisions = listTopicRevisions(db, topic.topicId, 40)
    } catch {
      continue
    }
    let topicDifferences = 0
    for (let i = 1; i < revisions.length; i += 1) {
      let diffs
      try {
        diffs = diffRevisionPair(mapRevision(revisions[i - 1]!), mapRevision(revisions[i]!))
      } catch {
        continue
      }
      for (const diff of diffs) {
        summary.total += 1
        topicDifferences += 1
        if (diff.kind === 'number') summary.numeric += 1
        else if (diff.kind === 'date') summary.date += 1
        else if (diff.kind === 'status') summary.status += 1
        if (summary.samples.length < 20) {
          summary.samples.push({
            topicId: topic.topicId,
            headline: topic.headline,
            kind: diff.kind,
            summary: `${diff.key}: ${diff.beforeValue} → ${diff.afterValue}`,
          })
        }
      }
    }
    if (topicDifferences === 0) continue
  }
  return summary
}

function computeRumors(db: DatabaseSync, topicIds: string[]): EntityProfileRumorSummary {
  const summary: EntityProfileRumorSummary = {
    unverified: 0, confirmed: 0, debunked: 0, disputed: 0, marketSignal: 0, items: [],
  }
  if (topicIds.length === 0) return summary
  const placeholders = topicIds.map(() => '?').join(',')
  let rows: DbRow[] = []
  try {
    rows = db
      .prepare(
        `SELECT r.topic_id, COALESCE(r.user_override_state, r.auto_state) AS state, t.headline
         FROM topic_rumor_state r LEFT JOIN topics t ON t.id = r.topic_id
         WHERE r.topic_id IN (${placeholders})`,
      )
      .all(...topicIds) as DbRow[]
  } catch {
    return summary
  }
  for (const row of rows) {
    const state = String(row.state ?? 'none')
    if (state === 'unverified') summary.unverified += 1
    else if (state === 'confirmed') summary.confirmed += 1
    else if (state === 'debunked') summary.debunked += 1
    else if (state === 'disputed') summary.disputed += 1
    else if (state === 'market_signal') summary.marketSignal += 1
    else continue
    if (summary.items.length < 30) {
      summary.items.push({ topicId: String(row.topic_id), headline: String(row.headline ?? ''), state })
    }
  }
  return summary
}

function computeCoverage(db: DatabaseSync, topics: EntityProfileTopicRef[], topicIds: string[]): EntityProfileCoverage {
  if (topicIds.length === 0) {
    return { averageBlindspotCount: 0, averageTemperatureGap: 0, cnSentimentAvg: 0, enSentimentAvg: 0 }
  }
  const placeholders = topicIds.map(() => '?').join(',')
  const gapRow = db
    .prepare(`SELECT AVG(temperature_gap_score) AS gap FROM topics WHERE id IN (${placeholders})`)
    .get(...topicIds) as DbRow | undefined
  const sentimentRow = db
    .prepare(
      `SELECT AVG(cn_sentiment_avg) AS cn, AVG(en_sentiment_avg) AS en FROM (
         SELECT cn_sentiment_avg, en_sentiment_avg,
                ROW_NUMBER() OVER (PARTITION BY topic_id ORDER BY created_at DESC) AS rn
         FROM topic_snapshots WHERE topic_id IN (${placeholders})
       ) WHERE rn = 1`,
    )
    .get(...topicIds) as DbRow | undefined

  let blindspotSum = 0
  let coverageCount = 0
  for (const topic of topics.slice(0, MAX_COVERAGE_SCAN)) {
    try {
      const coverage = getTopicCoverage(db, topic.topicId)
      if (coverage) {
        blindspotSum += coverage.missingDimensions.length
        coverageCount += 1
      }
    } catch {
      // 覆盖分析失败不影响整体档案
    }
  }
  const round = (value: unknown) => Math.round((Number(value ?? 0) || 0) * 100) / 100
  return {
    averageBlindspotCount: coverageCount > 0 ? round(blindspotSum / coverageCount) : 0,
    averageTemperatureGap: round(gapRow?.gap),
    cnSentimentAvg: round(sentimentRow?.cn),
    enSentimentAvg: round(sentimentRow?.en),
  }
}

function computeGitHubRepos(db: DatabaseSync, terms: string[]): EntityProfileResult['githubRepos'] {
  let rows: DbRow[] = []
  try {
    rows = db.prepare('SELECT key, repo_json FROM github_tracked_repos').all() as DbRow[]
  } catch {
    return []
  }
  const lowered = terms.map((term) => term.toLowerCase())
  const result: EntityProfileResult['githubRepos'] = []
  for (const row of rows) {
    const key = String(row.key ?? '')
    const lowerKey = key.toLowerCase()
    if (!lowered.some((term) => term && (lowerKey.includes(term) || lowerKey === term))) continue
    let fullName = key
    let url: string | undefined
    try {
      const repo = JSON.parse(String(row.repo_json ?? '{}')) as { name?: string; url?: string }
      if (repo.name) fullName = repo.name
      if (typeof repo.url === 'string' && /^https?:\/\//i.test(repo.url)) url = repo.url
    } catch {
      // ignore malformed repo json
    }
    result.push({ key, fullName, ...(url ? { url } : {}) })
    if (result.length >= 10) break
  }
  return result
}

function computeDossierIds(db: DatabaseSync, topicIds: string[]): string[] {
  if (topicIds.length === 0) return []
  const placeholders = topicIds.map(() => '?').join(',')
  try {
    const rows = db
      .prepare(
        `SELECT DISTINCT dossier_id FROM dossier_items
         WHERE item_kind = 'topic' AND entity_id IN (${placeholders})`,
      )
      .all(...topicIds) as DbRow[]
    return rows.map((row) => String(row.dossier_id ?? '')).filter(Boolean)
  } catch {
    return []
  }
}

/**
 * 实体 30 天全景档案（Zero-AI 确定性聚合）。
 * 关联议题、每日热度时间线、传闻核验账本、报道差异汇总、覆盖盲点/中外温差、关联网仓库与选题单。
 */
export function buildEntityProfile(
  query: EntityProfileQuery,
  dbInstance?: DatabaseSync,
  nowIso: string = new Date().toISOString(),
): EntityProfileResult {
  const db = dbInstance ?? getDatabase()
  const entity = clampText(query?.entity, 120)
  const days: 7 | 30 = query?.days === 7 ? 7 : 30
  const nowMs = Number.isFinite(Date.parse(nowIso)) ? Date.parse(nowIso) : Date.now()
  const windowStartIso = new Date(nowMs - days * DAY_MS).toISOString()
  const empty: EntityProfileResult = {
    entity,
    aliases: entity ? [entity] : [],
    days,
    generatedAt: nowIso,
    topicCount: 0,
    sourceCount: 0,
    daily: [...buildDayBuckets(days, nowMs).values()],
    topics: [],
    rumors: { unverified: 0, confirmed: 0, debunked: 0, disputed: 0, marketSignal: 0, items: [] },
    differences: { total: 0, numeric: 0, date: 0, status: 0, samples: [] },
    coverage: { averageBlindspotCount: 0, averageTemperatureGap: 0, cnSentimentAvg: 0, enSentimentAvg: 0 },
    githubRepos: [],
    dossierIds: [],
  }
  if (!entity) return empty

  const aliases = resolveEntityAliases(entity)
  const terms = aliases.map((alias) => alias.toLowerCase())

  // 关联议题：标题或标签命中任一别名（大小写归一）。
  const whereParts = terms.map(
    () => "(gn_casefold(headline) LIKE ? ESCAPE '\\' OR gn_casefold(COALESCE(tags_json, '')) LIKE ? ESCAPE '\\')",
  )
  const params: string[] = []
  for (const term of terms) {
    const pattern = `%${escapeLike(term)}%`
    params.push(pattern, pattern)
  }
  let topicRows: DbRow[] = []
  try {
    topicRows = db
      .prepare(
        `SELECT t.id, t.headline, t.category, t.heat_index, t.updated_at,
                (SELECT COUNT(*) FROM topic_sources ts WHERE ts.topic_id = t.id) AS source_count
         FROM topics t
         WHERE (${whereParts.join(' OR ')})
           AND t.updated_at >= ? AND ${withoutMergedTopics(db, 't.id')}
         ORDER BY t.heat_index DESC, t.updated_at DESC
         LIMIT ?`,
      )
      .all(...params, windowStartIso, MAX_TOPICS) as DbRow[]
  } catch {
    return { ...empty, aliases }
  }

  const topics: EntityProfileTopicRef[] = topicRows.map((row) => ({
    topicId: String(row.id),
    headline: String(row.headline ?? ''),
    ...(row.category != null && String(row.category).trim() ? { category: String(row.category) } : {}),
    heatIndex: Number(row.heat_index ?? 0) || 0,
    updatedAt: String(row.updated_at ?? ''),
    sourceCount: Number(row.source_count ?? 0) || 0,
  }))

  const daily = buildDayBuckets(days, nowMs)
  const topicIds = topics.map((topic) => topic.topicId)
  const sourcesByTopic = new Map<string, string[]>()
  if (topicIds.length > 0) {
    try {
      for (let index = 0; index < topicIds.length; index += 300) {
        const chunk = topicIds.slice(index, index + 300)
        const placeholders = chunk.map(() => '?').join(',')
        const rows = db
          .prepare(`SELECT topic_id, source_id FROM topic_sources WHERE topic_id IN (${placeholders})`)
          .all(...chunk) as DbRow[]
        for (const row of rows) {
          const topicId = String(row.topic_id ?? '')
          if (!topicId) continue
          const list = sourcesByTopic.get(topicId) ?? []
          list.push(String(row.source_id ?? ''))
          sourcesByTopic.set(topicId, list)
        }
      }
    } catch {
      // 旧版 schema 缺 topic_sources 时保持空来源集合
    }
  }
  const sourceIdSet = new Set<string>()
  for (const topic of topics) {
    const day = String(topic.updatedAt).slice(0, 10)
    const bucket = daily.get(day)
    if (bucket) {
      bucket.topicCount += 1
      bucket.sourceCount += topic.sourceCount
      bucket.heat += Math.round(topic.heatIndex)
    }
    for (const sourceId of sourcesByTopic.get(topic.topicId) ?? []) sourceIdSet.add(sourceId)
  }

  return {
    entity,
    aliases,
    days,
    generatedAt: nowIso,
    topicCount: topics.length,
    sourceCount: sourceIdSet.size,
    daily: [...daily.values()],
    topics,
    rumors: computeRumors(db, topicIds),
    differences: computeDifferences(db, topics),
    coverage: computeCoverage(db, topics, topicIds),
    githubRepos: computeGitHubRepos(db, terms),
    dossierIds: computeDossierIds(db, topicIds),
  }
}

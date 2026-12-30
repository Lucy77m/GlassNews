import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import type { PersonalTrack, ProgressEvidence, ProgressQuery, ProgressReceipt, TopicProgress, TrendSeries } from '../../src/contracts/progress'
import { matchRuleConditions } from './rule-engine'
import { withoutMergedTopics } from './merged-topics'
import { listBackendClusters } from './topic-store'
import { sanitizeAutomationSettings } from '../../src/contracts/automation-settings'
import { asRecord } from '../desktop-settings'

type Scope = { sql: string; values: SQLInputValue[]; cacheKey?: string }

export function progressScope(settings: unknown, query: ProgressQuery = {}, includeExcluded = false, db?: DatabaseSync): Scope {
  const root = asRecord(settings)
  const sources = asRecord(root.sources)
  const conditions: string[] = []
  const values: SQLInputValue[] = []
  if (sources.networkMode !== 'global') conditions.push("o.tier <> 'global'")
  if (!includeExcluded) {
    // 空排除表时跳过逐行相关子查询（仍由调用方传入 db 检查；有排除记录时保持原 SQL 语义）。
    let hasExclusionRows = true
    if (db) {
      try {
        hasExclusionRows = Boolean(db.prepare('SELECT 1 FROM evidence_exclusions LIMIT 1').get())
      } catch {
        hasExclusionRows = false
      }
    }
    if (hasExclusionRows) {
      conditions.push(`NOT EXISTS (
    SELECT 1 FROM evidence_exclusions e WHERE e.topic_id = o.topic_id AND e.source_id = o.source_id
  )`)
    }
  }
  const navigation = asRecord(root.navigation)
  const custom = query.track?.customTopicId && Array.isArray(navigation.customTopics)
    ? navigation.customTopics.map(asRecord).find((item) => item.id === query.track?.customTopicId)
    : undefined
  if (query.track?.customTopicId && !custom) conditions.push('0')
  const category = query.track?.category ?? custom?.scope ?? query.category
  if (category === 'ai') conditions.push("(t.category = 'ai' OR t.is_ai_related = 1)")
  else if (typeof category === 'string' && category !== 'all') {
    conditions.push('t.category = ?')
    values.push(category)
  }
  const topicText = sources.networkMode === 'global' ? "t.headline || ' ' || " : ''
  const needleSql = `instr(lower(${topicText}o.title || ' ' || COALESCE(o.prior_title, '')), lower(?))`
  if (query.track?.keyword) {
    conditions.push(`${needleSql} > 0`)
    values.push(query.track.keyword)
  }
  if (Array.isArray(custom?.keywords)) {
    const keywords = custom.keywords.filter((word): word is string => typeof word === 'string' && Boolean(word.trim()))
    if (keywords.length) {
      conditions.push(`(${keywords.map(() => `${needleSql} > 0`).join(' OR ')})`)
      values.push(...keywords)
    }
  }
  const muted = [
    ...(Array.isArray(sources.mutedKeywords) ? sources.mutedKeywords : []),
    ...(Array.isArray(custom?.excludeKeywords) ? custom.excludeKeywords : []),
    query.track?.excludeKeyword,
  ]
  for (const word of muted.filter((word): word is string => typeof word === 'string' && Boolean(word.trim())).slice(0, 100)) {
    conditions.push(`${needleSql} = 0`)
    values.push(word.trim())
  }
  const rules = sanitizeAutomationSettings(root.automation).rules.filter((rule) => rule.enabled)
  const selected = query.track?.ruleId ? rules.find((rule) => rule.id === query.track?.ruleId && rule.actions.routeToChannel) : undefined
  const muteRules = rules.filter((rule) => rule.actions.mute)
  if (query.track?.ruleId && !selected) conditions.push('0')
  if (selected || muteRules.length) {
    const clusters = listBackendClusters(undefined, db).map((cluster) => sources.networkMode === 'global' ? cluster : {
      ...cluster, sources: cluster.sources.filter((source) => source.networkTier !== 'global'),
    })
    if (selected) {
      conditions.push('o.topic_id IN (SELECT value FROM json_each(?))')
      values.push(JSON.stringify(clusters.filter((cluster) => matchRuleConditions(selected.conditions, cluster)).map(({ id }) => id)))
    }
    if (muteRules.length) {
      conditions.push('o.topic_id NOT IN (SELECT value FROM json_each(?))')
      values.push(JSON.stringify(clusters.filter((cluster) => muteRules.some((rule) => matchRuleConditions(rule.conditions, cluster))).map(({ id }) => id)))
    }
  }
  const cacheKey = !includeExcluded && !query.track && (!category || category === 'all') && values.length === 0
    ? sources.networkMode === 'global' ? 'global' : 'cn-direct'
    : undefined
  return { sql: conditions.length ? conditions.join(' AND ') : '1', values, cacheKey }
}

const observationJoin = 'FROM topic_observations o JOIN topics t ON t.id = o.topic_id'
const topicFields = 'o.topic_id AS topicId, o.title AS headline, MAX(o.seq) AS version, o.observed_at AS latestAt'

function localDateKey(at: string): string {
  const date = new Date(at)
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-')
}

export function listExcludedTopics(db: DatabaseSync, scope: Scope, before?: number): TopicProgress[] {
  return db.prepare(`
    SELECT ${topicFields} ${observationJoin}
    JOIN evidence_exclusions e ON e.topic_id = o.topic_id AND e.source_id = o.source_id
    WHERE ${scope.sql}
    GROUP BY o.topic_id HAVING MAX(o.seq) < ?
    ORDER BY version DESC LIMIT 50
  `).all(...scope.values, before ?? Number.MAX_SAFE_INTEGER) as unknown as TopicProgress[]
}

export function listCatchUp(db: DatabaseSync, scope: Scope, before?: number): TopicProgress[] {
  const rows = db.prepare(`
    WITH pending AS (
      SELECT ${topicFields},
        SUM(CASE WHEN o.kind <> 'discovered' THEN 1 ELSE 0 END) AS hasProgress,
        t.heat_index AS heat
      ${observationJoin}
      LEFT JOIN progress_receipts r ON r.topic_id = o.topic_id
      WHERE ${scope.sql} AND ${withoutMergedTopics(db, 'o.topic_id')} AND o.eligible = 1 AND o.seq > COALESCE(r.seq, 0)
      GROUP BY o.topic_id
    )
    SELECT * FROM pending ORDER BY hasProgress DESC, heat DESC, version DESC
  `).all(...scope.values) as unknown as Array<TopicProgress & { hasProgress: number }>
  const daily = new Map<string, number>()
  return rows.filter((row) => {
    if (row.hasProgress) return true
    const key = localDateKey(row.latestAt)
    const count = daily.get(key) ?? 0
    daily.set(key, count + 1)
    return count < 20
  }).filter((row) => before === undefined || row.version < before)
    .sort((a, b) => b.version - a.version).slice(0, 50)
    .map(({ topicId, headline, version, latestAt }) => ({ topicId, headline, version, latestAt }))
}

export function acknowledgeProgress(db: DatabaseSync, receipts: ProgressReceipt[]): void {
  const exists = db.prepare('SELECT 1 FROM topic_observations WHERE topic_id = ? AND seq = ? AND eligible = 1')
  const save = db.prepare(`
    INSERT INTO progress_receipts VALUES (?, ?, ?)
    ON CONFLICT(topic_id) DO UPDATE SET seq = excluded.seq, confirmed_at = excluded.confirmed_at
    WHERE excluded.seq > progress_receipts.seq
  `)
  db.exec('SAVEPOINT progress_ack')
  try {
    const now = new Date().toISOString()
    for (const { topicId, version } of receipts) if (exists.get(topicId, version)) save.run(topicId, version, now)
    db.exec('RELEASE progress_ack')
  } catch (error) {
    db.exec('ROLLBACK TO progress_ack; RELEASE progress_ack')
    throw error
  }
}

export function getProgressEvidence(db: DatabaseSync, topicId: string, scope: Scope): ProgressEvidence[] {
  return db.prepare(`
    WITH observed AS (
      SELECT o.seq, o.source_id AS sourceId, COALESCE(s.source_label, s.platform) AS label,
             o.title, o.prior_title AS priorTitle, COALESCE(o.url, s.url) AS url, o.published_at AS publishedAt,
             o.excerpt AS excerpt, COALESCE(o.time_basis, s.time_basis, 'unknown') AS timeBasis,
             o.observed_at AS observedAt, o.kind, o.rank,
             EXISTS(SELECT 1 FROM evidence_exclusions e WHERE e.topic_id = o.topic_id AND e.source_id = o.source_id) AS excluded,
             ROW_NUMBER() OVER (PARTITION BY o.source_id, o.kind ORDER BY o.seq DESC) AS position,
             ROW_NUMBER() OVER (PARTITION BY o.source_id ORDER BY o.seq DESC) AS sourcePosition
      ${observationJoin} JOIN sources s ON s.id = o.source_id
      WHERE ${scope.sql} AND o.topic_id = ?
    ), timeline AS (
      SELECT *, ROW_NUMBER() OVER (ORDER BY seq DESC) AS place FROM observed WHERE kind <> 'sample' OR position = 1
    )
    -- Every excluded source keeps its latest record, so an old exclusion can still be undone.
    SELECT * FROM timeline WHERE place <= 100 OR (excluded = 1 AND sourcePosition = 1)
    ORDER BY seq DESC
  `).all(...scope.values, topicId).map(({ position: _, sourcePosition: __, place: ___, ...row }) => {
    const timeBasis = row.timeBasis === 'source-published' || row.timeBasis === 'source-updated' ? row.timeBasis : 'unknown'
    const trusted = timeBasis !== 'unknown' && row.publishedAt
    return {
      ...row,
      timeBasis,
      ...(trusted ? {} : { publishedAt: undefined }),
      ...(row.excerpt ? {} : { excerpt: row.title }),
      excluded: Boolean(row.excluded),
    }
  }) as unknown as ProgressEvidence[]
}

export function getTrendSeries(db: DatabaseSync, scope: Scope, days: 7 | 30, global: boolean, now = new Date()): TrendSeries {
  const historyStart = db.prepare(`
    SELECT MIN(observed_at) AS start FROM observation_runs WHERE ? OR tier <> 'global'
  `).get(Number(global))?.start
  const aggregate = db.prepare(`
    SELECT COUNT(DISTINCT o.topic_id) AS active,
      COUNT(DISTINCT CASE WHEN kind = 'discovered' THEN o.topic_id END) AS discovered,
      COUNT(DISTINCT CASE WHEN kind = 'platform' THEN o.board END) AS platforms,
      COUNT(DISTINCT o.source_id) AS sources, MIN(o.rank) AS bestRank
    ${observationJoin} WHERE o.observed_at >= ? AND o.observed_at < ? AND ${scope.sql}
  `)
  const drillDown = db.prepare(`
    SELECT ${topicFields} ${observationJoin}
    WHERE o.observed_at >= ? AND o.observed_at < ? AND ${scope.sql}
    GROUP BY o.topic_id ORDER BY latestAt DESC, topicId LIMIT 20
  `)
  const coverage = db.prepare(`
    SELECT COUNT(DISTINCT CASE WHEN status <> 'failed' THEN board END) AS successful,
      COUNT(DISTINCT CASE WHEN status = 'failed' THEN board END) AS failed
    FROM observation_runs WHERE observed_at >= ? AND observed_at < ? AND (? OR tier <> 'global')
  `)
  const readCache = db.prepare('SELECT totals_json, drill_down_json FROM trend_daily_cache WHERE day_start = ? AND day_end = ? AND visibility = ?')
  const saveCache = db.prepare('INSERT OR REPLACE INTO trend_daily_cache VALUES (?, ?, ?, ?, ?)')
  const buckets: TrendSeries['buckets'] = []
  for (let i = days - 1; i >= 0; i--) {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i).toISOString()
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i + 1).toISOString()
    const cached = scope.cacheKey ? readCache.get(start, end, scope.cacheKey) : undefined
    const result = cached ? JSON.parse(String(cached.totals_json)) as Record<string, number | null>
      : aggregate.get(start, end, ...scope.values)
    const dayTopics = cached ? JSON.parse(String(cached.drill_down_json)) as TopicProgress[]
      : result?.active ? drillDown.all(start, end, ...scope.values) as unknown as TopicProgress[] : []
    if (!cached && scope.cacheKey && result?.active) {
      saveCache.run(start, end, scope.cacheKey, JSON.stringify(result), JSON.stringify(dayTopics))
    }
    const dayCoverage = coverage.get(start, end, Number(global))
    const successful = Number(dayCoverage?.successful ?? 0)
    const failed = Number(dayCoverage?.failed ?? 0)
    buckets.push({
      start, end, successful, failed, observed: successful > 0,
      active: Number(result?.active), discovered: Number(result?.discovered),
      platforms: Number(result?.platforms), sources: Number(result?.sources),
      bestRank: result?.bestRank == null ? undefined : Number(result.bestRank),
      topics: dayTopics,
    })
  }
  return { historyStart: typeof historyStart === 'string' ? historyStart : undefined, buckets }
}

export function trackOverview(db: DatabaseSync, settings: unknown, tracks: PersonalTrack[]): Record<string, number> {
  const current = withoutMergedTopics(db, 'o.topic_id')
  return Object.fromEntries(tracks.map((track) => {
    const scope = progressScope(settings, { track }, false, db)
    const row = db.prepare(`
      SELECT COUNT(DISTINCT o.topic_id) AS n
      FROM topic_observations o JOIN topics t ON t.id = o.topic_id
      LEFT JOIN progress_receipts r ON r.topic_id = o.topic_id
      WHERE ${scope.sql} AND ${current} AND o.eligible = 1 AND o.seq > COALESCE(r.seq, 0)
    `).get(...scope.values) as { n?: unknown } | undefined
    return [track.id, Number(row?.n ?? 0)]
  }))
}


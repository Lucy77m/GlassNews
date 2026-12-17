import type { DatabaseSync } from 'node:sqlite'
import type {
  WeeklyReview,
  WeeklyReviewPayload,
  WeeklyReviewTopicDigest,
} from '../../src/contracts/r21'
import type { DbRow } from './database'
import { formatLocalDateKey } from './briefing'
import { computeLocalReadingStats } from './reading-stats'

export interface GenerateWeeklyReviewOptions {
  weekKey?: string
  now?: Date
  persist?: boolean
  maxTopics?: number
}

function safeAll<T = DbRow>(db: DatabaseSync, sql: string, ...params: Array<string | number | null>): T[] {
  try {
    return db.prepare(sql).all(...params) as T[]
  } catch {
    return []
  }
}

/** 计算 ISO 周键（如 `2026-W51`），以周一为一周起点。 */
export function formatWeekKey(date: Date = new Date()): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  const day = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7)
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`
}

export function getWeekRange(weekKey?: string, now: Date = new Date()): {
  weekKey: string
  rangeStart: string
  rangeEnd: string
} {
  const target = weekKey?.trim() || formatWeekKey(now)
  const match = target.match(/^(\d{4})-W(\d{2})$/)
  if (!match) {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6, 0, 0, 0, 0)
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999)
    return { weekKey: formatWeekKey(now), rangeStart: start.toISOString(), rangeEnd: end.toISOString() }
  }
  const year = Number(match[1])
  const week = Number(match[2])
  // ISO 周：1 月 4 日所在周为第 1 周
  const jan4 = new Date(Date.UTC(year, 0, 4))
  const jan4Day = jan4.getUTCDay() || 7
  const week1Monday = new Date(jan4.getTime() - (jan4Day - 1) * 86_400_000)
  const monday = new Date(week1Monday.getTime() + (week - 1) * 7 * 86_400_000)
  const start = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate(), 0, 0, 0, 0)
  const end = new Date(start.getTime() + 7 * 86_400_000 - 1)
  return { weekKey: target, rangeStart: start.toISOString(), rangeEnd: end.toISOString() }
}

/**
 * R21 Zero-AI 7 天本地周报：聚合本周热点、变化、阅读统计、选题单进展与信源健康，
 * 完全由本地 SQLite 确定性生成，落库 `weekly_reviews`（关联议题受留存保护）。
 */
export function generateWeeklyReview(
  db: DatabaseSync,
  options: GenerateWeeklyReviewOptions = {},
): WeeklyReview {
  const now = options.now ?? new Date()
  const { weekKey, rangeStart, rangeEnd } = getWeekRange(options.weekKey, now)
  const generatedAt = now.toISOString()
  const maxTopics = Math.min(20, Math.max(3, Math.floor(options.maxTopics ?? 10)))

  const topicRows = safeAll(
    db,
    `SELECT t.id, t.headline, t.category, t.heat_index,
            (SELECT COUNT(*) FROM topic_sources ts WHERE ts.topic_id = t.id) AS source_count,
            COALESCE(r.auto_state, 'none') AS rumor_state
     FROM topics t
     LEFT JOIN topic_rumor_state r ON r.topic_id = t.id
     WHERE t.updated_at BETWEEN ? AND ?
        OR EXISTS (
          SELECT 1 FROM topic_sources ts JOIN sources s ON s.id = ts.source_id
          WHERE ts.topic_id = t.id AND COALESCE(s.last_seen_at, s.captured_at, s.published_at) BETWEEN ? AND ?
        )
     ORDER BY t.heat_index DESC, t.updated_at DESC
     LIMIT ?`,
    rangeStart,
    rangeEnd,
    rangeStart,
    rangeEnd,
    maxTopics,
  )
  const topTopics: WeeklyReviewTopicDigest[] = topicRows.map((row) => ({
    topicId: String(row.id ?? ''),
    headline: String(row.headline ?? ''),
    category: String(row.category ?? 'hot'),
    sourceCount: Number(row.source_count ?? 0),
    heatIndex: Math.round(Number(row.heat_index ?? 0)),
    ...(row.rumor_state === 'unverified' ? { isRumor: true } : {}),
  }))

  const changeRows = safeAll(
    db,
    `SELECT c.summary, c.kind, c.created_at, t.headline
     FROM topic_changes c LEFT JOIN topics t ON t.id = c.topic_id
     WHERE c.created_at BETWEEN ? AND ?
     ORDER BY c.created_at DESC LIMIT 10`,
    rangeStart,
    rangeEnd,
  )
  const changes = changeRows.map((row) => ({
    label: String(row.kind ?? 'change'),
    detail: `${String(row.headline ?? '议题')}：${String(row.summary ?? '')}`.slice(0, 240),
  }))

  const reading = computeLocalReadingStats(db, { days: 7, now })
  let dossiers = { total: 0, updated: 0 }
  try {
    const total = Number((db.prepare('SELECT COUNT(*) AS n FROM topic_dossiers').get() as DbRow | undefined)?.n ?? 0)
    const updated = Number(
      (db.prepare('SELECT COUNT(*) AS n FROM topic_dossiers WHERE updated_at BETWEEN ? AND ?').get(rangeStart, rangeEnd) as DbRow | undefined)?.n ?? 0,
    )
    dossiers = { total, updated }
  } catch {
    // 旧测试库可能缺少选题单表
  }

  let sourceHealth = { total: 0, healthy: 0, failing: 0 }
  const stateRows = safeAll(db, 'SELECT consecutive_failures FROM source_adapters_state')
  if (stateRows.length > 0) {
    const failing = stateRows.filter((r) => Number(r.consecutive_failures ?? 0) >= 3).length
    sourceHealth = { total: stateRows.length, healthy: stateRows.length - failing, failing }
  }

  const rumorCount = topTopics.filter((t) => t.isRumor).length
  const caveats = [
    '本报告由本地 SQLite 确定性生成，未调用任何 AI 模型，也未上传任何本地数据。',
    '所有时间均按本机本地时区统计；来源未提供发布时间的条目仍按未知时间处理。',
    ...(rumorCount > 0 ? [`本周 Top 议题中有 ${rumorCount} 条涉及尚未证实的传闻，请以官方信息为准。`] : []),
  ]
  const overviewParts: string[] = [
    `本周（${formatLocalDateKey(new Date(rangeStart))} ~ ${formatLocalDateKey(new Date(rangeEnd))}）本地共梳理 ${topTopics.length} 条重点议题`,
    `记录 ${changes.length} 条重要变化`,
    `完成 ${reading.readLast7d} 条阅读（连续阅读 ${reading.streakDays} 天）`,
  ]
  if (dossiers.updated > 0) overviewParts.push(`更新 ${dossiers.updated} 个选题单`)

  const payload: WeeklyReviewPayload = {
    headline: `本地情报周报 · ${weekKey}`,
    overview: `${overviewParts.join('，')}。`,
    topTopics,
    changes,
    reading,
    dossiers,
    sourceHealth,
    caveats,
  }

  const review: WeeklyReview = {
    id: `weekly_${weekKey}`,
    weekKey,
    rangeStart,
    rangeEnd,
    generatedAt,
    topicIds: topTopics.map((t) => t.topicId).filter(Boolean),
    payload,
  }

  if (options.persist !== false) {
    db.prepare(
      `INSERT INTO weekly_reviews (id, week_key, range_start, range_end, generated_at, payload_json, topic_ids_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(week_key) DO UPDATE SET
         range_start = excluded.range_start, range_end = excluded.range_end,
         generated_at = excluded.generated_at, payload_json = excluded.payload_json,
         topic_ids_json = excluded.topic_ids_json`,
    ).run(
      review.id,
      review.weekKey,
      review.rangeStart,
      review.rangeEnd,
      review.generatedAt,
      JSON.stringify(payload),
      JSON.stringify(review.topicIds),
    )
  }
  return review
}

export function getWeeklyReview(db: DatabaseSync, weekKey?: string): WeeklyReview | null {
  const key = weekKey?.trim() || formatWeekKey(new Date())
  const row = db
    .prepare('SELECT * FROM weekly_reviews WHERE week_key = ? ORDER BY generated_at DESC LIMIT 1')
    .get(key) as DbRow | undefined
  if (!row) return null
  let payload: WeeklyReviewPayload
  try {
    payload = JSON.parse(String(row.payload_json ?? '{}')) as WeeklyReviewPayload
  } catch {
    return null
  }
  let topicIds: string[] = []
  try {
    const parsed = JSON.parse(String(row.topic_ids_json ?? '[]')) as unknown
    if (Array.isArray(parsed)) topicIds = parsed.filter((id): id is string => typeof id === 'string')
  } catch {
    topicIds = []
  }
  return {
    id: String(row.id ?? ''),
    weekKey: String(row.week_key ?? key),
    rangeStart: String(row.range_start ?? ''),
    rangeEnd: String(row.range_end ?? ''),
    generatedAt: String(row.generated_at ?? ''),
    topicIds,
    payload,
  }
}

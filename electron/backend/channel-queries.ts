import type { BackendChannelItemsQuery, BackendChannelPreviewsQuery, BackendChannelPreviewsResult, BackendSearchHit, BackendSearchQuery } from '../../src/contracts/backend'
import type { Platform, SourceItem } from '../../src/contracts/glassnews'
import { applyKeywordFilterToSources } from './clustering'
import { type DbRow } from './database'
import type { SourceCategory } from './sources/types'
import { sourceFromRow, db } from './source-utils'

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

import type { DatabaseSync } from 'node:sqlite'
import type { ReadingStats } from '../../src/contracts/r21'
import { normalizeReadUrl } from '../../src/lib/read-state-keys'
import type { DbRow } from './database'
import { formatLocalDateKey } from './briefing'

export interface ReadingStatsOptions {
  /** 统计窗口（7 或 30 天，默认 7）。 */
  days?: number
  now?: Date
  dbInfo?: DatabaseSync
}

function safeAll<T = DbRow>(db: DatabaseSync, sql: string, ...params: Array<string | number | null>): T[] {
  try {
    return db.prepare(sql).all(...params) as T[]
  } catch {
    return []
  }
}

function dayKey(iso: string): string {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  return formatLocalDateKey(new Date(ms))
}

/**
 * R21 纯本地阅读统计（Zero-AI，零网络）：
 * 7/30 天阅读量、连续阅读天数、领域与域名分布、高噪零点击源清单与高频阅读源。
 */
export function computeLocalReadingStats(
  db: DatabaseSync,
  options: ReadingStatsOptions = {},
): ReadingStats {
  const now = options.now ?? new Date()
  const windowDays = options.days === 30 ? 30 : 7
  const generatedAt = now.toISOString()
  const readRows = safeAll<{ item_key: string; kind: string; read_at: string }>(
    db,
    'SELECT item_key, kind, read_at FROM read_items ORDER BY read_at DESC',
  )

  const countsByDay = new Map<string, number>()
  let totalRead = 0
  let readLast7d = 0
  let readLast30d = 0
  const nowMs = now.getTime()
  const todayKey = formatLocalDateKey(now)
  const readCountByUrl = new Map<string, number>()
  const recentReadUrls = new Set<string>()
  for (const row of readRows) {
    const readAt = String(row.read_at ?? '')
    const ms = Date.parse(readAt)
    if (!Number.isFinite(ms)) continue
    totalRead += 1
    const key = dayKey(readAt)
    if (key) countsByDay.set(key, (countsByDay.get(key) ?? 0) + 1)
    if (ms >= nowMs - 7 * 86_400_000) readLast7d += 1
    if (ms >= nowMs - 30 * 86_400_000) {
      readLast30d += 1
      const itemKey = String(row.item_key ?? '')
      if (itemKey.startsWith('url:')) recentReadUrls.add(itemKey.slice('url:'.length))
    }
    const itemKey = String(row.item_key ?? '')
    if (itemKey.startsWith('url:')) {
      const normalized = itemKey.slice('url:'.length)
      readCountByUrl.set(normalized, (readCountByUrl.get(normalized) ?? 0) + 1)
    }
  }
  const readToday = countsByDay.get(todayKey) ?? 0

  // 连续阅读天数：从今天（若今天尚未阅读则从昨天）向前连续计数
  let streakDays = 0
  let cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (!countsByDay.has(formatLocalDateKey(cursor))) {
    cursor = new Date(cursor.getTime() - 86_400_000)
  }
  while (countsByDay.has(formatLocalDateKey(cursor))) {
    streakDays += 1
    cursor = new Date(cursor.getTime() - 86_400_000)
  }

  const daily: Array<{ date: string; count: number }> = []
  for (let i = windowDays - 1; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)
    const key = formatLocalDateKey(d)
    daily.push({ date: key, count: countsByDay.get(key) ?? 0 })
  }

  // 域名分布
  const domainCounts = new Map<string, number>()
  for (const [normalized, count] of readCountByUrl) {
    try {
      const host = new URL(normalized).hostname.replace(/^www\./, '').toLowerCase()
      if (host) domainCounts.set(host, (domainCounts.get(host) ?? 0) + count)
    } catch {
      // ignore malformed URL
    }
  }
  const byDomain = Array.from(domainCounts.entries())
    .map(([domain, count]) => ({ domain, count }))
    .sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain))
    .slice(0, 8)

  // 信源映射：仅批量查询与已读 URL 相关的源，避免全表 10 万行 URL 归一化的性能开销。
  const sourceByNormUrl = new Map<string, { category: string; sourceLabel: string }>()
  const labelByNormUrl = new Map<string, string>()
  const readUrlKeys = Array.from(new Set([...readCountByUrl.keys(), ...recentReadUrls]))
  for (let offset = 0; offset < readUrlKeys.length; offset += 400) {
    const chunk = readUrlKeys.slice(offset, offset + 400)
    if (chunk.length === 0) break
    const placeholders = chunk.map(() => '?').join(',')
    const rows = safeAll<{ url: string; category: string | null; source_label: string | null; platform: string | null }>(
      db,
      `SELECT url, category, source_label, platform FROM sources WHERE url IN (${placeholders})`,
      ...chunk,
    )
    for (const row of rows) {
      const normalized = normalizeReadUrl(String(row.url ?? ''))
      if (!normalized) continue
      const sourceLabel = String(row.source_label || row.platform || '未知来源')
      if (!sourceByNormUrl.has(normalized)) {
        sourceByNormUrl.set(normalized, { category: String(row.category ?? 'hot'), sourceLabel })
      }
      if (!labelByNormUrl.has(normalized)) labelByNormUrl.set(normalized, sourceLabel)
    }
  }
  const categoryCounts = new Map<string, number>()
  const readBySource = new Map<string, number>()
  for (const [normalized, count] of readCountByUrl) {
    const meta = sourceByNormUrl.get(normalized)
    const category = meta?.category || 'other'
    categoryCounts.set(category, (categoryCounts.get(category) ?? 0) + count)
    const label = meta?.sourceLabel || '未知来源'
    readBySource.set(label, (readBySource.get(label) ?? 0) + count)
  }
  const byCategory = Array.from(categoryCounts.entries())
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category))
    .slice(0, 8)
  const topSources = Array.from(readBySource.entries())
    .map(([sourceLabel, count]) => ({ sourceLabel, count }))
    .sort((a, b) => b.count - a.count || a.sourceLabel.localeCompare(b.sourceLabel))
    .slice(0, 5)

  // 高噪零点击源：近 30 天入库量较高但本地点击率极低。
  // 聚合只按原始列分组统计入库量，避免全表 10 万 URL 归一化与昂贵的 COUNT(DISTINCT)。
  const labelRows = safeAll<{ source_label: string | null; platform: string | null; total: number }>(
    db,
    'SELECT source_label, platform, COUNT(*) AS total FROM sources GROUP BY source_label, platform',
  )
  const totalByLabel = new Map<string, number>()
  for (const row of labelRows) {
    const sourceLabel = String(row.source_label || row.platform || '未知来源')
    totalByLabel.set(sourceLabel, (totalByLabel.get(sourceLabel) ?? 0) + Number(row.total ?? 0))
  }
  const clickedByLabel = new Map<string, Set<string>>()
  for (const readUrl of recentReadUrls) {
    const label = labelByNormUrl.get(readUrl)
    if (!label) continue
    let clickedSet = clickedByLabel.get(label)
    if (!clickedSet) {
      clickedSet = new Set<string>()
      clickedByLabel.set(label, clickedSet)
    }
    clickedSet.add(readUrl)
  }
  const noisySources: ReadingStats['noisySources'] = []
  for (const [sourceLabel, total] of totalByLabel) {
    if (total < 5) continue
    const clicked = clickedByLabel.get(sourceLabel)?.size ?? 0
    let uniqueCount = Math.max(1, total)
    if (clicked > 0) {
      const uniqueRow = safeAll<{ n: number }>(
        db,
        `SELECT COUNT(DISTINCT url) AS n FROM sources
         WHERE COALESCE(NULLIF(source_label,''), NULLIF(platform,''), '未知来源') = ?`,
        sourceLabel,
      )[0]
      uniqueCount = Math.max(1, Number(uniqueRow?.n ?? total))
    }
    const clickRate = clicked / uniqueCount
    if (clickRate < 0.05) {
      noisySources.push({
        sourceLabel,
        total,
        clicked,
        clickRate: Math.round(clickRate * 1000) / 1000,
      })
    }
  }
  noisySources.sort((a, b) => b.total - a.total || a.sourceLabel.localeCompare(b.sourceLabel))

  return {
    generatedAt,
    windowDays,
    totalRead,
    readToday,
    readLast7d,
    readLast30d,
    streakDays,
    daily,
    byCategory,
    byDomain,
    noisySources: noisySources.slice(0, 8),
    topSources,
  }
}

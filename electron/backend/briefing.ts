import type { DatabaseSync } from 'node:sqlite'
import type {
  DailyBriefing,
  DailyBriefingKeywordEntry,
  DailyBriefingReleaseEntry,
  DailyBriefingSummary,
  DailyBriefingTopicEntry,
  DailyBriefingWatchedEntry,
} from '../../src/contracts/r8'
import type { GitHubRelease, GitHubRepo } from '../../src/contracts/github'
import { normalizeReadUrl } from '../../src/lib/read-state-keys'
import { getDatabase, type DbRow } from './database'

export interface GenerateBriefingOptions {
  dateKey?: string
  sinceAt?: string
  maxTopics?: number
  boostKeywords?: string[]
  domesticOnly?: boolean
  trackedTopicIds?: string[]
  now?: Date
  persist?: boolean
}

export function formatLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function parseJsonSafe<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function readTrackedTopicIdsFromWorkspace(db: DatabaseSync): string[] {
  const row = db
    .prepare('SELECT payload FROM workspace_state WHERE id = 1')
    .get() as DbRow | undefined
  if (!row || typeof row.payload !== 'string') return []
  const parsed = parseJsonSafe<{
    trackings?: Record<string, unknown>
    trackedTopicIds?: unknown
  }>(row.payload, {})

  const ids = new Set<string>()
  if (parsed.trackings && typeof parsed.trackings === 'object' && !Array.isArray(parsed.trackings)) {
    for (const [key, value] of Object.entries(parsed.trackings)) {
      if (!value || typeof value !== 'object') continue
      const item = value as Record<string, unknown>
      const status = typeof item.status === 'string' ? item.status : 'untracked'
      const pinned = item.pinned === true
      if (status !== 'untracked' || pinned) {
        const topicId = typeof item.topicId === 'string' && item.topicId.trim() ? item.topicId.trim() : key.trim()
        if (topicId) ids.add(topicId)
      }
    }
  }
  if (Array.isArray(parsed.trackedTopicIds)) {
    for (const id of parsed.trackedTopicIds) {
      if (typeof id === 'string' && id.trim()) {
        ids.add(id.trim())
      }
    }
  }
  return Array.from(ids)
}

function buildDeterministicLeadSummary(params: {
  dateKey: string
  topTopics: DailyBriefingTopicEntry[]
  keywordHits: DailyBriefingKeywordEntry[]
  watchedUpdates: DailyBriefingWatchedEntry[]
  githubReleases: DailyBriefingReleaseEntry[]
}): string {
  const parts: string[] = []
  if (params.topTopics.length > 0) {
    const leadHeadlines = params.topTopics
      .slice(0, 2)
      .map((t) => `「${t.headline}」`)
      .join('、')
    parts.push(`今日收录 ${params.topTopics.length} 条头版热点，焦点集中在${leadHeadlines}等议题`)
  } else {
    parts.push('当前本地尚无最新热点聚类，建议先同步一次信源')
  }

  const extras: string[] = []
  if (params.keywordHits.length > 0) extras.push(`命中 ${params.keywordHits.length} 条关注关键词`)
  if (params.watchedUpdates.length > 0) extras.push(`${params.watchedUpdates.length} 条关注议题有新变化`)
  if (params.githubReleases.length > 0) extras.push(`${params.githubReleases.length} 个追踪仓库发布新版`)
  if (extras.length > 0) {
    parts.push(`此外，${extras.join('，')}`)
  }

  return `${parts.join('；')}。`
}

export function generateDailyBriefing(
  options: GenerateBriefingOptions = {},
  db: DatabaseSync = getDatabase(),
): DailyBriefing {
  const now = options.now ?? new Date()
  const dateKey = options.dateKey?.trim() || formatLocalDateKey(now)
  if (dateKey !== formatLocalDateKey(now) && options.persist !== false) throw new Error('历史晨报只读')
  const generatedAt = now.toISOString()
  const sinceAt =
    options.sinceAt?.trim() || new Date(now.getTime() - 24 * 3_600_000).toISOString()
  const maxTopics = Math.min(20, Math.max(3, Math.floor(options.maxTopics ?? 8)))

  const tierFilter = options.domesticOnly ? "AND COALESCE(s.network_tier, 'cn-direct') <> 'global'" : ''

  // 1. Top topics by heat_index
  const topicRows = db
    .prepare(
      `SELECT id, headline, category, heat_index
       FROM topics
       WHERE EXISTS (
         SELECT 1 FROM topic_sources ts JOIN sources s ON s.id = ts.source_id
         WHERE ts.topic_id = topics.id AND COALESCE(s.last_seen_at, s.captured_at, s.published_at) BETWEEN ? AND ? ${tierFilter}
       )
       ORDER BY heat_index DESC, updated_at DESC
       LIMIT ?`,
    )
    .all(sinceAt, generatedAt, maxTopics) as DbRow[]

  const topTopics: DailyBriefingTopicEntry[] = topicRows.map((row) => {
    const topicId = String(row.id)
    const srcRows = db
      .prepare(
        `SELECT s.url, s.source_label, s.platform, s.title
         FROM topic_sources ts
         JOIN sources s ON s.id = ts.source_id
         WHERE ts.topic_id = ? ${tierFilter}
         ORDER BY s.engagement_score DESC, s.published_at DESC
         LIMIT 6`,
      )
      .all(topicId) as DbRow[]
    const leadUrl = srcRows[0] ? String(srcRows[0].url ?? '') : ''
    const sourceLabels = Array.from(
      new Set(
        srcRows
          .map((s) => String(s.source_label || s.platform || '').trim())
          .filter(Boolean),
      ),
    ).slice(0, 4)

    return {
      topicId,
      headline: String((options.domesticOnly ? srcRows[0]?.title : row.headline) ?? ''),
      category: String(row.category ?? 'hot'),
      sourceCount: srcRows.length,
      heatIndex: Math.round(Number(row.heat_index ?? 0)),
      leadUrl,
      sourceLabels,
    }
  })

  // 2. Boost keyword hits since sinceAt
  const cleanKeywords = Array.from(
    new Set(
      (options.boostKeywords ?? [])
        .map((kw) => kw.trim())
        .filter((kw) => kw.length >= 2),
    ),
  )
  const keywordHits: DailyBriefingKeywordEntry[] = []
  if (cleanKeywords.length > 0) {
    const recentSources = db
      .prepare(
        `SELECT s.id, s.title, s.excerpt, s.url, s.platform, s.source_label, s.published_at,
                (SELECT ts.topic_id FROM topic_sources ts WHERE ts.source_id = s.id LIMIT 1) AS topic_id
         FROM sources s
         WHERE (s.published_at >= ? OR s.captured_at >= ?) ${tierFilter}
         ORDER BY s.published_at DESC
         LIMIT 250`,
      )
      .all(sinceAt, sinceAt) as DbRow[]

    const seenUrls = new Set<string>()
    for (const src of recentSources) {
      if (keywordHits.length >= 12) break
      const title = String(src.title ?? '')
      const excerpt = String(src.excerpt ?? '')
      const haystack = `${title} ${excerpt}`.toLowerCase()
      const matchedKw = cleanKeywords.find((kw) => haystack.includes(kw.toLowerCase()))
      if (!matchedKw) continue

      const url = String(src.url ?? '')
      const norm = normalizeReadUrl(url) || url
      if (seenUrls.has(norm)) continue
      seenUrls.add(norm)

      keywordHits.push({
        keyword: matchedKw,
        title,
        url,
        platform: String(src.platform ?? 'rss'),
        sourceLabel: src.source_label ? String(src.source_label) : undefined,
        publishedAt: String(src.published_at ?? generatedAt),
        topicId: src.topic_id ? String(src.topic_id) : undefined,
      })
    }
  }

  // 3. Watched topic updates since sinceAt
  const trackedIds = options.trackedTopicIds ?? readTrackedTopicIdsFromWorkspace(db)
  const watchedUpdates: DailyBriefingWatchedEntry[] = []
  if (trackedIds.length > 0) {
    const placeholders = trackedIds.map(() => '?').join(', ')
    const changeRows = db
      .prepare(
        `SELECT c.topic_id, t.headline, c.summary, c.created_at
         FROM topic_changes c
         JOIN topics t ON t.id = c.topic_id
         WHERE c.topic_id IN (${placeholders})
           AND c.created_at BETWEEN ? AND ?
           ${options.domesticOnly ? `AND EXISTS (
             SELECT 1 FROM json_each(c.source_ids_json) j JOIN sources s ON s.id = j.value
             WHERE COALESCE(s.network_tier, 'cn-direct') <> 'global'
           )` : ''}
         ORDER BY c.created_at DESC
         LIMIT 10`,
      )
      .all(...trackedIds, sinceAt, generatedAt) as DbRow[]

    for (const row of changeRows) {
      watchedUpdates.push({
        topicId: String(row.topic_id),
        headline: String(row.headline ?? ''),
        changeSummary: String(row.summary ?? ''),
        updatedAt: String(row.created_at ?? generatedAt),
      })
    }
  }

  // 4. Unread GitHub releases from tracked repos
  const githubReleases: DailyBriefingReleaseEntry[] = []
  try {
    const repoRows = db
      .prepare('SELECT key, repo_json, unread_json FROM github_tracked_repos ORDER BY key')
      .all() as DbRow[]

    for (const row of repoRows) {
      if (githubReleases.length >= 10) break
      const repo = parseJsonSafe<Partial<GitHubRepo>>(row.repo_json, {})
      const unread = parseJsonSafe<GitHubRelease[]>(row.unread_json, [])
      if (!Array.isArray(unread) || unread.length === 0) continue
      const fullName = repo.name || String(row.key)
      for (const rel of unread.slice(0, 2)) {
        if (githubReleases.length >= 10) break
        githubReleases.push({
          repoKey: String(row.key),
          fullName,
          tagName: rel.id || rel.title || 'release',
          title: rel.title || rel.id || fullName,
          url: rel.url || `https://github.com/${fullName}`,
          publishedAt: rel.date || generatedAt,
        })
      }
    }
  } catch {
    // github_tracked_repos may not exist in older minimal test DBs
  }

  const existing = db
    .prepare('SELECT ai_lead FROM daily_briefings WHERE date_key = ?')
    .get(dateKey) as DbRow | undefined
  const existingAiLead =
    existing && typeof existing.ai_lead === 'string' && existing.ai_lead.trim()
      ? existing.ai_lead.trim()
      : undefined

  const leadSummary = buildDeterministicLeadSummary({
    dateKey,
    topTopics,
    keywordHits,
    watchedUpdates,
    githubReleases,
  })

  const totalItems =
    topTopics.length + keywordHits.length + watchedUpdates.length + githubReleases.length

  const briefing: DailyBriefing = {
    id: `briefing:${dateKey}`,
    dateKey,
    generatedAt,
    sinceAt,
    leadSummary,
    ...(existingAiLead ? { aiPolishedLead: existingAiLead } : {}),
    topTopics,
    keywordHits,
    watchedUpdates,
    githubReleases,
    totalItems,
  }

  if (options.persist !== false) {
    db.prepare(
      `INSERT INTO daily_briefings (id, date_key, generated_at, since_at, payload_json, ai_lead)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(date_key) DO UPDATE SET
         generated_at = excluded.generated_at,
         since_at = excluded.since_at,
         payload_json = excluded.payload_json,
         ai_lead = COALESCE(daily_briefings.ai_lead, excluded.ai_lead)`,
    ).run(
      briefing.id,
      briefing.dateKey,
      briefing.generatedAt,
      briefing.sinceAt ?? null,
      JSON.stringify(briefing),
      existingAiLead ?? null,
    )
  }

  return briefing
}

export function getDailyBriefing(
  dateKey?: string,
  db: DatabaseSync = getDatabase(),
): DailyBriefing | null {
  const row = dateKey?.trim()
    ? (db
        .prepare('SELECT payload_json, ai_lead FROM daily_briefings WHERE date_key = ?')
        .get(dateKey.trim()) as DbRow | undefined)
    : (db
        .prepare('SELECT payload_json, ai_lead FROM daily_briefings ORDER BY date_key DESC LIMIT 1')
        .get() as DbRow | undefined)

  if (!row || typeof row.payload_json !== 'string') return null
  const parsed = parseJsonSafe<DailyBriefing | null>(row.payload_json, null)
  if (!parsed) return null
  if (typeof row.ai_lead === 'string' && row.ai_lead.trim() && !parsed.aiPolishedLead) {
    parsed.aiPolishedLead = row.ai_lead.trim()
  }
  return parsed
}

export function listDailyBriefings(
  limit = 14,
  db: DatabaseSync = getDatabase(),
): DailyBriefingSummary[] {
  const safeLimit = Math.min(60, Math.max(1, Math.floor(limit)))
  const rows = db
    .prepare(
      `SELECT id, date_key, generated_at, payload_json, ai_lead
       FROM daily_briefings
       ORDER BY date_key DESC
       LIMIT ?`,
    )
    .all(safeLimit) as DbRow[]

  return rows.map((row) => {
    const parsed = parseJsonSafe<Partial<DailyBriefing>>(row.payload_json, {})
    return {
      id: String(row.id),
      dateKey: String(row.date_key),
      generatedAt: String(row.generated_at),
      totalItems: typeof parsed.totalItems === 'number' ? parsed.totalItems : 0,
      hasAiLead: Boolean(typeof row.ai_lead === 'string' && row.ai_lead.trim()),
    }
  })
}

export function saveBriefingAiLead(
  dateKey: string,
  aiLead: string,
  db: DatabaseSync = getDatabase(),
): DailyBriefing | null {
  const existing = getDailyBriefing(dateKey, db)
  if (!existing) return null
  const trimmed = aiLead.trim()
  const updated: DailyBriefing = {
    ...existing,
    aiPolishedLead: trimmed || undefined,
  }
  db.prepare('UPDATE daily_briefings SET payload_json = ?, ai_lead = ? WHERE date_key = ?').run(
    JSON.stringify(updated),
    trimmed || null,
    dateKey,
  )
  return updated
}

import type { DatabaseSync } from 'node:sqlite'
import type { GitHubReleaseHighlight, RepoRelatedTopic } from '../../src/contracts/r23'
import { getDatabase, type DbRow } from './database'
import { withoutMergedTopics } from './merged-topics'

interface ParsedRepo {
  name?: string
}

interface ParsedRelease {
  id?: string
  title?: string
  url?: string
  date?: string
}

function parseJson<T>(raw: unknown): T | null {
  try {
    const value = JSON.parse(String(raw ?? 'null'))
    return value && typeof value === 'object' ? (value as T) : null
  } catch {
    return null
  }
}

/** 聚合所有追踪仓库的最新未读 Release，供 GitHubView 顶部提示条（Zero-AI、只读）。 */
export function listTrackedReleaseHighlights(
  dbInstance?: DatabaseSync,
  limit = 20,
): GitHubReleaseHighlight[] {
  const db = dbInstance ?? getDatabase()
  let rows: DbRow[] = []
  try {
    rows = db
      .prepare('SELECT key, repo_json, unread_json FROM github_tracked_repos')
      .all() as DbRow[]
  } catch {
    return []
  }
  const highlights: GitHubReleaseHighlight[] = []
  for (const row of rows) {
    const key = String(row.key ?? '')
    if (!key) continue
    const repo = parseJson<ParsedRepo>(row.repo_json)
    const fullName = repo?.name || key
    const unread = parseJson<ParsedRelease[]>(row.unread_json)
    if (!Array.isArray(unread) || unread.length === 0) continue
    for (const release of unread.slice(0, 2)) {
      const title = String(release?.title ?? '').trim()
      if (!title) continue
      highlights.push({
        key,
        fullName,
        tag: title,
        ...(release?.url ? { url: String(release.url) } : {}),
        ...(release?.date ? { publishedAt: String(release.date) } : {}),
      })
      if (highlights.length >= limit) return highlights
    }
  }
  return highlights
}

/** Zero-AI 关键词匹配：追踪仓库与本地实时热点议题的关联。 */
export function listRelatedTopicsForRepo(
  repoKey: string,
  dbInstance?: DatabaseSync,
  limit = 8,
): RepoRelatedTopic[] {
  const key = String(repoKey ?? '').trim()
  if (!key) return []
  const db = dbInstance ?? getDatabase()
  const shortName = key.includes('/') ? key.split('/').pop() ?? key : key
  const terms = [key, shortName]
    .map((term) => term.toLowerCase().replace(/[\\%_]/g, '\\$&'))
    .filter((term) => term.length >= 3)
  if (terms.length === 0) return []
  const clauses = terms.map(
    () => "(gn_casefold(headline) LIKE ? ESCAPE '\\' OR gn_casefold(COALESCE(tags_json, '')) LIKE ? ESCAPE '\\')",
  )
  const params: string[] = []
  for (const term of terms) {
    const pattern = `%${term}%`
    params.push(pattern, pattern)
  }
  try {
    const rows = db
      .prepare(
        `SELECT id, headline, category, heat_index
         FROM topics
         WHERE (${clauses.join(' OR ')}) AND ${withoutMergedTopics(db, 'id')}
         ORDER BY heat_index DESC, updated_at DESC
         LIMIT ?`,
      )
      .all(...params, Math.min(20, Math.max(1, limit))) as DbRow[]
    return rows.map((row) => ({
      topicId: String(row.id),
      headline: String(row.headline ?? ''),
      heatIndex: Number(row.heat_index ?? 0) || 0,
      ...(row.category != null && String(row.category).trim() ? { category: String(row.category) } : {}),
    }))
  } catch {
    return []
  }
}

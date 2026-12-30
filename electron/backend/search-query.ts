import type { DatabaseSync } from 'node:sqlite'
import type { SearchDocKind, SearchHit, SearchQueryInput, SearchQueryResult } from '../../src/contracts/r8'
import { toUrlReadKey } from '../../src/lib/read-state-keys'
import { getDatabase, type DbRow } from './database'
import { libraryQueryResult, planLibraryQuery } from './library-query'
import { searchLibrary } from './library-search'
import { matchesDomain, parseSearchOperators, resolveOperatorCutoff } from './search-operators'
import { refreshPendingIndex, rebuildSearchIndex } from './search-rebuild'
import { SCOPE_TO_KIND, getSearchIndexStats } from './search-stats'
import { escapeFtsPhrase, extractSnippet, escapeLikePattern } from './search-text'

export function querySearchIndex(
  input: SearchQueryInput,
  db: DatabaseSync = getDatabase(),
  now: Date = new Date(),
): SearchQueryResult {
  const startMs = Date.now()
  if (input.scope === 'library') {
    const plan = planLibraryQuery(input, now)
    return libraryQueryResult(input.query, plan && searchLibrary(db, plan), startMs)
  }
  const rawQuery = String(input.query ?? '').trim()
  const limit = Math.min(60, Math.max(1, Math.floor(input.limit ?? 24)))

  refreshPendingIndex(db)
  let stats = getSearchIndexStats(db)
  if (stats.totalDocs === 0) {
    // Lazy bootstrap if DB has underlying data
    const hasData =
      Number((db.prepare('SELECT COUNT(*) AS c FROM topics').get() as DbRow | undefined)?.c ?? 0) > 0 ||
      Number((db.prepare('SELECT COUNT(*) AS c FROM sources').get() as DbRow | undefined)?.c ?? 0) > 0 ||
      Number((db.prepare('SELECT COUNT(*) AS c FROM article_highlights').get() as DbRow | undefined)?.c ?? 0) > 0
    if (hasData) {
      stats = rebuildSearchIndex(db, { now })
    }
  }

  if (!rawQuery) {
    return {
      query: '',
      mode: 'empty',
      hits: [],
      totalIndexed: stats.totalDocs,
      tookMs: Date.now() - startMs,
    }
  }

  const parsed = parseSearchOperators(rawQuery)
  const tokens = parsed.tokens
  const operators = parsed.operators
  const hasOperators = parsed.operatorCount > 0
  if (tokens.length === 0 && !hasOperators) {
    return {
      query: rawQuery,
      mode: 'empty',
      hits: [],
      totalIndexed: stats.totalDocs,
      tookMs: Date.now() - startMs,
    }
  }

  const kindFilter =
    input.scope && input.scope !== 'all' ? SCOPE_TO_KIND[input.scope] : null
  const cutoffIso = resolveOperatorCutoff(input.timeRange, operators.since, now)
  const canUseFts5 = tokens.length > 0 && tokens.every((tok) => tok.length >= 3)

  const whereClauses: string[] = []
  const filterParams: Array<string | number> = []
  if (kindFilter) {
    whereClauses.push('d.kind = ?')
    filterParams.push(kindFilter)
  }
  if (cutoffIso) {
    whereClauses.push('COALESCE(d.published_at, d.updated_at) >= ?')
    filterParams.push(cutoffIso)
  }
  if (operators.platform) {
    whereClauses.push("LOWER(COALESCE(d.platform, '')) = ?")
    filterParams.push(operators.platform)
  }
  if (operators.domain) {
    db.function('gn_in_domain', { deterministic: true, directOnly: true },
      (url, domain) => Number(matchesDomain(String(url), String(domain))))
    whereClauses.push("d.url IS NOT NULL AND gn_in_domain(d.url, ?)")
    filterParams.push(operators.domain)
  }
  if (operators.tag) {
    whereClauses.push("LOWER(COALESCE(d.tags, '')) LIKE ? ESCAPE '\\'")
    filterParams.push(`%${escapeLikePattern(operators.tag.toLowerCase())}%`)
  }
  if (operators.entity) {
    const pattern = `%${escapeLikePattern(operators.entity.toLowerCase())}%`
    whereClauses.push(
      "(LOWER(COALESCE(d.entity_id, '')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(d.title, '')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(d.tags, '')) LIKE ? ESCAPE '\\')",
    )
    filterParams.push(pattern, pattern, pattern)
  }
  if (operators.unread) {
    // Stored addresses keep their original spelling, read keys do not.
    db.function('gn_read_key', { deterministic: true, directOnly: true }, (url) => toUrlReadKey(String(url)))
    whereClauses.push(
      "NOT EXISTS (SELECT 1 FROM read_items r WHERE r.item_key IN ('topic:' || d.entity_id, 'url:' || COALESCE(d.url, ''), gn_read_key(COALESCE(d.url, ''))))",
    )
  }
  if (operators.has === 'comment') {
    whereClauses.push(
      "(d.kind = 'comment' OR EXISTS (SELECT 1 FROM external_comment_cache c WHERE (d.url IS NOT NULL AND c.target_id = d.url) OR c.target_id = d.entity_id))",
    )
  }

  let rows: DbRow[] = []
  let mode: 'fts5' | 'like' = canUseFts5 ? 'fts5' : 'like'

  if (canUseFts5) {
    const matchExpr = tokens.map(escapeFtsPhrase).join(' AND ')
    const extraWhere = whereClauses.length > 0 ? `AND ${whereClauses.join(' AND ')}` : ''
    try {
      rows = db
        .prepare(
          `SELECT d.*, bm25(search_index_fts, 0.0, 4.0, 1.5, 2.0) AS rank_score
           FROM search_index_fts f
           JOIN search_index_docs d ON d.doc_id = f.doc_id
           WHERE search_index_fts MATCH ? ${extraWhere}
           ORDER BY rank_score ASC, COALESCE(d.published_at, d.updated_at) DESC
           LIMIT ?`,
        )
        .all(matchExpr, ...filterParams, limit) as DbRow[]
    } catch {
      mode = 'like'
    }
  }

  if (mode === 'like') {
    const likeClauses: string[] = [...whereClauses]
    const likeParams: Array<string | number> = [...filterParams]
    for (const tok of tokens) {
      const pattern = `%${escapeLikePattern(tok.toLowerCase())}%`
      likeClauses.push(
        "(gn_casefold(d.title) LIKE ? ESCAPE '\\' OR gn_casefold(d.body) LIKE ? ESCAPE '\\' OR gn_casefold(d.tags) LIKE ? ESCAPE '\\' OR gn_casefold(d.translation_text) LIKE ? ESCAPE '\\')",
      )
      likeParams.push(pattern, pattern, pattern, pattern)
    }
    const whereSql = likeClauses.length > 0 ? `WHERE ${likeClauses.join(' AND ')}` : ''
    rows = db
      .prepare(
        `SELECT d.*, 0 AS rank_score
         FROM search_index_docs d
         ${whereSql}
         ORDER BY COALESCE(d.published_at, d.updated_at) DESC
         LIMIT ?`,
      )
      .all(...likeParams, limit * 2) as DbRow[]
  }

  const hits: SearchHit[] = rows.map((row) => {
    const title = String(row.title ?? '')
    const body = String(row.body ?? '')
    const tags = String(row.tags ?? '')
    const translationText = String(row.translation_text ?? '')

    const titleLower = title.toLowerCase()
    const bodyLower = body.toLowerCase()
    const transLower = translationText.toLowerCase()

    const matchedInOriginal = tokens.some(
      (t) => titleLower.includes(t.toLowerCase()) || bodyLower.includes(t.toLowerCase()) || tags.toLowerCase().includes(t.toLowerCase()),
    )
    const matchedTranslation =
      !matchedInOriginal &&
      Boolean(translationText) &&
      tokens.some((t) => transLower.includes(t.toLowerCase()))

    const snippetSource = matchedTranslation
      ? translationText
      : body || title
    const snippet = extractSnippet(snippetSource, tokens)

    let score = 0
    if (mode === 'fts5') {
      // bm25 is negative (more negative = better match); convert to positive descending score
      score = Math.max(0.1, -Number(row.rank_score ?? 0))
    } else {
      for (const tok of tokens) {
        const tl = tok.toLowerCase()
        if (titleLower.includes(tl)) score += 4
        if (tags.toLowerCase().includes(tl)) score += 2
        if (bodyLower.includes(tl) || transLower.includes(tl)) score += 1
      }
    }

    return {
      docId: String(row.doc_id),
      kind: String(row.kind) as SearchDocKind,
      entityId: String(row.entity_id),
      title,
      snippet,
      ...(matchedTranslation ? { matchedTranslation: true } : {}),
      ...(row.platform ? { platform: String(row.platform) } : {}),
      ...(row.source_label ? { sourceLabel: String(row.source_label) } : {}),
      ...(row.url ? { url: String(row.url) } : {}),
      ...(row.published_at ? { publishedAt: String(row.published_at) } : {}),
      score,
    }
  })

  if (mode === 'like') {
    hits.sort((a, b) => b.score - a.score)
  }

  const visible = hits.slice(0, limit)
  // Resolve relationships for this bounded result page only. Prefer a topic
  // in these results if a source is linked to several historical topic IDs.
  const sourceIds = visible.filter(hit => hit.kind === 'source').map(hit => hit.entityId)
  if (sourceIds.length) {
    const topics = new Set(visible.filter(hit => hit.kind === 'topic').map(hit => hit.entityId))
    const links = db.prepare(
      `SELECT source_id, topic_id FROM topic_sources WHERE source_id IN (${sourceIds.map(() => '?').join(',')}) ORDER BY source_id, topic_id`,
    ).all(...sourceIds) as Array<{ source_id: string; topic_id: string }>
    const linked = new Map<string, string>()
    for (const { source_id, topic_id } of links) {
      const previous = linked.get(source_id)
      if (!previous || (!topics.has(previous) && topics.has(topic_id))) linked.set(source_id, topic_id)
    }
    for (const hit of visible) {
      const topicId = hit.kind === 'source' && linked.get(hit.entityId)
      if (topicId) hit.topicId = topicId
    }
  }
  return {
    query: rawQuery,
    mode,
    hits: visible,
    totalIndexed: stats.totalDocs,
    tookMs: Date.now() - startMs,
  }
}

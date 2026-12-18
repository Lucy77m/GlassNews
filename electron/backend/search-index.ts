import type { DatabaseSync } from 'node:sqlite'
import type {
  SearchDocKind,
  SearchHit,
  SearchIndexStats,
  SearchQueryInput,
  SearchQueryResult,
  SearchScope,
} from '../../src/contracts/r8'
import { getDatabase, type DbRow } from './database'
import { loadTranslationsByTextMap } from '../translation-service'
import { parseSearchOperators, resolveOperatorCutoff } from './search-operators'
import { SOURCE_DIRECTORY } from '../../src/contracts/source-directory'

/** 静态目录无发布时间：固定时间戳，避免出现在 since: 时间窗结果中。 */
const DIRECTORY_INDEXED_AT = '2026-01-01T00:00:00.000Z'

export interface SearchIndexDocInput {
  docId: string
  kind: SearchDocKind
  entityId: string
  title: string
  body?: string
  tags?: string
  translationText?: string
  platform?: string
  sourceLabel?: string
  url?: string
  publishedAt?: string
  updatedAt?: string
}

const SCOPE_TO_KIND: Record<Exclude<SearchScope, 'all'>, SearchDocKind> = {
  topics: 'topic',
  sources: 'source',
  articles: 'article',
  saved: 'saved',
  highlights: 'highlight',
  github: 'github',
  debates: 'debate',
}

const ALL_KINDS: SearchDocKind[] = [
  'topic',
  'source',
  'article',
  'saved',
  'highlight',
  'github',
  'debate',
  'dossier',
  'rumor',
  'weekly_review',
  'directory',
  'comment',
  'local_doc',
  'reading_history',
]

function parseJsonSafe<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function escapeFtsPhrase(token: string): string {
  return `"${token.replace(/"/g, '""')}"`
}

function tokenizeQuery(raw: string): string[] {
  return raw
    .trim()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 8)
}

function extractSnippet(text: string, tokens: string[], maxLen = 140): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return ''
  const lower = clean.toLowerCase()
  let hitPos = -1
  for (const tok of tokens) {
    const idx = lower.indexOf(tok.toLowerCase())
    if (idx !== -1 && (hitPos === -1 || idx < hitPos)) {
      hitPos = idx
    }
  }
  if (hitPos === -1 || clean.length <= maxLen) {
    return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean
  }
  const start = Math.max(0, hitPos - 36)
  const end = Math.min(clean.length, start + maxLen)
  const prefix = start > 0 ? '…' : ''
  const suffix = end < clean.length ? '…' : ''
  return `${prefix}${clean.slice(start, end)}${suffix}`
}

function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, '\\$&')
}

function collectJsonText(value: unknown, out: string[], budget = 8_000): void {
  if (out.join('\n').length >= budget) return
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed) out.push(trimmed.slice(0, 1_000))
    return
  }
  if (Array.isArray(value)) {
    for (const item of value.slice(0, 60)) collectJsonText(item, out, budget)
    return
  }
  if (value && typeof value === 'object') {
    for (const item of Object.values(value as Record<string, unknown>)) {
      collectJsonText(item, out, budget)
    }
  }
}

export function upsertSearchDoc(
  doc: SearchIndexDocInput,
  db: DatabaseSync = getDatabase(),
): void {
  const updatedAt = doc.updatedAt || new Date().toISOString()
  const title = (doc.title || '').trim()
  const body = (doc.body || '').trim().slice(0, 12_000)
  const tags = (doc.tags || '').trim()
  const translationText = (doc.translationText || '').trim().slice(0, 4_000)
  const ftsBody = translationText ? `${body}\n${translationText}`.trim() : body

  db.exec('SAVEPOINT gn_search_doc_upsert')
  try {
    db.prepare(
      `INSERT OR REPLACE INTO search_index_docs
       (doc_id, kind, entity_id, title, body, tags, translation_text, platform, source_label, url, published_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      doc.docId,
      doc.kind,
      doc.entityId,
      title,
      body,
      tags,
      translationText,
      doc.platform ?? null,
      doc.sourceLabel ?? null,
      doc.url ?? null,
      doc.publishedAt ?? null,
      updatedAt,
    )

    db.prepare('DELETE FROM search_index_fts WHERE doc_id = ?').run(doc.docId)
    db.prepare(
      'INSERT INTO search_index_fts (doc_id, title, body, tags) VALUES (?, ?, ?, ?)',
    ).run(doc.docId, title, ftsBody, tags)
    db.exec('RELEASE SAVEPOINT gn_search_doc_upsert')
  } catch (error) {
    db.exec('ROLLBACK TO SAVEPOINT gn_search_doc_upsert; RELEASE SAVEPOINT gn_search_doc_upsert;')
    throw error
  }
}

export function deleteSearchDoc(docId: string, db: DatabaseSync = getDatabase()): void {
  db.exec('SAVEPOINT gn_search_doc_delete')
  try {
    db.prepare('DELETE FROM search_index_docs WHERE doc_id = ?').run(docId)
    db.prepare('DELETE FROM search_index_fts WHERE doc_id = ?').run(docId)
    db.exec('RELEASE SAVEPOINT gn_search_doc_delete')
  } catch (error) {
    db.exec('ROLLBACK TO SAVEPOINT gn_search_doc_delete; RELEASE SAVEPOINT gn_search_doc_delete;')
    throw error
  }
}

export function syncSavedArticlesInSearchIndex(
  savedArticles: unknown,
  db: DatabaseSync = getDatabase(),
): void {
  if (!Array.isArray(savedArticles)) return
  const nowIso = new Date().toISOString()
  db.exec('BEGIN')
  try {
    const existingRows = db
      .prepare("SELECT doc_id FROM search_index_docs WHERE kind = 'saved'")
      .all() as DbRow[]
    const delFts = db.prepare('DELETE FROM search_index_fts WHERE doc_id = ?')
    for (const row of existingRows) {
      if (typeof row.doc_id === 'string' && row.doc_id) {
        delFts.run(row.doc_id)
      }
    }
    db.prepare("DELETE FROM search_index_docs WHERE kind = 'saved'").run()

    const insertDoc = db.prepare(
      `INSERT OR REPLACE INTO search_index_docs
       (doc_id, kind, entity_id, title, body, tags, translation_text, platform, source_label, url, published_at, updated_at)
       VALUES (?, 'saved', ?, ?, ?, ?, '', ?, ?, ?, ?, ?)`,
    )
    const insertFts = db.prepare(
      'INSERT INTO search_index_fts (doc_id, title, body, tags) VALUES (?, ?, ?, ?)',
    )
    for (const raw of savedArticles) {
      if (!raw || typeof raw !== 'object') continue
      const saved = raw as {
        url?: string
        title?: string
        excerpt?: string
        tags?: string[]
        note?: string
        platform?: string
        sourceLabel?: string
        savedAt?: string
      }
      if (!saved.url || typeof saved.url !== 'string') continue
      const docId = `saved:${saved.url}`
      const title = (saved.title || saved.url).trim()
      const body = [saved.note?.trim(), saved.excerpt?.trim()].filter(Boolean).join('\n').slice(0, 12_000)
      const tags = Array.isArray(saved.tags) ? saved.tags.join(' ').trim() : ''
      const publishedAt = saved.savedAt || nowIso
      insertDoc.run(
        docId,
        saved.url,
        title,
        body,
        tags,
        saved.platform ?? null,
        saved.sourceLabel ?? null,
        saved.url,
        publishedAt,
        nowIso,
      )
      insertFts.run(docId, title, body, tags)
    }
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

/**
 * Rebuilds the entire SQLite FTS5 trigram index across all 7 local entity tables:
 * topics, sources, article_cache, saved articles, article_highlights, github_tracked_repos, debate_runs.
 */
export function indexTranslations(db:DatabaseSync=getDatabase()) {
  const translations=loadTranslationsByTextMap()
  const pending=db.prepare('INSERT OR IGNORE INTO index_pending VALUES (?,?,?)')
  for(const row of db.prepare("SELECT doc_id,kind,entity_id,title,translation_text FROM search_index_docs WHERE kind IN ('source','topic')").all()) {
    if((translations.get(String(row.title).trim())??'') !== (row.translation_text??'')) pending.run(row.doc_id,row.kind,row.entity_id)
  }
}

export function refreshPendingIndex(db:DatabaseSync=getDatabase()) {
  if (db.prepare("SELECT 1 FROM schema_meta WHERE key='search_dirty'").get()) rebuildSearchIndex(db)
  else if (db.prepare('SELECT 1 FROM index_pending LIMIT 1').get()) writeIndex(db,{},true)
}

export function rebuildSearchIndex(db:DatabaseSync=getDatabase(), options:{translationsByText?:Map<string,string>;now?:Date}={}) {
  return writeIndex(db,options,false)
}

function writeIndex(
  db: DatabaseSync = getDatabase(),
  options: { translationsByText?: Map<string, string>; now?: Date }, pending:boolean,
): SearchIndexStats {
  const nowIso = (options.now ?? new Date()).toISOString()
  const translations = options.translationsByText ?? loadTranslationsByTextMap()

  const lookupTranslation = (text: string): string => {
    if (!translations || !text.trim()) return ''
    return translations.get(text.trim()) ?? ''
  }

  db.exec('SAVEPOINT gn_rebuild_search_index')
  try {
    const filter = (kind:string, key='id', prefix=' WHERE ') => pending
      ? prefix + key + " IN (SELECT entity_id FROM index_pending WHERE kind='"+kind+"')" : ''
    if (pending) db.exec('DELETE FROM search_index_fts WHERE doc_id IN (SELECT doc_id FROM index_pending); DELETE FROM search_index_docs WHERE doc_id IN (SELECT doc_id FROM index_pending)')
    else db.exec('DELETE FROM search_index_docs; DELETE FROM search_index_fts;')

    const insertDoc = db.prepare(
      `INSERT OR REPLACE INTO search_index_docs
       (doc_id, kind, entity_id, title, body, tags, translation_text, platform, source_label, url, published_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    const insertFts = db.prepare(
      'INSERT INTO search_index_fts (doc_id, title, body, tags) VALUES (?, ?, ?, ?)',
    )

    const push = (doc: SearchIndexDocInput) => {
      const title = (doc.title || '').trim()
      const body = (doc.body || '').trim().slice(0, 12_000)
      const tags = (doc.tags || '').trim()
      const translationText = (doc.translationText || '').trim().slice(0, 4_000)
      const ftsBody = translationText ? `${body}\n${translationText}`.trim() : body
      insertDoc.run(
        doc.docId,
        doc.kind,
        doc.entityId,
        title,
        body,
        tags,
        translationText,
        doc.platform ?? null,
        doc.sourceLabel ?? null,
        doc.url ?? null,
        doc.publishedAt ?? null,
        doc.updatedAt || nowIso,
      )
      insertFts.run(doc.docId, title, ftsBody, tags)
    }

    // 1. topics
    const topicRows = db
      .prepare('SELECT id, headline, neutral_summary, tags_json, category, updated_at FROM topics'+filter('topic'))
      .all() as DbRow[]
    for (const row of topicRows) {
      const id = String(row.id)
      const headline = String(row.headline ?? '')
      const tags = parseJsonSafe<string[]>(row.tags_json, []).join(' ')
      push({
        docId: `topic:${id}`,
        kind: 'topic',
        entityId: id,
        title: headline,
        body: String(row.neutral_summary ?? ''),
        tags: `${tags} ${String(row.category ?? '')}`.trim(),
        translationText: lookupTranslation(headline),
        publishedAt: String(row.updated_at ?? nowIso),
        updatedAt: String(row.updated_at ?? nowIso),
      })
    }

    // 2. sources
    const sourceRows = db
      .prepare(
        'SELECT id, url, platform, source_label, title, excerpt, published_at, captured_at FROM sources'+filter('source'),
      )
      .all() as DbRow[]
    for (const row of sourceRows) {
      const id = String(row.id)
      const title = String(row.title ?? '')
      push({
        docId: `source:${id}`,
        kind: 'source',
        entityId: id,
        title,
        body: String(row.excerpt ?? ''),
        tags: `${String(row.platform ?? '')} ${String(row.source_label ?? '')}`.trim(),
        translationText: lookupTranslation(title),
        platform: String(row.platform ?? ''),
        sourceLabel: row.source_label ? String(row.source_label) : undefined,
        url: String(row.url ?? ''),
        publishedAt: String(row.published_at ?? row.captured_at ?? nowIso),
        updatedAt: String(row.captured_at ?? nowIso),
      })
    }

    if (!pending) {
    // 3. article_cache
    const articleRows = db
      .prepare(
        "SELECT url_hash, url, title, site_name, plain_text, excerpt, published_at, fetched_at FROM article_cache WHERE status = 'ok'",
      )
      .all() as DbRow[]
    for (const row of articleRows) {
      const hash = String(row.url_hash)
      const title = String(row.title ?? '')
      push({
        docId: `article:${hash}`,
        kind: 'article',
        entityId: hash,
        title,
        body: String(row.plain_text || row.excerpt || ''),
        tags: String(row.site_name ?? ''),
        translationText: lookupTranslation(title),
        sourceLabel: row.site_name ? String(row.site_name) : undefined,
        url: String(row.url ?? ''),
        publishedAt: String(row.published_at || row.fetched_at || nowIso),
        updatedAt: String(row.fetched_at ?? nowIso),
      })
    }

    // 4. saved articles from workspace_state
    const wsRow = db
      .prepare('SELECT payload, updated_at FROM workspace_state WHERE id = 1')
      .get() as DbRow | undefined
    if (wsRow && typeof wsRow.payload === 'string') {
      const ws = parseJsonSafe<{
        savedArticles?: Array<{
          url?: string
          title?: string
          excerpt?: string
          tags?: string[]
          note?: string
          platform?: string
          sourceLabel?: string
          savedAt?: string
        }>
      }>(wsRow.payload, {})
      for (const saved of ws.savedArticles ?? []) {
        if (!saved?.url) continue
        const tagsStr = Array.isArray(saved.tags) ? saved.tags.join(' ') : ''
        const bodyParts = [saved.note?.trim(), saved.excerpt?.trim()].filter(Boolean).join('\n')
        push({
          docId: `saved:${saved.url}`,
          kind: 'saved',
          entityId: saved.url,
          title: saved.title || saved.url,
          body: bodyParts,
          tags: tagsStr,
          platform: saved.platform,
          sourceLabel: saved.sourceLabel,
          url: saved.url,
          publishedAt: saved.savedAt || String(wsRow.updated_at ?? nowIso),
          updatedAt: saved.savedAt || nowIso,
        })
      }
    }

    // 5. article_highlights
    const hlRows = db
      .prepare(
        'SELECT id, article_url, article_title, platform, source_label, quote_text, note, color, created_at, updated_at FROM article_highlights',
      )
      .all() as DbRow[]
    for (const row of hlRows) {
      const id = String(row.id)
      const body = [String(row.quote_text ?? ''), String(row.note ?? '')].filter(Boolean).join('\n')
      push({
        docId: `highlight:${id}`,
        kind: 'highlight',
        entityId: id,
        title: String(row.article_title ?? ''),
        body,
        tags: String(row.color ?? ''),
        platform: row.platform ? String(row.platform) : undefined,
        sourceLabel: row.source_label ? String(row.source_label) : undefined,
        url: String(row.article_url ?? ''),
        publishedAt: String(row.created_at ?? nowIso),
        updatedAt: String(row.updated_at ?? nowIso),
      })
    }

    // 5b. R23 extended local sources: dossier / rumor / weekly_review / directory / comment / local_doc
    try {
      const dossierRows = db
        .prepare('SELECT id, title, angle_note, status, target_platform, tags_json, draft_markdown, updated_at FROM topic_dossiers')
        .all() as DbRow[]
      for (const row of dossierRows) {
        const id = String(row.id)
        const tags = parseJsonSafe<string[]>(row.tags_json, []).join(' ')
        push({
          docId: `dossier:${id}`,
          kind: 'dossier',
          entityId: id,
          title: String(row.title ?? ''),
          body: [String(row.angle_note ?? ''), String(row.draft_markdown ?? '').slice(0, 4000)].filter(Boolean).join('\n'),
          tags: `${tags} ${String(row.status ?? '')} ${String(row.target_platform ?? '')}`.trim(),
          publishedAt: String(row.updated_at ?? nowIso),
          updatedAt: String(row.updated_at ?? nowIso),
        })
      }
    } catch { /* optional table in legacy fixtures */ }

    try {
      const rumorRows = db
        .prepare(
          `SELECT r.topic_id, r.rumor_domain, r.auto_state, r.user_override_state, r.updated_at,
                  t.headline, t.neutral_summary
           FROM topic_rumor_state r LEFT JOIN topics t ON t.id = r.topic_id`,
        )
        .all() as DbRow[]
      for (const row of rumorRows) {
        const topicId = String(row.topic_id)
        const state = String(row.user_override_state ?? row.auto_state ?? 'none')
        push({
          docId: `rumor:${topicId}`,
          kind: 'rumor',
          entityId: topicId,
          title: String(row.headline ?? topicId),
          body: [state, String(row.rumor_domain ?? ''), String(row.neutral_summary ?? '')].filter(Boolean).join(' '),
          tags: `rumor 传闻 ${state} ${String(row.rumor_domain ?? '')}`.trim(),
          publishedAt: String(row.updated_at ?? nowIso),
          updatedAt: String(row.updated_at ?? nowIso),
        })
      }
    } catch { /* optional table */ }

    try {
      const weeklyRows = db
        .prepare('SELECT id, week_key, range_start, range_end, payload_json, generated_at FROM weekly_reviews')
        .all() as DbRow[]
      for (const row of weeklyRows) {
        const id = String(row.id)
        const weekKey = String(row.week_key ?? '')
        const textParts: string[] = []
        collectJsonText(parseJsonSafe<unknown>(row.payload_json, {}), textParts)
        push({
          docId: `weekly_review:${id}`,
          kind: 'weekly_review',
          entityId: weekKey || id,
          title: `周报 ${weekKey} (${String(row.range_start ?? '')} ~ ${String(row.range_end ?? '')})`,
          body: textParts.join('\n').slice(0, 12_000),
          tags: `weekly_review 周报 weekly ${weekKey}`,
          publishedAt: String(row.generated_at ?? nowIso),
          updatedAt: String(row.generated_at ?? nowIso),
        })
      }
    } catch { /* optional table */ }

    try {
      for (const entry of SOURCE_DIRECTORY) {
        push({
          docId: `directory:${entry.id}`,
          kind: 'directory',
          entityId: entry.id,
          title: entry.label,
          body: entry.description,
          tags: `${entry.category} ${entry.language} ${entry.networkTier} ${entry.packId ?? ''} ${entry.capabilities.join(' ')}`.trim(),
          sourceLabel: '精选报刊目录',
          url: entry.url,
          updatedAt: DIRECTORY_INDEXED_AT,
        })
      }
    } catch { /* static directory unavailable */ }

    try {
      const commentRows = db
        .prepare('SELECT cache_key, scope_kind, target_id, payload_json, fetched_at FROM external_comment_cache')
        .all() as DbRow[]
      for (const row of commentRows) {
        const cacheKey = String(row.cache_key)
        const payload = parseJsonSafe<{
          title?: string
          headline?: string
          comments?: Array<{ body?: string; author?: string; platformLabel?: string }>
        }>(row.payload_json, {})
        const comments = Array.isArray(payload.comments) ? payload.comments : []
        const body = comments
          .map((comment) => [comment.author, comment.body].filter(Boolean).join(': '))
          .join('\n')
          .slice(0, 8_000)
        const scopeKind = String(row.scope_kind ?? '')
        push({
          docId: `comment:${cacheKey}`,
          kind: 'comment',
          entityId: String(row.target_id ?? ''),
          title: payload.title || payload.headline || `评论 ${String(row.target_id ?? '')}`,
          body,
          tags: `comment 评论 ${scopeKind}`,
          sourceLabel: '外部评论缓存',
          url: scopeKind === 'article' ? String(row.target_id ?? '') : undefined,
          publishedAt: String(row.fetched_at ?? nowIso),
          updatedAt: String(row.fetched_at ?? nowIso),
        })
      }
    } catch { /* optional table */ }

    try {
      const docRows = db
        .prepare('SELECT id, doc_url, file_name, format, title, plain_text, created_at, updated_at FROM local_imported_docs')
        .all() as DbRow[]
      for (const row of docRows) {
        const id = String(row.id)
        push({
          docId: `local_doc:${id}`,
          kind: 'local_doc',
          entityId: id,
          title: String(row.title ?? row.file_name ?? ''),
          body: String(row.plain_text ?? ''),
          tags: `${String(row.format ?? '')} ${String(row.file_name ?? '')} local_doc`.trim(),
          platform: 'local',
          sourceLabel: String(row.file_name ?? ''),
          url: String(row.doc_url ?? ''),
          publishedAt: String(row.created_at ?? nowIso),
          updatedAt: String(row.updated_at ?? nowIso),
        })
      }
    } catch { /* optional table */ }

    try {
      const historyRows = db
        .prepare('SELECT normalized_url, url, title, platform, source_label, first_read_at, last_read_at FROM reading_history ORDER BY last_read_at DESC LIMIT 2000')
        .all() as DbRow[]
      for (const row of historyRows) {
        const normalized = String(row.normalized_url ?? '').trim()
        if (!normalized) continue
        push({
          docId: `reading_history:${normalized}`,
          kind: 'reading_history',
          entityId: normalized,
          title: String(row.title ?? ''),
          body: [String(row.url ?? ''), String(row.source_label ?? '')].filter(Boolean).join('\n'),
          tags: `reading history 最近阅读 ${String(row.platform ?? '')}`.trim(),
          platform: String(row.platform ?? 'manual') || 'manual',
          sourceLabel: String(row.source_label ?? '') || String(row.platform ?? ''),
          url: String(row.url ?? ''),
          publishedAt: String(row.first_read_at ?? row.last_read_at ?? nowIso),
          updatedAt: String(row.last_read_at ?? nowIso),
        })
      }
    } catch { /* optional table */ }

    }
    // 6. github_tracked_repos
    try {
      const ghRows = db
        .prepare('SELECT key, repo_json, tags_json, note FROM github_tracked_repos'+filter('github','key'))
        .all() as DbRow[]
      for (const row of ghRows) {
        const key = String(row.key)
        const repo = parseJsonSafe<{ name?: string; description?: string; language?: string; updatedAt?: string }>(
          row.repo_json,
          {},
        )
        const tags = parseJsonSafe<string[]>(row.tags_json, []).join(' ')
        const fullName = repo.name || key
        push({
          docId: `github:${key}`,
          kind: 'github',
          entityId: key,
          title: fullName,
          body: [repo.description || '', String(row.note ?? '')].filter(Boolean).join('\n'),
          tags: `${tags} ${repo.language ?? ''}`.trim(),
          platform: 'github',
          sourceLabel: 'GitHub',
          url: `https://github.com/${fullName}`,
          publishedAt: repo.updatedAt || nowIso,
          updatedAt: nowIso,
        })
      }
    } catch (error) { throw error }

    // 7. debate_runs
    try {
      const debateRows = db
        .prepare(
          `SELECT d.id, d.topic_id, d.output_json, d.completed_at, d.started_at, t.headline
           FROM debate_runs d
           LEFT JOIN topics t ON t.id = d.topic_id
           WHERE d.status = 'completed'`+filter('debate','d.id',' AND '),
        )
        .all() as DbRow[]
      for (const row of debateRows) {
        const id = String(row.id)
        const output = parseJsonSafe<{
          summary?: unknown
          verdict?: unknown
          consensus?: unknown
          coreDivergences?: unknown
          branches72h?: unknown
          messages?: unknown
        }>(row.output_json, {})
        const bodyParts: string[] = []
        if (typeof output.summary === 'string' && output.summary.trim()) {
          bodyParts.push(output.summary.trim())
        }
        if (typeof output.verdict === 'string' && output.verdict.trim()) {
          bodyParts.push(output.verdict.trim())
        }
        if (Array.isArray(output.consensus)) {
          for (const item of output.consensus) {
            if (typeof item === 'string' && item.trim()) bodyParts.push(item.trim())
          }
        }
        if (Array.isArray(output.coreDivergences)) {
          for (const item of output.coreDivergences) {
            if (typeof item === 'string' && item.trim()) bodyParts.push(item.trim())
          }
        }
        if (Array.isArray(output.branches72h)) {
          for (const branch of output.branches72h) {
            if (!branch || typeof branch !== 'object') continue
            const rec = branch as Record<string, unknown>
            const line = [rec.title, rec.triggerSignal, rec.outcomeSummary]
              .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
              .join(' ')
            if (line) bodyParts.push(line)
          }
        }
        if (Array.isArray(output.messages)) {
          for (const msg of output.messages) {
            if (!msg || typeof msg !== 'object') continue
            const rec = msg as Record<string, unknown>
            if (typeof rec.content === 'string' && rec.content.trim()) {
              bodyParts.push(rec.content.trim())
            }
          }
        }
        push({
          docId: `debate:${id}`,
          kind: 'debate',
          entityId: String(row.topic_id ?? id),
          title: String(row.headline || `研判记录 ${id}`),
          body: bodyParts.join('\n'),
          tags: 'debate 研判',
          publishedAt: String(row.completed_at || row.started_at || nowIso),
          updatedAt: String(row.completed_at || nowIso),
        })
      }
    } catch (error) { throw error }

    db.exec('DELETE FROM index_pending')
    if(!pending) db.exec("DELETE FROM schema_meta WHERE key='search_dirty'")
    if (!pending) db.prepare(
      "INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('search_index_rebuilt_at', ?)",
    ).run(nowIso)

    db.exec('RELEASE SAVEPOINT gn_rebuild_search_index')
  } catch (error) {
    db.exec('ROLLBACK TO SAVEPOINT gn_rebuild_search_index; RELEASE SAVEPOINT gn_rebuild_search_index;')
    throw error
  }

  return getSearchIndexStats(db)
}

export function getSearchIndexStats(db: DatabaseSync = getDatabase()): SearchIndexStats {
  const byKind: Record<SearchDocKind, number> = {
    topic: 0,
    source: 0,
    article: 0,
    saved: 0,
    highlight: 0,
    github: 0,
    debate: 0,
    dossier: 0,
    rumor: 0,
    weekly_review: 0,
    directory: 0,
    comment: 0,
    local_doc: 0,
    reading_history: 0,
  }
  const rows = db
    .prepare('SELECT kind, COUNT(*) AS cnt FROM search_index_docs GROUP BY kind')
    .all() as DbRow[]
  let totalDocs = 0
  for (const row of rows) {
    const kind = String(row.kind) as SearchDocKind
    const cnt = Number(row.cnt ?? 0)
    if (ALL_KINDS.includes(kind)) {
      byKind[kind] = cnt
      totalDocs += cnt
    }
  }
  const meta = db
    .prepare("SELECT value FROM schema_meta WHERE key = 'search_index_rebuilt_at'")
    .get() as DbRow | undefined

  return {
    totalDocs,
    byKind,
    lastRebuiltAt: typeof meta?.value === 'string' ? meta.value : undefined,
  }
}

export function querySearchIndex(
  input: SearchQueryInput,
  db: DatabaseSync = getDatabase(),
  now: Date = new Date(),
): SearchQueryResult {
  const startMs = Date.now()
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
    whereClauses.push("LOWER(COALESCE(d.url, '')) LIKE ? ESCAPE '\\'")
    filterParams.push(`%://%${escapeLikePattern(operators.domain)}%`)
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
    whereClauses.push(
      "NOT EXISTS (SELECT 1 FROM read_items r WHERE r.item_key = ('topic:' || d.entity_id) OR r.item_key = ('url:' || COALESCE(d.url, '')))",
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

  return {
    query: rawQuery,
    mode,
    hits: hits.slice(0, limit),
    totalIndexed: stats.totalDocs,
    tookMs: Date.now() - startMs,
  }
}

import type { DatabaseSync } from 'node:sqlite'
import type { SearchDocKind } from '../../src/contracts/r8'
import { getDatabase, type DbRow } from './database'
import { loadTranslationsByTextMap } from '../translation-service'
import { SOURCE_DIRECTORY } from '../../src/contracts/desktop-source-directory'
import { parseJsonSafe, collectJsonText } from './search-text'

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
    const previous = db
      .prepare('SELECT fts_rowid FROM search_index_docs WHERE doc_id = ?')
      .get(doc.docId) as DbRow | undefined
    if (previous?.fts_rowid != null) {
      db.prepare('DELETE FROM search_index_fts WHERE rowid = ?').run(Number(previous.fts_rowid))
    }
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

    const inserted = db
      .prepare('INSERT INTO search_index_fts (doc_id, title, body, tags) VALUES (?, ?, ?, ?)')
      .run(doc.docId, title, ftsBody, tags)
    db.prepare('UPDATE search_index_docs SET fts_rowid = ? WHERE doc_id = ?').run(
      Number(inserted.lastInsertRowid),
      doc.docId,
    )
    db.exec('RELEASE SAVEPOINT gn_search_doc_upsert')
  } catch (error) {
    db.exec('ROLLBACK TO SAVEPOINT gn_search_doc_upsert; RELEASE SAVEPOINT gn_search_doc_upsert;')
    throw error
  }
}

export function deleteSearchDoc(docId: string, db: DatabaseSync = getDatabase()): void {
  db.exec('SAVEPOINT gn_search_doc_delete')
  try {
    const row = db
      .prepare('SELECT fts_rowid FROM search_index_docs WHERE doc_id = ?')
      .get(docId) as DbRow | undefined
    if (row?.fts_rowid != null) {
      db.prepare('DELETE FROM search_index_fts WHERE rowid = ?').run(Number(row.fts_rowid))
    }
    db.prepare('DELETE FROM search_index_docs WHERE doc_id = ?').run(docId)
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
      .prepare("SELECT doc_id, fts_rowid FROM search_index_docs WHERE kind = 'saved'")
      .all() as DbRow[]
    const delFts = db.prepare('DELETE FROM search_index_fts WHERE rowid = ?')
    for (const row of existingRows) {
      if (row.fts_rowid != null) {
        delFts.run(Number(row.fts_rowid))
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
    const updateFtsRowid = db.prepare(
      'UPDATE search_index_docs SET fts_rowid = ? WHERE doc_id = ?',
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
      const inserted = insertFts.run(docId, title, body, tags)
      updateFtsRowid.run(Number(inserted.lastInsertRowid), docId)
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

/** A rumor search document follows its topic title, including in incremental rebuilds. */
export function indexRumorDocuments({ db, push, nowIso }: {
  db: DatabaseSync
  push: (doc: SearchIndexDocInput) => void
  nowIso: string
}, onlyPending = false): void {
  const filter = onlyPending ? " WHERE r.topic_id IN (SELECT entity_id FROM index_pending WHERE kind = 'rumor')" : ''
  const rumorRows = db.prepare(
    `SELECT r.topic_id, r.rumor_domain, r.auto_state, r.user_override_state, r.updated_at,
            t.headline, t.neutral_summary
     FROM topic_rumor_state r LEFT JOIN topics t ON t.id = r.topic_id` + filter,
  ).iterate()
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
}

export function indexLibrary({ db, push, nowIso }: {
  db: DatabaseSync
  push: (doc: SearchIndexDocInput) => void
  nowIso: string
}) {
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
    indexRumorDocuments({ db, push, nowIso })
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
      .prepare("SELECT id, doc_url, file_name, format, title, plain_text, author, CASE WHEN format = 'pdf' THEN NULL ELSE published_at END AS published_at, created_at, updated_at FROM local_imported_docs")
      .all() as DbRow[]
    for (const row of docRows) {
      const id = String(row.id)
      const author = row.author == null ? '' : String(row.author)
      push({
        docId: `local_doc:${id}`,
        kind: 'local_doc',
        entityId: id,
        title: String(row.title ?? row.file_name ?? ''),
        body: String(row.plain_text ?? ''),
        tags: `${String(row.format ?? '')} ${String(row.file_name ?? '')} ${author} local_doc`.trim(),
        platform: 'local',
        sourceLabel: String(row.file_name ?? ''),
        url: String(row.doc_url ?? ''),
        publishedAt: String(row.published_at ?? row.created_at ?? nowIso),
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

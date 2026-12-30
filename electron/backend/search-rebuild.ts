import type { DatabaseSync } from 'node:sqlite'
import type { SearchIndexStats } from '../../src/contracts/r8'
import { getDatabase, type DbRow } from './database'
import { loadTranslationsByTextMap } from '../translation-service'
import { indexLibrary, indexRumorDocuments, type SearchIndexDocInput } from './search-documents'
import { getSearchIndexStats } from './search-stats'
import { parseJsonSafe } from './search-text'
import { readTrack, type StoredTrackColumns } from './github-track-shape'


export function refreshPendingIndex(db:DatabaseSync=getDatabase()) {
  if (db.prepare("SELECT 1 FROM schema_meta WHERE key='search_dirty'").get()) rebuildSearchIndex(db)
  else if (db.prepare('SELECT 1 FROM index_pending LIMIT 1').get()) writeIndex(db,{},true)
}

/** Reclustering changes topic/source projections, not the unrelated article library.
 * Keep index updates in the caller's transaction so a write failure still rolls back regrouping.
 */
export function refreshSearchAfterRecluster(db: DatabaseSync): SearchIndexStats {
  const state = new Set(db.prepare(
    "SELECT key FROM schema_meta WHERE key IN ('search_dirty', 'search_index_rebuilt_at')",
  ).all().map(({ key }) => String(key)))
  if (state.has('search_dirty') || !state.has('search_index_rebuilt_at')) return rebuildSearchIndex(db)
  db.exec(`
    INSERT OR IGNORE INTO index_pending (doc_id, kind, entity_id)
    SELECT 'rumor:' || p.entity_id, 'rumor', p.entity_id FROM index_pending p
    WHERE p.kind = 'topic' AND (
      EXISTS (SELECT 1 FROM topic_rumor_state r WHERE r.topic_id = p.entity_id)
      OR EXISTS (SELECT 1 FROM search_index_docs d WHERE d.doc_id = 'rumor:' || p.entity_id)
    );
    -- A completed discussion title is projected from its linked topic. Pending topic IDs
    -- drive indexed lookups, while ordinary FK deletion already queues deleted debates.
    INSERT OR IGNORE INTO index_pending (doc_id, kind, entity_id)
    SELECT 'debate:' || d.id, 'debate', d.id FROM index_pending p
    CROSS JOIN debate_runs d INDEXED BY idx_debate_runs_topic_created ON d.topic_id = p.entity_id
    WHERE p.kind = 'topic' AND d.status = 'completed'
  `)
  return db.prepare('SELECT 1 FROM index_pending LIMIT 1').get() ? writeIndex(db, {}, true) : getSearchIndexStats(db)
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
    if (pending) {
      const staleDocs = db
        .prepare(
          'SELECT doc_id, fts_rowid FROM search_index_docs WHERE doc_id IN (SELECT doc_id FROM index_pending)',
        )
        .all() as DbRow[]
      const delFtsByRowid = db.prepare('DELETE FROM search_index_fts WHERE rowid = ?')
      for (const row of staleDocs) {
        if (row.fts_rowid != null) delFtsByRowid.run(Number(row.fts_rowid))
      }
      db.exec('DELETE FROM search_index_docs WHERE doc_id IN (SELECT doc_id FROM index_pending)')
    } else {
      db.exec('DELETE FROM search_index_docs; DELETE FROM search_index_fts;')
    }

    const insertDoc = db.prepare(
      `INSERT OR REPLACE INTO search_index_docs
       (doc_id, kind, entity_id, title, body, tags, translation_text, platform, source_label, url, published_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    const insertFts = db.prepare(
      'INSERT INTO search_index_fts (doc_id, title, body, tags) VALUES (?, ?, ?, ?)',
    )
    const updateFtsRowid = db.prepare(
      'UPDATE search_index_docs SET fts_rowid = ? WHERE doc_id = ?',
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
      const inserted = insertFts.run(doc.docId, title, ftsBody, tags)
      updateFtsRowid.run(Number(inserted.lastInsertRowid), doc.docId)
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

    if (pending) indexRumorDocuments({ db, push, nowIso }, true)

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

    indexLibrary({ db, push, nowIso })

    }
    // 6. github_tracked_repos
    try {
      const ghRows = db
        .prepare('SELECT key, repo_json, tags_json, release_ids_json, unread_json, note FROM github_tracked_repos'+filter('github','key'))
        .all() as unknown as Array<StoredTrackColumns & { note: string }>
      for (const row of ghRows) {
        const key = String(row.key)
        const track = readTrack(row)
        const { repo } = track
        const tags = track.tags.join(' ')
        const fullName = repo.name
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

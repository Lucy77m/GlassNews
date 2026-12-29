import type { DatabaseSync } from 'node:sqlite'
import type { LibraryKind } from '../../src/contracts/library-match'
import type { TextField } from './library-match'

export type LibraryMode = 'search' | 'evidence' | 'recall'

export interface LibraryRecord {
  kind: LibraryKind
  id: string
  title: string
  url?: string
  normalizedUrl?: string
  platform?: string
  sourceLabel?: string
  category?: string
  updatedAt: string
  observedAt: string
  publishedAt?: string
  fields: TextField[]
}

const text = (value: unknown) => typeof value === 'string' ? value : ''

function parseJsonObject(raw: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

function parseJsonArray(raw: string): unknown[] {
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function tags(value: unknown) {
  return Array.isArray(value) ? value.filter((item) => typeof item === 'string').join(' ') : ''
}

// Materialize a small keyset page before yielding. No live SQLite cursor or
// transaction crosses an event-loop turn (including backup/restore). The
// high-water mark also bounds work if data is imported mid-search.
function* readPages(
  db: DatabaseSync,
  table: 'article_highlights' | 'local_imported_docs' | 'topic_dossiers',
  columns: string,
  size: number,
) {
  const last = db.prepare(`SELECT MAX(rowid) AS last FROM ${table}`).get()?.last
  if (typeof last !== 'number') return
  const read = db.prepare(`SELECT rowid AS cursor, ${columns} FROM ${table}
    WHERE rowid > ? AND rowid <= ? ORDER BY rowid LIMIT ?`)
  let after = Number.MIN_SAFE_INTEGER
  while (after < last) {
    const rows = read.all(after, last, size)
    if (!rows.length) return
    yield* rows
    after = Number(rows[rows.length - 1]!.cursor)
  }
}

function* highlights(db: DatabaseSync): Generator<LibraryRecord> {
  const rows = readPages(db, 'article_highlights', `id, article_url, normalized_url, article_title, quote_text, note,
    platform, source_label, category, color, created_at, updated_at`, 96)
  for (const row of rows) {
    const title = text(row.article_title)
    yield {
      kind: 'highlight', id: text(row.id), title, url: text(row.article_url),
      normalizedUrl: text(row.normalized_url), platform: text(row.platform),
      sourceLabel: text(row.source_label), category: text(row.category),
      observedAt: text(row.created_at), updatedAt: text(row.updated_at),
      fields: [
        ['quote', text(row.quote_text)], ['note', text(row.note)], ['title', title],
        ['tag', [text(row.category), text(row.color)].join(' ')],
      ],
    }
  }
}

function* localDocuments(db: DatabaseSync): Generator<LibraryRecord> {
  // Keep a small page of retained bodies at a time. No JSON block decoding,
  // external files, cached web pages or FTS prefix truncation.
  const rows = readPages(db, 'local_imported_docs', `id, doc_url, title, plain_text, author, file_name, format,
    CASE WHEN format <> 'pdf' THEN published_at END AS published_at, created_at, updated_at`, 3)
  for (const row of rows) {
    const title = text(row.title) || text(row.file_name)
    const format = text(row.format)
    const author = text(row.author)
    yield {
      kind: 'local_doc', id: text(row.id), title, url: text(row.doc_url),
      platform: 'local', sourceLabel: [format.toUpperCase(), author].filter(Boolean).join(' · '),
      observedAt: text(row.created_at), updatedAt: text(row.updated_at),
      ...(row.published_at ? { publishedAt: text(row.published_at) } : {}),
      fields: [
        ['body', text(row.plain_text)], ['title', title], ['author', author],
        ['filename', text(row.file_name)], ['tag', format],
      ],
    }
  }
}

function* dossiers(db: DatabaseSync, includeDrafts: boolean): Generator<LibraryRecord> {
  const rows = readPages(db, 'topic_dossiers', `id, title, angle_note, tags_json, updated_at
    ${includeDrafts ? ', draft_markdown' : ''}`, 16)
  for (const row of rows) {
    const title = text(row.title)
    const fields: TextField[] = [
      ['note', text(row.angle_note)], ['title', title], ['tag', tags(parseJsonArray(text(row.tags_json) || '[]'))],
    ]
    if (includeDrafts) fields.push(['draft', text(row.draft_markdown)])
    yield {
      kind: 'dossier', id: text(row.id), title, fields,
      observedAt: text(row.updated_at), updatedAt: text(row.updated_at),
    }
  }
}

function* savedArticles(db: DatabaseSync): Generator<LibraryRecord> {
  const state = db.prepare('SELECT payload, updated_at FROM workspace_state WHERE id = 1').get()
  if (!state?.payload) return
  const parsed = parseJsonObject(text(state.payload))
  const saved = parsed?.savedArticles
  if (!Array.isArray(saved)) return
  const seen = new Set<string>()
  for (const article of saved) {
    const url = text(article?.url).trim()
    if (!url || seen.has(url)) continue
    seen.add(url)
    const title = text(article.title) || url
    const savedAt = text(article.savedAt) || text(state.updated_at)
    yield {
      kind: 'saved', id: url, title, url,
      platform: text(article.platform), sourceLabel: text(article.sourceLabel),
      observedAt: savedAt, updatedAt: savedAt,
      fields: [
        ['note', text(article.note)], ['excerpt', text(article.excerpt)],
        ['title', title], ['tag', tags(article.tags)],
      ],
    }
  }
}

export function* libraryRecords(db: DatabaseSync, mode: LibraryMode, kind?: LibraryKind) {
  if (!kind || kind === 'highlight') yield* highlights(db)
  if (!kind || kind === 'local_doc') yield* localDocuments(db)
  if (!kind || kind === 'dossier') yield* dossiers(db, mode === 'search')
  if (mode !== 'recall' && (!kind || kind === 'saved')) yield* savedArticles(db)
}

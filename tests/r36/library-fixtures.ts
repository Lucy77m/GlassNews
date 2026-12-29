import { DatabaseSync } from 'node:sqlite'
import { migrateDatabase } from '../../electron/backend/database'

export const NOW = '2026-12-29T06:00:00.000Z'
export const OLD = '2026-11-01T00:00:00.000Z'

export function libraryDb() {
  const db = new DatabaseSync(':memory:')
  migrateDatabase(db)
  return db
}

export function addDocument(db: DatabaseSync, id: string, body: string, title = id, updated = NOW, author = '') {
  db.prepare(`
    INSERT INTO local_imported_docs
      (id, doc_url, file_name, format, title, blocks_json, plain_text, byte_size,
       author, published_at, page_count, source_meta_json, created_at, updated_at)
    VALUES (?, ?, ?, 'pdf', ?, '[]', ?, 8000, ?, ?, 1, '{}', ?, ?)
  `).run(id, `local-doc://${id}`, `${id}.pdf`, title, body, author, OLD, updated, updated)
}

export function addHighlight(db: DatabaseSync, id: string, quote: string, note = '', title = id, url = `https://example.test/${id}`) {
  db.prepare(`
    INSERT INTO article_highlights
      (id, article_url, normalized_url, article_title, platform, source_label, block_index, start_offset,
       end_offset, quote_text, note, color, category, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'rss', 'Notebook', 0, 0, 20, ?, ?, 'amber', 'insight', ?, ?)
  `).run(id, url, url, title, quote, note, NOW, NOW)
}

export function addDossier(db: DatabaseSync, id: string, title: string, angle = '', tags: string[] = [], draft = '') {
  db.prepare(`
    INSERT INTO topic_dossiers
      (id, title, angle_note, target_platform, status, tags_json, draft_markdown, created_at, updated_at)
    VALUES (?, ?, ?, 'research', 'researching', ?, ?, ?, ?)
  `).run(id, title, angle, JSON.stringify(tags), draft, NOW, NOW)
}

export function saveArticles(db: DatabaseSync, savedArticles: unknown[]) {
  db.prepare('INSERT OR REPLACE INTO workspace_state(id, payload, updated_at) VALUES (1, ?, ?)')
    .run(JSON.stringify({ savedArticles }), NOW)
}

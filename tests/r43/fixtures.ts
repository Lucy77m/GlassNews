import { DatabaseSync } from 'node:sqlite'
import { migrateDatabase } from '../../electron/backend/database'

export const NOW = '2026-12-30T08:00:00.000Z'

/** Fresh v25 workbench with foreign keys on, as the desktop opens it. */
export function openWorkbench(path = ':memory:'): DatabaseSync {
  const db = new DatabaseSync(path)
  db.exec('PRAGMA foreign_keys = ON')
  registerFunctions(db)
  migrateDatabase(db)
  return db
}

export function registerFunctions(db: DatabaseSync): void {
  db.function('gn_casefold', { deterministic: true, directOnly: true }, (value) => String(value).toLowerCase())
}

export function addTopic(db: DatabaseSync, id: string, headline = `议题 ${id}`): void {
  db.prepare(`INSERT INTO topics (id, headline, neutral_summary, domain_theme, tags_json, heat_index, temperature_gap_score,
    temperature_gap_label, sparkline_json, updated_at, category) VALUES (?, ?, ?, 'ai', '["ai"]', 40, 0, '', '[]', ?, 'ai')`)
    .run(id, headline, `${headline} 摘要`, NOW)
}

export function addSource(
  db: DatabaseSync, id: string, topicIds: string[] = [],
  options: { url?: string; title?: string; publishedAt?: string } = {},
): void {
  const at = options.publishedAt ?? NOW
  db.prepare(`INSERT INTO sources (id, url, platform, region, title, excerpt, published_at, captured_at, engagement_score,
    sentiment, content_hash, raw_payload) VALUES (?, ?, 'rss', 'cn', ?, '', ?, ?, 0, 'neutral', ?, '{}')`)
    .run(id, options.url ?? `https://example.com/${id}`, options.title ?? `来源 ${id}`, at, at, id)
  for (const topicId of topicIds) {
    db.prepare('INSERT INTO topic_sources (topic_id, source_id) VALUES (?, ?)').run(topicId, id)
  }
}

export function sourcesOf(db: DatabaseSync, topicId: string): string[] {
  return db.prepare('SELECT source_id FROM topic_sources WHERE topic_id = ? ORDER BY source_id').all(topicId)
    .map((row) => String(row.source_id))
}

export function countRows(db: DatabaseSync, table: string): number {
  return Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n)
}

/** Every business row, so a refused operation can prove it wrote nothing. */
export function dumpTables(db: DatabaseSync): Record<string, unknown[]> {
  const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
    AND name NOT LIKE 'search_index_fts%' ORDER BY name`).all()
  return Object.fromEntries(tables.map(({ name }) => [String(name), db.prepare(`SELECT * FROM "${name}"`).all()]))
}

export function expectSound(db: DatabaseSync): void {
  const integrity = db.prepare('PRAGMA integrity_check').get()?.integrity_check
  const broken = db.prepare('PRAGMA foreign_key_check').all()
  if (integrity !== 'ok' || broken.length) throw new Error(`Unsound database: ${integrity}, ${broken.length} broken references`)
}

/** Search projections must map one to one in both directions. */
export function searchOrphans(db: DatabaseSync): { docsWithoutText: number; textWithoutDoc: number } {
  return {
    docsWithoutText: Number(db.prepare(`SELECT COUNT(*) AS n FROM search_index_docs d
      WHERE NOT EXISTS (SELECT 1 FROM search_index_fts f WHERE f.rowid = d.fts_rowid)`).get()?.n),
    textWithoutDoc: Number(db.prepare(`SELECT COUNT(*) AS n FROM search_index_fts
      WHERE rowid NOT IN (SELECT fts_rowid FROM search_index_docs WHERE fts_rowid IS NOT NULL)`).get()?.n),
  }
}

import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import { migrateDatabase } from '../electron/backend/database'
import { pruneExpiredData } from '../electron/backend/storage-maintenance'

describe('R18 SQLite v17 · migration, idempotency and cascade cleanup', () => {
  it('migrates cleanly to schema v17 and stays idempotent on repeated calls', () => {
    const db = new DatabaseSync(':memory:')
    try {
      migrateDatabase(db)
      const version1 = (db.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get() as { value: string }).value
      expect(version1).toBe('24')

      const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>)
        .map((r) => r.name)
      expect(tables).toContain('source_provenance')
      expect(tables).toContain('topic_rumor_state')

      const indexes = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all() as Array<{ name: string }>)
        .map((r) => r.name)
      expect(indexes).toContain('idx_source_provenance_group')
      expect(indexes).toContain('idx_source_provenance_cited')
      expect(indexes).toContain('idx_topic_rumor_state_filter')

      // Repeated migration must be idempotent
      migrateDatabase(db)
      const version2 = (db.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get() as { value: string }).value
      expect(version2).toBe('24')
    } finally {
      db.close()
    }
  })

  it('upgrades a v16 database to v17 without losing existing topics or sources', () => {
    const db = new DatabaseSync(':memory:')
    try {
      migrateDatabase(db)
      db.exec('DROP TABLE source_provenance; DROP TABLE topic_rumor_state;')
      db.prepare("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('version', '16')").run()
      const nowIso = new Date().toISOString()
      db.prepare(`
        INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
        VALUES ('t-legacy', 'Legacy v16 headline', 'summary', '[]', 'tech', 50, 0, '', '[]', ?)
      `).run(nowIso)

      migrateDatabase(db)
      const version = (db.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get() as { value: string }).value
      expect(version).toBe('24')
      const topic = db.prepare('SELECT headline FROM topics WHERE id = ?').get('t-legacy') as { headline: string }
      expect(topic.headline).toBe('Legacy v16 headline')
      const hasRumorTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'topic_rumor_state'").get()
      expect(hasRumorTable).toBeDefined()
    } finally {
      db.close()
    }
  })

  it('cascades cleanup of stale source_provenance/topic_rumor_state while preserving user_override_state', () => {
    const db = new DatabaseSync(':memory:')
    try {
      migrateDatabase(db)
      const oldIso = new Date(Date.now() - 45 * 86_400_000).toISOString()
      const nowIso = new Date().toISOString()

      // Stale topic WITHOUT override
      db.prepare(`
        INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
        VALUES ('t-old-unprotected', 'Old rumor', '', '[]', 'hot', 10, 0, '', '[]', ?)
      `).run(oldIso)
      db.prepare(`
        INSERT INTO topic_rumor_state(topic_id, rumor_domain, auto_state, updated_at)
        VALUES ('t-old-unprotected', 'general', 'unverified', ?)
      `).run(oldIso)

      // Stale topic WITH user_override_state (must be protected!)
      db.prepare(`
        INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
        VALUES ('t-old-overridden', 'Old overridden rumor', '', '[]', 'hot', 10, 0, '', '[]', ?)
      `).run(oldIso)
      db.prepare(`
        INSERT INTO topic_rumor_state(topic_id, rumor_domain, auto_state, user_override_state, user_override_note, user_override_at, updated_at)
        VALUES ('t-old-overridden', 'tech-ai', 'unverified', 'confirmed', 'Verified manually', ?, ?)
      `).run(nowIso, oldIso)

      // Stale source + provenance row (must cascade-delete on prune)
      const oldUrl = ['https:', '', 'example.com', 'stale'].join('/')
      db.prepare(`
        INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
        VALUES ('s-stale', ?, 'weibo', 'cn', 'Stale', 'Stale', ?, ?, 'h-stale', '{}', 'neutral', 'source-published', '微博')
      `).run(oldUrl, oldIso, oldIso)
      db.prepare(`
        INSERT INTO source_provenance(source_id, shingle_sig, reprint_group_key, is_reprint, provenance_kind, rumor_signal, computed_at)
        VALUES ('s-stale', '0000000000000000', 'g1', 0, 'unknown', 'none', ?)
      `).run(oldIso)

      pruneExpiredData(14, { db, dbPath: '' })

      expect(db.prepare('SELECT 1 FROM topics WHERE id = ?').get('t-old-overridden')).toBeDefined()
      expect(db.prepare('SELECT user_override_state FROM topic_rumor_state WHERE topic_id = ?').get('t-old-overridden')).toEqual({
        user_override_state: 'confirmed',
      })
      expect(db.prepare('SELECT 1 FROM source_provenance WHERE source_id = ?').get('s-stale')).toBeUndefined()
    } finally {
      db.close()
    }
  })
})

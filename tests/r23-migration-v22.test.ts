import { writeFileSync } from 'node:fs'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const stub = vi.hoisted(() => ({
  root: '',
  available: true,
}))

vi.mock('electron', () => ({
  app: { getPath: () => stub.root, getVersion: () => '0.1.1' },
  safeStorage: {
    isEncryptionAvailable: () => stub.available,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: (value: string) => Buffer.from(value, 'utf8'),
    decryptString: (data: Buffer) => data.toString('utf8'),
  },
}))

import { closeDatabase, getDatabase, migrateDatabase } from '../electron/backend/database'
import { migrateR23PolishAndCuration } from '../electron/backend/migrations/r23-schema'
import { collectProtectedEntities, pruneExpiredData } from '../electron/backend/storage-maintenance'
import { runDbDiagnostics } from '../electron/backend/db-diagnostics'
import { BACKUP_SCHEMA_VERSION, buildFullWorkspaceBackup, validateBackupPayload } from '../electron/backup-service'
import { manifest as inventory } from '../electron/backend/backup-evidence'
import { restoreR23Block } from '../electron/backup-import-r21-r23'
import { getSettingsPath } from '../electron/settings-service'
import { sanitizeSettings } from '../src/settings/defaults'

const nowIso = '2026-12-18T12:00:00.000Z'
const R23_TABLES = ['reading_history', 'saved_searches', 'topic_curation_overrides', 'local_imported_docs']
const R23_INDEXES = [
  'idx_reading_history_last_read',
  'idx_saved_searches_pinned_updated',
  'idx_topic_curation_active',
  'idx_topic_curation_topics',
  'idx_local_imported_docs_updated',
]

beforeEach(() => {
  stub.root = mkdtempSync(join(tmpdir(), 'gn-r23-v22-'))
  stub.available = true
})

afterEach(() => {
  closeDatabase()
  rmSync(stub.root, { recursive: true, force: true })
})

function tableNames(db: DatabaseSync): string[] {
  return (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map((r) => r.name)
}

function columnNames(db: DatabaseSync, table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((r) => r.name)
}

describe('R23 Wave W1 · SQLite v22 migration, reading history, curation, local docs & Backup v4 data.r23', () => {
  it('migrates v13..v21 databases through v22 to v23 idempotently without losing existing data', () => {
    for (const legacyVersion of ['13', '14', '15', '16', '17', '18', '19', '20', '21']) {
      const db = new DatabaseSync(':memory:')
      try {
        migrateDatabase(db)
        db.exec(`
          DROP TABLE IF EXISTS reading_history;
          DROP TABLE IF EXISTS saved_searches;
          DROP TABLE IF EXISTS topic_curation_overrides;
          DROP TABLE IF EXISTS local_imported_docs;
          ALTER TABLE article_highlights DROP COLUMN category;
        `)
        db.prepare("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('version', ?)").run(legacyVersion)
        db.prepare(`
          INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
          VALUES ('t-legacy', 'Legacy topic', 'summary', '[]', 'tech', 50, 0, '', '[]', ?)
        `).run(nowIso)
        db.prepare(`
          INSERT INTO article_highlights (id, article_url, normalized_url, article_title, platform, source_label, block_index, start_offset, end_offset, quote_text, prefix_text, suffix_text, color, note, created_at, updated_at)
          VALUES ('hl-legacy', 'https://example.com/a', 'https://example.com/a', 'Legacy article', 'web', NULL, 0, 0, 5, 'legacy quote', '', '', 'amber', '', ?, ?)
        `).run(nowIso, nowIso)

        expect(columnNames(db, 'article_highlights')).not.toContain('category')
        migrateDatabase(db)

        const version = (db.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get() as { value: string }).value
        expect(version, `legacy v${legacyVersion}`).toBe('25')
        expect(tableNames(db)).toEqual(expect.arrayContaining(R23_TABLES))
        expect(columnNames(db, 'article_highlights')).toContain('category')
        const highlight = db.prepare('SELECT quote_text, category FROM article_highlights WHERE id = ?').get('hl-legacy') as { quote_text: string; category: string }
        expect(highlight).toEqual({ quote_text: 'legacy quote', category: 'quote' })
        const topic = db.prepare('SELECT headline FROM topics WHERE id = ?').get('t-legacy') as { headline: string }
        expect(topic.headline).toBe('Legacy topic')

        // Idempotent re-run must not duplicate columns/tables or fail
        migrateDatabase(db)
        migrateR23PolishAndCuration(db)
        expect(db.prepare("SELECT value FROM schema_meta WHERE key='version'").get()?.value).toBe('22')
        migrateDatabase(db)
        expect((db.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get() as { value: string }).value).toBe('25')
        expect(columnNames(db, 'article_highlights').filter((name) => name === 'category')).toHaveLength(1)
        expect((db.prepare('SELECT COUNT(*) AS n FROM article_highlights').get() as { n: number }).n).toBe(1)
      } finally {
        db.close()
      }
    }
  })

  it('creates v22 indexes, CHECK constraints and highlight category defaults', () => {
    const db = new DatabaseSync(':memory:')
    try {
      migrateDatabase(db)
      const indexes = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all() as Array<{ name: string }>).map((r) => r.name)
      expect(indexes).toEqual(expect.arrayContaining(R23_INDEXES))

      expect(() => db.prepare(
        'INSERT INTO topic_curation_overrides (id, kind, from_topic_id, to_topic_id, created_at) VALUES (?, ?, ?, ?, ?)',
      ).run('bad-kind', 'rename', 't-1', 't-2', nowIso)).toThrow()
      expect(() => db.prepare(
        'INSERT INTO local_imported_docs (id, doc_url, file_name, format, title, blocks_json, plain_text, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run('bad-format', 'local-doc://x', 'a.md', 'docx', 'Bad', '[]', '', nowIso, nowIso)).toThrow()

      db.prepare(`
        INSERT INTO article_highlights (id, article_url, normalized_url, article_title, platform, source_label, block_index, start_offset, end_offset, quote_text, prefix_text, suffix_text, color, note, created_at, updated_at)
        VALUES ('hl-default', 'https://example.com/a', 'https://example.com/a', 'Title', 'web', NULL, 0, 0, 3, 'abc', '', '', 'amber', '', ?, ?)
      `).run(nowIso, nowIso)
      db.prepare(`
        INSERT INTO article_highlights (id, article_url, normalized_url, article_title, platform, source_label, block_index, start_offset, end_offset, quote_text, prefix_text, suffix_text, color, note, created_at, updated_at, category)
        VALUES ('hl-insight', 'https://example.com/a', 'https://example.com/a', 'Title', 'web', NULL, 0, 0, 3, 'abc', '', '', 'amber', '', ?, ?, 'insight')
      `).run(nowIso, nowIso)
      const rows = db.prepare('SELECT id, category FROM article_highlights ORDER BY id').all() as Array<{ id: string; category: string }>
      expect(rows).toEqual([
        { id: 'hl-default', category: 'quote' },
        { id: 'hl-insight', category: 'insight' },
      ])
    } finally {
      db.close()
    }
  })

  it('reports r23 diagnostics counts and protects active curation overrides and local docs', () => {
    const db = getDatabase()
    db.prepare(
      'INSERT INTO saved_searches (id, name, query, scope, filters_json, pinned, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).run('s-1', 'AI 观察', 'ai', 'all', '{}', 1, nowIso, nowIso)
    const insertOverride = db.prepare(`
      INSERT INTO topic_curation_overrides (id, kind, source_id, from_topic_id, to_topic_id, reason, active, created_at, reverted_at)
      VALUES (?, ?, ?, ?, ?, '', ?, ?, NULL)
    `)
    insertOverride.run('o-active', 'merge', 'src-1', 'topic-a', 'topic-b', 1, nowIso)
    insertOverride.run('o-reverted', 'split', 'src-2', 'topic-c', 'topic-d', 0, nowIso)
    db.prepare(`
      INSERT INTO local_imported_docs (id, doc_url, file_name, format, title, blocks_json, plain_text, byte_size, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run('doc-1', 'local-doc://abc-123', 'notes.md', 'md', '本地笔记', '[{"type":"paragraph","text":"hello"}]', 'hello', 5, nowIso, nowIso)
    const insertHistory = db.prepare(`
      INSERT INTO reading_history (normalized_url, url, title, platform, source_label, topic_id, progress_ratio, visit_count, first_read_at, last_read_at)
      VALUES (?, ?, ?, 'web', NULL, NULL, 0.5, 1, ?, ?)
    `)
    insertHistory.run('https://example.com/1', 'https://example.com/1', '第一篇', nowIso, nowIso)
    insertHistory.run('https://example.com/2', 'https://example.com/2', '第二篇', nowIso, nowIso)

    const report = runDbDiagnostics(db)
    expect(report.schemaVersion).toBe(25)
    expect(report.r23).toEqual({
      readingHistory: 2,
      savedSearches: 1,
      topicCurationOverrides: 2,
      activeTopicCurationOverrides: 1,
      localImportedDocs: 1,
    })

    const protectedEntities = collectProtectedEntities(db, stub.root)
    expect(protectedEntities.topicIds.has('topic-a')).toBe(true)
    expect(protectedEntities.topicIds.has('topic-b')).toBe(true)
    expect(protectedEntities.topicIds.has('topic-c')).toBe(false)
    expect(protectedEntities.topicIds.has('topic-d')).toBe(false)
    expect(protectedEntities.sourceIds.has('src-1')).toBe(true)
    expect(protectedEntities.sourceIds.has('src-2')).toBe(false)
    expect(protectedEntities.urls.has('local-doc://abc-123')).toBe(true)
  })

  it('trims reading_history to the 2,000 most recently read rows during storage maintenance', () => {
    const db = new DatabaseSync(':memory:')
    try {
      migrateDatabase(db)
      const insert = db.prepare(`
        INSERT INTO reading_history (normalized_url, url, title, platform, progress_ratio, visit_count, first_read_at, last_read_at)
        VALUES (?, ?, ?, 'web', 0, 1, ?, ?)
      `)
      const base = Date.UTC(2026, 11, 18, 10, 0, 0)
      db.exec('BEGIN')
      for (let i = 0; i < 2010; i += 1) {
        const ts = new Date(base + i * 1000).toISOString()
        insert.run(`https://example.com/h-${i}`, `https://example.com/h-${i}`, `第 ${i} 篇`, ts, ts)
      }
      db.exec('COMMIT')

      const result = pruneExpiredData(30, { db, nowMs: Date.parse(nowIso) })
      expect(result.deletedReadingHistory).toBe(10)
      const count = Number((db.prepare('SELECT COUNT(*) AS n FROM reading_history').get() as { n: number }).n)
      expect(count).toBe(2000)
      expect(db.prepare('SELECT normalized_url FROM reading_history WHERE normalized_url IN (?, ?)').all(
        'https://example.com/h-0',
        'https://example.com/h-9',
      )).toEqual([])
      expect(db.prepare('SELECT normalized_url FROM reading_history WHERE normalized_url = ?').get('https://example.com/h-10')).toBeTruthy()
      expect(db.prepare('SELECT normalized_url FROM reading_history WHERE normalized_url = ?').get('https://example.com/h-2009')).toBeTruthy()
    } finally {
      db.close()
    }
  })

  it('keeps Backup v4 compatible, supports optional data.r23 and never exports reading_history or secrets', () => {
    expect(BACKUP_SCHEMA_VERSION).toBe(4)
    writeFileSync(getSettingsPath(), JSON.stringify({ version: 1 }), 'utf8')

    const db = new DatabaseSync(join(stub.root, 'glassnews.db'))
    try {
      migrateDatabase(db)
      db.prepare(
        'INSERT INTO saved_searches (id, name, query, scope, filters_json, pinned, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      ).run('s-1', 'AI 观察', 'ai sk-super-secret-value-12345', 'all', '{"kind":"topic"}', 1, nowIso, nowIso)
      const insertOverride = db.prepare(`
        INSERT INTO topic_curation_overrides (id, kind, source_id, from_topic_id, to_topic_id, reason, active, created_at, reverted_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      insertOverride.run('o-1', 'merge', 'src-1', 'topic-1', 'topic-2', '人工合并', 1, nowIso, null)
      insertOverride.run('o-2', 'split', null, 'topic-3', 'topic-4', '', 0, nowIso, nowIso)
      db.prepare(`
        INSERT INTO local_imported_docs (id, doc_url, file_name, format, title, blocks_json, plain_text, byte_size, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run('doc-1', 'local-doc://abc-123', 'notes.md', 'md', '本地笔记', '[{"type":"paragraph","text":"hello"}]', 'hello', 5, nowIso, nowIso)
      db.prepare(`
        INSERT INTO reading_history (normalized_url, url, title, platform, progress_ratio, visit_count, first_read_at, last_read_at)
        VALUES (?, ?, ?, 'web', 0.4, 3, ?, ?)
      `).run('https://example.com/private', 'https://example.com/private', 'reading-history-should-not-export', nowIso, nowIso)

      db.exec(`INSERT INTO stability_events(id,kind,severity,created_at) VALUES('local-event-only','renderer-gone','warn','2026');
        INSERT INTO health_snapshots(id,taken_at,db_bytes,wal_bytes) VALUES('local-health-only','2026',1,2)`)
      const backup = buildFullWorkspaceBackup(db)
      expect(JSON.stringify(backup)).not.toMatch(/local-event-only|local-health-only|stability_events|health_snapshots/)
      expect(backup.schemaVersion).toBe(4)
      expect(backup.data.r23?.savedSearches).toHaveLength(1)
      expect(backup.data.r23?.savedSearches[0]?.query).not.toContain('sk-super-secret-value-12345')
      expect(backup.data.r23?.topicCurationOverrides).toHaveLength(2)
      expect(backup.data.r23?.localImportedDocs).toHaveLength(1)
      expect(backup.data.r23?.localImportedDocs[0]?.doc_url).toBe('local-doc://abc-123')
      const exportedJson = JSON.stringify(backup)
      expect(exportedJson).not.toContain('reading_history')
      expect(exportedJson).not.toContain('reading-history-should-not-export')
      expect(exportedJson).not.toContain('sk-super-secret-value-12345')
      expect(validateBackupPayload(backup).ok).toBe(true)

      // Legacy v1-v4 backups without data.r23 stay valid; malformed r23 is rejected.
      const legacyBackup = JSON.parse(exportedJson) as { data: Record<string, unknown>; manifest?: unknown }
      delete legacyBackup.data.r23
      legacyBackup.manifest = inventory(legacyBackup.data)
      expect(validateBackupPayload(legacyBackup).ok).toBe(true)
      const malformed = JSON.parse(exportedJson) as { data: { r23?: unknown; [key: string]: unknown }; manifest?: unknown }
      malformed.data.r23 = { savedSearches: 'not-an-array' }
      malformed.manifest = inventory(malformed.data)
      expect(validateBackupPayload(malformed)).toEqual({ ok: false, error: '备份中的 r23 缺少必要数组字段' })

      // Restore r23 rows into a fresh migrated database.
      const restoredDb = new DatabaseSync(':memory:')
      try {
        migrateDatabase(restoredDb)
        restoreR23Block(restoredDb, backup)
        expect((restoredDb.prepare('SELECT COUNT(*) AS n FROM saved_searches').get() as { n: number }).n).toBe(1)
        expect((restoredDb.prepare('SELECT COUNT(*) AS n FROM topic_curation_overrides').get() as { n: number }).n).toBe(2)
        const restoredDoc = restoredDb.prepare('SELECT doc_url, title FROM local_imported_docs WHERE id = ?').get('doc-1') as { doc_url: string; title: string }
        expect(restoredDoc).toEqual({ doc_url: 'local-doc://abc-123', title: '本地笔记' })
        expect((restoredDb.prepare('SELECT COUNT(*) AS n FROM reading_history').get() as { n: number }).n).toBe(0)
      } finally {
        restoredDb.close()
      }
    } finally {
      db.close()
    }
  })

  it('sanitizes R23 settings optional fields with defaults and clamps', () => {
    const defaults = sanitizeSettings({ version: 1 })
    expect(defaults.reading.recordHistory).toBe(true)
    expect(defaults.reading.includeDeepLinkInExports).toBe(true)
    expect(defaults.reading.onboardingDismissed).toBe(false)
    expect(defaults.reading.readerFontFamily).toBe('serif')
    expect(defaults.reading.readerMeasure).toBe('standard')
    expect(defaults.desktop.enableProtocolHandler).toBe(true)
    expect(defaults.backup?.autoBackup).toEqual({ enabled: false, cadence: 'daily', keepCount: 5 })

    const custom = sanitizeSettings({
      version: 1,
      reading: {
        recordHistory: false,
        includeDeepLinkInExports: false,
        onboardingDismissed: true,
        readerFontFamily: 'mono',
        readerMeasure: 'wide',
      },
      desktop: { enableProtocolHandler: false },
      backup: { autoBackup: { enabled: true, cadence: 'weekly', keepCount: 99, lastRunAt: nowIso } },
    })
    expect(custom.reading.recordHistory).toBe(false)
    expect(custom.reading.includeDeepLinkInExports).toBe(false)
    expect(custom.reading.onboardingDismissed).toBe(true)
    expect(custom.reading.readerFontFamily).toBe('mono')
    expect(custom.reading.readerMeasure).toBe('wide')
    expect(custom.desktop.enableProtocolHandler).toBe(false)
    expect(custom.backup?.autoBackup).toEqual({ enabled: true, cadence: 'weekly', keepCount: 20, lastRunAt: nowIso })

    const clamped = sanitizeSettings({
      version: 1,
      reading: { readerFontFamily: 'bogus', readerMeasure: 'giant' },
      backup: { autoBackup: { enabled: 'yes', cadence: 'hourly', keepCount: 1, lastRunAt: 'not-a-date' } },
    })
    expect(clamped.reading.readerFontFamily).toBe('serif')
    expect(clamped.reading.readerMeasure).toBe('standard')
    expect(clamped.backup?.autoBackup).toEqual({ enabled: false, cadence: 'daily', keepCount: 3 })
  })
})

import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'

let mockUserDataDir = ''

vi.mock('electron', () => ({
  app: {
    getPath: () => mockUserDataDir || tmpdir(),
    getVersion: () => '0.2.0',
  },
}))

import { migrateDatabase } from '../../electron/backend/database'
import { migrateR34KnowledgeLoop } from '../../electron/backend/migrations/r34-schema'
import { listSnapshots, snapshotBeforeUpgrade } from '../../electron/db-snapshot'
import { SUPPORTED_SCHEMA_VERSION, GlassNewsCoreService } from '../../electron/mcp/core-service'
import { manifest } from '../../electron/backend/backup-evidence'
import {
  BACKUP_SCHEMA_VERSION,
  buildFullWorkspaceBackup,
  restoreFullWorkspaceBackupPayload,
  validateBackupPayload,
} from '../../electron/backup-service'

const cleanupDirs: string[] = []

function makeTempDir(prefix = 'gn-r34-v25-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  cleanupDirs.push(dir)
  return dir
}

function makeMemoryDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  db.function('gn_casefold', { deterministic: true, directOnly: true }, (value) => String(value).toLowerCase())
  migrateDatabase(db)
  return db
}

function columnNames(db: DatabaseSync, table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name?: string }>).map((row) => String(row.name))
}

afterEach(() => {
  mockUserDataDir = ''
  while (cleanupDirs.length) rmSync(cleanupDirs.pop()!, { recursive: true, force: true })
})

describe('R34 W1 · SQLite v25 幂等迁移、pre-v25 快照与 Backup v4 往返', () => {
  it('新库迁移到 v25，扩展 local_imported_docs 与 article_highlights 复习列，并保持幂等', () => {
    const db = makeMemoryDb()
    try {
      expect(db.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get()).toEqual({ value: '25' })
      expect(SUPPORTED_SCHEMA_VERSION).toBe(25)

      const docCols = columnNames(db, 'local_imported_docs')
      expect(docCols).toEqual(expect.arrayContaining(['author', 'published_at', 'page_count', 'source_meta_json']))

      const hlCols = columnNames(db, 'article_highlights')
      expect(hlCols).toEqual(expect.arrayContaining(['review_count', 'last_reviewed_at', 'next_review_at', 'review_muted']))

      const reviewIdx = db
        .prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'idx_article_highlights_review'")
        .get() as { sql?: string } | undefined
      expect(reviewIdx?.sql).toContain('review_muted')
      expect(reviewIdx?.sql).toContain('next_review_at')

      const nowIso = '2026-12-27T08:00:00.000Z'
      db.prepare(
        `INSERT INTO local_imported_docs
          (id, doc_url, file_name, format, title, blocks_json, plain_text, byte_size, author, published_at, page_count, source_meta_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run('doc-pdf', 'local-doc://doc-pdf', 'paper.pdf', 'pdf', 'PDF 论文', '[]', 'body', 120, 'Alice', nowIso, 5, '{"producer":"test"}', nowIso, nowIso)
      db.prepare(
        `INSERT INTO local_imported_docs
          (id, doc_url, file_name, format, title, blocks_json, plain_text, byte_size, author, published_at, page_count, source_meta_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run('doc-eml', 'local-doc://doc-eml', 'brief.eml', 'eml', '周报邮件', '[]', 'mail', 88, 'editor@example.org', nowIso, null, '{"from":"editor@example.org"}', nowIso, nowIso)

      expect(() =>
        db.prepare(
          `INSERT INTO local_imported_docs (id, doc_url, file_name, format, title, blocks_json, plain_text, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run('bad-doc', 'local-doc://bad-doc', 'bad.docx', 'docx', 'Bad', '[]', '', nowIso, nowIso),
      ).toThrow()

      // 重复迁移幂等，不丢行
      migrateDatabase(db)
      migrateR34KnowledgeLoop(db)
      expect(db.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get()).toEqual({ value: '25' })
      expect(Number(db.prepare('SELECT COUNT(*) AS c FROM local_imported_docs').get()?.c)).toBe(2)
      expect(db.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok')
    } finally {
      db.close()
    }
  })

  it.each([13, 22, 23, 24])('从历史 v%i 迁移至 v25 保留存量 local_imported_docs 与 article_highlights 且幂等', (legacyVersion) => {
    const db = makeMemoryDb()
    try {
      const nowIso = '2026-12-26T12:00:00.000Z'
      // 模拟旧表形状：v22-v24 的 local_imported_docs（无 pdf/eml 与新增列）+ article_highlights（无复习列）
      db.exec('DROP INDEX IF EXISTS idx_article_highlights_review')
      for (const col of ['review_count', 'last_reviewed_at', 'next_review_at', 'review_muted']) {
        if (columnNames(db, 'article_highlights').includes(col)) {
          db.exec(`ALTER TABLE article_highlights DROP COLUMN ${col}`)
        }
      }
      db.exec('DROP TABLE IF EXISTS local_imported_docs')
      if (legacyVersion >= 22) {
        db.exec(`
          CREATE TABLE local_imported_docs (
            id TEXT PRIMARY KEY,
            doc_url TEXT NOT NULL UNIQUE,
            file_name TEXT NOT NULL,
            format TEXT NOT NULL CHECK (format IN ('md', 'html', 'txt')),
            title TEXT NOT NULL,
            blocks_json TEXT NOT NULL,
            plain_text TEXT NOT NULL,
            byte_size INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );
        `)
        db.prepare(
          `INSERT INTO local_imported_docs (id, doc_url, file_name, format, title, blocks_json, plain_text, byte_size, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run('legacy-md', 'local-doc://legacy-md', 'old.md', 'md', '历史笔记', '[{"type":"paragraph","text":"kept"}]', 'kept', 42, nowIso, nowIso)
      }
      db.prepare(
        `INSERT INTO article_highlights
          (id, article_url, normalized_url, article_title, platform, source_label, block_index, start_offset, end_offset, quote_text, prefix_text, suffix_text, color, category, note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, 0, 4, 'kept', '', '', 'amber', 'insight', 'old note', ?, ?)`,
      ).run('hl-legacy', 'https://example.org/a', 'https://example.org/a', 'Old Article', 'rss', 'Feed', nowIso, nowIso)
      db.prepare('UPDATE schema_meta SET value = ? WHERE key = ?').run(String(legacyVersion), 'version')

      migrateDatabase(db)
      expect(db.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get()).toEqual({ value: '25' })
      expect(columnNames(db, 'local_imported_docs')).toEqual(
        expect.arrayContaining(['author', 'published_at', 'page_count', 'source_meta_json']),
      )
      expect(columnNames(db, 'article_highlights')).toEqual(
        expect.arrayContaining(['review_count', 'last_reviewed_at', 'next_review_at', 'review_muted']),
      )
      if (legacyVersion >= 22) {
        const kept = db.prepare('SELECT id, title, format, source_meta_json FROM local_imported_docs WHERE id = ?').get('legacy-md')
        expect(kept).toEqual({ id: 'legacy-md', title: '历史笔记', format: 'md', source_meta_json: '{}' })
      }
      const keptHl = db.prepare('SELECT id, review_count, review_muted, next_review_at FROM article_highlights WHERE id = ?').get('hl-legacy')
      expect(keptHl).toEqual({ id: 'hl-legacy', review_count: 0, review_muted: 0, next_review_at: null })

      // 升级后可以插入 pdf 与 eml
      db.prepare(
        `INSERT INTO local_imported_docs (id, doc_url, file_name, format, title, blocks_json, plain_text, byte_size, created_at, updated_at)
         VALUES ('new-pdf', 'local-doc://new-pdf', 'a.pdf', 'pdf', 'PDF', '[]', 'x', 10, ?, ?)`,
      ).run(nowIso, nowIso)
      expect(db.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok')
    } finally {
      db.close()
    }
  })

  it('v24 升级前创建 pre-v25 快照，且 listSnapshots 兼容列出 pre-v23/24/25', () => {
    const dir = makeTempDir('gn-r34-snap-')
    const file = join(dir, 'glassnews.db')
    const db = new DatabaseSync(file)
    try {
      db.function('gn_casefold', { deterministic: true, directOnly: true }, (value) => String(value).toLowerCase())
      migrateDatabase(db)
      const snapDir = join(dir, 'db-snapshots')
      mkdirSync(snapDir, { recursive: true })
      writeFileSync(join(snapDir, 'pre-v23-1000-00000000-0000-0000-0000-000000000001.db'), 'x')
      writeFileSync(join(snapDir, 'pre-v24-2000-00000000-0000-0000-0000-000000000002.db'), 'x')
      expect(listSnapshots(file)).toEqual([
        'pre-v24-2000-00000000-0000-0000-0000-000000000002.db',
        'pre-v23-1000-00000000-0000-0000-0000-000000000001.db',
      ])

      db.prepare("UPDATE schema_meta SET value = '24' WHERE key = 'version'").run()
      expect(snapshotBeforeUpgrade(db, file)).toBe(true)
      const listed = listSnapshots(file)
      expect(listed[0]).toMatch(/^pre-v25-/)
      expect(listed.length).toBeLessThanOrEqual(2)

      db.prepare("UPDATE schema_meta SET value = '25' WHERE key = 'version'").run()
      expect(snapshotBeforeUpgrade(db, file)).toBe(false)
    } finally {
      db.close()
    }
  })

  it('Backup v4 无损往返 PDF/EML 文档元信息与高亮复习字段，并兼容读取不含新字段的旧 v4 备份', () => {
    const dir = makeTempDir('gn-r34-backup-')
    mockUserDataDir = dir
    const srcFile = join(dir, 'src.db')
    const dstFile = join(dir, 'dst.db')
    const srcDb = new DatabaseSync(srcFile)
    const dstDb = new DatabaseSync(dstFile)
    try {
      for (const db of [srcDb, dstDb]) {
        db.exec('PRAGMA foreign_keys = ON')
        db.function('gn_casefold', { deterministic: true, directOnly: true }, (value) => String(value).toLowerCase())
        migrateDatabase(db)
      }
      const nowIso = '2026-12-27T09:00:00.000Z'
      const nextIso = '2026-12-30T09:00:00.000Z'
      srcDb.prepare(
        `INSERT INTO local_imported_docs
          (id, doc_url, file_name, format, title, blocks_json, plain_text, byte_size, author, published_at, page_count, source_meta_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run('doc-pdf-1', 'local-doc://doc-pdf-1', 'report.pdf', 'pdf', '季度报告', '[{"type":"paragraph","text":"关键指标"}]', '关键指标', 2048, 'Research Team', nowIso, 12, '{"pages":12}', nowIso, nowIso)
      srcDb.prepare(
        `INSERT INTO local_imported_docs
          (id, doc_url, file_name, format, title, blocks_json, plain_text, byte_size, author, published_at, page_count, source_meta_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run('doc-eml-1', 'local-doc://doc-eml-1', 'digest.eml', 'eml', '邮件简报', '[{"type":"paragraph","text":"摘要正文"}]', '摘要正文', 1024, 'news@example.org', nowIso, null, '{"from":"news@example.org"}', nowIso, nowIso)
      srcDb.prepare(
        `INSERT INTO article_highlights
          (id, article_url, normalized_url, article_title, platform, source_label, block_index, start_offset, end_offset, quote_text, prefix_text, suffix_text, color, category, note, review_count, last_reviewed_at, next_review_at, review_muted, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, 0, 4, '关键指标', '', '', 'pine', 'fact', '重要批注', 2, ?, ?, 0, ?, ?)`,
      ).run('hl-review-1', 'local-doc://doc-pdf-1', 'local-doc://doc-pdf-1', '季度报告', 'local', 'report.pdf', nowIso, nextIso, nowIso, nowIso)

      const backup = buildFullWorkspaceBackup(srcDb)
      expect(backup.schemaVersion).toBe(BACKUP_SCHEMA_VERSION)
      expect(backup.schemaVersion).toBe(4)
      expect(backup.data.r23?.localImportedDocs).toHaveLength(2)
      expect(backup.data.r23?.localImportedDocs.find((d) => d.id === 'doc-pdf-1')).toMatchObject({
        format: 'pdf',
        author: 'Research Team',
        page_count: 12,
      })
      expect(backup.data.articleHighlights[0]).toMatchObject({
        id: 'hl-review-1',
        review_count: 2,
        last_reviewed_at: nowIso,
        next_review_at: nextIso,
        review_muted: 0,
      })

      const restored = restoreFullWorkspaceBackupPayload(backup, { dbInstance: dstDb })
      expect(restored.ok).toBe(true)

      const restoredDoc = dstDb.prepare('SELECT format, author, published_at, page_count, source_meta_json FROM local_imported_docs WHERE id = ?').get('doc-pdf-1')
      expect(restoredDoc).toEqual({
        format: 'pdf',
        author: 'Research Team',
        published_at: nowIso,
        page_count: 12,
        source_meta_json: '{"pages":12}',
      })
      const restoredEml = dstDb.prepare('SELECT format, author FROM local_imported_docs WHERE id = ?').get('doc-eml-1')
      expect(restoredEml).toEqual({ format: 'eml', author: 'news@example.org' })
      const restoredHl = dstDb.prepare('SELECT review_count, last_reviewed_at, next_review_at, review_muted FROM article_highlights WHERE id = ?').get('hl-review-1')
      expect(restoredHl).toEqual({
        review_count: 2,
        last_reviewed_at: nowIso,
        next_review_at: nextIso,
        review_muted: 0,
      })

      // 兼容旧 v4 备份（不含新增可选字段）
      const legacyPayload = structuredClone(backup) as unknown as Record<string, unknown>
      const legacyData = legacyPayload.data as Record<string, unknown>
      const legacyHls = legacyData.articleHighlights as Array<Record<string, unknown>>
      delete legacyHls[0]!.review_count
      delete legacyHls[0]!.last_reviewed_at
      delete legacyHls[0]!.next_review_at
      delete legacyHls[0]!.review_muted
      const legacyDocs = (legacyData.r23 as { localImportedDocs: Array<Record<string, unknown>> }).localImportedDocs
      for (const doc of legacyDocs) {
        delete doc.author
        delete doc.published_at
        delete doc.page_count
        delete doc.source_meta_json
      }
      // 重算 manifest 模拟真实旧版导出文件
      legacyPayload.manifest = manifest(legacyData)
      expect(validateBackupPayload(legacyPayload).ok).toBe(true)
    } finally {
      srcDb.close()
      dstDb.close()
    }
  })

  it('MCP CoreService 支持 v25 数据库并拒绝更高版本 v26', () => {
    const dir = makeTempDir('gn-r34-mcp-v25-')
    const file = join(dir, 'glassnews.db')
    const db = new DatabaseSync(file)
    try {
      db.function('gn_casefold', { deterministic: true, directOnly: true }, (value) => String(value).toLowerCase())
      migrateDatabase(db)
      const service = new GlassNewsCoreService({ dataDir: dir, dbPath: file })
      const okRes = service.withDb((opened) => opened.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get())
      expect(okRes.ok).toBe(true)

      db.prepare("UPDATE schema_meta SET value = '26' WHERE key = 'version'").run()
      const newerRes = service.withDb(() => 'unreachable')
      expect(newerRes.ok).toBe(false)
      if (!newerRes.ok) expect(newerRes.error.code).toBe('SCHEMA_NEWER_THAN_SUPPORTED')
    } finally {
      db.close()
    }
  })
})

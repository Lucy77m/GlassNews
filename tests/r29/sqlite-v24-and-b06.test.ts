import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '.', getVersion: () => '0.1.1' } }))

import { migrateDatabase } from '../../electron/backend/database'
import { migrateR29SignalPrecision } from '../../electron/backend/migrations/r29-schema'
import {
  deleteSearchDoc,
  rebuildSearchIndex,
  syncSavedArticlesInSearchIndex,
  upsertSearchDoc,
} from '../../electron/backend/search-index'
import { rebuildFtsIndex } from '../../electron/backend/db-diagnostics'
import { SUPPORTED_SCHEMA_VERSION } from '../../electron/mcp/core-service'
import { listSnapshots, snapshotBeforeUpgrade } from '../../electron/db-snapshot'

const cleanupDirs: string[] = []

function makeDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  db.function('gn_casefold', { deterministic: true, directOnly: true }, (value) => String(value).toLowerCase())
  migrateDatabase(db)
  return db
}

function columnNames(db: DatabaseSync, table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name?: string }>).map((row) => String(row.name))
}

function planDetails(db: DatabaseSync, sql: string, ...params: Array<string | number | null>): string[] {
  return (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params) as Array<{ detail?: string }>).map((row) => String(row.detail ?? ''))
}

afterEach(() => {
  while (cleanupDirs.length) rmSync(cleanupDirs.pop()!, { recursive: true, force: true })
})

describe('R29 W1 · SQLite v24 迁移与 AI 分级回填', () => {
  it('新库迁移到 v24，含 ai_circle_tier、fts_rowid 与部分唯一索引且重复迁移幂等', () => {
    const db = makeDb()
    try {
      expect(db.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get()).toEqual({ value: '24' })
      expect(SUPPORTED_SCHEMA_VERSION).toBe(24)
      expect(columnNames(db, 'sources')).toContain('ai_circle_tier')
      expect(columnNames(db, 'topics')).toContain('ai_circle_tier')
      expect(columnNames(db, 'search_index_docs')).toContain('fts_rowid')
      const index = db
        .prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'idx_search_index_docs_fts_rowid'")
        .get() as { sql?: string } | undefined
      expect(index?.sql).toContain('UNIQUE INDEX')
      expect(index?.sql).toContain('WHERE fts_rowid IS NOT NULL')
      const indexList = db.prepare('PRAGMA index_list(search_index_docs)').all() as Array<{ name?: string; unique?: number; partial?: number }>
      const mappingIndex = indexList.find((row) => row.name === 'idx_search_index_docs_fts_rowid')
      expect(mappingIndex).toMatchObject({ unique: 1, partial: 1 })

      migrateDatabase(db)
      migrateR29SignalPrecision(db)
      expect(db.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get()).toEqual({ value: '24' })
    } finally {
      db.close()
    }
  })

  it('v23 存量升级回填分层：摘要擦边噪声 none、体育冲突 none、核心来源多数 core、FTS rowid O(N) 映射', () => {
    const db = makeDb()
    try {
      // 还原成 v23 形状并写入存量数据。
      db.exec('DROP INDEX IF EXISTS idx_search_index_docs_fts_rowid')
      db.exec('ALTER TABLE sources DROP COLUMN ai_circle_tier')
      db.exec('ALTER TABLE topics DROP COLUMN ai_circle_tier')
      db.exec('ALTER TABLE search_index_docs DROP COLUMN fts_rowid')
      db.prepare("UPDATE schema_meta SET value = '23' WHERE key = 'version'").run()

      const insertSource = db.prepare(
        `INSERT INTO sources(id,url,platform,region,title,excerpt,captured_at,published_at,engagement_score,sentiment,content_hash,raw_payload,category,is_ai_related,ai_tags_json)
         VALUES (?,?,?,?,?,?,?,?,0,'neutral',?,'{}',?,0,'[]')`,
      )
      insertSource.run('src-noise', 'https://e.org/noise', 'rss', 'cn', '周末公园游记', '提到 OpenAI ChatGPT 大模型 算力 论文', '2026-12-20T00:00:00.000Z', '2026-12-20T00:00:00.000Z', 'h-noise', 'society')
      insertSource.run('src-sports', 'https://e.org/sport', 'dongqiudi', 'cn', 'AI 预测本轮英超冠军', 'ChatGPT 预测', '2026-12-20T00:00:00.000Z', '2026-12-20T00:00:00.000Z', 'h-sport', 'sports')
      insertSource.run('src-core', 'https://e.org/core', 'rss', 'cn', 'OpenAI 发布 GPT-6.3 模型并开源权重', '基准测试刷新', '2026-12-20T00:00:00.000Z', '2026-12-20T00:00:00.000Z', 'h-core', 'ai')
      insertSource.run('src-core2', 'https://e.org/core2', 'rss', 'cn', 'DeepSeek 开源推理模型基准测试第一', '模型权重开放', '2026-12-20T00:00:00.000Z', '2026-12-20T00:00:00.000Z', 'h-core2', 'ai')
      insertSource.run('src-plain', 'https://e.org/plain', 'rss', 'cn', '社区周末市集活动回顾', '', '2026-12-20T00:00:00.000Z', '2026-12-20T00:00:00.000Z', 'h-plain', 'society')

      const insertTopic = db.prepare(
        `INSERT INTO topics(id,headline,neutral_summary,tags_json,heat_index,temperature_gap_score,temperature_gap_label,sparkline_json,updated_at,category)
         VALUES (?,?,?,'[]',50,0,'','[]','2026-12-20T00:00:00.000Z',?)`,
      )
      insertTopic.run('topic-noise', '社区周末市集活动回顾', '普通生活报道', 'society')
      insertTopic.run('topic-majority', '社区周末市集活动回顾', '普通生活报道', 'society')
      db.prepare("INSERT INTO topic_sources(topic_id,source_id) VALUES ('topic-noise','src-plain'),('topic-noise','src-core')").run()
      db.prepare("INSERT INTO topic_sources(topic_id,source_id) VALUES ('topic-majority','src-core'),('topic-majority','src-core2'),('topic-majority','src-sports')").run()

      db.prepare(
        "INSERT INTO search_index_docs(doc_id,kind,entity_id,title,body,updated_at) VALUES ('doc-1','topic','topic-1','旧文档','正文','2026-12-20T00:00:00.000Z')",
      ).run()
      db.prepare("INSERT INTO search_index_fts(doc_id,title,body,tags) VALUES ('doc-1','旧文档','正文','')").run()

      migrateDatabase(db)
      expect(db.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get()).toEqual({ value: '24' })

      const tierOf = (table: string, id: string) =>
        (db.prepare(`SELECT ai_circle_tier, is_ai_related FROM ${table} WHERE id = ?`).get(id) as { ai_circle_tier: string; is_ai_related: number })
      expect(tierOf('sources', 'src-noise')).toEqual({ ai_circle_tier: 'none', is_ai_related: 0 })
      expect(tierOf('sources', 'src-sports')).toEqual({ ai_circle_tier: 'none', is_ai_related: 0 })
      expect(tierOf('sources', 'src-core')).toEqual({ ai_circle_tier: 'core', is_ai_related: 1 })
      expect(tierOf('sources', 'src-core2')).toEqual({ ai_circle_tier: 'core', is_ai_related: 1 })
      // 单源（1/2）不构成多数，专题主标题也非 AI → none；核心来源 2/3 多数 → core。
      expect(tierOf('topics', 'topic-noise')).toEqual({ ai_circle_tier: 'none', is_ai_related: 0 })
      expect(tierOf('topics', 'topic-majority')).toEqual({ ai_circle_tier: 'core', is_ai_related: 1 })

      const mapped = db.prepare("SELECT fts_rowid FROM search_index_docs WHERE doc_id = 'doc-1'").get() as { fts_rowid?: number }
      const ftsRow = db.prepare("SELECT rowid FROM search_index_fts WHERE doc_id = 'doc-1'").get() as { rowid?: number }
      expect(mapped.fts_rowid).toBe(ftsRow.rowid)
      // 直接重复执行迁移函数保持幂等。
      migrateR29SignalPrecision(db)
      expect(tierOf('topics', 'topic-majority').ai_circle_tier).toBe('core')
    } finally {
      db.close()
    }
  })

  it('v23 迁移前触发 pre-v24 快照并滚动保留', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gn-r29-snapshot-'))
    cleanupDirs.push(dir)
    const file = join(dir, 'glassnews.db')
    const db = new DatabaseSync(file)
    try {
      db.function('gn_casefold', { deterministic: true, directOnly: true }, (value) => String(value).toLowerCase())
      migrateDatabase(db)
      db.prepare("UPDATE schema_meta SET value = '23' WHERE key = 'version'").run()
      expect(snapshotBeforeUpgrade(db, file)).toBe(true)
      const snapshots = listSnapshots(file)
      expect(snapshots).toHaveLength(1)
      expect(snapshots[0]).toMatch(/^pre-v24-/)
      db.prepare("UPDATE schema_meta SET value = '24' WHERE key = 'version'").run()
      expect(snapshotBeforeUpgrade(db, file)).toBe(false)
    } finally {
      db.close()
    }
  })
})

describe('R29 W1 · B-06 FTS rowid 映射删除与查询计划', () => {
  it('写入/更新/删除/重建同步写回 fts_rowid 并以主键 O(log N) 删除', () => {
    const db = makeDb()
    try {
      upsertSearchDoc({ docId: 'topic:1', kind: 'topic', entityId: '1', title: 'GPT-6.3 发布', body: '开源模型' }, db)
      const first = db.prepare("SELECT fts_rowid FROM search_index_docs WHERE doc_id = 'topic:1'").get() as { fts_rowid?: number }
      expect(typeof first.fts_rowid).toBe('number')
      expect((db.prepare('SELECT rowid FROM search_index_fts WHERE doc_id = ?').get('topic:1') as { rowid?: number }).rowid).toBe(first.fts_rowid)

      // 更新同一 docId：旧 FTS 行按 rowid 删除，新行写回新 rowid，不遗留重复。
      upsertSearchDoc({ docId: 'topic:1', kind: 'topic', entityId: '1', title: 'GPT-6.4 发布', body: '更新正文' }, db)
      const second = db.prepare("SELECT fts_rowid FROM search_index_docs WHERE doc_id = 'topic:1'").get() as { fts_rowid?: number }
      const ftsRow = db.prepare('SELECT rowid FROM search_index_fts WHERE doc_id = ?').get('topic:1') as { rowid?: number }
      expect(second.fts_rowid).toBe(ftsRow.rowid)
      expect(Number(db.prepare('SELECT COUNT(*) AS n FROM search_index_fts').get()?.n)).toBe(1)
      expect(Number(db.prepare("SELECT COUNT(*) AS n FROM search_index_fts WHERE search_index_fts MATCH '\"GPT-6.4\"'").get()?.n)).toBe(1)

      deleteSearchDoc('topic:1', db)
      expect(Number(db.prepare('SELECT COUNT(*) AS n FROM search_index_docs').get()?.n)).toBe(0)
      expect(Number(db.prepare('SELECT COUNT(*) AS n FROM search_index_fts').get()?.n)).toBe(0)
    } finally {
      db.close()
    }
  })

  it('saved 批量同步、增量重建与诊断重建均维护 rowid 映射', () => {
    const db = makeDb()
    try {
      upsertSearchDoc({ docId: 'topic:keep', kind: 'topic', entityId: 'keep', title: '保留文档', body: '正文' }, db)
      syncSavedArticlesInSearchIndex([
        { url: 'https://example.org/a', title: '收藏 A', excerpt: '摘要', tags: ['AI'], savedAt: '2026-12-20T00:00:00.000Z' },
      ], db)
      syncSavedArticlesInSearchIndex([
        { url: 'https://example.org/b', title: '收藏 B', excerpt: '摘要二', savedAt: '2026-12-21T00:00:00.000Z' },
      ], db)
      const rows = db.prepare('SELECT doc_id, fts_rowid FROM search_index_docs ORDER BY doc_id').all() as Array<{ doc_id: string; fts_rowid: number | null }>
      expect(rows.map((row) => row.doc_id)).toEqual(['saved:https://example.org/b', 'topic:keep'])
      for (const row of rows) {
        expect(row.fts_rowid).not.toBeNull()
        const fts = db.prepare('SELECT rowid FROM search_index_fts WHERE doc_id = ?').get(row.doc_id) as { rowid?: number }
        expect(fts.rowid).toBe(row.fts_rowid)
      }

      const rebuilt = rebuildSearchIndex(db)
      expect(rebuilt.totalDocs).toBeGreaterThan(0)
      const rebuiltRows = db.prepare('SELECT doc_id, fts_rowid FROM search_index_docs').all() as Array<{ doc_id: string; fts_rowid: number | null }>
      expect(rebuiltRows.every((row) => row.fts_rowid != null)).toBe(true)

      const ftsRebuilt = rebuildFtsIndex(db)
      expect(ftsRebuilt.ok).toBe(true)
      const afterDiagnostics = db.prepare('SELECT doc_id, fts_rowid FROM search_index_docs').all() as Array<{ doc_id: string; fts_rowid: number | null }>
      for (const row of afterDiagnostics) {
        const fts = db.prepare('SELECT rowid FROM search_index_fts WHERE doc_id = ?').get(row.doc_id) as { rowid?: number }
        expect(row.fts_rowid).toBe(fts.rowid)
      }
    } finally {
      db.close()
    }
  })

  it('closes B-06 on 100,000 synthetic documents through the production update/delete paths', () => {
    const db = makeDb()
    try {
      db.exec(`
        BEGIN;
        WITH RECURSIVE rows(i) AS (VALUES(1) UNION ALL SELECT i + 1 FROM rows WHERE i < 100000)
          INSERT INTO search_index_fts(rowid,doc_id,title,body,tags)
          SELECT i,'fixture:' || i,'Fixture','News','' FROM rows;
        INSERT INTO search_index_docs(doc_id,kind,entity_id,title,body,tags,updated_at,fts_rowid)
          SELECT doc_id,'topic',doc_id,title,body,tags,'2026-01-01T00:00:00Z',rowid FROM search_index_fts;
        COMMIT;
      `)
      const oldPointer = db.prepare('SELECT fts_rowid FROM search_index_docs WHERE doc_id=?').get('fixture:98765')?.fts_rowid
      expect(oldPointer).toBe(98765)
      upsertSearchDoc({ docId: 'fixture:98765', kind: 'topic', entityId: '98765', title: 'Revised' }, db)
      deleteSearchDoc('fixture:50000', db)
      expect(db.prepare('SELECT count(*) AS n FROM search_index_docs').get()?.n).toBe(99999)
      expect(db.prepare('SELECT count(*) AS n FROM search_index_fts').get()?.n).toBe(99999)
      expect(db.prepare('SELECT doc_id FROM search_index_fts WHERE rowid IN (?,?)').all(98765, 50000)).toEqual([])
      expect(db.prepare('SELECT fts.title FROM search_index_docs AS docs JOIN search_index_fts AS fts ON fts.rowid=docs.fts_rowid WHERE docs.doc_id=?').get('fixture:98765')?.title).toBe('Revised')
      expect(db.prepare('SELECT doc_id FROM search_index_fts WHERE rowid=?').get(49999)?.doc_id).toBe('fixture:49999')
    } finally {
      db.close()
    }
  })

  it('EXPLAIN QUERY PLAN 证明按 fts_rowid 定位并走主键删除而非 doc_id 全表扫描', () => {
    const db = makeDb()
    try {
      const lookupPlan = planDetails(db, 'SELECT fts_rowid FROM search_index_docs WHERE doc_id = ?', 'doc-1')
      expect(lookupPlan.join(' ')).toContain('SEARCH search_index_docs USING INDEX')
      expect(lookupPlan.join(' ')).toContain('doc_id=?')

      const rowidDeletePlan = planDetails(db, 'DELETE FROM search_index_fts WHERE rowid = ?', 1)
      expect(rowidDeletePlan.join(' ')).toContain('INDEX 0:=')
      const legacyDocIdPlan = planDetails(db, 'DELETE FROM search_index_fts WHERE doc_id = ?', 'doc-1')
      expect(legacyDocIdPlan.join(' ')).not.toContain('INDEX 0:=')
      expect(legacyDocIdPlan.join(' ')).toContain('INDEX 0:')

      const mappingIndexPlan = planDetails(db, 'SELECT doc_id FROM search_index_docs WHERE fts_rowid = ?', 1)
      expect(mappingIndexPlan.join(' ')).toContain('idx_search_index_docs_fts_rowid')
    } finally {
      db.close()
    }
  })
})

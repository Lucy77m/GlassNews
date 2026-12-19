import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, describe, expect, it, vi } from 'vitest'

const root = mkdtempSync(join(tmpdir(), 'gn-r27-db-startup-'))
vi.mock('electron', () => ({ app: { getPath: () => root }, safeStorage: { isEncryptionAvailable: () => false } }))
const { closeDatabase, getDatabase, migrateDatabase } = await import('../../electron/backend/database')

afterAll(() => {
  closeDatabase()
  rmSync(root, { recursive: true, force: true })
})

function pragmaValue(db: DatabaseSync, name: string): string | number {
  const row = db.prepare(`PRAGMA ${name}`).get() as Record<string, unknown> | undefined
  return Number(row?.[Object.keys(row ?? {})[0] ?? ''])
}

describe('R27 W2 · 数据库启动成本、PRAGMA 与索引', () => {
  it('D-03 getDatabase 启用 WAL 安全 PRAGMA（synchronous=NORMAL / wal_autocheckpoint / journal_size_limit）', () => {
    const db = getDatabase()
    expect(String((db.prepare('PRAGMA journal_mode').get() as Record<string, unknown>).journal_mode)).toBe('wal')
    expect(pragmaValue(db, 'synchronous')).toBe(1)
    expect(pragmaValue(db, 'wal_autocheckpoint')).toBe(1000)
    expect(pragmaValue(db, 'journal_size_limit')).toBe(67_108_864)
    expect(pragmaValue(db, 'foreign_keys')).toBe(1)
    const timelineIndex = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_topic_rumor_state_timeline'").get()
    expect(timelineIndex).toBeTruthy()
  })

  it('D-02 一致库再次 migrateDatabase 不再全表写入 topics（changes 为 0）', () => {
    closeDatabase()
    const dbPath = join(root, 'consistent.db')
    const db = new DatabaseSync(dbPath)
    try {
      migrateDatabase(db)
      db.exec(`
        INSERT INTO topics (id, headline, neutral_summary, tags_json, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, has_debate, has_swarm, updated_at, category)
        VALUES ('t-1', '一致议题', '', '[]', 10, 0, '', '[]', 0, 0, '2026-12-20T00:00:00.000Z', 'hot');
      `)
      migrateDatabase(db)
      const before = Number((db.prepare('SELECT total_changes() AS n').get() as { n?: number })?.n ?? 0)
      migrateDatabase(db)
      const after = Number((db.prepare('SELECT total_changes() AS n').get() as { n?: number })?.n ?? 0)
      expect(after - before).toBe(0)
    } finally {
      db.close()
    }
  })

  it('D-02 10 万 topics 合成库启动迁移耗时可接受且一致库零写入', () => {
    closeDatabase()
    const dbPath = join(root, 'large.db')
    const db = new DatabaseSync(dbPath)
    try {
      migrateDatabase(db)
      const insert = db.prepare(
        `INSERT INTO topics (id, headline, neutral_summary, tags_json, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, has_debate, has_swarm, updated_at, category)
         VALUES (?, ?, '', '[]', 0, 0, '', '[]', 0, 0, '2026-12-20T00:00:00.000Z', 'hot')`,
      )
      db.exec('BEGIN')
      for (let index = 0; index < 100_000; index += 1) insert.run(`topic-${index}`, `合成议题 ${index}`)
      db.exec('COMMIT')
      const start = performance.now()
      migrateDatabase(db)
      const elapsed = performance.now() - start
      const before = Number((db.prepare('SELECT total_changes() AS n').get() as { n?: number })?.n ?? 0)
      migrateDatabase(db)
      const after = Number((db.prepare('SELECT total_changes() AS n').get() as { n?: number })?.n ?? 0)
      expect(after - before).toBe(0)
      expect(Number((db.prepare('SELECT COUNT(*) AS n FROM topics').get() as { n?: number })?.n ?? 0)).toBe(100_000)
      // 合成库冷启动迁移（含 10 万行核对查询）不得阻塞到不可接受；宽阈值仅防明显回归。
      expect(elapsed).toBeLessThan(15_000)
    } finally {
      db.close()
    }
  }, 30_000)
})

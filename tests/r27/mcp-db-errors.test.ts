import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { migrateDatabase } from '../../electron/backend/database'
import { GlassNewsCoreService } from '../../electron/mcp/core-service'

const tempDirs: string[] = []

function makeDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'gn-r27-mcp-db-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function seedDatabase(dbPath: string, options: { wal?: boolean; version?: string; settings?: Record<string, unknown> } = {}): void {
  const db = new DatabaseSync(dbPath)
  try {
    migrateDatabase(db)
    if (options.wal) db.exec('PRAGMA journal_mode = WAL;')
    db.prepare(
      `INSERT INTO topics (id, headline, neutral_summary, domain_theme, tags_json, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, has_debate, has_swarm, updated_at, category)
       VALUES ('topic-1', '本地只读议题', '用于验证只读打开', NULL, '[]', 90, 0, '', '[]', 0, 0, '2026-12-20T00:00:00.000Z', 'hot')`,
    ).run()
    if (options.version) {
      db.prepare("UPDATE schema_meta SET value = ? WHERE key = 'version'").run(options.version)
    }
    if (options.wal) db.exec('PRAGMA wal_checkpoint(TRUNCATE);')
  } finally {
    db.close()
  }
  writeFileSync(join(dirname(dbPath), 'settings.json'), JSON.stringify(options.settings ?? { agentApi: { allowWrites: false } }), 'utf8')
}

function dbError(envelope: { ok: boolean; error?: { code: string; message: string } }): { code: string; message: string } {
  expect(envelope.ok).toBe(false)
  return envelope.error as { code: string; message: string }
}

describe('R27 W2 · MCP/CLI 只读打开与明确数据库错误', () => {
  it('① 桌面运行中（WAL 有读写者）仍可只读读取', async () => {
    const dir = makeDir()
    const dbPath = join(dir, 'glassnews.db')
    seedDatabase(dbPath, { wal: true })
    const writer = new DatabaseSync(dbPath)
    try {
      writer.exec("PRAGMA journal_mode = WAL; BEGIN IMMEDIATE; INSERT INTO topics (id, headline, neutral_summary, tags_json, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, has_debate, has_swarm, updated_at, category) VALUES ('topic-w', '写入中议题', '', '[]', 80, 0, '', '[]', 0, 0, '2026-12-20T01:00:00.000Z', 'hot'); COMMIT;")
      expect(existsSync(`${dbPath}-shm`)).toBe(true)
      const core = new GlassNewsCoreService({ dataDir: dir })
      const result = await core.callTool('get_trending_topics', { limit: 5 })
      expect(result.ok).toBe(true)
      if (result.ok) {
        const topics = (result.data as { topics: Array<{ headline: string }> }).topics.map((topic) => topic.headline)
        expect(topics).toContain('本地只读议题')
        expect(topics).toContain('写入中议题')
      }
    } finally {
      writer.close()
    }
  })

  it('② 应用已关闭（无 -shm/-wal）可正常只读读取', async () => {
    const dir = makeDir()
    const dbPath = join(dir, 'glassnews.db')
    seedDatabase(dbPath, { wal: true })
    expect(existsSync(`${dbPath}-shm`)).toBe(false)
    expect(existsSync(`${dbPath}-wal`)).toBe(false)
    const core = new GlassNewsCoreService({ dataDir: dir })
    const result = await core.callTool('get_trending_topics', { limit: 5 })
    expect(result.ok).toBe(true)
    if (result.ok) expect((result.data as { count: number }).count).toBe(1)
  })

  it('③ WAL 已检查点后读取不受影响且不改变 journal 模式', async () => {
    const dir = makeDir()
    const dbPath = join(dir, 'glassnews.db')
    seedDatabase(dbPath, { wal: true })
    const core = new GlassNewsCoreService({ dataDir: dir })
    expect(existsSync(`${dbPath}-wal`)).toBe(false)
    expect(existsSync(`${dbPath}-shm`)).toBe(false)
    const result = await core.callTool('get_topic_detail', { topicId: 'topic-1' })
    expect(result.ok).toBe(true)
    if (result.ok) expect((result.data as { topic: { headline: string } }).topic.headline).toBe('本地只读议题')
    const inspect = new DatabaseSync(dbPath, { readOnly: true })
    try {
      expect(String((inspect.prepare('PRAGMA journal_mode').get() as { journal_mode?: string } | undefined)?.journal_mode)).toBe('wal')
      expect(inspect.prepare('SELECT COUNT(*) AS n FROM topics').get()).toMatchObject({ n: 1 })
    } finally {
      inspect.close()
    }
  })

  it('④ 数据库不存在时返回 DB_UNAVAILABLE 而非静默空列表', async () => {
    const dir = makeDir()
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ agentApi: { allowWrites: false } }), 'utf8')
    const core = new GlassNewsCoreService({ dataDir: dir })
    const error = dbError(await core.callTool('get_trending_topics', {}))
    expect(error.code).toBe('DB_UNAVAILABLE')
    expect(error.message).not.toContain(dir)
  })

  it('⑤ schema 版本高于支持版本时返回 SCHEMA_NEWER_THAN_SUPPORTED', async () => {
    const dir = makeDir()
    seedDatabase(join(dir, 'glassnews.db'), { version: '24' })
    const core = new GlassNewsCoreService({ dataDir: dir })
    const error = dbError(await core.callTool('get_trending_topics', {}))
    expect(error.code).toBe('SCHEMA_NEWER_THAN_SUPPORTED')
    const resource = await core.readResource('glassnews://status')
    expect(resource.ok).toBe(false)
    if (!resource.ok) expect(resource.error.code).toBe('SCHEMA_NEWER_THAN_SUPPORTED')
  })

  it('⑥ SQLITE_BUSY 时返回 DB_BUSY（不吞成空列表）', async () => {
    const dir = makeDir()
    const dbPath = join(dir, 'glassnews.db')
    seedDatabase(dbPath)
    const locker = new DatabaseSync(dbPath)
    try {
      locker.exec('BEGIN EXCLUSIVE')
      const core = new GlassNewsCoreService({ dataDir: dir, sqliteBusyTimeoutMs: 50 })
      const error = dbError(await core.callTool('get_trending_topics', {}))
      expect(error.code).toBe('DB_BUSY')
    } finally {
      locker.exec('ROLLBACK')
      locker.close()
    }
  })

  it('B-03 写连接开启 foreign_keys 级联：合并删除空议题不留孤儿子行', async () => {
    const dir = makeDir()
    const dbPath = join(dir, 'glassnews.db')
    seedDatabase(dbPath, { settings: { agentApi: { allowWrites: true } } })
    const seed = new DatabaseSync(dbPath)
    try {
      seed.exec(`
        INSERT INTO topics (id, headline, neutral_summary, tags_json, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, has_debate, has_swarm, updated_at, category)
        VALUES ('topic-dst', '目标议题', '', '[]', 50, 0, '', '[]', 0, 0, '2026-12-20T00:00:00.000Z', 'hot'),
               ('topic-src', '待合并空议题', '', '[]', 10, 0, '', '[]', 0, 0, '2026-12-20T00:00:00.000Z', 'hot');
        INSERT INTO sources (id, url, platform, region, title, excerpt, published_at, captured_at, sentiment, content_hash, raw_payload)
        VALUES ('src-1', 'https://example.org/1', 'rss', 'cn', '来源', '摘要', '2026-12-20T00:00:00.000Z', '2026-12-20T00:00:00.000Z', 'neutral', 'hash-1', '{}');
        INSERT INTO topic_sources (topic_id, source_id) VALUES ('topic-dst', 'src-1');
        INSERT INTO topic_rumor_state (topic_id, rumor_domain, auto_state, updated_at) VALUES ('topic-src', 'general', 'unverified', '2026-12-20T00:00:00.000Z');
      `)
    } finally {
      seed.close()
    }
    const core = new GlassNewsCoreService({ dataDir: dir })
    const result = await core.callTool('curate_topic_cluster', { action: 'merge', sourceTopicId: 'topic-src', targetTopicId: 'topic-dst' })
    expect(result.ok).toBe(true)
    if (result.ok) expect((result.data as { ok: boolean }).ok).toBe(true)
    const check = new DatabaseSync(dbPath)
    try {
      expect(check.prepare("SELECT COUNT(*) AS n FROM topics WHERE id = 'topic-src'").get()).toMatchObject({ n: 0 })
      expect(check.prepare("SELECT COUNT(*) AS n FROM topic_rumor_state WHERE topic_id = 'topic-src'").get()).toMatchObject({ n: 0 })
    } finally {
      check.close()
    }
  })

  it('C-12 CLI 诊断摘要不包含本机绝对路径', () => {
    const dir = makeDir()
    seedDatabase(join(dir, 'glassnews.db'))
    const core = new GlassNewsCoreService({ dataDir: dir })
    const status = core.describeCliStatus()
    expect(status.ok).toBe(true)
    expect(JSON.stringify(status)).not.toContain(dir)
    expect(JSON.stringify(status)).not.toContain('dataDir')
  })
})

describe('21-B1 · errors after schema discovery', () => {
  it.each([5, 6, 11, 14, 26])('propagates SQLite code %i through single and list queries', errcode => {
    const dir = makeDir()
    seedDatabase(join(dir, 'glassnews.db'))
    const core = new GlassNewsCoreService({ dataDir: dir })
    const code = errcode <= 6 ? 'DB_BUSY' : 'DB_UNAVAILABLE'
    for (const method of ['row', 'rows'] as const) {
      const result = core.withDb(db => {
        db.prepare = () => { throw Object.assign(new Error('query failed'), { errcode }) }
        return core[method](db, 'SELECT 1')
      })
      expect(result).toMatchObject({ ok: false, error: { code } })
    }
  })

  it('returns query failures from tools, resources and CLI after the version check', async () => {
    const dir = makeDir()
    seedDatabase(join(dir, 'glassnews.db'))
    const core = new GlassNewsCoreService({ dataDir: dir })
    const prepare = DatabaseSync.prototype.prepare
    const spy = vi.spyOn(DatabaseSync.prototype, 'prepare').mockImplementation(function (this: DatabaseSync, sql: string) {
      if (sql.includes('FROM topics')) {
        const errcode = sql.includes('COUNT(*)') ? 11 : 5
        throw Object.assign(new Error('query failed'), { errcode })
      }
      return prepare.call(this, sql)
    })
    try {
      expect(dbError(await core.callTool('get_trending_topics', {})).code).toBe('DB_BUSY')
      expect(dbError(await core.readResource('glassnews://status')).code).toBe('DB_UNAVAILABLE')
      expect(dbError(core.describeCliStatus()).code).toBe('DB_UNAVAILABLE')
    } finally {
      spy.mockRestore()
    }
  })

  it('still tolerates a missing optional table in an older schema', () => {
    const dir = makeDir()
    seedDatabase(join(dir, 'glassnews.db'))
    const core = new GlassNewsCoreService({ dataDir: dir })
    expect(core.withDb(db => core.rows(db, 'SELECT * FROM optional_old_table'))).toEqual({ ok: true, value: [] })
  })
})

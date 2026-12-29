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
import { migrateR22Discussions } from '../electron/backend/migrations/r22-schema'
import { migrateR23PolishAndCuration } from '../electron/backend/migrations/r23-schema'
import { isSafePublicCommentRssUrl } from '../electron/backend/url-safety'
import { parseFeedXml } from '../electron/backend/feed-parser'
import { dongqiudiAdapter } from '../electron/backend/sources/cn/dongqiudi'
import { sourceFromEntry, sourceFromRawItem, sourceFromRow } from '../electron/backend/source-utils'
import { saveSource } from '../electron/backend/topic-store'
import { pruneExpiredData } from '../electron/backend/storage-maintenance'
import { runDbDiagnostics } from '../electron/backend/db-diagnostics'
import { BACKUP_SCHEMA_VERSION, SUPPORTED_BACKUP_SCHEMA_VERSIONS, buildFullWorkspaceBackup, validateBackupPayload } from '../electron/backup-service'
import { getSettingsPath } from '../electron/settings-service'
import { sanitizeSettings } from '../src/settings/defaults'

const nowIso = '2026-12-18T12:00:00.000Z'

beforeEach(() => {
  stub.root = mkdtempSync(join(tmpdir(), 'gn-r22-v21-'))
  stub.available = true
})

afterEach(() => {
  closeDatabase()
  rmSync(stub.root, { recursive: true, force: true })
})

describe('R22 Wave W1 · SQLite v21 migration, external comment cache, provenance columns & Backup v4', () => {
  it('migrates v13..v20 databases to v21 idempotently without losing existing data', () => {
    for (const legacyVersion of ['13', '14', '15', '16', '17', '18', '19', '20']) {
      const db = new DatabaseSync(':memory:')
      try {
        migrateDatabase(db)
        db.exec('DROP TABLE IF EXISTS external_comment_cache;')
        db.prepare("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('version', ?)").run(legacyVersion)
        db.prepare(`
          INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
          VALUES ('t-legacy', 'Legacy topic', 'summary', '[]', 'tech', 50, 0, '', '[]', ?)
        `).run(nowIso)

        migrateDatabase(db)
        const version = (db.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get() as { value: string }).value
        expect(version, `legacy v${legacyVersion}`).toBe('25')
        const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map((r) => r.name)
        expect(tables).toContain('external_comment_cache')
        const sourceColumns = (db.prepare('PRAGMA table_info(sources)').all() as Array<{ name: string }>).map((r) => r.name)
        expect(sourceColumns).toEqual(expect.arrayContaining(['external_item_id', 'comment_rss_url']))
        const topic = db.prepare('SELECT headline FROM topics WHERE id = ?').get('t-legacy') as { headline: string }
        expect(topic.headline).toBe('Legacy topic')

        // Idempotent re-run
        migrateDatabase(db)
        migrateR22Discussions(db)
        migrateR23PolishAndCuration(db)
        migrateDatabase(db)
        expect((db.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get() as { value: string }).value).toBe('25')
      } finally {
        db.close()
      }
    }
  })

  it('creates the r22 comment cache indexes and diagnostics statistics', () => {
    const db = new DatabaseSync(':memory:')
    try {
      migrateDatabase(db)
      const indexes = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all() as Array<{ name: string }>).map((r) => r.name)
      expect(indexes).toEqual(expect.arrayContaining([
        'idx_external_comment_cache_expires',
        'idx_external_comment_cache_scope',
        'idx_external_comment_cache_fetched',
      ]))
      const insert = db.prepare(
        'INSERT INTO external_comment_cache (cache_key, scope_kind, target_id, payload_json, comment_count, fetched_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      insert.run('article:example', 'article', 'https://example.com/a', '{"comments":[]}', 0, nowIso, '2099-01-01T00:00:00.000Z')
      insert.run('topic:t-1', 'topic', 't-1', '{"comments":[]}', 0, nowIso, '2020-01-01T00:00:00.000Z')
      const report = runDbDiagnostics(db)
      expect(report.schemaVersion).toBe(25)
      expect(report.commentCache).toEqual({ rows: 2, expired: 1 })
    } finally {
      db.close()
    }
  })

  it('validates public comment RSS URLs and extracts wfw:commentRss / comments safely', () => {
    expect(isSafePublicCommentRssUrl('https://example.com/post/comments/feed')).toBe(true)
    expect(isSafePublicCommentRssUrl('http://example.com/post/comments/feed')).toBe(true)
    for (const unsafe of [
      'http://127.0.0.1/c.xml',
      'http://localhost/c.xml',
      'http://169.254.169.254/latest/meta-data',
      'http://192.168.1.10/c.xml',
      'http://10.0.0.2/c.xml',
      'https://[fe80::1]/c.xml',
      'https://user:pass@example.com/c.xml',
      'javascript:alert(1)',
      'data:text/plain,hi',
      'file:///etc/passwd',
      'not a url',
    ]) {
      expect(isSafePublicCommentRssUrl(unsafe), unsafe).toBe(false)
    }

    const rss = `<?xml version="1.0"?><rss version="2.0" xmlns:wfw="http://wellformedweb.org/CommentAPI/" xmlns:slash="http://purl.org/rss/1.0/modules/slash/"><channel>
      <item>
        <title>带 wfw 评论源的文章</title>
        <link>https://example.com/post-1</link>
        <guid>g-1</guid>
        <description>导语一</description>
        <pubDate>Mon, 15 Dec 2026 08:00:00 GMT</pubDate>
        <wfw:commentRss>https://example.com/post-1/comments/feed</wfw:commentRss>
        <slash:comments>12</slash:comments>
      </item>
      <item>
        <title>带标准 comments 的文章</title>
        <link>https://example.com/post-2</link>
        <guid>g-2</guid>
        <description>导语二</description>
        <comments>https://example.com/post-2/comments</comments>
      </item>
      <item>
        <title>恶意内网评论源</title>
        <link>https://example.com/post-3</link>
        <guid>g-3</guid>
        <description>导语三</description>
        <wfw:commentRss>http://169.254.169.254/latest/meta-data</wfw:commentRss>
      </item>
      <item>
        <title>仅有 slash 计数</title>
        <link>https://example.com/post-4</link>
        <guid>g-4</guid>
        <description>导语四</description>
        <slash:comments>7</slash:comments>
      </item>
    </channel></rss>`
    const entries = parseFeedXml(rss)
    expect(entries).toHaveLength(4)
    expect(entries[0]?.commentRssUrl).toBe('https://example.com/post-1/comments/feed')
    expect(entries[1]?.commentRssUrl).toBe('https://example.com/post-2/comments')
    expect(entries[2]?.commentRssUrl).toBeUndefined()
    expect(entries[3]?.commentRssUrl).toBeUndefined()

    const source = sourceFromEntry(entries[0]!, 'https://example.com/feed', nowIso)
    expect(source.commentRssUrl).toBe('https://example.com/post-1/comments/feed')
  })

  it('maps dongqiudi external ids and passes externalItemId through sourceFromRawItem', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          articles: [
            { id: 1001, title: '足球比赛', share: 'https://www.dongqiudi.com/article/42', description: '摘要', published_at: '2026-12-14 09:00:00' },
            { title: '无编号消息', share: 'https://www.dongqiudi.com/article/43', published_at: '2026-12-14 10:00:00' },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } },
      ),
    )
    const items = await dongqiudiAdapter.fetchItems({ fetchImpl, retries: 0, now: new Date(nowIso) })
    expect(items).toHaveLength(2)
    expect(items[0]?.externalId).toBe('1001')
    expect(items[1]?.externalId).toBeUndefined()

    const source = sourceFromRawItem(items[0]!, 'dongqiudi', 'cn', 'cn-direct', 'sports', nowIso)
    expect(source.externalItemId).toBe('1001')
  })

  it('persists external_item_id and comment_rss_url through saveSource with COALESCE preservation', () => {
    const db = getDatabase()
    const source = sourceFromEntry(
      {
        id: 'guid-r22',
        title: 'R22 评论源持久化',
        excerpt: '导语',
        url: 'https://example.com/r22-post',
        commentRssUrl: 'https://example.com/r22-post/comments/feed',
        publishedAt: '2026-12-18T08:00:00.000Z',
      },
      'https://example.com/feed',
      nowIso,
    )
    source.externalItemId = 'ext-42'
    const first = saveSource(source, { id: 'guid-r22' })
    expect(first.inserted).toBe(true)
    const row = db.prepare('SELECT external_item_id, comment_rss_url FROM sources WHERE id = ?').get(first.sourceId) as { external_item_id: string; comment_rss_url: string }
    expect(row.external_item_id).toBe('ext-42')
    expect(row.comment_rss_url).toBe('https://example.com/r22-post/comments/feed')

    const mapped = sourceFromRow(db.prepare('SELECT * FROM sources WHERE id = ?').get(first.sourceId) as Record<string, unknown>)
    expect(mapped.externalItemId).toBe('ext-42')
    expect(mapped.commentRssUrl).toBe('https://example.com/r22-post/comments/feed')

    // 后续更新不带这两个字段时必须保留旧值
    const updated = saveSource({ ...source, externalItemId: undefined, commentRssUrl: undefined, excerpt: '更新后的导语' }, { id: 'guid-r22' })
    expect(updated.changed).toBe(true)
    const kept = db.prepare('SELECT external_item_id, comment_rss_url, excerpt FROM sources WHERE id = ?').get(first.sourceId) as { external_item_id: string; comment_rss_url: string; excerpt: string }
    expect(kept.external_item_id).toBe('ext-42')
    expect(kept.comment_rss_url).toBe('https://example.com/r22-post/comments/feed')
    expect(kept.excerpt).toBe('更新后的导语')
  })

  it('prunes expired external comment cache and enforces the 1,500 LRU cap', () => {
    const db = new DatabaseSync(':memory:')
    try {
      migrateDatabase(db)
      const insert = db.prepare(
        'INSERT INTO external_comment_cache (cache_key, scope_kind, target_id, payload_json, comment_count, fetched_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      const base = Date.UTC(2026, 11, 18, 10, 0, 0)
      for (let i = 0; i < 1600; i += 1) {
        const ts = new Date(base + i * 1000).toISOString()
        insert.run(`valid-${i}`, 'article', `https://example.com/${i}`, '{}', 0, ts, '2099-01-01T00:00:00.000Z')
      }
      insert.run('expired-a', 'article', 'https://example.com/expired-a', '{}', 0, new Date(base + 999_000).toISOString(), '2020-01-01T00:00:00.000Z')
      insert.run('expired-b', 'topic', 'topic-expired', '{}', 0, new Date(base + 999_500).toISOString(), '2020-01-02T00:00:00.000Z')

      const result = pruneExpiredData(30, { db, nowMs: Date.parse(nowIso) })
      expect(result.deletedExternalCommentCache).toBe(102)
      const count = Number((db.prepare('SELECT COUNT(*) AS n FROM external_comment_cache').get() as { n: number }).n)
      expect(count).toBe(1500)
      expect(db.prepare('SELECT cache_key FROM external_comment_cache WHERE cache_key IN (?, ?)').all('expired-a', 'expired-b')).toEqual([])
      expect(db.prepare('SELECT cache_key FROM external_comment_cache WHERE cache_key = ?').get('valid-0')).toBeUndefined()
      expect(db.prepare('SELECT cache_key FROM external_comment_cache WHERE cache_key = ?').get('valid-1599')).toBeTruthy()

      // retentionDays = 0（永久）仍执行容量与 TTL 清理
      insert.run('expired-c', 'article', 'https://example.com/expired-c', '{}', 0, nowIso, '2020-01-03T00:00:00.000Z')
      const zero = pruneExpiredData(0, { db, nowMs: Date.parse(nowIso) })
      expect(zero.deletedExternalCommentCache).toBe(1)
      expect((db.prepare('SELECT COUNT(*) AS n FROM external_comment_cache').get() as { n: number }).n).toBe(1500)
    } finally {
      db.close()
    }
  })

  it('keeps Backup v4 compatible and never exports external_comment_cache', () => {
    expect(BACKUP_SCHEMA_VERSION).toBe(4)
    expect(SUPPORTED_BACKUP_SCHEMA_VERSIONS).toEqual([1, 2, 3, 4])
    writeFileSync(getSettingsPath(), JSON.stringify({ version: 1 }), 'utf8')

    const db = new DatabaseSync(join(stub.root, 'glassnews.db'))
    try {
      migrateDatabase(db)
      db.prepare(
        'INSERT INTO external_comment_cache (cache_key, scope_kind, target_id, payload_json, comment_count, fetched_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ).run('article:leak', 'article', 'https://example.com/leak', '{"marker":"comment-cache-should-not-export"}', 3, nowIso, '2099-01-01T00:00:00.000Z')

      const backup = buildFullWorkspaceBackup(db)
      expect(backup.schemaVersion).toBe(4)
      const exportedJson = JSON.stringify(backup)
      expect(exportedJson).not.toContain('external_comment_cache')
      expect(exportedJson).not.toContain('article:leak')
      expect(exportedJson).not.toContain('comment-cache-should-not-export')
      expect(validateBackupPayload(backup).ok).toBe(true)
    } finally {
      db.close()
    }
  })

  it('sanitizes R22 settings optional fields with defaults and clamps', () => {
    const defaults = sanitizeSettings({ version: 1 })
    expect(defaults.byok.commentSynthesisTokenBudget).toBe(4000)
    expect(sanitizeSettings({ version: 1, byok: { commentSynthesisTokenBudget: 8000 } }).byok.commentSynthesisTokenBudget).toBe(8000)
    expect(sanitizeSettings({ version: 1, byok: { commentSynthesisTokenBudget: 999999 } }).byok.commentSynthesisTokenBudget).toBe(32000)
    expect(sanitizeSettings({ version: 1, byok: { commentSynthesisTokenBudget: 1 } }).byok.commentSynthesisTokenBudget).toBe(1000)
    expect(sanitizeSettings({ version: 1, byok: { commentSynthesisTokenBudget: Number.NaN } }).byok.commentSynthesisTokenBudget).toBe(4000)
  })
})

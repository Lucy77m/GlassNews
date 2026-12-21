import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'

const fixture = vi.hoisted(() => ({ root: '' }))
vi.mock('electron', () => ({
  app: { getPath: () => fixture.root, getVersion: () => '0.1.1', getLocale: () => 'en-US' },
  safeStorage: { isEncryptionAvailable: () => false },
}))

import { migrateDatabase } from '../../electron/backend/database'
import { pruneExpiredData } from '../../electron/backend/storage-maintenance'
import { upsertSearchDoc } from '../../electron/backend/search-index'
import { restoreFullWorkspaceBackupPayload } from '../../electron/backup-import'
import { createAutoBackupRunner, listAutoBackupFiles } from '../../electron/auto-backup-service'
import { createDomainLimiter } from '../../electron/stability/domain-limit'
import { createPeriodicExpirySweep } from '../../electron/stability/expiring-map'
import { GlassNewsCoreService } from '../../electron/mcp/core-service'
import { AGENT_WEBHOOK_PUSH_COOLDOWN_MS } from '../../src/contracts/webhook-push'
import { computeSyncCooldownUntil } from '../../src/core/sync-backoff-pure'

const now = Date.parse('2026-12-18T12:00:00.000Z')
const stamp = new Date(now).toISOString()
const future = new Date(now + 86_400_000).toISOString()
const activeDbs: DatabaseSync[] = []
const tempRoots: string[] = []

function createFixture() {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'glassnews-r30-p3-'))
  fixture.root = root
  tempRoots.push(root)
  return root
}

function database() {
  const db = new DatabaseSync(':memory:')
  activeDbs.push(db)
  db.exec('PRAGMA foreign_keys = ON')
  db.function('gn_casefold', { deterministic: true, directOnly: true }, (v) => String(v).toLowerCase())
  migrateDatabase(db)
  return db
}

afterEach(() => {
  vi.restoreAllMocks()
  for (const db of activeDbs.splice(0)) db.close()
  for (const root of tempRoots.splice(0)) {
    if (!existsSync(root)) continue
    const resolved = realpathSync(root)
    if (dirname(resolved) !== realpathSync(tmpdir()) || !basename(resolved).startsWith('glassnews-r30-p3-')) {
      throw Error('Unexpected fixture directory')
    }
    rmSync(resolved, { recursive: true, force: true })
  }
})

describe('R30 sync and P3 acceptance on normal data only', () => {
  it('retains the W4 schedule while maintenance remains independent', () => {
    expect([2, 3, 4, 5, 15].map((n) => computeSyncCooldownUntil(n, now))).toEqual([
      null, '2026-12-18T12:15:00.000Z', '2026-12-18T12:30:00.000Z', '2026-12-18T13:00:00.000Z',
      '2026-12-18T13:00:00.000Z',
    ])
  })

  it('idempotently installs all three indexes on an existing v24 database and uses each plan', () => {
    const db = database()
    db.exec('DROP INDEX idx_external_comment_cache_target; DROP INDEX idx_search_index_docs_url; DROP INDEX idx_search_index_docs_entity;')
    const version = () => db.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get()?.value
    expect(version()).toBe('24')
    for (let i = 0; i < 2; i += 1) migrateDatabase(db)
    for (const [table, column, index] of [
      ['external_comment_cache', 'target_id', 'idx_external_comment_cache_target'],
      ['search_index_docs', 'url', 'idx_search_index_docs_url'],
      ['search_index_docs', 'entity_id', 'idx_search_index_docs_entity'],
    ] as const) {
      const info = db.prepare(`PRAGMA index_info(${index})`).all()
      expect(info.map((row) => row.name)).toEqual([column])
      const plan = db.prepare(`EXPLAIN QUERY PLAN SELECT * FROM ${table} WHERE ${column} = ?`).all('fixture')
      expect(plan.map((row) => row.detail).join(' ')).toContain(index)
    }
    expect(version()).toBe('24')
    expect(db.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok')
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
  })

  it('prunes metadata and matching FTS row only when each owning record is actually gone', () => {
    const dir = createFixture()
    const db = database()
    const link = 'https://news.example.test/kept'
    const fileLink = 'https://news.example.test/mirrored'
    const removedLink = 'https://news.example.test/removed'
    db.prepare('INSERT INTO workspace_state(id,payload,updated_at) VALUES(1,?,?)').run(
      JSON.stringify({ savedArticles: [{ url: link }] }), stamp,
    )
    writeFileSync(join(dir, 'workspace.json'), JSON.stringify({ savedArticles: [{ url: fileLink }] }))
    db.prepare(`INSERT INTO article_highlights(id,article_url,normalized_url,article_title,platform,block_index,start_offset,
      end_offset,quote_text,prefix_text,suffix_text,color,created_at,updated_at)
      VALUES('keep-highlight',?,?, 'Title','rss',0,0,3,'abc','','','amber',?,?)`).run(link, link, stamp, stamp)
    db.prepare("INSERT INTO topic_dossiers(id,title,angle_note,target_platform,status,tags_json,draft_markdown,created_at,updated_at) VALUES('keep-dossier','Title','','wechat','inbox','[]','',?,?)").run(stamp, stamp)
    db.prepare("INSERT INTO local_imported_docs(id,doc_url,file_name,format,title,blocks_json,plain_text,byte_size,created_at,updated_at) VALUES('keep-local','local-doc://keep-local','keep.md','md','Title','[]','test',4,?,?)").run(stamp, stamp)
    const putComment = db.prepare("INSERT INTO external_comment_cache(cache_key,scope_kind,target_id,payload_json,fetched_at,expires_at) VALUES(?,'article',?,'{}',?,?)")
    putComment.run('keep-comments', link, stamp, future)
    putComment.run('old-comments', link, stamp, stamp)
    const kept = ['highlight:keep-highlight', 'dossier:keep-dossier', 'comment:keep-comments', 'local_doc:keep-local', `saved:${link}`, `saved:${fileLink}`]
    const orphans = ['highlight:old-highlight', 'dossier:old-dossier', 'comment:old-comments', 'local_doc:old-local', `saved:${removedLink}`]
    for (const docId of [...kept, ...orphans]) {
      const sep = docId.indexOf(':')
      const kind = docId.slice(0, sep) as 'highlight' | 'dossier' | 'comment' | 'local_doc' | 'saved'
      upsertSearchDoc({ docId, kind, entityId: kind === 'comment' ? link : docId.slice(sep + 1), title: 'fixture text' }, db)
    }
    const projections = () => db.prepare('SELECT doc_id FROM search_index_docs ORDER BY doc_id').all().map((row) => row.doc_id)
    const options = { nowMs: now, userDataDir: dir, dbPath: join(dir, 'glassnews.db'), db }
    pruneExpiredData(30, { ...options, preview: true })
    expect(projections()).toEqual([...kept, ...orphans].sort())
    const result = pruneExpiredData(30, options)
    expect(result.deletedExternalCommentCache).toBe(1)
    expect(projections()).toEqual([...kept].sort())
    expect(db.prepare('SELECT doc_id FROM search_index_fts ORDER BY doc_id').all().map((row) => row.doc_id)).toEqual([...kept].sort())
    expect(db.prepare('SELECT cache_key FROM external_comment_cache').get()?.cache_key).toBe('keep-comments')
  })

  it.each([1, 2, 3])('retains locally recorded links for the exact URL on v%i import, not similar titles or reused IDs', (schemaVersion) => {
    createFixture()
    const db = database()
    const realFeed = 'https://news.example.test/edition-a'
    const otherFeed = 'https://news.example.test/edition-b'
    const restoredFeed = 'https://news.example.test/replacement'
    db.prepare("INSERT INTO feeds(id,url,title) VALUES('a',?,'Common label'),('b',?,'Common label')").run(realFeed, otherFeed)
    const createSource = db.prepare(`INSERT INTO sources(id,url,platform,region,title,excerpt,published_at,captured_at,
      sentiment,content_hash,raw_payload) VALUES(?,?,'rss','cn',?,'',?,?,'neutral',?,'{}')`)
    createSource.run('s1', 'https://news.example.test/a', 'A published', stamp, stamp, 's1hash')
    createSource.run('s2', 'https://news.example.test/b', 'B published', stamp, stamp, 's2hash')
    db.exec("INSERT INTO feed_sources(feed_id,source_id) VALUES('a','s1'),('b','s2');")
    const payload = {
      format: 'glassnews-backup',
      schemaVersion,
      data: {
        feeds: [
          { id: 'new-a', url: realFeed, title: 'New updated label' },
          { id: 'b', url: restoredFeed, title: 'Common label' },
        ],
        settings: null, workspace: null, debateRuns: [], githubTrackedRepos: [], githubRepoSnapshots: [], readItems: [],
        articleHighlights: [], readingProgress: [], dailyBriefings: [], swarmRuns: [], swarmInterviews: [],
      },
    }
    const restored = restoreFullWorkspaceBackupPayload(payload, { dbInstance: db })
    expect(restored).toMatchObject({ ok: true })
    expect(db.prepare('SELECT * FROM feed_sources ORDER BY feed_id').all()).toEqual([{ feed_id: 'new-a', source_id: 's1' }])
    expect(db.prepare('SELECT count(*) AS n FROM sources').get()?.n).toBe(2)
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
  })

  it('releases both failed and successful automatic backup ticks and does not hide a metadata write error', async () => {
    const dir = createFixture()
    let canRead = false
    const build = vi.fn(() => ({ schemaVersion: 4, data: { settings: null } }))
    const noteWriteFailure = vi.fn()
    const runner = createAutoBackupRunner({
      dir, buildBackup: build, nowMs: () => now,
      readSettings: () => {
        if (!canRead) throw Error('fixture storage unavailable')
        return { backup: { autoBackup: { enabled: true } } }
      },
      writeSettings: () => { throw Error('fixture settings write failed') },
      onLastRunWriteError: noteWriteFailure,
    })
    const unavailable = runner()
    expect(runner()).toBe(unavailable)
    await expect(unavailable).rejects.toThrow('fixture storage unavailable')
    canRead = true
    const due = runner()
    expect(runner()).toBe(due)
    expect(await due).toMatchObject({ ran: true })
    expect(build).toHaveBeenCalledTimes(1)
    expect(noteWriteFailure).toHaveBeenCalledTimes(1)
    expect(listAutoBackupFiles(dir)).toHaveLength(1)
    expect(await runner()).toMatchObject({ ran: false, reason: 'not_due' })
  })

  it('retains all active cooldowns, removes only expired history on the next sweep, and keeps real server wait', async () => {
    const window = new Map([['first', 150], ['second', 350]])
    const sweep = createPeriodicExpirySweep(window, (until) => until, 100)
    sweep(100)
    expect([...window.keys()]).toEqual(['first', 'second'])
    sweep(200)
    expect([...window.keys()]).toEqual(['second'])
    sweep(340)
    expect([...window.keys()]).toEqual(['second'])
    sweep(450)
    expect(window.size).toBe(0)

    let clock = now
    vi.spyOn(Date, 'now').mockImplementation(() => clock)
    const transport = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '40' } }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
    const fetch = createDomainLimiter()(transport)
    const url = 'https://feeds.example.test/news'
    expect((await fetch(url)).status).toBe(429)
    clock += 39_999
    expect((await fetch(url)).status).toBe(429)
    expect(transport).toHaveBeenCalledTimes(1)
    clock += 1
    expect((await fetch(url)).status).toBe(200)
    expect(transport).toHaveBeenCalledTimes(2)
  })

  it('the MCP service forgets idle channel entries but does not reset active ones', () => {
    const dir = createFixture()
    let clock = now
    const service = new GlassNewsCoreService({ dataDir: dir, now: () => clock })
    service.webhookPushAt.set('inactive-channel', now)
    const expiry = AGENT_WEBHOOK_PUSH_COOLDOWN_MS
    clock += expiry - 1
    expect(service.webhookPushAt.has('inactive-channel')).toBe(true)
    service.webhookPushAt.set('current-channel', clock)
    clock += 1
    expect([...service.webhookPushAt.entries()]).toEqual([['current-channel', now + expiry - 1]])
  })
})

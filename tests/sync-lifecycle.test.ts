import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createBackgroundSync } from '../electron/background-sync'
import { closeDatabase, getDatabase } from '../electron/backend/database'
import { cacheArticlesOfflineBatch } from '../electron/backend/offline-media'
import { querySearchIndex } from '../electron/backend/search-index'
import { syncBackendAdapter, syncBackendAll, syncBackendFeed } from '../electron/backend/sync-engine'
import { buildFullWorkspaceBackup, restoreFullWorkspaceBackupPayload } from '../electron/backup-service'
import { registerBackendIpc } from '../electron/ipc/backend-ipc'
import type { MainIpcContext } from '../electron/ipc/types'
import type { MainLogger } from '../electron/logger'
import { writeStoredSettings, readStoredSettings } from '../electron/settings-service'
import { AUTO_BACKUP_DIR_NAME, listAutoBackupFiles } from '../electron/auto-backup-service'

const mocks = vi.hoisted(() => ({
  getPath: vi.fn(),
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
}))
vi.mock('electron', () => ({
  app: { getPath: mocks.getPath, getVersion: () => '0.1.0' },
  dialog: {},
  safeStorage: { isEncryptionAvailable: () => false },
  ipcMain: { handle: (channel: string, handler: (...args: unknown[]) => unknown) => mocks.handlers.set(channel, handler) },
}))

const feedUrl = 'https://example.org/lifecycle-feed'
const rss = (title: string) => new Response(
  `<rss><channel><item><title>${title}</title><link>https://example.org/article</link></item></channel></rss>`,
)
const json = (title: string) => new Response(JSON.stringify({
  data: { realtime: [{ word: title, num: 12345 }] },
}), { headers: { 'content-type': 'application/json' } })

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => { resolve = done })
  return { promise, resolve }
}

function holdFetch(respond: () => Response, expected = 1) {
  const ready = deferred()
  const gate = deferred()
  const fetch = vi.fn(async () => {
    if (fetch.mock.calls.length === expected) ready.resolve()
    await gate.promise
    return respond()
  })
  return { fetch, started: ready.promise, send: gate.resolve }
}

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'glassnews-sync-lifecycle-'))
  mocks.getPath.mockReset().mockReturnValue(dir)
  mocks.handlers.clear()
})
afterEach(() => {
  closeDatabase()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.useRealTimers()
  rmSync(dir, { recursive: true, force: true })
})

it('drains failed in-flight feeds without reopening SQLite or starting any queued sources after close', async () => {
  const request = holdFetch(() => new Response('offline', { status: 503 }), 6)
  const original = getDatabase()
  const sync = syncBackendAll({
    enabledAdapterIds: [], customRssUrls: Array.from({ length: 8 }, (_, i) => feedUrl + i),
    fetchImpl: request.fetch, retries: 0,
  })
  await request.started
  closeDatabase()
  mocks.getPath.mockClear()
  request.send()
  await expect(sync).resolves.toMatchObject({ ok: false, totalImported: 0, clusters: 0 })
  expect(request.fetch).toHaveBeenCalledTimes(6)
  expect(original.isOpen).toBe(false)
  expect(mocks.getPath).not.toHaveBeenCalled()
})

it('does not persist stale feed or adapter successes after restore and allows new syncs on the same sources', async () => {
  const db = getDatabase()
  const backup = buildFullWorkspaceBackup()
  const oldFeed = holdFetch(() => rss('旧请求源内容'))
  const oldAdapter = holdFetch(() => json('旧请求微博内容'))
  const feedRun = syncBackendFeed(feedUrl, undefined, { fetchImpl: oldFeed.fetch, retries: 0 })
  const adapterRun = syncBackendAdapter('weibo', { fetchImpl: oldAdapter.fetch, retries: 0 })
  await Promise.all([oldFeed.started, oldAdapter.started])
  expect(restoreFullWorkspaceBackupPayload(backup).ok).toBe(true)
  expect(getDatabase() === db).toBe(true)

  const freshFeed = await syncBackendFeed(feedUrl, undefined, { fetchImpl: async () => rss('恢复后成功获取的内容') })
  const freshAdapter = await syncBackendAdapter('weibo', { fetchImpl: async () => json('恢复后成功获取的微博内容') })
  expect(freshFeed).toMatchObject({ ok: true, imported: 1 })
  expect(freshAdapter).toMatchObject({ ok: true, imported: 1 })

  oldFeed.send()
  oldAdapter.send()
  for (const result of await Promise.all([feedRun, adapterRun])) {
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('已取消') })
  }
  expect(db.prepare('SELECT title FROM sources ORDER BY title').all().map((row) => row.title)).toEqual([
    '恢复后成功获取的内容', '恢复后成功获取的微博内容',
  ])
})

it('keeps reporting unexpected SQLite errors on a live workspace', async () => {
  getDatabase().exec(`CREATE TRIGGER force_test_sync_error BEFORE UPDATE OF consecutive_failures ON feeds
    BEGIN SELECT RAISE(ABORT, 'test sync write error'); END;`)
  await expect(syncBackendFeed(feedUrl, undefined, { fetchImpl: async () => rss('未持久化文章') }))
    .rejects.toThrow('test sync write error')
})

it('opens an expired Ctrl+K article by URL without a channel, fetching, or updating the cache/index', async () => {
  const ctx = { isQuitting: false, backupRestoreInFlight: false }
  registerBackendIpc(ctx as MainIpcContext)
  const read = mocks.handlers.get('backend:read-article')!
  const url = 'https://example.org/old-article'
  const body = '孤立正文测试，即便新闻早已不在榜上，也能通过全文搜索直接打开缓存副本。'.repeat(15)
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
    new Response(`<html><body><article><p>${body}</p></article></body></html>`))
  await expect(read(null, { url })).resolves.toMatchObject({ status: 'ok', plainText: body })
  const db = getDatabase()
  const [hit] = querySearchIndex({ query: '孤立正文', scope: 'articles' }, db).hits
  expect(hit.url).toBe(url)
  expect(hit.platform).toBeUndefined()
  fetch.mockClear()

  const stale = new Date(Date.now() - 48 * 3600_000).toISOString()
  db.prepare('UPDATE article_cache SET fetched_at=? WHERE url=?').run(stale, url)
  const changes = () => db.prepare('SELECT total_changes() AS n').get()?.n
  const baseline = changes()
  await expect(read(null, { url: hit.url, cacheOnly: true, forceRefresh: true })).resolves.toMatchObject({
    status: 'ok', plainText: body, blocks: [], fetchedAt: stale,
  })
  await expect(read(null, { url: 'https://example.org/missing', cacheOnly: true })).resolves.toMatchObject({
    status: 'failed', plainText: '', error: expect.stringContaining('缓存'),
  })
  expect(fetch).not.toHaveBeenCalled()
  expect(changes()).toBe(baseline)
})

it('indexes offline batch articles for Ctrl+K without first opening them in the reader', async () => {
  const db = getDatabase()
  const url = 'https://example.org/archive'
  const body = '离线批量保存的新闻也应直接出现在全文搜索中。'.repeat(20)
  const fetcher = vi.fn(async () => new Response(`<html><body><article><p>${body}</p></article></body></html>`))
  const [saved] = await cacheArticlesOfflineBatch([{ url }], { fetcher })
  expect(saved.pinned).toBe(true)
  expect(querySearchIndex({ query: '离线批量', scope: 'articles' }, db).hits)
    .toMatchObject([{ kind: 'article', url }])
  expect(fetcher).toHaveBeenCalledOnce()
})

it('does not rebuild search or dispatch post-sync alerts from a manual IPC after close', async () => {
  const request = holdFetch(() => rss('退出后收到的内容'))
  vi.spyOn(globalThis, 'fetch').mockImplementation(request.fetch)
  const alerts = vi.fn()
  const ctx = { isQuitting: false, backupRestoreInFlight: false, runPostSyncAlertCheck: alerts }
  registerBackendIpc(ctx as unknown as MainIpcContext)
  const sync = mocks.handlers.get('backend:sync-all')!(null, {
    enabledAdapterIds: [], customRssUrls: [feedUrl], retries: 0,
  })
  await request.started
  ctx.isQuitting = true
  closeDatabase()
  mocks.getPath.mockClear()
  request.send()
  await expect(sync).resolves.toMatchObject({ ok: false })
  expect(alerts).not.toHaveBeenCalled()
  expect(mocks.getPath).not.toHaveBeenCalled()
})

it('does not run background maintenance, reopen the database, or log a sync failure after dispose', async () => {
  await writeStoredSettings({ sources: { enabledAdapters: {}, customRssUrls: [feedUrl] } })
  const request = holdFetch(() => rss('后台任务退出后收到的内容'))
  vi.spyOn(globalThis, 'fetch').mockImplementation(request.fetch)
  const info = vi.fn()
  const warn = vi.fn()
  const background = createBackgroundSync({
    mainWindow: null, backupRestoreInFlight: false, isQuitting: false,
    logger: { info, warn } as unknown as MainLogger,
  })
  const run = background.triggerBackgroundSync('interval')
  await request.started
  background.dispose()
  closeDatabase()
  mocks.getPath.mockClear()
  request.send()
  await run
  expect(background.inFlight).toBe(false)
  expect(info).not.toHaveBeenCalled()
  expect(warn).not.toHaveBeenCalled()
  expect(mocks.getPath).not.toHaveBeenCalled()
})

it.each(['close', 'restore'] as const)('does not save pending offline images, pin articles or restart the batch after %s', async (action) => {
  const db = getDatabase()
  const mediaDir = join(dir, 'offline-media')
  const request = holdFetch(() => new Response(new Uint8Array([137, 80, 78, 71]), {
    headers: { 'content-type': 'image/png' },
  }))
  const articleUrls = [1, 2].map((i) => {
    const url = 'https://example.org/saved-article-' + i
    const img = 'https://example.org/inline-' + i + '.png'
    db.prepare(`INSERT INTO article_cache
      (url_hash, url, title, blocks_json, plain_text, status, fetched_at)
      VALUES (?, ?, '离线图片测试', ?, '本地正文', 'ok', ?)`).run(
      'media-test-' + i, url, JSON.stringify([{ type: 'image', originalUrl: img }]), new Date().toISOString(),
    )
    return { url }
  })

  const saving = cacheArticlesOfflineBatch(articleUrls, {
    db, fetcher: request.fetch, offlineMediaDir: mediaDir,
  })
  await request.started
  if (action === 'close') closeDatabase()
  else expect(restoreFullWorkspaceBackupPayload(buildFullWorkspaceBackup()).ok).toBe(true)
  mocks.getPath.mockClear()
  request.send()

  await expect(saving).resolves.toEqual([
    expect.objectContaining({ ok: false, pinned: false, error: expect.stringContaining('已取消') }),
  ])
  expect(request.fetch).toHaveBeenCalledTimes(1)
  expect(mocks.getPath).not.toHaveBeenCalled()
  expect(readdirSync(mediaDir)).toEqual([])
  const latest = action === 'close' ? getDatabase() : db
  expect(latest.prepare('SELECT COUNT(*) AS n FROM article_cache WHERE offline_pinned=1').get()?.n).toBe(0)
})

it('R24 W2 runs a due Backup v4 from the production scheduler on SQLite v23', async () => {
  vi.stubEnv('VITEST', '')
  vi.stubEnv('NODE_ENV', 'development')
  const db = getDatabase()
  expect(db.prepare("SELECT value FROM schema_meta WHERE key='version'").get()?.value).toBe('25')
  db.prepare("INSERT INTO feeds(id,url,title,enabled) VALUES('auto-feed','https://example.org/auto.xml','Auto backup',1)").run()
  await writeStoredSettings({
    sources: { refreshIntervalMin: 0 },
    backup: { autoBackup: { enabled: true, cadence: 'daily', keepCount: 3 } },
  })
  const background = createBackgroundSync({
    mainWindow: null, backupRestoreInFlight: false, isQuitting: false, logger: null,
  })
  try {
    background.configureBackgroundSyncScheduler({
      sources: { refreshIntervalMin: 0 },
      backup: { autoBackup: { enabled: true, cadence: 'daily', keepCount: 3 } },
    })
    await vi.waitFor(() => {
      expect(listAutoBackupFiles(join(dir, AUTO_BACKUP_DIR_NAME))).toHaveLength(1)
    })
    await vi.waitFor(() => {
      const settings = readStoredSettings() as { backup?: { autoBackup?: { lastRunAt?: string } } }
      expect(settings.backup?.autoBackup?.lastRunAt).toBeTruthy()
    })
    const name = listAutoBackupFiles(join(dir, AUTO_BACKUP_DIR_NAME))[0]!
    const payload = JSON.parse(readFileSync(join(dir, AUTO_BACKUP_DIR_NAME, name), 'utf8')) as {
      schemaVersion: number
      data: { feeds: Array<{ id: string }> }
    }
    expect(payload.schemaVersion).toBe(4)
    expect(payload.data.feeds.map((feed) => feed.id)).toContain('auto-feed')
    expect(JSON.stringify(payload)).not.toMatch(/stability_events|health_snapshots|reading_history/)
  } finally {
    background.dispose()
  }
})

it('uses the persisted low load setting in full sync and pauses automatic briefing prefetch', async () => {
  const settings = { desktop: { lowLoadMode: true }, briefing: { autoOfflineOnGenerate: true } }
  await writeStoredSettings(settings)
  const request = holdFetch(() => new Response('offline', { status: 503 }), 3)
  const sync = syncBackendAll({
    enabledAdapterIds: [], customRssUrls: Array.from({ length: 8 }, (_, i) => feedUrl + i),
    fetchImpl: request.fetch, retries: 0,
  })
  await request.started
  await new Promise<void>(resolve => setImmediate(resolve))
  const started = request.fetch.mock.calls.length
  request.send()
  await sync
  expect(started).toBe(3)
  expect(request.fetch).toHaveBeenCalledTimes(8)

  const alerts = await import('../electron/backend/alerts')
  const briefing = await import('../electron/backend/briefing')
  vi.spyOn(alerts, 'evaluatePostSyncAlerts').mockReturnValue({
    batch: null, shouldNotifyDesktop: false, generatedBriefingDateKey: '2026-12-26',
  })
  const lookup = vi.spyOn(briefing, 'getDailyBriefing').mockReturnValue(null)
  const background = createBackgroundSync({ mainWindow: null, logger: null, backupRestoreInFlight: false, isQuitting: false })
  try {
    background.runPostSyncAlertCheck(settings)
    expect(lookup).not.toHaveBeenCalled()
    background.runPostSyncAlertCheck({ ...settings, desktop: { lowLoadMode: false } })
    expect(lookup).toHaveBeenCalledOnce()
  } finally { background.dispose() }
})

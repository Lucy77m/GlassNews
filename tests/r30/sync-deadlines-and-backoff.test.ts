import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBackgroundSync } from '../../electron/background-sync'
import { closeDatabase, getDatabase } from '../../electron/backend/database'
import { ensureAdapterState, ensureFeedState } from '../../electron/backend/source-health'
import { hasRunningSync, syncBackendAll, syncBackendFeed } from '../../electron/backend/sync-engine'
import { registerBackendIpc } from '../../electron/ipc/backend-ipc'
import type { MainIpcContext } from '../../electron/ipc/types'
import { writeStoredSettings } from '../../electron/settings-service'
import {
  ADAPTER_SOFT_TIMEOUT_MS, RSS_SOFT_TIMEOUT_MS, computeSyncCooldownUntil,
  isSyncCooling, withSourceSyncDeadline,
} from '../../src/core/sync-backoff-pure'
import type { FetchLike } from '../../src/core/http-fetch'

const shell = vi.hoisted(() => ({
  getPath: vi.fn(),
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
}))
vi.mock('electron', () => ({
  app: { getPath: shell.getPath, getVersion: () => '0.1.1' },
  BrowserWindow: { getAllWindows: () => [] },
  dialog: {},
  safeStorage: { isEncryptionAvailable: () => false },
  ipcMain: { handle: (name: string, handler: (...args: unknown[]) => unknown) => shell.handlers.set(name, handler) },
}))
vi.mock('../../electron/schedule-runtime', () => ({ runScheduleTick: vi.fn(async () => undefined) }))

const EPOCH = Date.parse('2026-12-21T08:00:00.000Z')
const MINUTE = 60_000
const PROFILE_PREFIX = 'gn-r30-sync-verifier-'
const HOST = 'https://example.invalid'
const FEED = HOST + '/r30-window.xml'
const HEALTHY = HOST + '/r30-fresh.xml'
const ADAPTER = 'https://weibo.com/ajax/side/hotSearch'

const at = (ms: number) => new Date(ms).toISOString()
const unavailable = (status = 503) => new Response('Synthetic ordinary source failure', { status })
const rss = (title: string, slug = 'r30-stub-article') => new Response(
  '<rss version="2.0"><channel><title>R30 isolated fixture</title><item><title>' + title +
  '</title><link>' + HOST + '/' + slug + '</link><pubDate>Mon, 21 Dec 2026 07:55:00 GMT</pubDate></item></channel></rss>',
  { headers: { 'content-type': 'application/rss+xml' } },
)
const board = (title: string) => new Response(JSON.stringify({ data: { realtime: [{ word: title, num: 2000 }] } }), {
  headers: { 'content-type': 'application/json' },
})
function requestUrl(input: string | Request | URL): string {
  return typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

let releaseHeldResponses: Array<() => void>
function holdResponse() {
  const gate = deferred<Response>()
  releaseHeldResponses.push(() => gate.resolve(unavailable()))
  return gate
}
function observeSettlement(promise: Promise<unknown>) {
  let settled = false
  void promise.then(() => { settled = true }, () => { settled = true })
  return () => settled
}

function feedHealth(url: string = FEED) {
  return getDatabase().prepare(
    'SELECT consecutive_failures, cooldown_until, error_kind, last_synced_at, last_success_at FROM feeds WHERE url = ?',
  ).get(url)
}
function adapterHealth() {
  return getDatabase().prepare(
    'SELECT consecutive_failures, cooldown_until, error_kind, last_synced_at, last_success_at FROM source_adapters_state WHERE adapter_id = ?',
  ).get('weibo')
}
function savedTitles() {
  return getDatabase().prepare('SELECT title FROM sources ORDER BY title').all().map((row) => row.title)
}

function seedCooldown() {
  const db = getDatabase()
  ensureFeedState(FEED)
  ensureAdapterState('weibo', true, 'cn-direct')
  db.prepare('UPDATE feeds SET consecutive_failures = 5, cooldown_until = ?, error_kind = ?, last_synced_at = ? WHERE url = ?')
    .run(at(EPOCH + 60 * MINUTE), 'http_429', at(EPOCH - MINUTE), FEED)
  db.prepare('UPDATE source_adapters_state SET consecutive_failures = 5, cooldown_until = ?, error_kind = ?, last_synced_at = ? WHERE adapter_id = ?')
    .run(at(EPOCH + 60 * MINUTE), 'http_429', at(EPOCH - MINUTE), 'weibo')
}
function installManualHandlers() {
  const postSync = vi.fn()
  registerBackendIpc({
    isQuitting: false, backupRestoreInFlight: false, logger: null, runPostSyncAlertCheck: postSync,
  } as unknown as MainIpcContext)
  return postSync
}
function handler(name: string) {
  const callback = shell.handlers.get(name)
  if (!callback) throw new Error('Existing sync handler was not registered: ' + name)
  return (...args: unknown[]) => callback(null, ...args)
}

let fixtureHome: string
let profile: string
let network: ReturnType<typeof vi.fn<FetchLike>>
beforeEach(() => {
  fixtureHome = realpathSync(tmpdir())
  profile = mkdtempSync(join(fixtureHome, PROFILE_PREFIX))
  shell.getPath.mockReset().mockReturnValue(profile)
  shell.handlers.clear()
  releaseHeldResponses = []
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  vi.setSystemTime(EPOCH)
  // A thrown fixture error, not an outgoing request, if any caller uses an unexpected transport.
  network = vi.fn<FetchLike>(async () => { throw new Error('R30 sync fixture forbids live network') })
  vi.stubGlobal('fetch', network)
})
afterEach(async () => {
  closeDatabase()
  for (const release of releaseHeldResponses) release()
  await vi.advanceTimersByTimeAsync(0)
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  const actual = realpathSync(profile)
  if (dirname(actual) !== fixtureHome || !basename(actual).startsWith(PROFILE_PREFIX)) {
    throw new Error('Unexpected fixture path; refusing recursive removal')
  }
  rmSync(actual, { recursive: true, force: true, maxRetries: 5, retryDelay: 30 })
})

describe('R30 W4 deterministic synchronous-source budget and backoff', () => {
  it('uses exact default budgets and capped exponential cooldown with an exclusive expiry', () => {
    expect([ADAPTER_SOFT_TIMEOUT_MS, RSS_SOFT_TIMEOUT_MS]).toEqual([9000, 10000])
    expect([0, 1, 2, 3, 4, 5, 6, 100].map((failures) => computeSyncCooldownUntil(failures, EPOCH))).toEqual([
      null, null, null, at(EPOCH + 15 * MINUTE), at(EPOCH + 30 * MINUTE),
      at(EPOCH + 60 * MINUTE), at(EPOCH + 60 * MINUTE), at(EPOCH + 60 * MINUTE),
    ])
    const expiry = at(EPOCH + MINUTE)
    expect(isSyncCooling(expiry, EPOCH + MINUTE - 1)).toBe(true)
    expect(isSyncCooling(expiry, EPOCH + MINUTE)).toBe(false)
    expect(isSyncCooling(null, EPOCH)).toBe(false)
    expect(isSyncCooling('unavailable', EPOCH)).toBe(false)
  })

  it('does not wait for a nonresponsive worker and propagates normal cancellation without retained timers', async () => {
    const late = deferred<string>()
    let workerSignal: AbortSignal | undefined
    let finished = false
    const job = withSourceSyncDeadline(9_000, (signal) => { workerSignal = signal; return late.promise })
    const rejection = expect(job).rejects.toMatchObject({ name: 'TimeoutError' })
    void job.then(() => { finished = true }, () => { finished = true })
    await vi.advanceTimersByTimeAsync(8_999)
    expect(finished).toBe(false)
    expect(workerSignal?.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await rejection
    expect(finished).toBe(true)
    expect(workerSignal?.aborted).toBe(true)
    late.resolve('Late ordinary success')

    const controller = new AbortController()
    const abandoned = deferred<number>()
    const canceled = withSourceSyncDeadline(1_000, (_signal) => abandoned.promise, controller.signal)
    const canceledAssertion = expect(canceled).rejects.toThrow('Synthetic workspace canceled')
    controller.abort(new Error('Synthetic workspace canceled'))
    await canceledAssertion
    abandoned.resolve(42)
    const early = await withSourceSyncDeadline(2_000, async () => 'early')
    expect(early).toBe('early')
    expect(vi.getTimerCount()).toBe(0)
    expect(network).not.toHaveBeenCalled()
  })

  it('settles the real batch at 9 s / 10 s, retains the good source and ignores responses arriving after deadline', async () => {
    const slowAdapter = holdResponse()
    const slowRss = holdResponse()
    const signals = new Map<string, AbortSignal>()
    const fetchImpl = vi.fn<FetchLike>(async (input, options) => {
      const url = requestUrl(input)
      if (options?.signal) signals.set(url, options.signal)
      if (url === ADAPTER) return slowAdapter.promise
      if (url === FEED) return slowRss.promise
      if (url === HEALTHY) return rss('healthy in the first batch', 'r30-healthy-first')
      throw new Error('An unexpected fixture source was requested')
    })
    const progress = vi.fn()
    const batch = syncBackendAll({
      enabledAdapterIds: ['weibo'], customRssUrls: [FEED, HEALTHY], retries: 0, fetchImpl, onSyncProgress: progress,
    })
    const settled = observeSettlement(batch)
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchImpl).toHaveBeenCalledTimes(3)
    expect(savedTitles()).toEqual(['healthy in the first batch'])
    expect(feedHealth(FEED)?.error_kind).not.toBe('timeout')
    await vi.advanceTimersByTimeAsync(8_999)
    expect(adapterHealth()?.error_kind).not.toBe('timeout')
    expect(signals.get(ADAPTER)?.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(adapterHealth()).toMatchObject({ error_kind: 'timeout', consecutive_failures: 1, last_synced_at: at(EPOCH + 9_000) })
    expect(signals.get(ADAPTER)?.aborted).toBe(true)
    await vi.advanceTimersByTimeAsync(999)
    expect(feedHealth(FEED)?.error_kind).not.toBe('timeout')
    expect(signals.get(FEED)?.aborted).toBe(false)
    expect(settled()).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(settled()).toBe(true)
    const result = await batch
    expect(result).toMatchObject({ ok: true, totalImported: 1 })
    expect(result.adapterResults).toMatchObject([{ adapterId: 'weibo', ok: false, durationMs: 9_000, errorKind: 'timeout' }])
    expect(result.feedResults).toEqual(expect.arrayContaining([
      expect.objectContaining({ ok: false, latencyMs: 10_000, errorKind: 'timeout', imported: 0 }),
      expect.objectContaining({ ok: true, imported: 1 }),
    ]))
    expect(feedHealth()).toMatchObject({ error_kind: 'timeout', consecutive_failures: 1, last_synced_at: at(EPOCH + 10_000) })
    expect(signals.get(FEED)?.aborted).toBe(true)
    expect(progress.mock.calls.at(-1)?.[0]).toMatchObject({ phase: 'done', completed: 3, total: 3 })
    expect(hasRunningSync()).toBe(false)
    expect(vi.getTimerCount()).toBe(0)

    await expect(syncBackendFeed(FEED, undefined, {
      fetchImpl: async () => rss('fresh retry after the old request', 'r30-fresh-after-timeout'), retries: 0, bypassCooldown: true,
    })).resolves.toMatchObject({ ok: true, imported: 1 })
    slowAdapter.resolve(board('late adapter result'))
    slowRss.resolve(rss('late RSS result', 'r30-must-not-be-imported'))
    await vi.advanceTimersByTimeAsync(0)
    expect(savedTitles()).toEqual(['fresh retry after the old request', 'healthy in the first batch'])
    expect(feedHealth()?.error_kind).toBe('ok')
    expect(adapterHealth()?.error_kind).toBe('timeout')
    expect(network).not.toHaveBeenCalled()
  })

  it('releases all six occupied source slots so the seventh source is not starved', async () => {
    const queue = Array.from({ length: 7 }, (_, index) => HOST + '/queue-' + index + '.xml')
    const holds = Array.from({ length: 6 }, () => holdResponse())
    const fetchImpl = vi.fn<FetchLike>(async (input) => {
      const index = queue.indexOf(requestUrl(input))
      if (index === 6) return rss('the queued healthy source', 'r30-queue-row-seven')
      if (index >= 0) return holds[index].promise
      throw new Error('An unexpected fixture source was requested')
    })
    const batch = syncBackendAll({ enabledAdapterIds: [], customRssUrls: queue, retries: 0, fetchImpl })
    const done = observeSettlement(batch)
    await vi.advanceTimersByTimeAsync(9_999)
    expect(fetchImpl).toHaveBeenCalledTimes(6)
    expect(savedTitles()).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    expect(done()).toBe(true)
    const result = await batch
    expect(fetchImpl).toHaveBeenCalledTimes(7)
    expect(result.feedResults.filter((row) => row.errorKind === 'timeout')).toHaveLength(6)
    expect(result.feedResults.filter((row) => row.ok)).toHaveLength(1)
    expect(result.totalImported).toBe(1)
    expect(savedTitles()).toEqual(['the queued healthy source'])
    const settled = syncBackendAll({ enabledAdapterIds: [], customRssUrls: [queue[0]], retries: 0,
      fetchImpl: async () => rss('fresh after queue drained', 'r30-queue-fresh-after-drain'),
    })
    await vi.advanceTimersByTimeAsync(0)
    await expect(settled).resolves.toMatchObject({ ok: true, totalImported: 1 })
    for (const hold of holds) hold.resolve(rss('late queue result', 'r30-late-queue'))
    await vi.advanceTimersByTimeAsync(0)
    expect(savedTitles()).toEqual(['fresh after queue drained', 'the queued healthy source'])
    expect(hasRunningSync()).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
    expect(network).not.toHaveBeenCalled()
  })

  it('shares a single RSS budget across the ordinary 406 user-agent retry', async () => {
    const first = holdResponse()
    const second = holdResponse()
    let calls = 0
    const fetchImpl = vi.fn<FetchLike>(() => ++calls === 1 ? first.promise : second.promise)
    const batch = syncBackendAll({ enabledAdapterIds: [], customRssUrls: [FEED], retries: 0, fetchImpl })
    const settled = observeSettlement(batch)
    await vi.advanceTimersByTimeAsync(6_000)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    first.resolve(unavailable(406))
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(3_999)
    expect(feedHealth()?.error_kind).not.toBe('timeout')
    await vi.advanceTimersByTimeAsync(1)
    expect(settled()).toBe(true)
    await expect(batch).resolves.toMatchObject({ ok: false, feedResults: [{ errorKind: 'timeout', latencyMs: 10_000 }] })
    expect(fetchImpl.mock.calls[1]?.[1]?.signal?.aborted).toBe(true)
    second.resolve(rss('ordinary late fallback', 'r30-late-fallback'))
    await vi.advanceTimersByTimeAsync(0)
    expect(savedTitles()).toEqual([])
    expect(vi.getTimerCount()).toBe(0)
    expect(network).not.toHaveBeenCalled()
  })

  it('records 3→15m, 4→30m, 5+→60m on both source kinds without incrementing while asleep', async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => unavailable())
    const options = { enabledAdapterIds: ['weibo'] as const, customRssUrls: [FEED], retries: 0, fetchImpl }
    const run = () => syncBackendAll({ ...options, enabledAdapterIds: [...options.enabledAdapterIds] })
    let now = EPOCH
    for (const [index, delay] of [0, 0, 15, 30, 60, 60].entries()) {
      const streak = index + 1
      const outcome = await run()
      expect(outcome).toMatchObject({
        ok: false, adapterResults: [{ ok: false, errorKind: 'http_5xx' }], feedResults: [{ ok: false, errorKind: 'http_5xx' }],
      })
      const next = delay ? at(now + delay * MINUTE) : null
      expect(adapterHealth()).toMatchObject({ consecutive_failures: streak, cooldown_until: next, last_synced_at: at(now) })
      expect(feedHealth()).toMatchObject({ consecutive_failures: streak, cooldown_until: next, last_synced_at: at(now) })
      expect(fetchImpl).toHaveBeenCalledTimes(streak * 2)
      if (delay) {
        vi.setSystemTime(now + delay * MINUTE - 1)
        expect(await run()).toMatchObject({
          ok: false, adapterResults: [{ skipped: true, skippedReason: 'cooldown' }], feedResults: [{ skipped: true, skippedReason: 'cooldown' }],
        })
        expect(fetchImpl).toHaveBeenCalledTimes(streak * 2)
        expect(adapterHealth()).toMatchObject({ consecutive_failures: streak, last_synced_at: at(now) })
        expect(feedHealth()).toMatchObject({ consecutive_failures: streak, last_synced_at: at(now) })
        now += delay * MINUTE
        vi.setSystemTime(now)
      }
    }
    expect(vi.getTimerCount()).toBe(0)
    expect(network).not.toHaveBeenCalled()
  })

  it('the production interval respects cooldown while manual full IPC immediately clears both streaks on the same route', async () => {
    seedCooldown()
    await writeStoredSettings({ sources: {
      enabledAdapters: { weibo: true }, customRssUrls: [FEED], cnRssPresets: [], globalRssPresets: [],
      sourceProxyModes: { weibo: 'direct', [FEED]: 'direct' }, rssCatalogVersion: 5,
    }, reminders: { desktopNotifications: false } })
    const background = createBackgroundSync({ mainWindow: null, logger: null, backupRestoreInFlight: false, isQuitting: false })
    try {
      await background.triggerBackgroundSync('interval')
      expect(network).not.toHaveBeenCalled()
      expect(adapterHealth()).toMatchObject({ consecutive_failures: 5, cooldown_until: at(EPOCH + 60 * MINUTE) })
      expect(feedHealth()).toMatchObject({ consecutive_failures: 5, cooldown_until: at(EPOCH + 60 * MINUTE) })
    } finally {
      background.dispose()
    }

    network.mockImplementation(async (input) => {
      const url = requestUrl(input)
      if (url === ADAPTER) {
        expect(adapterHealth()).toMatchObject({ consecutive_failures: 0, cooldown_until: null })
        return unavailable(404)
      }
      if (url === FEED) {
        expect(feedHealth()).toMatchObject({ consecutive_failures: 0, cooldown_until: null })
        return rss('verified manual feed', 'r30-manual-full')
      }
      throw new Error('Unexpected fixture transport URL')
    })
    const postSync = installManualHandlers()
    await expect(handler('backend:sync-all')({ enabledAdapterIds: ['weibo'], customRssUrls: [FEED], retries: 0, bypassCooldown: true })).resolves.toMatchObject({
      ok: true, adapterResults: [{ adapterId: 'weibo', errorKind: 'http_4xx', routeUsed: 'direct' }],
      feedResults: [{ ok: true, imported: 1, routeUsed: 'direct' }],
    })
    expect(network.mock.calls.map(([input]) => requestUrl(input)).sort()).toEqual([ADAPTER, FEED].sort())
    expect(postSync).toHaveBeenCalledTimes(1)
    expect(adapterHealth()).toMatchObject({ consecutive_failures: 1, cooldown_until: null, error_kind: 'http_4xx' })
    expect(feedHealth()).toMatchObject({ consecutive_failures: 0, cooldown_until: null, last_success_at: at(EPOCH) })
  })

  it('single adapter and RSS IPC retry only the selected source, with a failed explicit retry restarting at one', async () => {
    seedCooldown()
    network.mockImplementation(async (input) => {
      const url = requestUrl(input)
      if (url === ADAPTER) return board('single adapter recovered')
      if (url === FEED) return unavailable(429)
      throw new Error('Unexpected fixture transport URL')
    })
    installManualHandlers()
    await expect(handler('backend:sync-adapter')('weibo')).resolves.toMatchObject({ ok: true, imported: 1 })
    expect(adapterHealth()).toMatchObject({ consecutive_failures: 0, cooldown_until: null, last_success_at: at(EPOCH) })
    expect(feedHealth()).toMatchObject({ consecutive_failures: 5, cooldown_until: at(EPOCH + 60 * MINUTE) })
    expect(network.mock.calls.map(([input]) => requestUrl(input))).toEqual([ADAPTER])
    await expect(handler('backend:sync-feeds')([FEED])).resolves.toMatchObject([{ ok: false, errorKind: 'http_429' }])
    expect(feedHealth()).toMatchObject({ consecutive_failures: 1, cooldown_until: null })
    expect(network.mock.calls.map(([input]) => requestUrl(input))).toEqual([ADAPTER, FEED])
  })

  it('coalesces a repeated manual request in flight without resetting the same cooldown twice', async () => {
    seedCooldown()
    const gate = holdResponse()
    const fetchImpl = vi.fn<FetchLike>(() => gate.promise)
    const options = { bypassCooldown: true, fetchImpl, retries: 0 }
    const first = syncBackendFeed(FEED, undefined, options)
    await vi.advanceTimersByTimeAsync(0)
    const db = getDatabase()
    const changes = () => db.prepare('SELECT total_changes() AS n').get()?.n
    const baseline = changes()
    expect(feedHealth()).toMatchObject({ consecutive_failures: 0, cooldown_until: null })
    const second = syncBackendFeed(FEED, undefined, options)
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(changes()).toBe(baseline)
    gate.resolve(unavailable(429))
    await expect(Promise.all([first, second])).resolves.toMatchObject([{ errorKind: 'http_429' }, { errorKind: 'http_429' }])
    expect(feedHealth()).toMatchObject({ consecutive_failures: 1, cooldown_until: null })
    expect(hasRunningSync()).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
    expect(network).not.toHaveBeenCalled()
  })
})

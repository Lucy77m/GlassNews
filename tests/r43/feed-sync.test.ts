import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const stub = vi.hoisted(() => ({ root: '' }))
vi.mock('electron', () => ({ app: { getPath: () => stub.root, getVersion: () => '0.1.2' }, safeStorage: {} }))

import { resolveBatchOfflineUrls } from '../../electron/backend/batch-triage'
import { closeDatabase, getDatabase, invalidateDatabaseRevision } from '../../electron/backend/database'
import {
  deleteFeedSyncAccount, getFeedSyncAccount, hasRunningFeedSync, listFeedSyncAccounts, saveFeedSyncAccount, syncFeedSyncAccount,
} from '../../electron/backend/feed-sync-engine'
import { enqueueOutboxForLocalSource } from '../../electron/backend/feed-sync-outbox'
import type { FeedSyncFetchImpl } from '../../electron/backend/feed-sync-protocols'
import { listReadItemKeys, markReadItems, markUnreadItems } from '../../electron/backend/read-state'
import { rebuildSearchIndex } from '../../electron/backend/search-index'
import { querySearchIndex } from '../../electron/backend/search-query'
import { normalizeUrl } from '../../electron/backend/source-utils'
import { toUrlReadKey } from '../../src/lib/read-state-keys'
import { addSource, addTopic, countRows, dumpTables, expectSound, NOW } from './fixtures'

const URL_A = 'https://example.com/a'
const START = Date.parse(NOW)
let db: DatabaseSync

beforeEach(() => {
  // Importing articles uses the app's own handle, so these tests need the real one.
  stub.root = mkdtempSync(join(tmpdir(), 'gn-r43-feed-'))
  db = getDatabase()
  addTopic(db, 't')
  for (const id of ['one', 'two']) account(id)
})
afterEach(() => {
  expectSound(db)
  closeDatabase()
  rmSync(stub.root, { recursive: true, force: true })
  vi.restoreAllMocks()
})

function account(id: string): void {
  expect(saveFeedSyncAccount(db, { id, provider: 'miniflux', name: id, baseUrl: `https://${id}.example.com` }, NOW).ok).toBe(true)
}

function link(sourceId: string, url: string, accounts = ['one'], remoteId = '1'): void {
  addSource(db, sourceId, ['t'], { url })
  for (const id of accounts) {
    db.prepare("INSERT INTO feed_sync_item_map VALUES (?, ?, ?, 'unread', ?)").run(id, remoteId, sourceId, NOW)
  }
}

interface Entry { id: number; url: string; status: 'read' | 'unread'; starred?: boolean }

/** A Miniflux stand-in that remembers what it was told. */
function server(entries: Entry[] = [], onPut?: (attempt: number) => Promise<void> | void) {
  const state = new Map<string, string>()
  const puts: Array<{ host: string; id: number; status: string }> = []
  const requests: string[] = []
  const reply = (payload: unknown) => ({ ok: true, status: 200, text: JSON.stringify(payload) })
  const fetchImpl: FeedSyncFetchImpl = async (url, init) => {
    requests.push(`${init.method} ${url}`)
    const { host, pathname } = new URL(url)
    if (init.method === 'PUT') {
      const body = JSON.parse(init.body ?? '{}')
      const put = { host, id: body.entry_ids?.[0], status: body.status }
      puts.push(put)
      await onPut?.(puts.length)
      state.set(`${host}/${put.id}`, put.status)
      return { ok: true, status: 204, text: '' }
    }
    if (pathname === '/v1/entries') {
      return reply({ entries: entries.map((entry) => ({ title: `条目 ${entry.id}`, content: '', published_at: NOW, ...entry })) })
    }
    return reply([])
  }
  return { state, puts, requests, fetchImpl }
}

const sync = (id: string, fetchImpl: FeedSyncFetchImpl, extra: object = {}) =>
  syncFeedSyncAccount(db, id, { secret: { apiToken: 'test' }, fetchImpl, now: new Date(NOW), ...extra })
const queue = (id = 'one') =>
  db.prepare('SELECT action FROM feed_sync_outbox WHERE account_id = ? ORDER BY created_at, rowid').all(id).map((row) => row.action)
const read = () => markReadItems([toUrlReadKey(URL_A)], db, NOW)
const unread = () => markUnreadItems([toUrlReadKey(URL_A)], db)

function gate() {
  let open!: () => void
  const opened = new Promise<void>((resolve) => { open = resolve })
  return { open, opened }
}

describe('R43-10 the server ends on the last choice made here', () => {
  it.each([
    ['read, unread, read', [read, unread, read], 'read'],
    ['unread, read, unread', [unread, read, unread], 'unread'],
  ] as const)('%s, all in one millisecond', async (_label, steps, last) => {
    vi.useFakeTimers({ now: START, toFake: ['Date'] })
    try {
      link('a', URL_A, ['one', 'two'])
      for (const step of steps) step()
    } finally { vi.useRealTimers() }
    expect(queue('one')).toEqual([`mark_${last}`])
    expect(queue('two')).toEqual([`mark_${last}`])
    const remote = server()
    expect(await sync('one', remote.fetchImpl)).toMatchObject({ ok: true, flushedOutbox: 1 })
    expect(remote.state.get('one.example.com/1')).toBe(last)
    expect(queue('two')).toEqual([`mark_${last}`])
  })

  it('sends only the last row of a queue left by an older version', async () => {
    link('a', URL_A)
    const insert = db.prepare("INSERT INTO feed_sync_outbox (id, account_id, remote_id, action, created_at) VALUES (?, 'one', ?, ?, ?)")
    insert.run('z', '1', 'mark_read', NOW)
    insert.run('b', '1', 'mark_unread', NOW)
    insert.run('a', '1', 'mark_read', NOW)
    insert.run('c', '2', 'mark_unread', NOW)
    const remote = server()
    await sync('one', remote.fetchImpl)
    expect(remote.puts.map(({ id, status }) => [id, status])).toEqual([[1, 'read'], [2, 'unread']])
  })

  it('keeps a choice made while the previous one is on its way, whether that one succeeds or fails', async () => {
    for (const fails of [false, true]) {
      if (!countRows(db, 'feed_sync_item_map')) link('a', URL_A)
      read()
      const remote = server([], (attempt) => {
        if (attempt > 1) return
        unread()
        if (fails) throw new Error('timeout')
      })
      const first = await sync('one', remote.fetchImpl)
      if (fails) {
        expect(first).toMatchObject({ ok: false, flushedOutbox: 0 })
        expect(queue()).toEqual(['mark_unread'])
        await sync('one', remote.fetchImpl)
      }
      expect(remote.state.get('one.example.com/1')).toBe('unread')
      expect(queue()).toEqual([])
    }
  })

  it('keeps read state and stars apart', () => {
    link('a', URL_A)
    read()
    enqueueOutboxForLocalSource(db, 'a', 'star', NOW)
    enqueueOutboxForLocalSource(db, 'a', 'unstar', NOW)
    unread()
    expect(queue().sort()).toEqual(['mark_unread', 'unstar'])
  })

  it('does not let the pulled list undo a choice made during the sync', async () => {
    link('a', URL_A)
    read()
    const remote = server([{ id: 1, url: URL_A, status: 'read' }])
    const result = await sync('one', async (url, init) => {
      const response = await remote.fetchImpl(url, init)
      if (url.includes('/v1/entries?')) unread()
      return response
    })
    expect(result).toMatchObject({ ok: true, markedRead: 0 })
    expect(listReadItemKeys(db)).toEqual([])
    expect(queue()).toEqual(['mark_unread'])
  })

  it('keeps the local change, says so and retries when the queue cannot be written', async () => {
    link('a', URL_A)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    db.exec("CREATE TRIGGER refuse BEFORE INSERT ON feed_sync_outbox BEGIN SELECT RAISE(ABORT, 'full'); END")
    read()
    expect(listReadItemKeys(db)).toHaveLength(1)
    expect(warn).toHaveBeenCalled()
    expect(JSON.stringify(warn.mock.calls)).not.toContain('example.com')
    expect(getFeedSyncAccount(db, 'one')?.lastError).toContain('没有写入同步队列')
    const remote = server()
    expect(await sync('one', remote.fetchImpl)).toMatchObject({ ok: false, error: expect.stringContaining('没有写入同步队列') })
    db.exec('DROP TRIGGER refuse')
    expect(await sync('one', remote.fetchImpl)).toMatchObject({ ok: true, flushedOutbox: 1 })
    expect(getFeedSyncAccount(db, 'one')?.lastError).toBeUndefined()
  })
})

describe('R43-11 one run per account, and nothing written after it stops being valid', () => {
  it('sends once for a double click or a background run next to a manual one, others keep going', async () => {
    link('a', URL_A, ['one', 'two'])
    read()
    const { open, opened } = gate()
    const remote = server([], () => opened)
    const runs = [sync('one', remote.fetchImpl), sync('one', remote.fetchImpl, { bypassCooldown: true }), sync('two', remote.fetchImpl)]
    expect(hasRunningFeedSync()).toBe(true)
    await vi.waitFor(() => expect(remote.puts).toHaveLength(2))
    open()
    expect((await Promise.all(runs)).map((result) => result.ok)).toEqual([true, true, true])
    expect(remote.puts.map((put) => put.host).sort()).toEqual(['one.example.com', 'two.example.com'])
    expect(hasRunningFeedSync()).toBe(false)
  })

  it('can run again after a failure', async () => {
    const down: FeedSyncFetchImpl = async () => { throw new Error('offline') }
    expect((await sync('one', down)).ok).toBe(false)
    expect(hasRunningFeedSync()).toBe(false)
    expect((await sync('one', server().fetchImpl)).ok).toBe(true)
  })

  const stops: Array<[string, () => void]> = [
    ['the workspace is restored', () => invalidateDatabaseRevision()],
    ['the account is deleted', () => deleteFeedSyncAccount(db, 'one')],
    ['the account points to another server', () => {
      saveFeedSyncAccount(db, { id: 'one', provider: 'miniflux', baseUrl: 'https://moved.example.com' }, NOW)
    }],
    ['the account is turned off', () => {
      saveFeedSyncAccount(db, { id: 'one', provider: 'miniflux', name: 'one', baseUrl: 'https://one.example.com', enabled: false }, NOW)
    }],
  ]
  const moments = { 'a send': 'PUT', 'the feed list': '/v1/feeds', 'the article list': '/v1/entries?' }
  it.each(stops.flatMap(([label, stop]) => Object.entries(moments).map(([when, match]) => [label, when, match, stop] as const)))(
    'when %s during %s', async (_label, _when, match, stop) => {
      link('a', URL_A)
      read()
      const remote = server([{ id: 9, url: 'https://example.com/new', status: 'read' }])
      let after: ReturnType<typeof dumpTables> | undefined
      const result = await sync('one', async (url, init) => {
        const response = await remote.fetchImpl(url, init)
        if (!after && `${init.method} ${url}`.includes(match)) {
          stop()
          after = dumpTables(db)
        }
        return response
      })
      expect(result).toMatchObject({ ok: false, skippedReason: 'canceled' })
      expect(dumpTables(db)).toEqual(after)
    })

  it('does not record a failure for a run that was stopped', async () => {
    const result = await sync('one', async () => {
      invalidateDatabaseRevision()
      throw new Error('offline')
    })
    expect(result.skippedReason).toBe('canceled')
    expect(getFeedSyncAccount(db, 'one')?.consecutiveFailures).toBe(0)
  })

  it('starts nothing while a restore or exit is in progress', async () => {
    const remote = server()
    expect(await sync('one', remote.fetchImpl, { shouldCancel: () => true })).toMatchObject({ ok: false, skippedReason: 'canceled' })
    expect(remote.requests).toEqual([])
  })
})

describe('R43-12 one article, one read state, however its address is written', () => {
  const same: Array<[string, string]> = [
    ['parameters out of order', 'https://example.com/p?b=2&a=1'],
    ['a repeated parameter', 'https://example.com/p?id=2&id=1'],
    ['encoded spaces', 'https://example.com/p?q=a%20b'],
    ['an encoded path', 'https://example.com/%E6%96%B0?x=%2F'],
    ['only the root', 'https://example.com'],
    ['a root with parameters', 'https://example.com/?b=2&a=1'],
    ['a mobile host', 'https://m.thepaper.cn/detail_1'],
    ['tracking parameters', 'https://example.com/p?utm_source=x&id=1&scene=2'],
  ]
  it.each(same)('%s', (_label, raw) => {
    const stored = normalizeUrl(raw)
    link('a', stored, ['one', 'two'])
    link('b', 'https://example.com/other?a=1', ['one'], '2')
    rebuildSearchIndex(db)
    const visible = () => querySearchIndex({ query: '来源 is:unread', scope: 'all' }, db).hits.map((hit) => hit.url)
    const before = visible()
    markReadItems([toUrlReadKey(stored)], db, NOW)
    expect([queue('one'), queue('two')]).toEqual([['mark_read'], ['mark_read']])
    expect(db.prepare("SELECT url FROM sources WHERE id = 'a'").get()?.url).toBe(stored)
    expect(resolveBatchOfflineUrls(db, {})).toEqual(['https://example.com/other?a=1'])
    expect(visible()).toEqual(before.filter((url) => url !== stored))
  })

  it('does not confuse articles that differ in one value', () => {
    link('a', 'https://example.com/p?id=1')
    markReadItems([toUrlReadKey('https://example.com/p?id=2'), toUrlReadKey('https://example.com/p')], db, NOW)
    expect(queue()).toEqual([])
  })

  it('marks the stored article read when the server uses its own spelling', async () => {
    await sync('one', server([{ id: 5, url: 'https://m.thepaper.cn/detail_5?msclkid=x', status: 'read' }]).fetchImpl)
    const stored = String(db.prepare("SELECT s.url FROM sources s JOIN feed_sync_item_map m ON m.local_source_id = s.id").get()?.url)
    expect(listReadItemKeys(db)).toEqual([toUrlReadKey(stored)])
  })
})

describe('R43-18 a failing account rests before it is asked again', () => {
  const down: FeedSyncFetchImpl = async () => { throw new Error('offline') }
  const at = (ms: number) => ({ now: new Date(START + ms) })

  it('from the third failure until the very end of the pause', async () => {
    for (const expected of [undefined, undefined, new Date(START + 300_000).toISOString()]) {
      await sync('one', down)
      expect(getFeedSyncAccount(db, 'one')?.cooldownUntil).toBe(expected)
    }
    const remote = server()
    const readSecret = vi.fn(() => '{"apiToken":"test"}')
    expect(await sync('one', remote.fetchImpl, { ...at(299_999), secret: undefined, readSecret })).toMatchObject({ ok: false, skippedReason: 'cooldown' })
    expect(readSecret).not.toHaveBeenCalled()
    expect(remote.requests).toEqual([])
    expect(getFeedSyncAccount(db, 'one')?.consecutiveFailures).toBe(3)
    expect((await sync('two', remote.fetchImpl, at(1))).ok).toBe(true)
    expect((await sync('one', remote.fetchImpl, { ...at(300_000), secret: undefined, readSecret })).ok).toBe(true)
    expect(getFeedSyncAccount(db, 'one')).toMatchObject({ consecutiveFailures: 0 })
    expect(getFeedSyncAccount(db, 'one')?.cooldownUntil).toBeUndefined()
  })

  it('lets the user try at once', async () => {
    for (let i = 0; i < 3; i += 1) await sync('one', down)
    expect((await sync('one', server().fetchImpl, { bypassCooldown: true })).ok).toBe(true)
  })
})

describe('R43-19 deleting an account counts its groups and removes none', () => {
  it('leaves groups and members as they were', () => {
    const add = db.prepare('INSERT INTO feed_groups (id, name, parent_id, sort_order, source, created_at, updated_at) VALUES (?, ?, NULL, 0, ?, ?, ?)')
    for (const [id, source] of [['sync:one:x', 'sync'], ['sync:one:uncategorized', 'sync'], ['sync:two:x', 'sync'], ['sync:one:mine', 'opml'], ['mine', 'manual']]) {
      add.run(id, id, source, NOW, NOW)
    }
    db.prepare("INSERT INTO feed_group_members (group_id, feed_url, feed_title, created_at) VALUES ('sync:one:x', 'https://example.com/rss', '', ?)").run(NOW)
    expect(Object.fromEntries(listFeedSyncAccounts(db).map((row) => [row.id, row.syncedGroupCount]))).toEqual({ one: 2, two: 1 })
    const before = dumpTables(db)
    deleteFeedSyncAccount(db, 'one')
    const after = dumpTables(db)
    expect(after.feed_groups).toEqual(before.feed_groups)
    expect(after.feed_group_members).toEqual(before.feed_group_members)
    expect(listFeedSyncAccounts(db).map((row) => row.id)).toEqual(['two'])
  })
})

/** Records today's behaviour. New remote writes need the user's decision first. */
describe('R43-20 what moves in which direction today', () => {
  it('saving or unsaving an article here sends nothing', async () => {
    link('a', URL_A)
    const save = db.prepare('INSERT OR REPLACE INTO workspace_state (id, payload, updated_at) VALUES (1, ?, ?)')
    const remote = server()
    for (const savedArticles of [[{ id: 'a', url: URL_A, title: 'a' }], []]) {
      save.run(JSON.stringify({ version: 1, savedArticles }), NOW)
      await sync('one', remote.fetchImpl)
    }
    expect(queue()).toEqual([])
    expect(remote.puts).toEqual([])
  })

  it('a star on the server is counted, not saved here', async () => {
    const result = await sync('one', server([{ id: 5, url: URL_A, status: 'unread', starred: true }]).fetchImpl)
    expect(result.markedStarred).toBe(1)
    expect(countRows(db, 'workspace_state')).toBe(0)
  })

  it('read on the server marks it read here, unread on the server changes nothing', async () => {
    await sync('one', server([{ id: 5, url: URL_A, status: 'read' }]).fetchImpl)
    expect(listReadItemKeys(db)).toEqual([toUrlReadKey(URL_A)])
    await sync('one', server([{ id: 5, url: URL_A, status: 'unread' }]).fetchImpl)
    expect(listReadItemKeys(db)).toEqual([toUrlReadKey(URL_A)])
    expect(queue()).toEqual([])
  })

  it('a change made offline is sent on the next successful sync', async () => {
    link('a', URL_A)
    read()
    await sync('one', async () => { throw new Error('offline') })
    expect(queue()).toEqual(['mark_read'])
    const remote = server()
    await sync('one', remote.fetchImpl)
    expect(remote.state.get('one.example.com/1')).toBe('read')
  })

  it('nothing is sent for a disabled, unlinked or credential-free account', async () => {
    link('a', URL_A)
    saveFeedSyncAccount(db, { id: 'one', provider: 'miniflux', name: 'one', baseUrl: 'https://one.example.com', enabled: false }, NOW)
    read()
    markReadItems([toUrlReadKey('https://example.com/unlinked')], db, NOW)
    const remote = server()
    expect(await sync('one', remote.fetchImpl)).toMatchObject({ skippedReason: 'disabled' })
    expect(await sync('two', remote.fetchImpl, { secret: null })).toMatchObject({ skippedReason: 'missing_secret' })
    expect(countRows(db, 'feed_sync_outbox')).toBe(0)
    expect(remote.requests).toEqual([])
  })
})

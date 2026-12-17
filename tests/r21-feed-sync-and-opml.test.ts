import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const stub = vi.hoisted(() => ({ root: '' }))
vi.mock('electron', () => ({ app: { getPath: () => stub.root || process.cwd() } }))

import { getDatabase, resetDatabaseForTests } from '../electron/backend/database'
import {
  assertSafeSelfHostedUrl,
  checkSafeSelfHostedUrl,
  isSafePodcastAudioUrl,
} from '../electron/backend/url-safety'
import {
  buildOpmlDocumentV2,
  buildOpmlMigrationPack,
  parseOpmlMigrationPack,
  parseOpmlTree,
  parseOpmlUrls,
} from '../src/lib/opml'
import {
  deleteFeedSyncAccount,
  listFeedSyncAccounts,
  saveFeedSyncAccount,
  syncAllEnabledFeedSyncAccounts,
  syncFeedSyncAccount,
} from '../electron/backend/feed-sync-engine'
import type { FeedSyncFetchImpl, FeedSyncHttpResponse } from '../electron/backend/feed-sync-protocols'
import { markReadItems, markUnreadItems } from '../electron/backend/read-state'
import { toUrlReadKey } from '../src/lib/read-state-keys'

const NOW = new Date('2026-12-17T12:00:00.000Z')

function jsonResponse(status: number, payload: unknown): FeedSyncHttpResponse {
  return { ok: status >= 200 && status < 300, status, text: JSON.stringify(payload) }
}

function textResponse(status: number, text: string): FeedSyncHttpResponse {
  return { ok: status >= 200 && status < 300, status, text }
}

beforeEach(() => {
  stub.root = mkdtempSync(join(tmpdir(), 'gn-r21-feedsync-'))
})

afterEach(() => {
  resetDatabaseForTests()
  rmSync(stub.root, { recursive: true, force: true })
})

describe('R21 Wave W2 · OPML 2.0 nested folders, SSRF guard & FreshRSS/Miniflux bidirectional sync', () => {
  it('parses arbitrary-depth OPML folder trees, skips unsafe URLs and roundtrips via buildOpmlDocumentV2', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <head><title>My Feeds</title><dateCreated>Wed, 16 Dec 2026 10:00:00 GMT</dateCreated></head>
  <body>
    <outline text="技术" title="技术">
      <outline text="AI" title="AI">
        <outline type="rss" text="实验室博客" xmlUrl="https://blog.example.com/rss" />
        <outline text="安全">
          <outline type="rss" text="安全周刊" xmlUrl="https://sec.example.com/feed.xml" />
        </outline>
      </outline>
      <outline type="rss" text="重复源" xmlUrl="https://blog.example.com/rss" />
    </outline>
    <outline text="坏链接">
      <outline type="rss" text="危险" xmlUrl="javascript:alert(1)" />
      <outline type="rss" text="本地" xmlUrl="file:///etc/passwd" />
    </outline>
    <outline type="rss" text="顶层源" xmlUrl="https://top.example.com/rss" />
  </body>
</opml>`
    const tree = parseOpmlTree(xml)
    expect(tree.title).toBe('My Feeds')
    expect(tree.totalFeeds).toBe(3)
    expect(tree.skipped).toBe(3)
    expect(tree.folders).toHaveLength(2)
    expect(tree.feeds).toHaveLength(1)
    expect(tree.feeds[0]?.url).toBe('https://top.example.com/rss')
    const tech = tree.folders[0]
    expect(tech.kind).toBe('folder')
    expect(tech.title).toBe('技术')
    expect(tech.children).toHaveLength(1)
    const ai = tech.children[0]
    expect(ai.kind).toBe('folder')
    if (ai.kind === 'folder') {
      expect(ai.children).toHaveLength(2)
      expect(ai.children[0]).toMatchObject({ kind: 'feed', url: 'https://blog.example.com/rss' })
      const security = ai.children[1]
      expect(security.kind).toBe('folder')
      if (security.kind === 'folder') {
        expect(security.children[0]).toMatchObject({ kind: 'feed', url: 'https://sec.example.com/feed.xml' })
      }
    }

    // Backward-compatible flat parser
    const flat = parseOpmlUrls(xml)
    expect(flat.map((f) => f.url)).toEqual([
      'https://blog.example.com/rss',
      'https://sec.example.com/feed.xml',
      'https://top.example.com/rss',
    ])

    // Roundtrip export keeps nested tree structure and metadata comment
    const exported = buildOpmlDocumentV2({
      title: 'Roundtrip',
      comment: 'glassnews groups=2 -- safe',
      groups: [
        {
          name: '技术',
          children: [
            { kind: 'feed', title: '实验室博客', url: 'https://blog.example.com/rss' },
            {
              kind: 'folder',
              title: '安全',
              children: [{ kind: 'feed', title: '安全周刊', url: 'https://sec.example.com/feed.xml' }],
            },
          ],
        },
      ],
      feeds: [{ kind: 'feed', title: '顶层源', url: 'https://top.example.com/rss' }],
    })
    expect(exported).toContain('<!-- glassnews groups=2 - - safe -->')
    expect(exported).not.toContain('<script')
    const reparsed = parseOpmlTree(exported)
    expect(reparsed.totalFeeds).toBe(3)
    expect(reparsed.folders).toHaveLength(1)
    expect(reparsed.feeds).toHaveLength(1)
    const reparsedFolder = reparsed.folders[0]
    if (reparsedFolder.kind === 'folder') {
      expect(reparsedFolder.children[1]?.kind).toBe('folder')
    }

    const pack = buildOpmlMigrationPack({ opml: exported, groups: [{ name: '技术', feedCount: 3 }], exportedAt: NOW.toISOString() })
    const parsedPack = parseOpmlMigrationPack(JSON.stringify(pack))
    expect(parsedPack.ok).toBe(true)
    if (parsedPack.ok) {
      expect(parsedPack.tree.totalFeeds).toBe(3)
      expect(parsedPack.pack.groups[0]?.name).toBe('技术')
    }
    expect(parseOpmlMigrationPack('{"format":"wrong"}').ok).toBe(false)
    expect(parseOpmlMigrationPack('not json').ok).toBe(false)
  })

  it('enforces the self-hosted SSRF guard and podcast audio URL whitelist', () => {
    expect(checkSafeSelfHostedUrl('https://rss.example.com').ok).toBe(true)
    expect(checkSafeSelfHostedUrl('http://127.0.0.1:8080').ok).toBe(true)
    expect(checkSafeSelfHostedUrl('http://localhost:1200').ok).toBe(true)
    expect(checkSafeSelfHostedUrl('http://[::1]:8080').ok).toBe(true)
    expect(checkSafeSelfHostedUrl('http://rss.example.com').ok).toBe(false)
    expect(checkSafeSelfHostedUrl('https://192.168.1.10').ok).toBe(false)
    expect(checkSafeSelfHostedUrl('https://192.168.1.10', { allowLan: true }).ok).toBe(true)
    expect(checkSafeSelfHostedUrl('http://192.168.1.10', { allowLan: true }).ok).toBe(false)
    expect(checkSafeSelfHostedUrl('https://10.0.0.5', { allowLan: true }).ok).toBe(true)
    expect(checkSafeSelfHostedUrl('https://172.20.1.5', { allowLan: true }).ok).toBe(true)
    expect(checkSafeSelfHostedUrl('https://169.254.169.254', { allowLan: true }).ok).toBe(false)
    expect(checkSafeSelfHostedUrl('https://0.0.0.0').ok).toBe(false)
    expect(checkSafeSelfHostedUrl('https://[fe80::1]', { allowLan: true }).ok).toBe(false)
    expect(checkSafeSelfHostedUrl('file:///etc/passwd').ok).toBe(false)
    expect(checkSafeSelfHostedUrl('javascript:alert(1)').ok).toBe(false)
    expect(checkSafeSelfHostedUrl('data:text/html,hi').ok).toBe(false)
    expect(checkSafeSelfHostedUrl('gopher://example.com').ok).toBe(false)
    expect(checkSafeSelfHostedUrl('https://user:pass@rss.example.com').ok).toBe(false)
    expect(() => assertSafeSelfHostedUrl('https://169.254.169.254')).toThrow()

    expect(isSafePodcastAudioUrl('https://cdn.example.com/ep.mp3')).toBe(true)
    expect(isSafePodcastAudioUrl('http://cdn.example.com/ep.mp3')).toBe(false)
    expect(isSafePodcastAudioUrl('https://127.0.0.1/ep.mp3')).toBe(false)
    expect(isSafePodcastAudioUrl('https://192.168.1.2/ep.mp3')).toBe(false)
    expect(isSafePodcastAudioUrl('file:///tmp/ep.mp3')).toBe(false)
  })

  it('syncs FreshRSS (Google Reader API) bidirectionally: subscriptions/groups, items/audio, read state, outbox flush', async () => {
    const db = getDatabase()
    const saved = saveFeedSyncAccount(db, {
      id: 'acc-fr',
      provider: 'freshrss',
      name: '自建 FreshRSS',
      baseUrl: 'https://rss.example.com',
      username: 'alice',
      enabled: true,
    }, NOW.toISOString())
    expect(saved.ok).toBe(true)
    if (!saved.ok) return

    const calls: Array<{ url: string; method: string; headers: Record<string, string>; body?: string }> = []
    let failEditTag = false
    const fetchImpl: FeedSyncFetchImpl = async (url, init) => {
      calls.push({ url, method: init.method, headers: init.headers, body: init.body })
      expect(init.redirect).toBe('error')
      if (url.endsWith('/accounts/ClientLogin')) {
        expect(init.body).toContain('Email=alice')
        expect(init.body).toContain('Passwd=fr-secret')
        return textResponse(200, 'SID=sid123\nLSID=lsid\nAuth=fr-auth-token\n')
      }
      expect(init.headers.Authorization).toBe('GoogleLogin auth=fr-auth-token')
      if (url.includes('/subscription/list')) {
        return jsonResponse(200, {
          subscriptions: [
            {
              id: 'feed/1',
              title: '技术周刊',
              url: 'https://feeds.example.com/tech.xml',
              categories: [{ id: 'user/-/label/技术', label: '技术' }],
            },
            {
              id: 'feed/2',
              title: '无分组源',
              url: 'https://feeds.example.com/misc.xml',
              categories: [],
            },
          ],
        })
      }
      if (url.includes('/stream/contents/reading-list')) {
        return jsonResponse(200, {
          items: [
            {
              id: 'item-1',
              title: 'FreshRSS 播客条目',
              canonical: [{ href: 'https://news.example.com/freshrss-1' }],
              summary: { content: '<p>摘要内容</p>' },
              published: Math.floor(Date.parse('2026-12-16T08:00:00.000Z') / 1000),
              categories: ['user/-/state/com.google/starred'],
              origin: { title: '技术周刊' },
              enclosure: [{ href: 'https://cdn.example.com/ep1.mp3', type: 'audio/mpeg' }],
            },
            {
              id: 'item-2',
              title: 'FreshRSS 已读条目',
              canonical: [{ href: 'https://news.example.com/freshrss-2' }],
              summary: { content: 'second' },
              published: Math.floor(Date.parse('2026-12-16T09:00:00.000Z') / 1000),
              categories: ['user/-/state/com.google/read'],
            },
          ],
        })
      }
      if (url.endsWith('/reader/api/0/token')) return textResponse(200, 'write-token-abc')
      if (url.endsWith('/reader/api/0/edit-tag')) {
        if (failEditTag) return textResponse(503, 'unavailable')
        expect(init.body).toContain('T=write-token-abc')
        return textResponse(200, 'OK')
      }
      return textResponse(404, 'not found')
    }

    const result = await syncFeedSyncAccount(db, 'acc-fr', {
      secret: { password: 'fr-secret' },
      fetchImpl,
      now: NOW,
    })
    expect(result.ok).toBe(true)
    expect(result.groups).toBe(2)
    expect(result.imported).toBe(2)
    expect(result.markedRead).toBe(1)
    expect(result.markedStarred).toBe(1)

    // Groups + members mapped from remote categories (and uncategorized)
    const groups = db.prepare('SELECT id, name, source FROM feed_groups ORDER BY sort_order').all() as Array<{ id: string; name: string; source: string }>
    expect(groups.map((g) => g.name)).toEqual(['技术', '未分组'])
    expect(groups.every((g) => g.source === 'sync')).toBe(true)
    const members = db.prepare('SELECT group_id, feed_url FROM feed_group_members ORDER BY feed_url').all() as Array<{ group_id: string; feed_url: string }>
    expect(members).toHaveLength(2)

    // Audio enclosure validated & stored
    const audioSource = db.prepare("SELECT id, audio_url, audio_mime, audio_duration_sec, time_basis FROM sources WHERE url = 'https://news.example.com/freshrss-1'").get() as
      | { id: string; audio_url: string | null; audio_mime: string | null; audio_duration_sec: number | null; time_basis: string }
      | undefined
    expect(audioSource?.audio_url).toBe('https://cdn.example.com/ep1.mp3')
    expect(audioSource?.audio_mime).toBe('audio/mpeg')
    expect(audioSource?.time_basis).toBe('source-published')

    // Remote read item applied locally
    const readKeys = (db.prepare('SELECT item_key FROM read_items').all() as Array<{ item_key: string }>).map((r) => r.item_key)
    expect(readKeys).toContain(toUrlReadKey('https://news.example.com/freshrss-2'))

    // Mapping table populated
    const maps = db.prepare('SELECT remote_id, remote_state FROM feed_sync_item_map WHERE account_id = ? ORDER BY remote_id').all('acc-fr') as Array<{ remote_id: string; remote_state: string }>
    expect(maps).toEqual([
      { remote_id: 'item-1', remote_state: 'unread' },
      { remote_id: 'item-2', remote_state: 'read' },
    ])

    // Local mark read enqueues outbox for mapped remote item
    markReadItems([toUrlReadKey('https://news.example.com/freshrss-1')], db)
    const outbox1 = db.prepare('SELECT id, remote_id, action FROM feed_sync_outbox WHERE account_id = ?').all('acc-fr') as Array<{ id: string; remote_id: string; action: string }>
    expect(outbox1).toHaveLength(1)
    expect(outbox1[0]).toMatchObject({ remote_id: 'item-1', action: 'mark_read' })

    // Network failure while flushing keeps outbox row with attempts incremented
    failEditTag = true
    const failed = await syncFeedSyncAccount(db, 'acc-fr', { secret: { password: 'fr-secret' }, fetchImpl, now: NOW })
    expect(failed.ok).toBe(false)
    expect(failed.error).toContain('同步出站队列失败')
    const outbox2 = db.prepare('SELECT id, attempts, last_error FROM feed_sync_outbox WHERE account_id = ?').all('acc-fr') as Array<{ id: string; attempts: number; last_error: string | null }>
    expect(outbox2).toHaveLength(1)
    expect(outbox2[0]?.attempts).toBe(1)
    expect(outbox2[0]?.last_error).toContain('HTTP 503')

    // Retry replay flushes outbox before pulling remote
    failEditTag = false
    calls.length = 0
    const replayed = await syncFeedSyncAccount(db, 'acc-fr', { secret: { password: 'fr-secret' }, fetchImpl, now: NOW })
    expect(replayed.ok).toBe(true)
    expect(replayed.flushedOutbox).toBe(1)
    const editTagIndex = calls.findIndex((c) => c.url.endsWith('/edit-tag'))
    const listIndex = calls.findIndex((c) => c.url.includes('/subscription/list'))
    expect(editTagIndex).toBeGreaterThanOrEqual(0)
    expect(listIndex).toBeGreaterThan(editTagIndex)
    expect(Number((db.prepare('SELECT COUNT(*) AS n FROM feed_sync_outbox WHERE account_id = ?').get('acc-fr') as { n: number }).n)).toBe(0)

    // Unread local change enqueues mark_unread
    markUnreadItems([toUrlReadKey('https://news.example.com/freshrss-2')], db)
    const outbox3 = db.prepare('SELECT action FROM feed_sync_outbox WHERE account_id = ?').all('acc-fr') as Array<{ action: string }>
    expect(outbox3[0]?.action).toBe('mark_unread')

    expect(listFeedSyncAccounts(db).map((a) => a.id)).toEqual(['acc-fr'])
    expect(deleteFeedSyncAccount(db, 'acc-fr').ok).toBe(true)
    expect(listFeedSyncAccounts(db)).toHaveLength(0)
  })

  it('syncs Miniflux v1 REST with X-Auth-Token, PUT entries read status and bookmark', async () => {
    const db = getDatabase()
    const saved = saveFeedSyncAccount(db, {
      id: 'acc-mf',
      provider: 'miniflux',
      name: '自建 Miniflux',
      baseUrl: 'https://reader.example.com',
      username: 'bob',
      enabled: true,
    }, NOW.toISOString())
    expect(saved.ok).toBe(true)

    const requests: Array<{ url: string; method: string; headers: Record<string, string>; body?: string }> = []
    const fetchImpl: FeedSyncFetchImpl = async (url, init) => {
      requests.push({ url, method: init.method, headers: init.headers, body: init.body })
      expect(init.headers['X-Auth-Token']).toBe('mf-token-xyz')
      expect(init.redirect).toBe('error')
      if (url.endsWith('/v1/categories')) return jsonResponse(200, [{ id: 7, title: '科技' }])
      if (url.endsWith('/v1/feeds')) {
        return jsonResponse(200, [
          { id: 11, title: 'Miniflux 科技源', feed_url: 'https://mf.example.com/feed.xml', site_url: 'https://mf.example.com', category: { id: 7, title: '科技' } },
        ])
      }
      if (url.includes('/v1/entries?')) {
        return jsonResponse(200, {
          entries: [
            {
              id: 501,
              title: 'Miniflux 已读文章',
              url: 'https://mf.example.com/post-501',
              content: '<p>content 501</p>',
              published_at: '2026-12-16T10:00:00.000Z',
              status: 'read',
              starred: true,
              feed: { title: 'Miniflux 科技源' },
            },
            {
              id: 502,
              title: 'Miniflux 未读播客',
              url: 'https://mf.example.com/post-502',
              content: '<p>content 502</p>',
              published_at: '2026-12-16T11:00:00.000Z',
              status: 'unread',
              starred: false,
              feed: { title: 'Miniflux 科技源' },
              enclosure: { url: 'https://cdn.example.com/mf-ep.m4a', mime_type: 'audio/mp4' },
            },
          ],
        })
      }
      if (url.endsWith('/v1/entries') && init.method === 'PUT') {
        const body = JSON.parse(init.body ?? '{}') as { entry_ids?: number[]; status?: string }
        expect(body.entry_ids?.[0]).toBe(501)
        return textResponse(204, '')
      }
      if (url.endsWith('/v1/entries/502/bookmark') && init.method === 'PUT') {
        expect(JSON.parse(init.body ?? '{}')).toEqual({ bookmarked: true })
        return textResponse(204, '')
      }
      return textResponse(404, 'not found')
    }

    const result = await syncFeedSyncAccount(db, 'acc-mf', {
      secret: { apiToken: 'mf-token-xyz' },
      fetchImpl,
      now: NOW,
    })
    expect(result.ok).toBe(true)
    expect(result.groups).toBe(1)
    expect(result.imported).toBe(2)
    expect(result.markedRead).toBe(1)
    expect(result.markedStarred).toBe(1)

    const groups = db.prepare('SELECT name FROM feed_groups').all() as Array<{ name: string }>
    expect(groups.map((g) => g.name)).toEqual(['科技'])
    const member = db.prepare('SELECT feed_url FROM feed_group_members').get() as { feed_url: string }
    expect(member.feed_url).toBe('https://mf.example.com/feed.xml')
    const audio = db.prepare("SELECT audio_url, audio_mime FROM sources WHERE url = 'https://mf.example.com/post-502'").get() as { audio_url: string | null; audio_mime: string | null }
    expect(audio).toEqual({ audio_url: 'https://cdn.example.com/mf-ep.m4a', audio_mime: 'audio/mp4' })

    // Star enqueued then flushed via bookmark PUT
    markReadItems([toUrlReadKey('https://mf.example.com/post-501')], db)
    db.prepare("UPDATE feed_sync_outbox SET action = 'star', remote_id = '502' WHERE account_id = 'acc-mf'").run()
    requests.length = 0
    const second = await syncFeedSyncAccount(db, 'acc-mf', {
      secret: { apiToken: 'mf-token-xyz' },
      fetchImpl,
      now: NOW,
    })
    expect(second.ok).toBe(true)
    expect(second.flushedOutbox).toBe(1)
    expect(requests.some((r) => r.url.endsWith('/v1/entries/502/bookmark') && r.method === 'PUT')).toBe(true)
  })

  it('isolates a failing feed-sync account so other enabled accounts still succeed', async () => {
    const db = getDatabase()
    saveFeedSyncAccount(db, { id: 'acc-bad', provider: 'freshrss', name: 'Bad', baseUrl: 'https://bad.example.com', username: 'u', enabled: true }, NOW.toISOString())
    saveFeedSyncAccount(db, { id: 'acc-good', provider: 'miniflux', name: 'Good', baseUrl: 'https://good.example.com', enabled: true }, NOW.toISOString())

    const fetchImpl: FeedSyncFetchImpl = async (url) => {
      if (url.startsWith('https://bad.example.com')) throw new Error('network down')
      if (url.endsWith('/v1/categories')) return jsonResponse(200, [])
      if (url.endsWith('/v1/feeds')) return jsonResponse(200, [])
      if (url.includes('/v1/entries?')) return jsonResponse(200, { entries: [] })
      return textResponse(404, 'not found')
    }
    const results = await syncAllEnabledFeedSyncAccounts(db, {
      readSecret: (id) => (id === 'acc-bad' ? JSON.stringify({ password: 'x' }) : JSON.stringify({ apiToken: 'tok' })),
      fetchImpl,
      now: NOW,
    })
    expect(results).toHaveLength(2)
    const bad = results.find((r) => r.accountId === 'acc-bad')
    const good = results.find((r) => r.accountId === 'acc-good')
    expect(bad?.ok).toBe(false)
    expect(bad?.error).toContain('network down')
    expect(good?.ok).toBe(true)
    const badRow = db.prepare('SELECT consecutive_failures, last_error FROM feed_sync_accounts WHERE id = ?').get('acc-bad') as { consecutive_failures: number; last_error: string | null }
    expect(badRow.consecutive_failures).toBe(1)
    expect(badRow.last_error).toContain('network down')
    // Disabled account is skipped
    saveFeedSyncAccount(db, { id: 'acc-off', provider: 'miniflux', name: 'Off', baseUrl: 'https://off.example.com', enabled: false }, NOW.toISOString())
    const skipped = await syncFeedSyncAccount(db, 'acc-off', { secret: { apiToken: 'x' }, fetchImpl, now: NOW })
    expect(skipped.ok).toBe(false)
    expect(skipped.skippedReason).toBe('disabled')
    const missing = await syncFeedSyncAccount(db, 'acc-good', { secret: null, fetchImpl, now: NOW })
    expect(missing.skippedReason).toBe('missing_secret')
  })
})

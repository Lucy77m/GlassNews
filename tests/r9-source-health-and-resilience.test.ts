import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it, vi } from 'vitest'
import { sanitizeSettings } from '../src/settings/defaults'
import { closeDatabase, getDatabase } from '../electron/backend/database'
import { parseFeedXml } from '../electron/backend/feed-parser'
import { DEFAULT_BROWSER_UA, RSS_READER_UA } from '../electron/backend/net-client'
import { computeAvgLatencyMs, computeCooldownUntil, probeBackendSources } from '../electron/backend/source-health'
import { parseAnthropicNewsHtml } from '../electron/backend/sources/global/anthropic'
import { readAibaseDate } from '../electron/backend/sources/cn/aibase'
import { syncBackendFeed } from '../electron/backend/sync-engine'

const root = mkdtempSync(join(tmpdir(), 'glassnews-r9-health-'))
vi.mock('electron', () => ({ app: { getPath: () => root } }))
afterAll(() => {
  closeDatabase()
  rmSync(root, { recursive: true, force: true })
})

const feed = (date = '') =>
  `<rss><item><title>Health check headline</title><link>https://example.org/article</link>${date}</item></rss>`

it('sends a polite UA first, retries a 406 once, and uses persisted validators for a metadata-only 304', async () => {
  const url = 'https://example.org/conditional.xml'
  const fetchImpl = vi.fn()
    .mockResolvedValueOnce(new Response('', { status: 406 }))
    .mockResolvedValueOnce(new Response(feed(), { headers: { etag: '"v1"', 'last-modified': 'Tue, 15 Dec 2026 00:00:00 GMT' } }))
    .mockResolvedValueOnce(new Response(null, { status: 304 }))
  expect(await syncBackendFeed(url, undefined, { fetchImpl })).toMatchObject({ ok: true, imported: 1 })
  expect(fetchImpl.mock.calls[0]?.[1].headers['User-Agent']).toBe(RSS_READER_UA)
  expect(fetchImpl.mock.calls[1]?.[1].headers['User-Agent']).toBe(DEFAULT_BROWSER_UA)
  expect(await syncBackendFeed(url, undefined, { fetchImpl })).toMatchObject({
    ok: true, notModified: true, httpStatus: 304, imported: 0, updated: 0, errorKind: 'not_modified',
  })
  expect(fetchImpl.mock.calls[2]?.[1].headers).toMatchObject({
    'If-None-Match': '"v1"', 'If-Modified-Since': 'Tue, 15 Dec 2026 00:00:00 GMT',
  })
  expect(getDatabase().prepare('SELECT etag, consecutive_failures FROM feeds WHERE url = ?').get(url)).toEqual({
    etag: '"v1"', consecutive_failures: 0,
  })
})

it('escalates cooldown and allows an explicit retry while retaining first-seen time for undated RSS', async () => {
  const url = 'https://example.org/cooldown.xml'
  const fetchImpl = vi.fn(async () => new Response('', { status: 429 }))
  for (let attempt = 0; attempt < 3; attempt++) {
    expect(await syncBackendFeed(url, undefined, { fetchImpl })).toMatchObject({ ok: false, errorKind: 'http_429' })
  }
  expect(await syncBackendFeed(url, undefined, { fetchImpl })).toMatchObject({ skippedReason: 'cooldown' })
  expect(fetchImpl).toHaveBeenCalledTimes(3)
  const goodFetch = async () => new Response(feed().replace('/article', '/undated'))
  expect(await syncBackendFeed(url, undefined, { fetchImpl: goodFetch, bypassCooldown: true })).toMatchObject({ ok: true })
  const timestampQuery = getDatabase().prepare("SELECT published_at FROM sources WHERE url = 'https://example.org/undated'")
  getDatabase().exec("UPDATE sources SET published_at = '2026-12-01T00:00:00.000Z' WHERE url = 'https://example.org/undated'")
  expect(await syncBackendFeed(url, undefined, { fetchImpl: goodFetch })).toMatchObject({ ok: true, imported: 0 })
  expect(timestampQuery.get()?.published_at).toBe('2026-12-01T00:00:00.000Z')
  expect(getDatabase().prepare('SELECT cooldown_until FROM feeds WHERE url = ?').get(url)?.cooldown_until).toBeNull()
  expect([2, 3, 4, 5, 7].map((n) => computeCooldownUntil(n, 0))).toEqual([
    null, '1970-01-01T00:15:00.000Z', '1970-01-01T00:30:00.000Z', '1970-01-01T01:00:00.000Z', '1970-01-01T01:00:00.000Z',
  ])
  expect(computeAvgLatencyMs(100, 200)).toBe(130)
})

it('caps feed entries, extracts public publication dates, and keeps catalog opt-outs', () => {
  expect(parseFeedXml(feed('<dc:date>2026-12-14</dc:date>').repeat(80))).toHaveLength(60)
  expect(parseFeedXml(feed('<created>2026-12-13</created>'), { maxEntries: 1 })[0]?.publishedAt).toBe('2026-12-13')
  const now = new Date('2026-12-15T01:00:00Z')
  expect(readAibaseDate('15分钟前 · AIbase', now)).toBe('2026-12-15T00:45:00.000Z')
  expect(parseAnthropicNewsHtml('<a href="/news/feature"><h2>A new Anthropic feature</h2><time datetime="2026-12-02">Dec 2</time></a>', now)[0]?.publishedAt)
    .toBe('2026-12-02T00:00:00.000Z')
  const retired = { id: 'chuapp', label: '触乐', url: 'https://www.chuapp.com/feed', category: 'culture', enabled: false }
  const custom = { ...retired, id: 'custom-chuapp', enabled: true }
  const input = { version: 1, sources: { rssCatalogVersion: 3, cnRssPresets: [retired], globalRssPresets: [custom] } }
  const migrated = sanitizeSettings(input)
  expect(migrated.sources.rssCatalogVersion).toBe(5)
  expect(migrated.sources.cnRssPresets).toEqual([])
  expect(migrated.sources.globalRssPresets).toEqual([custom])
})

it('probes a source without importing articles or replacing the stored validators', async () => {
  const url = 'https://example.org/probe.xml'
  const db = getDatabase()
  db.prepare('INSERT INTO feeds (id, url, etag) VALUES (?, ?, ?)').run('probe', url, '"v1"')
  const count = db.prepare('SELECT count(*) AS total FROM sources').get()?.total
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(feed(), { headers: { etag: '"probe"' } }))
  try {
    const result = await probeBackendSources({ scope: 'single', targetType: 'rss', feedUrl: url })
    expect(result.summary).toMatchObject({ total: 1, healthy: 1, failing: 0 })
    expect(result.items[0]).toMatchObject({ itemCount: 1, httpStatus: 200, ok: true })
    expect(db.prepare('SELECT etag FROM feeds WHERE url = ?').get(url)?.etag).toBe('"v1"')
    expect(db.prepare('SELECT count(*) AS total FROM sources').get()?.total).toBe(count)
  } finally {
    fetch.mockRestore()
  }
})

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, describe, expect, it, vi } from 'vitest'

const root = mkdtempSync(join(tmpdir(), 'glassnews-r26-w4-health-'))
vi.mock('electron', () => ({ app: { getPath: () => root } }))

import { closeDatabase, migrateDatabase } from '../electron/backend/database'
import { buildSourceQualityReport } from '../electron/backend/source-quality'
import { probeBackendSources, summarizePublishedTimes } from '../electron/backend/source-health'
import { sanitizeSourceProbe } from '../electron/ipc/r9-inputs'
import {
  SourceHealthCheckupPanel,
} from '@/components/settings/sections/sources/SourceHealthCheckupPanel'
import {
  buildProbeRequest,
  singleProbeRequestFor,
} from '@/components/settings/sections/sources/source-health-probe'
import type { SourceHealthProbeItem, SourceHealthProbeResult } from '@/contracts/r9'
import { translate } from '@/i18n'
import { setRuntimeLocale } from '@/i18n/runtime'
import { cloneDefaultSettings } from '@/settings/defaults'
import { updateSettings } from '@/settings/store'

const DAY_MS = 86_400_000
const NOW = '2026-12-20T12:00:00.000Z'

afterAll(() => {
  closeDatabase()
  rmSync(root, { recursive: true, force: true })
})

function rssXml(items: Array<{ title: string; link: string; date?: string }>): string {
  const body = items.map((item) => `<item><title>${item.title}</title><link>${item.link}</link>${item.date ? `<pubDate>${item.date}</pubDate>` : ''}</item>`).join('')
  return `<rss version="2.0"><channel><title>Fixture</title>${body}</channel></rss>`
}

describe('R26 W4 · runtime source probe packs, 304 and freshness', () => {
  it('sanitizes enabled source pack fields from IPC requests', () => {
    const sanitized = sanitizeSourceProbe({
      scope: 'enabled',
      enabledSourcePacks: { 'cn-tech-indie': true, 'dev-security': 'yes', 'not-a-pack': true },
      disabledPackSources: ['pack-cn-leiphone', 42, 'x'.repeat(200)],
    })
    expect(sanitized.enabledSourcePacks).toEqual({ 'cn-tech-indie': true })
    expect(sanitized.disabledPackSources).toEqual(['pack-cn-leiphone'])
  })

  it('includes enabled optional source packs in the probe, honoring network mode and disabled pack sources', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url.includes('daily.zhihu.com')) {
        return new Response(JSON.stringify({ stories: [{ id: 1, title: '知乎日报条目', hint: '导语' }] }), {
          status: 200, headers: { 'content-type': 'application/json' },
        })
      }
      return new Response(rssXml([{ title: `Pack ${url}`, link: `${url}/item-1`, date: new Date().toUTCString() }]), {
        status: 200, headers: { 'content-type': 'application/rss+xml' },
      })
    })
    try {
      const enabled = await probeBackendSources({
        scope: 'enabled',
        networkMode: 'cn-direct',
        enabledAdapterIds: [],
        cnRssFeeds: [],
        globalRssFeeds: [],
        customRssUrls: [],
        enabledSourcePacks: { 'cn-tech-indie': true, 'cn-culture-community': true, 'dev-security': true },
      })
      const ids = enabled.items.map((item) => item.id)
      expect(ids).toEqual(expect.arrayContaining([
        'pack-cn-solidot', 'pack-cn-leiphone', 'pack-cn-dgtle', 'pack-cn-appinn', 'pack-cn-cnblogs',
        'zhihu_daily', 'pack-cn-douban-movie', 'pack-cn-chinanews-culture',
      ]))
      // Global pack stays out of cn-direct probes.
      expect(ids).not.toContain('pack-lobsters')
      expect(enabled.summary).toMatchObject({ total: 10, failing: 0, notModified: 0 })
      const adapter = enabled.items.find((item) => item.id === 'zhihu_daily')
      expect(adapter).toMatchObject({ targetType: 'adapter', ok: true })
      expect(adapter?.newestItemAgeDays).toBeUndefined()
      expect(adapter?.missingTimeCount).toBeUndefined()

      const filtered = await probeBackendSources({
        scope: 'enabled',
        networkMode: 'cn-direct',
        enabledAdapterIds: [],
        cnRssFeeds: [],
        globalRssFeeds: [],
        customRssUrls: [],
        enabledSourcePacks: { 'cn-tech-indie': true },
        disabledPackSources: ['pack-cn-leiphone'],
      })
      expect(filtered.items.map((item) => item.id)).toEqual([
        'pack-cn-solidot', 'pack-cn-dgtle', 'pack-cn-appinn', 'pack-cn-cnblogs',
      ])

      const off = await probeBackendSources({
        scope: 'enabled',
        networkMode: 'cn-direct',
        enabledAdapterIds: [],
        cnRssFeeds: [],
        globalRssFeeds: [],
        customRssUrls: [],
      })
      expect(off.summary.total).toBe(0)
    } finally {
      fetchMock.mockRestore()
    }
  })

  it('counts RSS 304 conditional responses in summary.notModified without replacing stored validators', async () => {
    const url = 'https://example.org/r26-w4-conditional.xml'
    const { getDatabase } = await import('../electron/backend/database')
    const db = getDatabase()
    db.prepare(`
      INSERT OR REPLACE INTO feeds (id, url, title, enabled, etag, last_modified, consecutive_failures)
      VALUES ('probe-304', ?, 'Conditional', 1, '"v1"', 'Tue, 15 Dec 2026 00:00:00 GMT', 0)
    `).run(url)
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(null, { status: 304 }))
    try {
      const result = await probeBackendSources({ scope: 'single', targetType: 'rss', feedUrl: url })
      expect(result.summary).toMatchObject({ total: 1, healthy: 0, slow: 0, failing: 0, notModified: 1 })
      expect(result.items[0]).toMatchObject({
        targetType: 'rss', ok: true, errorKind: 'not_modified', httpStatus: 304,
        notModified: true, itemCount: 0, url,
      })
      const headers = fetchMock.mock.calls[0]?.[1]?.headers as Record<string, string>
      expect(headers).toMatchObject({
        'If-None-Match': '"v1"',
        'If-Modified-Since': 'Tue, 15 Dec 2026 00:00:00 GMT',
      })
      expect(db.prepare('SELECT etag, last_modified, consecutive_failures, error_kind FROM feeds WHERE url = ?').get(url)).toEqual({
        etag: '"v1"',
        last_modified: 'Tue, 15 Dec 2026 00:00:00 GMT',
        consecutive_failures: 0,
        error_kind: 'not_modified',
      })
    } finally {
      fetchMock.mockRestore()
    }
  })

  it('classifies newest item age, stale (>30d) and missing publish times', () => {
    const nowMs = Date.parse(NOW)
    const daysAgo = (days: number) => new Date(nowMs - days * DAY_MS).toISOString()
    expect(summarizePublishedTimes('rss', [daysAgo(30)], nowMs)).toEqual({
      newestItemAgeDays: 30, stale: false, missingTimeCount: 0,
    })
    expect(summarizePublishedTimes('rss', [daysAgo(31), daysAgo(45)], nowMs)).toEqual({
      newestItemAgeDays: 31, stale: true, missingTimeCount: 0,
    })
    expect(summarizePublishedTimes('rss', [daysAgo(2), undefined, 'not-a-date'], nowMs)).toEqual({
      newestItemAgeDays: 2, stale: false, missingTimeCount: 2,
    })
    expect(summarizePublishedTimes('rss', [undefined, undefined], nowMs)).toEqual({ missingTimeCount: 2 })
    expect(summarizePublishedTimes('weibo', [undefined, undefined], nowMs)).toEqual({})
  })

  it('reports stale and missing-time fields through the runtime probe', async () => {
    const url = 'https://example.org/r26-w4-stale.xml'
    const staleDate = new Date(Date.now() - 45 * DAY_MS).toUTCString()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(rssXml([
      { title: 'Old item', link: 'https://example.org/old-1', date: staleDate },
      { title: 'Old item 2', link: 'https://example.org/old-2', date: new Date(Date.now() - 50 * DAY_MS).toUTCString() },
      { title: 'Undated item', link: 'https://example.org/old-3' },
    ]), { status: 200, headers: { 'content-type': 'application/rss+xml' } }))
    try {
      const result = await probeBackendSources({ scope: 'single', targetType: 'rss', feedUrl: url })
      expect(result.items[0]).toMatchObject({
        ok: true, errorKind: 'ok', itemCount: 3, stale: true, missingTimeCount: 1,
      })
      expect(result.items[0]?.newestItemAgeDays).toBeCloseTo(45, 0)
      expect(result.summary).toMatchObject({ total: 1, healthy: 1, failing: 0, notModified: 0 })
    } finally {
      fetchMock.mockRestore()
    }
  })
})

describe('R26 W4 · local staleness estimate in source quality report', () => {
  it('adds local newest item age, stale flag and missing publish time count', () => {
    const db = new DatabaseSync(':memory:')
    migrateDatabase(db)
    try {
      const insert = (id: string, platform: string, label: string, publishedAt: string, timeBasis: string) => {
        db.prepare(`
          INSERT INTO sources (id, url, platform, region, title, excerpt, published_at, captured_at, sentiment, content_hash, raw_payload, source_label, time_basis)
          VALUES (?, ?, ?, 'cn', 'fixture title', 'fixture excerpt', ?, ?, 'neutral', ?, '{}', ?, ?)
        `).run(id, `https://example.test/${id}`, platform, publishedAt, publishedAt, `hash-${id}`, label, timeBasis)
      }
      insert('old-1', 'rss', 'Old Feed', '2026-11-01T12:00:00.000Z', 'source-published')
      insert('old-2', 'rss', 'Old Feed', '2026-11-10T12:00:00.000Z', 'unknown')
      insert('fresh-1', 'weibo', '微博', '2026-12-19T12:00:00.000Z', 'source-published')

      const report = buildSourceQualityReport(db, {}, { days: 90 }, new Date(NOW))
      const old = report.sources.find((item) => item.sourceLabel === 'Old Feed')
      expect(old).toMatchObject({ totalItems: 2, stale: true, missingTimeCount: 1 })
      expect(old?.newestItemAgeDays).toBe(40)
      const fresh = report.sources.find((item) => item.platform === 'weibo')
      expect(fresh).toMatchObject({ stale: false, missingTimeCount: 0 })
      expect(fresh?.newestItemAgeDays).toBe(1)
    } finally {
      db.close()
    }
  })
})

describe('R26 W4 · SourceHealthCheckupPanel freshness display and single-source retest', () => {
  const item = (
    overrides: Partial<SourceHealthProbeItem> & Pick<SourceHealthProbeItem, 'targetType' | 'id' | 'label'>,
  ): SourceHealthProbeItem => ({
    networkTier: 'cn-direct', ok: true, errorKind: 'ok', latencyMs: 100, itemCount: 2,
    hint: '响应正常', ...overrides,
  })

  it('builds probe requests that forward source pack settings and single-source actions', () => {
    const defaults = cloneDefaultSettings()
    const sources = {
      ...defaults.sources,
      networkMode: 'global' as const,
      enabledSourcePacks: { 'cn-tech-indie': true },
      disabledPackSources: ['pack-cn-leiphone'],
    }
    const lists = {
      enabledAdapterIds: ['weibo' as const],
      cnRssFeeds: [{ url: 'https://a.example/feed.xml' }],
      globalRssFeeds: [{ url: 'https://b.example/feed.xml' }],
      customRssUrls: ['https://c.example/feed.xml'],
    }
    expect(buildProbeRequest({ scope: 'enabled' }, sources, lists)).toMatchObject({
      scope: 'enabled', networkMode: 'global', enabledAdapterIds: ['weibo'],
      enabledSourcePacks: { 'cn-tech-indie': true }, disabledPackSources: ['pack-cn-leiphone'],
      cnRssFeeds: [{ url: 'https://a.example/feed.xml' }],
      globalRssFeeds: [{ url: 'https://b.example/feed.xml' }],
      customRssUrls: ['https://c.example/feed.xml'],
    })
    const single = buildProbeRequest({ scope: 'single', targetType: 'rss', feedUrl: 'https://x.example/feed' }, sources, lists)
    expect(single.cnRssFeeds).toEqual(sources.cnRssPresets)
    expect(single.globalRssFeeds).toEqual(sources.globalRssPresets)
    expect(single.customRssUrls).toEqual(sources.customRssUrls)

    expect(singleProbeRequestFor({ targetType: 'adapter', id: 'weibo' }))
      .toEqual({ scope: 'single', targetType: 'adapter', adapterId: 'weibo' })
    expect(singleProbeRequestFor({ targetType: 'rss', id: 'feed-1', url: 'https://example.org/feed.xml' }))
      .toEqual({ scope: 'single', targetType: 'rss', feedUrl: 'https://example.org/feed.xml' })
    expect(singleProbeRequestFor({ targetType: 'rss', id: 'feed-1' })).toBeNull()
  })

  it('renders stale, missing-time and 304 counters, retest buttons and no glass hosts', () => {
    setRuntimeLocale('zh-CN')
    const defaults = cloneDefaultSettings()
    updateSettings((previous) => ({
      ...previous,
      appearance: { ...previous.appearance, language: 'zh-CN' },
      sources: { ...previous.sources, networkMode: defaults.sources.networkMode },
    }))
    const report: SourceHealthProbeResult = {
      probedAt: NOW,
      items: [
        item({
          targetType: 'rss', id: 'feed-old', label: 'Old Feed', url: 'https://example.org/old.xml',
          newestItemAgeDays: 44, stale: true, missingTimeCount: 2,
        }),
        item({
          targetType: 'rss', id: 'feed-fresh', label: 'Fresh Feed', url: 'https://example.org/fresh.xml',
          newestItemAgeDays: 1, stale: false, missingTimeCount: 1,
        }),
        item({
          targetType: 'adapter', id: 'weibo', label: '微博', ok: false, errorKind: 'timeout',
          latencyMs: 500, itemCount: 0, hint: '连接超时', error: 'timeout',
        }),
      ],
      summary: { total: 3, healthy: 1, slow: 0, failing: 1, notModified: 1, avgLatencyMs: 233 },
    }
    const markup = renderToStaticMarkup(createElement(SourceHealthCheckupPanel, {
      health: { counts: { healthy: 1, slow: 0, cooldown: 0, failing: 1, idle: 0 }, report },
      probing: false,
      canProbe: true,
      failedCount: 1,
      onDisableFailures: () => {},
      onProbe: async () => {},
    }))
    expect(markup).toMatch(/data-health-metric="stale"><dt>[^<]+<\/dt><dd>1<\/dd>/)
    expect(markup).toMatch(/data-health-metric="missing-time"><dt>[^<]+<\/dt><dd>2<\/dd>/)
    expect(markup).toMatch(/data-health-metric="not-modified"><dt>[^<]+<\/dt><dd>1<\/dd>/)
    expect(markup).toContain(translate('zh-CN', 'settings.staleOver30Days').replace(/>/g, '&gt;'))
    expect(markup).toContain(translate('zh-CN', 'settings.missingPublishTime'))
    expect(markup).toContain(translate('zh-CN', 'settings.notModified304'))
    expect(markup).toContain(translate('zh-CN', 'settings.retestSingleSource'))
    expect(markup).toContain('Old Feed')
    expect(markup).toContain(translate('zh-CN', 'settings.staleDaysUnupdated', { days: 44 }))
    expect(markup).not.toContain('data-glass-host')
    expect(markup).not.toContain('Fresh Feed')
  })
})

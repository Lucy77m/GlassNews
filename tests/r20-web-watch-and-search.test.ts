import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseHTML } from 'linkedom'

const rootStub = vi.hoisted(() => ({ root: '' }))
vi.mock('electron', () => ({ app: { getPath: () => rootStub.root || process.cwd() } }))

import { getDatabase, resetDatabaseForTests } from '../electron/backend/database'
import {
  assertSafeWatchUrl,
  fetchWatchText,
  parseSafePublishedDate,
} from '../electron/backend/watch-net'
import {
  createWebWatchSource,
  deleteWebWatchSource,
  getWebWatchSource,
  inferWebWatchSelectors,
  listWebWatchSources,
  previewWebWatchPage,
  syncWebWatchSource,
  testWebWatchSelectors,
  updateWebWatchSource,
} from '../electron/backend/web-watch-engine'
import {
  createSearchWatchFeed,
  getSearchWatchFeed,
  listSearchWatchFeeds,
  syncSearchWatchFeed,
  unwrapBingNewsLink,
  updateSearchWatchFeed,
  deleteSearchWatchFeed,
} from '../electron/backend/search-watch-engine'
import { syncBackendAll } from '../electron/backend/sync-engine'
import { collectProtectedEntities } from '../electron/backend/storage-maintenance'
import {
  buildElementPath,
  computeSelectorCoverage,
  extractItemsFromDocument,
  inferSelectorsFromDocument,
  validateRecipeJson,
  type DomDocumentLike,
} from '../src/lib/selector-infer'

const NOW = new Date('2026-12-17T12:00:00.000Z')

const DEMO_HTML = `<!doctype html><html><head><title>Demo News</title>
<script>window.__xss = 1</script>
<meta http-equiv="refresh" content="0;url=https://evil.example/">
</head><body>
<header><nav><a href="/home">Home</a></nav></header>
<main><div class="news-list">
<article class="news-item"><h2 class="title"><a href="/a/1" onclick="alert(1)">第一篇文章标题</a></h2><p class="summary">摘要一：芯片良率提升</p><time datetime="2026-12-16T08:00:00.000Z">12-16</time></article>
<article class="news-item"><h2 class="title"><a href="/a/2">第二篇文章标题</a></h2><p class="summary">摘要二：模型发布</p><time datetime="2026-12-16T09:00:00.000Z">12-16</time></article>
<article class="news-item"><h2 class="title"><a href="/a/3" href="javascript:alert(1)">第三篇文章标题</a></h2><p class="summary">摘要三：市场动态</p><span>无日期</span></article>
</div></main>
<iframe src="https://evil.example/frame"></iframe>
<form action="/steal"><input name="q" onfocus="alert(2)"></form>
<a href="javascript:alert(3)" id="bad">bad link</a>
<img src="x" onerror="alert(4)">
</body></html>`

function htmlResponse(text: string, status = 200, contentType = 'text/html; charset=utf-8'): Response {
  return new Response(text, { status, headers: { 'content-type': contentType } })
}

beforeEach(() => {
  rootStub.root = mkdtempSync(join(tmpdir(), 'gn-r20-w3-'))
  resetDatabaseForTests()
})

afterEach(() => {
  resetDatabaseForTests()
  if (rootStub.root) rmSync(rootStub.root, { recursive: true, force: true })
})

function createDb() {
  return getDatabase()
}

function findNode(nodes: Array<{ tag: string; candidateIndex?: number; pickerPath?: string; children: unknown[] }>, predicate: (node: any) => boolean): any {
  for (const node of nodes) {
    if (predicate(node)) return node
    const found = findNode(node.children as any[], predicate)
    if (found) return found
  }
  return null
}

describe('R20 Wave W3 · selector inference, visual web watch and topic search feeds', () => {
  it('infers 1-point and 2-point LCA selectors with coverage and validates recipe JSON', () => {
    const { document } = parseHTML(DEMO_HTML)
    const doc = document as unknown as DomDocumentLike
    const articles = doc.querySelectorAll!('article')
    expect(articles.length).toBe(3)

    const onePoint = inferSelectorsFromDocument(doc, { clicked: articles[0] as any, baseUrl: 'https://demo.example/list' })
    expect(onePoint).not.toBeNull()
    expect(onePoint!.itemSelector).toContain('article')
    expect(onePoint!.linkSelector).toBe('a[href]')
    expect(onePoint!.dateSelector).toBe('time')
    expect(onePoint!.matchedCount).toBe(3)
    expect(onePoint!.confidence).toBeGreaterThan(0.5)

    const twoPoint = inferSelectorsFromDocument(doc, {
      points: [articles[0] as any, articles[2] as any],
      baseUrl: 'https://demo.example/list',
    })
    expect(twoPoint).not.toBeNull()
    expect(twoPoint!.itemSelector).toContain('article')
    expect(twoPoint!.matchedCount).toBe(3)

    const items = extractItemsFromDocument(doc, twoPoint!, 'https://demo.example/list')
    expect(items[0].title).toBe('第一篇文章标题')
    expect(items[0].link).toBe('https://demo.example/a/1')
    expect(items[0].date).toBe('2026-12-16T08:00:00.000Z')
    expect(items[2].date).toBeUndefined()
    const coverage = computeSelectorCoverage(items, 3)
    expect(coverage.coverage).toBe(1)

    expect(validateRecipeJson(JSON.stringify(twoPoint)).ok).toBe(true)
    expect(validateRecipeJson('{bad').ok).toBe(false)
    expect(validateRecipeJson({ ...twoPoint, version: 2 }).ok).toBe(false)
    expect(validateRecipeJson({ ...twoPoint, itemSelector: 'article { color: red }' }).ok).toBe(false)
    expect(validateRecipeJson({ ...twoPoint, linkSelector: 'a[href="javascript:alert(1)"]' }).ok).toBe(false)
    expect(buildElementPath(articles[0] as any)).toContain('article:nth-of-type(1)')
  })

  it('blocks SSRF targets, credentials, private ranges and non-http protocols', () => {
    for (const bad of [
      'http://127.0.0.1/',
      'http://localhost:8080/',
      'http://169.254.169.254/latest/meta-data/',
      'http://10.0.0.5/admin',
      'http://192.168.1.1/',
      'http://172.16.0.1/',
      'http://[::1]/',
      'https://example.com:8443/',
      'https://[::ffff:127.0.0.1]/',
      'https://user:pass@example.com/',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'http://0.0.0.0/',
    ]) {
      expect(() => assertSafeWatchUrl(bad), bad).toThrow()
    }
    expect(assertSafeWatchUrl('https://news.example.com/list').toString()).toBe('https://news.example.com/list')
    expect(assertSafeWatchUrl('https://fda.gov/list').toString()).toBe('https://fda.gov/list')
    expect(parseSafePublishedDate('2099-01-01T00:00:00.000Z', NOW.getTime())).toBeUndefined()
    expect(parseSafePublishedDate('not-a-date', NOW.getTime())).toBeUndefined()
    expect(parseSafePublishedDate('2026-12-16T08:00:00.000Z', NOW.getTime())).toBe('2026-12-16T08:00:00.000Z')
  })

  it('strips scripts/iframes/forms/event attrs and exposes only sanitized preview nodes', async () => {
    const preview = await previewWebWatchPage('https://demo.example/list', {
      fetchImpl: async () => htmlResponse(DEMO_HTML),
    })
    expect(preview.ok).toBe(true)
    expect(preview.strippedCounts.scripts).toBeGreaterThanOrEqual(1)
    expect(preview.strippedCounts.iframes).toBeGreaterThanOrEqual(1)
    expect(preview.strippedCounts.forms).toBeGreaterThanOrEqual(1)
    expect(preview.strippedCounts.metaRefresh).toBeGreaterThanOrEqual(1)
    expect(preview.strippedCounts.eventAttrs).toBeGreaterThanOrEqual(1)
    expect(preview.strippedCounts.unsafeLinks).toBeGreaterThanOrEqual(1)
    expect(preview.itemCount).toBe(3)
    expect(preview.inferredRecipe?.matchedCount).toBe(3)
    const serialized = JSON.stringify(preview.nodes)
    expect(serialized).not.toContain('<script')
    expect(serialized).not.toContain('javascript:')
    expect(serialized).not.toContain('onerror')
    expect(serialized).not.toContain('evil.example/frame')
    const candidate = findNode(preview.nodes as any[], (n) => n.candidateIndex === 0)
    expect(candidate).not.toBeNull()
    expect(candidate.pickerPath).toBeTruthy()
    expect(candidate.children.length).toBeGreaterThan(0)

    // Private targets are rejected before fetch is invoked
    let called = false
    const blocked = await previewWebWatchPage('http://127.0.0.1/', {
      fetchImpl: async () => {
        called = true
        return htmlResponse('x')
      },
    })
    expect(blocked.ok).toBe(false)
    expect(called).toBe(false)
  })

  it('tests selectors, infers from picker paths and creates/updates/deletes web watch sources', async () => {
    const db = createDb()
    try {
      const tested = await testWebWatchSelectors(
        {
          pageUrl: 'https://demo.example/list',
          itemSelector: 'article.news-item',
          titleSelector: 'h2',
          linkSelector: 'a[href]',
          summarySelector: 'p',
          dateSelector: 'time',
        },
        { fetchImpl: async () => htmlResponse(DEMO_HTML) },
      )
      expect(tested.ok).toBe(true)
      expect(tested.matchedCount).toBe(3)
      expect(tested.coverage).toBe(1)
      expect(tested.items[0].link).toBe('https://demo.example/a/1')

      const invalid = await testWebWatchSelectors(
        {
          pageUrl: 'https://demo.example/list',
          itemSelector: 'article { }',
          titleSelector: 'h2',
          linkSelector: 'a',
        },
        { fetchImpl: async () => htmlResponse(DEMO_HTML) },
      )
      expect(invalid.ok).toBe(false)
      expect(invalid.error).toBeTruthy()

      // Infer from picker path harvested from preview
      const preview = await previewWebWatchPage('https://demo.example/list', {
        fetchImpl: async () => htmlResponse(DEMO_HTML),
      })
      const candidate = findNode(preview.nodes as any[], (n) => n.candidateIndex === 0)
      const inferred = await inferWebWatchSelectors(
        { pageUrl: 'https://demo.example/list', pointPaths: [candidate.pickerPath, candidate.pickerPath.replace(/nth-of-type\(1\)/, 'nth-of-type(3)')] },
        { fetchImpl: async () => htmlResponse(DEMO_HTML) },
      )
      expect(inferred.ok).toBe(true)
      expect(inferred.recipe).toBeTruthy()
      expect(inferred.matchedCount).toBe(3)

      const created = createWebWatchSource(db, {
        name: '示例监测',
        pageUrl: 'https://demo.example/list',
        itemSelector: 'article.news-item',
        titleSelector: 'h2',
        linkSelector: 'a[href]',
        summarySelector: 'p',
        dateSelector: 'time',
      }, NOW.toISOString())
      expect(created.ok).toBe(true)
      const id = created.ok ? created.source.id : ''
      expect(listWebWatchSources(db)).toHaveLength(1)
      const duplicate = createWebWatchSource(db, {
        name: '重复',
        pageUrl: 'https://demo.example/list',
        itemSelector: 'article',
        titleSelector: 'h2',
        linkSelector: 'a',
      }, NOW.toISOString())
      expect(duplicate.ok).toBe(false)
      const updated = updateWebWatchSource(db, id, { name: '示例监测 2', enabled: false }, NOW.toISOString())
      expect(updated.ok).toBe(true)
      if (updated.ok) {
        expect(updated.source.name).toBe('示例监测 2')
        expect(updated.source.enabled).toBe(false)
      }
      expect(getWebWatchSource(db, id)?.name).toBe('示例监测 2')
      expect(deleteWebWatchSource(db, id).ok).toBe(true)
      expect(listWebWatchSources(db)).toHaveLength(0)
      // Bad selectors rejected
      expect(updateWebWatchSource(db, 'missing', { name: 'x' }).ok).toBe(false)
      const bad = createWebWatchSource(db, {
        name: 'bad',
        pageUrl: 'http://127.0.0.1/x',
        itemSelector: 'article',
        titleSelector: 'h2',
        linkSelector: 'a',
      })
      expect(bad.ok).toBe(false)
    } finally {
      void 0
    }
  })

  it('syncs web watch with honest unknown vs source-published time and cooldown', async () => {
    const db = createDb()
    try {
      // Selector without date field => all items must be unknown time
      const noDate = createWebWatchSource(db, {
        name: '无日期监测',
        pageUrl: 'https://demo.example/no-date',
        itemSelector: 'article.news-item',
        titleSelector: 'h2',
        linkSelector: 'a[href]',
        summarySelector: 'p',
        dateSelector: '',
        category: 'tech',
      }, NOW.toISOString())
      expect(noDate.ok).toBe(true)
      const noDateId = noDate.ok ? noDate.source.id : ''
      const noDateSync = await syncWebWatchSource(db, noDateId, {
        now: NOW,
        fetchImpl: async () => htmlResponse(DEMO_HTML),
      })
      expect(noDateSync.ok).toBe(true)
      expect(noDateSync.imported).toBe(3)
      const rows = db.prepare("SELECT url, time_basis, published_at, captured_at FROM sources WHERE source_label = ?").all('网页监测 · 无日期监测') as Array<Record<string, string>>
      expect(rows).toHaveLength(3)
      for (const row of rows) {
        expect(row.time_basis).toBe('unknown')
        expect(row.published_at).toBe(row.captured_at)
      }

      // With valid date selector, valid items must be source-published and invalid/missing must stay unknown
      const dated = createWebWatchSource(db, {
        name: '带日期监测',
        pageUrl: 'https://demo.example/dated',
        itemSelector: 'article.news-item',
        titleSelector: 'h2',
        linkSelector: 'a[href]',
        summarySelector: 'p',
        dateSelector: 'time',
        category: 'tech',
      }, NOW.toISOString())
      expect(dated.ok).toBe(true)
      const datedId = dated.ok ? dated.source.id : ''
      const datedSync = await syncWebWatchSource(db, datedId, {
        now: NOW,
        fetchImpl: async () => htmlResponse(DEMO_HTML),
      })
      expect(datedSync.ok).toBe(true)
      const datedRows = db.prepare("SELECT url, time_basis, published_at FROM sources WHERE source_label = ? ORDER BY url").all('网页监测 · 带日期监测') as Array<Record<string, string>>
      expect(datedRows).toHaveLength(3)
      expect(datedRows.find((r) => r.url.endsWith('/a/1'))?.time_basis).toBe('source-published')
      expect(datedRows.find((r) => r.url.endsWith('/a/1'))?.published_at).toBe('2026-12-16T08:00:00.000Z')
      expect(datedRows.find((r) => r.url.endsWith('/a/3'))?.time_basis).toBe('unknown')
      const sourceAfter = getWebWatchSource(db, datedId)
      expect(sourceAfter?.lastSuccessAt).toBe(NOW.toISOString())
      expect(sourceAfter?.consecutiveFailures).toBe(0)
      expect(sourceAfter?.itemCount).toBe(3)

      // Failure puts source in cooldown; immediate retry is skipped
      const failing = await syncWebWatchSource(db, datedId, {
        now: new Date('2026-12-17T13:00:00.000Z'),
        fetchImpl: async () => htmlResponse('not found', 404),
      })
      expect(failing.ok).toBe(false)
      const afterFail = getWebWatchSource(db, datedId)
      expect(afterFail?.consecutiveFailures).toBe(1)
      expect(afterFail?.cooldownUntil).toBeTruthy()
      let fetchCalls = 0
      const cooled = await syncWebWatchSource(db, datedId, {
        now: new Date('2026-12-17T13:01:00.000Z'),
        fetchImpl: async () => {
          fetchCalls += 1
          return htmlResponse(DEMO_HTML)
        },
      })
      expect(cooled.ok).toBe(false)
      expect(cooled.skippedReason).toBe('cooldown')
      expect(fetchCalls).toBe(0)
    } finally {
      void 0
    }
  })

  it('supports bing/google/custom RSS providers with unwrap, exclude terms and healthy quota accounting', async () => {
    const db = createDb()
    try {
      expect(unwrapBingNewsLink('https://www.bing.com/news/apiclick.aspx?ref=FexRss&url=https%3A%2F%2Fexample.com%2Fnews%2F1&c=1')).toBe('https://example.com/news/1')
      expect(unwrapBingNewsLink('https://www.bing.com/news/apiclick.aspx?url=http%3A%2F%2F127.0.0.1%2Fx')).toBe('')

      const rssXml = `<?xml version="1.0"?><rss><channel>
<item><title>AI chip 突破</title><link>https://www.bing.com/news/apiclick.aspx?url=https%3A%2F%2Fexample.com%2Fnews%2F1&amp;c=1</link><description>芯片进展</description><pubDate>Wed, 16 Dec 2026 08:00:00 GMT</pubDate></item>
<item><title>广告推广内容</title><link>https://www.bing.com/news/apiclick.aspx?url=https%3A%2F%2Fads.example.com%2Fpromo&amp;c=1</link><description>推广</description><pubDate>Wed, 16 Dec 2026 09:00:00 GMT</pubDate></item>
<item><title>AI 模型发布</title><link>https://www.bing.com/news/apiclick.aspx?url=https%3A%2F%2Fexample.com%2Fnews%2F2&amp;c=1</link><description>模型进展</description><pubDate>Wed, 16 Dec 2026 10:00:00 GMT</pubDate></item>
</channel></rss>`

      const updateCalls: Array<{ url: string; method: string }> = []
      const bingFetch = async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input)
        updateCalls.push({ url, method: String(init?.method ?? 'GET') })
        return htmlResponse(rssXml, 200, 'application/rss+xml')
      }

      const feed = createSearchWatchFeed(db, {
        name: 'Bing 追踪',
        query: 'AI 芯片',
        excludeTerms: ['推广'],
        provider: 'bing-news-rss',
        dailyQuotaLimit: 1,
        category: 'tech',
      }, NOW.toISOString())
      expect(feed.ok).toBe(true)
      const id = feed.ok ? feed.feed.id : ''
      expect(listSearchWatchFeeds(db)).toHaveLength(1)

      const first = await syncSearchWatchFeed(db, id, { now: NOW, fetchImpl: bingFetch })
      expect(first.ok).toBe(true)
      expect(first.imported).toBe(2)
      expect(first.quotaRemaining).toBe(0)
      expect(updateCalls[0].url).toContain('bing.com/news/search?q=AI%20%E8%8A%AF%E7%89%87')
      const ingested = db.prepare("SELECT url, title, time_basis, published_at FROM sources WHERE source_label = ? ORDER BY url").all('搜索追踪 · Bing 追踪') as Array<Record<string, string>>
      expect(ingested.map((r) => r.url)).toEqual(['https://example.com/news/1', 'https://example.com/news/2'])
      expect(ingested.every((r) => r.time_basis === 'source-published')).toBe(true)
      expect(ingested.some((r) => r.title.includes('推广'))).toBe(false)
      expect(getSearchWatchFeed(db, id)?.dailyRequestsUsed).toBe(1)

      // Quota exceeded: no fetch, honest skippedReason
      const second = await syncSearchWatchFeed(db, id, { now: NOW, fetchImpl: bingFetch })
      expect(second.ok).toBe(false)
      expect(second.skippedReason).toBe('quota_exceeded')
      expect(updateCalls).toHaveLength(1)
      // Next day resets quota
      const nextDay = await syncSearchWatchFeed(db, id, { now: new Date('2026-12-18T01:00:00.000Z'), fetchImpl: bingFetch })
      expect(nextDay.ok).toBe(true)
      expect(updateCalls).toHaveLength(2)

      // Google News locale + custom template validation
      const googleFeed = createSearchWatchFeed(db, {
        name: 'Google 全球',
        query: 'OpenAI',
        provider: 'google-news-rss',
        region: 'global',
        language: 'en-US',
        excludeTerms: [],
        dailyQuotaLimit: 5,
      }, NOW.toISOString())
      expect(googleFeed.ok).toBe(true)
      let googleUrl = ''
      const googleSync = await syncSearchWatchFeed(db, googleFeed.ok ? googleFeed.feed.id : '', {
        now: NOW,
        fetchImpl: async (input) => {
          googleUrl = String(input)
          return htmlResponse(rssXml, 200, 'application/rss+xml')
        },
      })
      expect(googleSync.ok).toBe(true)
      expect(googleUrl).toContain('news.google.com/rss/search?q=OpenAI')
      expect(googleUrl).toContain('hl=en-US')
      expect(googleUrl).toContain('ceid=US:en')

      const badTemplate = createSearchWatchFeed(db, {
        name: 'bad template',
        query: 'x',
        provider: 'custom-rss-template',
        customTemplateUrl: 'https://news.example.com/rss?q=static',
      })
      expect(badTemplate.ok).toBe(false)
      const ssrfTemplate = createSearchWatchFeed(db, {
        name: 'ssrf template',
        query: 'x',
        provider: 'custom-rss-template',
        customTemplateUrl: 'http://127.0.0.1/rss?q={query}',
      })
      expect(ssrfTemplate.ok).toBe(false)
      const goodTemplate = createSearchWatchFeed(db, {
        name: 'custom template',
        query: '芯片',
        provider: 'custom-rss-template',
        customTemplateUrl: 'https://news.example.com/rss?q={query}',
      }, NOW.toISOString())
      expect(goodTemplate.ok).toBe(true)
      const customSync = await syncSearchWatchFeed(db, goodTemplate.ok ? goodTemplate.feed.id : '', {
        now: NOW,
        fetchImpl: async (input) => {
          expect(String(input)).toContain('news.example.com/rss?q=%E8%8A%AF%E7%89%87')
          return htmlResponse(rssXml, 200, 'application/rss+xml')
        },
      })
      expect(customSync.ok).toBe(true)

      const revised = updateSearchWatchFeed(db, id, { name: 'Bing 追踪 v2', dailyQuotaLimit: 3 }, NOW.toISOString())
      expect(revised.ok).toBe(true)
      expect(deleteSearchWatchFeed(db, id).ok).toBe(true)
    } finally {
      void 0
    }
  })

  it('gates BYOK search providers behind safeStorage-provided keys and enforces https endpoints', async () => {
    const db = createDb()
    try {
      const tavily = createSearchWatchFeed(db, {
        name: 'Tavily 追踪',
        query: 'AI chips',
        provider: 'tavily',
        dailyQuotaLimit: 5,
      }, NOW.toISOString())
      expect(tavily.ok).toBe(true)
      const tavilyId = tavily.ok ? tavily.feed.id : ''

      // Missing key => skipped, no network, quota not consumed
      let calls = 0
      const missing = await syncSearchWatchFeed(db, tavilyId, {
        now: NOW,
        readApiKey: () => null,
        fetchImpl: async () => {
          calls += 1
          return htmlResponse('{}')
        },
      })
      expect(missing.ok).toBe(false)
      expect(missing.skippedReason).toBe('missing_api_key')
      expect(calls).toBe(0)
      expect(getSearchWatchFeed(db, tavilyId)?.dailyRequestsUsed).toBe(0)

      const seen: Array<{ url: string; init?: RequestInit }> = []
      const ok = await syncSearchWatchFeed(db, tavilyId, {
        now: NOW,
        readApiKey: (provider) => (provider === 'tavily' ? 'tvly-fixture-key' : null),
        fetchImpl: async (input, init) => {
          seen.push({ url: String(input), init })
          return htmlResponse(JSON.stringify({
            results: [
              { title: 'Tavily result one', url: 'https://news.example.com/a', content: 'snippet', published_date: '2026-12-16T00:00:00.000Z' },
              { title: 'Private host result', url: 'http://127.0.0.1/x', content: 'blocked' },
            ],
          }), 200, 'application/json')
        },
      })
      expect(ok.ok).toBe(true)
      expect(ok.imported).toBe(1)
      expect(seen[0].url).toBe('https://api.tavily.com/search')
      expect(seen[0].init?.method).toBe('POST')
      const headers = new Headers(seen[0].init?.headers as HeadersInit)
      expect(headers.get('authorization')).toBe('Bearer tvly-fixture-key')
      const body = JSON.parse(String(seen[0].init?.body))
      expect(body.query).toBe('AI chips')
      expect(body.topic).toBe('news')

      // Custom search API requires configured https endpoint
      const custom = createSearchWatchFeed(db, {
        name: '自定义搜索',
        query: 'deepseek',
        provider: 'custom-search-api',
        dailyQuotaLimit: 5,
      }, NOW.toISOString())
      const customId = custom.ok ? custom.feed.id : ''
      const noEndpoint = await syncSearchWatchFeed(db, customId, {
        now: NOW,
        readApiKey: () => 'custom-key',
        fetchImpl: async () => htmlResponse('{}'),
      })
      expect(noEndpoint.ok).toBe(false)
      expect(noEndpoint.error).toContain('端点')
      const badEndpoint = await syncSearchWatchFeed(db, customId, {
        now: NOW,
        readApiKey: () => 'custom-key',
        searchProviders: { customSearchEndpoint: 'http://127.0.0.1/search' },
        fetchImpl: async () => htmlResponse('{}'),
      })
      expect(badEndpoint.ok).toBe(false)
    } finally {
      void 0
    }
  })

  it('integrates watch sources into syncBackendAll and retention protection', async () => {
    const db = createDb()
    try {
      const created = createWebWatchSource(db, {
        name: '集成监测',
        pageUrl: 'https://demo.example/list',
        itemSelector: 'article.news-item',
        titleSelector: 'h2',
        linkSelector: 'a[href]',
        summarySelector: 'p',
        dateSelector: 'time',
        category: 'tech',
      }, NOW.toISOString())
      expect(created.ok).toBe(true)

      const sync = await syncBackendAll({
        networkMode: 'cn-direct',
        enabledAdapterIds: [],
        fetchImpl: async () => htmlResponse(DEMO_HTML, 200, 'text/html'),
        now: NOW,
      } as never)
      expect(sync.feedResults.length).toBe(1)
      expect(sync.feedResults[0].ok).toBe(true)
      expect(sync.totalImported).toBeGreaterThanOrEqual(3)
      const topicCount = db.prepare('SELECT COUNT(*) AS n FROM topics').get() as { n: number }
      expect(Number(topicCount.n)).toBeGreaterThan(0)

      // Copilot-scoped topic sessions protect referenced topics from retention pruning
      db.prepare("INSERT INTO copilot_sessions(id, title, scope_kind, scope_url, created_at, updated_at) VALUES ('cs-protect', 't', 'article', 'https://demo.example/a/1', ?, ?)").run(NOW.toISOString(), NOW.toISOString())
      const protectedEntities = collectProtectedEntities(db, rootStub.root || process.cwd())
      expect(protectedEntities.urls.has('https://demo.example/a/1')).toBe(true)
    } finally {
      void 0
    }
  })
})

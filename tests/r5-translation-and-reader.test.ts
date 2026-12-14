import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const tempRoot = mkdtempSync(join(tmpdir(), 'glassnews-r5-reader-'))

vi.mock('electron', () => ({
  app: { getPath: () => tempRoot },
}))

const {
  bingCnWebProvider,
  edgeTranslateProvider,
  googleGtxProvider,
  resetBingTokenCacheForTests,
  runFreeDirectTranslation,
} = await import('../electron/free-translation')
const {
  buildReaderWebPreferences,
  READER_WEB_PARTITION,
  validateReaderWebUrl,
} = await import('../electron/reader-webview')
const backend = await import('../electron/backend-service')
const { getDatabase } = await import('../electron/backend/database')
const { parseFeedXml } = await import('../electron/backend/feed-parser')
const { sanitizeChromiumRequestHeaders } = await import('../electron/backend/net-client')
const {
  clearTranslationCache,
  hydrateTranslationStore,
  resetTranslationStoreForTests,
  resolveTranslationEntry,
  translateUnits,
} = await import('@/lib/translation-store')
const {
  createBrowserPlatformAdapter,
  resetPlatformAdapter,
  setPlatformAdapter,
} = await import('@/platform')
const { cloneDefaultSettings } = await import('@/settings/defaults')

describe('Stage R5 · Free Keyless Translation & 3-Layer In-App Reading', () => {
  beforeEach(() => {
    resetBingTokenCacheForTests()
    backend.closeBackend()
    rmSync(join(tempRoot, 'glassnews.db'), { force: true })
    rmSync(join(tempRoot, 'glassnews.db-wal'), { force: true })
    rmSync(join(tempRoot, 'glassnews.db-shm'), { force: true })
  })

  afterEach(() => {
    resetTranslationStoreForTests()
    resetPlatformAdapter()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('routes edge-translatetext batch translation cleanly and restores glossary placeholders', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify([
          { translations: [{ text: '[[GN0]] 正在显著降低推理延迟' }] },
          { translations: [{ text: '新一代基准测试报告公布' }] },
        ]),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    )

    const result = await runFreeDirectTranslation(
      {
        targetLang: 'zh-CN',
        glossary: [{ source: 'priced in', target: '已计入预期' }],
        networkMode: 'cn-direct',
        units: [
          { unitId: 'u1', text: 'priced in latency drops', fieldKind: 'title', sourceLangHint: 'en' },
          { unitId: 'u2', text: 'New benchmark released', fieldKind: 'excerpt', sourceLangHint: 'en' },
        ],
      },
      { providers: [edgeTranslateProvider], fetchImpl: fetchMock },
    )

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.engineLabel).toBe('免费直译 · Edge')
      expect(result.engineTier).toBe('free')
      expect(result.items[0].translatedText).toBe('已计入预期 正在显著降低推理延迟')
      expect(result.items[1].translatedText).toBe('新一代基准测试报告公布')
    }
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('falls back to bing-cn-web on Edge failure and reuses cached Bing token', async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url.includes('edge.microsoft.com')) {
        return new Response('Service Unavailable', { status: 503 })
      }
      if (url === 'https://cn.bing.com/translator') {
        return new Response(
          '<div data-iid="translator.5029"></div><script>IG:"ABCDEF1234";var params_AbusePreventionHelper = [1734567,"tok-abc",600000];</script>',
          { status: 200, headers: { 'set-cookie': 'MUID=test123; Path=/' } },
        )
      }
      if (url.includes('cn.bing.com/ttranslatev3')) {
        return new Response(JSON.stringify([{ translations: [{ text: '必应免费译文' }] }]), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      return new Response('Not Found', { status: 404 })
    })

    const req = {
      targetLang: 'zh-CN' as const,
      glossary: [],
      networkMode: 'cn-direct' as const,
      units: [{ unitId: 'u1', text: 'Hello Bing fallback', fieldKind: 'title' as const }],
    }

    const first = await runFreeDirectTranslation(req, { fetchImpl: fetchMock })
    expect(first.ok).toBe(true)
    if (first.ok) {
      expect(first.engineLabel).toBe('免费直译 · Bing')
      expect(first.items[0].translatedText).toBe('必应免费译文')
    }

    const pageHitsAfterFirst = fetchMock.mock.calls.filter(([u]) => String(u) === 'https://cn.bing.com/translator').length
    expect(pageHitsAfterFirst).toBe(1)

    const second = await runFreeDirectTranslation(req, { fetchImpl: fetchMock })
    expect(second.ok).toBe(true)
    const pageHitsAfterSecond = fetchMock.mock.calls.filter(([u]) => String(u) === 'https://cn.bing.com/translator').length
    // Token reused from memory cache; translator HTML is not re-fetched
    expect(pageHitsAfterSecond).toBe(1)
  })

  it('uses google-gtx as third fallback only in global mode and skips 429 cleanly', async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url.includes('edge.microsoft.com') || url.includes('cn.bing.com')) {
        return new Response('Blocked', { status: 502 })
      }
      if (url.includes('translate.googleapis.com')) {
        return new Response(JSON.stringify([[['谷歌直译结果', 'Google gtx']]]), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      return new Response('Not Found', { status: 404 })
    })

    const cnRes = await runFreeDirectTranslation(
      {
        targetLang: 'zh-CN',
        glossary: [],
        networkMode: 'cn-direct',
        units: [{ unitId: 'u1', text: 'Global test', fieldKind: 'title' }],
      },
      { fetchImpl: fetchMock },
    )
    expect(cnRes.ok).toBe(false)

    const globalRes = await runFreeDirectTranslation(
      {
        targetLang: 'zh-CN',
        glossary: [],
        networkMode: 'global',
        units: [{ unitId: 'u1', text: 'Global test', fieldKind: 'title' }],
      },
      { fetchImpl: fetchMock },
    )
    expect(globalRes.ok).toBe(true)
    if (globalRes.ok) {
      expect(globalRes.engineLabel).toBe('免费直译 · Google')
    }

    const rateLimitMock = vi.fn().mockResolvedValue(new Response('Too Many Requests', { status: 429 }))
    const rateRes = await runFreeDirectTranslation(
      {
        targetLang: 'zh-CN',
        glossary: [],
        networkMode: 'global',
        units: [{ unitId: 'u1', text: 'Global rate limit', fieldKind: 'title' }],
      },
      { providers: [googleGtxProvider], fetchImpl: rateLimitMock },
    )
    expect(rateRes.ok).toBe(false)
    if (!rateRes.ok) {
      expect(rateRes.errorCode).toBe('rate_limited')
    }
  })

  it('keeps zero bare fetch() calls in electron/free-translation.ts', () => {
    const code = readFileSync(resolve(__dirname, '..', 'electron', 'free-translation.ts'), 'utf8')
    expect(code).toContain("from './backend/net-client'")
    expect(code).not.toMatch(/[^.\w]fetch\(/)
  })

  it('upgrades cached free-direct translation to AI precision in-place via engineOverride', async () => {
    const translateBatchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true as const,
        engineLabel: '免费直译 · Edge',
        engineTier: 'free' as const,
        items: [{ unitId: 'u1', translatedText: '免费直译版本' }],
      })
      .mockResolvedValueOnce({
        ok: true as const,
        engineLabel: 'DeepSeek · deepseek-flash',
        engineTier: 'ai' as const,
        items: [{ unitId: 'u1', translatedText: 'AI 精译润色版本' }],
      })

    const baseAdapter = createBrowserPlatformAdapter()
    setPlatformAdapter({
      ...baseAdapter,
      translation: {
        loadCache: vi.fn().mockResolvedValue(null),
        saveCache: vi.fn().mockResolvedValue(undefined),
        clearCache: vi.fn().mockResolvedValue(undefined),
        translateBatch: translateBatchMock,
      },
    })

    await hydrateTranslationStore()
    const settings = cloneDefaultSettings()
    expect(settings.translation.engine).toBe('free-direct')

    const text = 'Anthropic published a technical note on mechanistic interpretability.'
    await translateUnits([{ unitId: 'u1', text, fieldKind: 'excerpt' }], settings)
    const freeEntry = resolveTranslationEntry(text, settings)
    expect(freeEntry?.engineTier).toBe('free')
    expect(freeEntry?.translatedText).toBe('免费直译版本')

    await translateUnits(
      [{ unitId: 'u1', text, fieldKind: 'excerpt' }],
      settings,
      { force: true, engineOverride: 'byok-llm' },
    )
    const aiEntry = resolveTranslationEntry(text, settings)
    expect(aiEntry?.engineTier).toBe('ai')
    expect(aiEntry?.engineLabel).toBe('DeepSeek · deepseek-flash')
    expect(aiEntry?.translatedText).toBe('AI 精译润色版本')
    await clearTranslationCache()
  })

  it('serves L1 fast-path full text for kr36/wallstreetcn/v2ex/rss with zero network calls', async () => {
    const db = getDatabase()
    const now = new Date().toISOString()

    const insertSource = (id: string, url: string, platform: string, title: string, rawPayload: unknown) => {
      db.prepare(
        `INSERT INTO sources (id, url, platform, region, title, excerpt, published_at, captured_at, engagement_score, sentiment, content_hash, raw_payload, category)
         VALUES (?, ?, ?, 'cn', ?, ?, ?, ?, 80, 'neutral', ?, ?, 'tech')`,
      ).run(id, url, platform, title, title, now, now, `hash_${id}`, JSON.stringify(rawPayload))
    }

    insertSource('s_kr36', 'https://36kr.com/newsflashes/1001', 'kr36', '36氪快讯直出标题', {
      templateMaterial: { widgetContent: '这是来自 36氪接口的完整快讯正文内容，无需访问带 WAF 的单页即可站内阅读。' },
    })
    insertSource('s_wscn', 'https://wallstreetcn.com/livenews/2002', 'wallstreetcn', '华尔街见闻快讯标题', {
      content_text: '华尔街见闻快讯结构化正文直接入库，避免 SPA 空壳提取失败。',
    })
    insertSource('s_v2ex', 'https://www.v2ex.com/t/3003', 'v2ex', 'V2EX 技术讨论帖', {
      content_rendered: '<p>这是 V2EX 接口直接返回的完整 HTML 正文内容。</p><p>第二段讨论细节。</p>',
    })
    insertSource('s_rss', 'https://www.ruanyifeng.com/blog/2026/12/weekly-399.html', 'rss', '科技爱好者周刊', {
      contentHtml:
        '<p>' + '这是来自全文 RSS content:encoded / Atom content 的完整长文第一段，包含足够丰富的技术上下文内容以触发快通道。'.repeat(3) + '</p>',
    })

    const fetchSpy = vi.fn()
    for (const url of [
      'https://36kr.com/newsflashes/1001',
      'https://wallstreetcn.com/livenews/2002',
      'https://www.v2ex.com/t/3003',
      'https://www.ruanyifeng.com/blog/2026/12/weekly-399.html',
    ]) {
      const doc = await backend.readBackendArticle({ url }, { fetchImpl: fetchSpy, retries: 0 })
      expect(doc.status).toBe('ok')
      expect(doc.contentSource).toBe('fast_path')
      expect(doc.blocks.length).toBeGreaterThan(0)
    }
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('falls back to JSON-LD articleBody when Readability returns thin SPA shell', async () => {
    const jsonLdHtml = `<!doctype html>
      <html>
        <head>
          <title>Thin Shell</title>
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@type": "NewsArticle",
              "headline": "JSON-LD 恢复完整标题",
              "author": { "name": "科技记者" },
              "articleBody": "这是嵌入在 JSON-LD 结构化数据中的完整新闻正文内容。当站点正文完全依赖客户端脚本延迟渲染时，Readability 可能仅看到空壳节点，但 JSON-LD 中的 articleBody 保留了完整段落，使阅读器能够直接提取并展示完整内容而无需跳出应用。"
            }
          </script>
        </head>
        <body><div id="root">Loading...</div></body>
      </html>`

    const fetchJsonLd = vi.fn().mockResolvedValue(
      new Response(jsonLdHtml, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }),
    )

    const doc = await backend.readBackendArticle(
      { url: 'https://spa.example.test/news/jsonld-1' },
      { fetchImpl: fetchJsonLd, retries: 0 },
    )
    expect(doc.status).toBe('ok')
    expect(doc.contentSource).toBe('json_ld')
    expect(doc.title).toBe('JSON-LD 恢复完整标题')
    expect(doc.byline).toBe('科技记者')
    expect(doc.plainText).toContain('JSON-LD 结构化数据中的完整新闻正文内容')
  })

  it('builds L2 Bilibili rich card and matches local related full-text articles for hot-search items', async () => {
    const db = getDatabase()
    const now = new Date().toISOString()

    db.prepare(
      `INSERT INTO sources (id, url, platform, region, title, excerpt, author_handle, published_at, captured_at, engagement_score, sentiment, content_hash, raw_payload, category)
       VALUES (?, ?, 'bilibili', 'cn', ?, ?, ?, ?, ?, 95, 'positive', 'h_bili', ?, 'culture')`,
    ).run(
      'src_bili',
      'https://www.bilibili.com/video/BV1test123',
      'DeepSeek 开源推理引擎实测对比视频',
      'UP主: 极客评测 · 45 万播放',
      '极客评测',
      now,
      now,
      JSON.stringify({
        bvid: 'BV1test123',
        pic: 'http://i0.hdslb.com/bfs/archive/testcover.jpg',
        desc: '本期视频实测 DeepSeek 与 Qwen 在本机显卡上的吞吐表现。',
        duration: 512,
        tname: '数码科技',
        owner: { name: '极客评测' },
        stat: { view: 452000, like: 31000, coin: 12000, danmaku: 1800, reply: 950 },
      }),
    )

    db.prepare(
      `INSERT INTO sources (id, url, platform, region, title, excerpt, published_at, captured_at, engagement_score, sentiment, content_hash, raw_payload, category, article_cached)
       VALUES (?, ?, 'douyin', 'cn', ?, '抖音热点', ?, ?, 90, 'neutral', 'h_douyin', '{}', 'hot', 0)`,
    ).run('src_douyin', 'https://www.douyin.com/hot/999', 'DeepSeek 开源推理引擎引发热议', now, now)

    db.prepare(
      `INSERT INTO sources (id, url, platform, region, title, excerpt, published_at, captured_at, engagement_score, sentiment, content_hash, raw_payload, category, article_cached)
       VALUES (?, ?, 'kr36', 'cn', ?, ?, ?, ?, 88, 'positive', 'h_related', ?, 'tech', 1)`,
    ).run(
      'src_related',
      'https://36kr.com/newsflashes/8888',
      'DeepSeek 开源推理引擎成本再降一半',
      '36氪报道：DeepSeek 推理框架获多家云厂商接入。',
      now,
      now,
      JSON.stringify({ templateMaterial: { widgetContent: '36氪快讯全文详情。' } }),
    )

    const fetchSpy = vi.fn()
    const biliDoc = await backend.readBackendArticle(
      { url: 'https://www.bilibili.com/video/BV1test123' },
      { fetchImpl: fetchSpy, retries: 0 },
    )
    expect(biliDoc.status).toBe('ok')
    expect(biliDoc.contentSource).toBe('rich_card')
    expect(biliDoc.richMeta?.coverUrl).toBe('http://i0.hdslb.com/bfs/archive/testcover.jpg')
    expect(biliDoc.richMeta?.durationSec).toBe(512)
    expect(biliDoc.richMeta?.stats?.some((s) => s.label === '播放')).toBe(true)
    expect(biliDoc.relatedSources?.some((r) => r.url === 'https://36kr.com/newsflashes/8888')).toBe(true)
    expect(fetchSpy).not.toHaveBeenCalled()

    const douyinDoc = await backend.readBackendArticle(
      { url: 'https://www.douyin.com/hot/999', title: 'DeepSeek 开源推理引擎引发热议' },
      { fetchImpl: fetchSpy, retries: 0 },
    )
    expect(douyinDoc.status).toBe('login_wall')
    expect(douyinDoc.relatedSources?.some((r) => r.url === 'https://36kr.com/newsflashes/8888')).toBe(true)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('enforces sandboxed WebPreferences and URL safety checks for L3 WebContentsView', () => {
    const prefs = buildReaderWebPreferences()
    expect(prefs).toEqual({
      partition: READER_WEB_PARTITION,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    })

    expect(validateReaderWebUrl('https://www.bilibili.com/video/BV1test')).toBe(
      'https://www.bilibili.com/video/BV1test',
    )
    expect(() => validateReaderWebUrl('file:///C:/Windows/System32')).toThrow()
    expect(() => validateReaderWebUrl('javascript:alert(1)')).toThrow()
    expect(() => validateReaderWebUrl('http://127.0.0.1:8080/secret')).toThrow()
  })

  it('decodes entity-encoded RSS descriptions into clean plain excerpts and readable contentHtml', () => {
    const longBody = '这是 IT 之家实体编码正文片段，用于验证摘要无残余 HTML 标签且正文快通道可保留完整段落。'.repeat(4)
    const xml = `<?xml version="1.0" encoding="utf-8"?>
      <rss version="2.0"><channel><title>IT之家</title>
        <item>
          <title>实体编码测试新闻</title>
          <link>https://www.ithome.com/0/999/123.htm</link>
          <description>&lt;p data-vmark="8a76"&gt;IT之家 12 月 14 日消息，&lt;strong&gt;核心实测&lt;/strong&gt;：${longBody}&lt;/p&gt;</description>
        </item>
      </channel></rss>`

    const entries = parseFeedXml(xml)
    expect(entries).toHaveLength(1)
    expect(entries[0].excerpt).not.toContain('<p')
    expect(entries[0].excerpt).not.toContain('<strong>')
    expect(entries[0].excerpt).toContain('IT之家 12 月 14 日消息')
    expect(entries[0].contentHtml).toContain('<p data-vmark="8a76">')
    expect(entries[0].contentHtml).toContain('<strong>核心实测</strong>')
  })

  it('normalizes cross-origin Referer path to origin root while preserving same-origin Referer', () => {
    const cross = sanitizeChromiumRequestHeaders(
      new URL('https://gateway.36kr.com/api/mis/nav/newsflash/flow'),
      { Referer: 'https://36kr.com/newsflashes?foo=1' },
    )
    expect(cross.Referer).toBe('https://36kr.com/')

    const same = sanitizeChromiumRequestHeaders(
      new URL('https://cn.bing.com/ttranslatev3'),
      { Referer: 'https://cn.bing.com/translator' },
    )
    expect(same.Referer).toBe('https://cn.bing.com/translator')
  })
})

afterAll(() => {
  backend.closeBackend()
  rmSync(tempRoot, { recursive: true, force: true })
})

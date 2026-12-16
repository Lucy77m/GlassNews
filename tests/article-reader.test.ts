import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const tempRoot = mkdtempSync(join(tmpdir(), 'glassnews-reader-'))

vi.mock('electron', () => ({
  app: { getPath: () => tempRoot, getVersion: () => '0.1.0' },
  dialog: {},
  safeStorage: { isEncryptionAvailable: () => false },
}))

const backend = await import('../electron/backend-service')
const { extractArticleBlocksFromHtml } = await import('../electron/backend/article-reader')
const { getDatabase } = await import('../electron/backend/database')
const { cacheArticleOffline } = await import('../electron/backend/offline-media')
const { buildFullWorkspaceBackup, restoreFullWorkspaceBackupPayload } = await import('../electron/backup-service')

function articleResponse() {
  const body = '这篇文章有足够长的正文，用来检查异步抓取结束时是否会写入已经关闭或恢复的工作台。'.repeat(12)
  return new Response('<html><body><article><p>' + body + '</p></article></body></html>', {
    headers: { 'content-type': 'text/html; charset=utf-8' },
  })
}

async function syncPartialFeed() {
  const url = 'https://news.example.test/story'
  const summary = '这是订阅源提供的节选，完整报道请阅读原文。'.repeat(11)
  const rss = `<rss><channel><item><title>新闻节选</title><link>${url}</link>
    <description><![CDATA[<p>${summary}</p>]]></description></item></channel></rss>`
  const result = await backend.syncBackendFeed('https://news.example.test/rss', undefined, {
    fetchImpl: async () => new Response(rss),
    retries: 0,
  })
  expect(result.imported).toBe(1)
  return { url, summary }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

describe('本地零 AI 正文阅读器（Readability + linkedom + SQLite 缓存）', () => {
  beforeEach(() => {
    backend.closeBackend()
    rmSync(join(tempRoot, 'glassnews.db'), { force: true })
    rmSync(join(tempRoot, 'glassnews.db-wal'), { force: true })
    rmSync(join(tempRoot, 'glassnews.db-shm'), { force: true })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('RSS 节选不能在原文刷新失败时覆盖离线正文；重开后仍能读取，成功刷新才清除错误', async () => {
    const { url, summary } = await syncPartialFeed()
    const input = { url, forceRefresh: true }
    const first = await backend.readBackendArticle(input, {
      fetchImpl: async () => new Response('Forbidden', { status: 403 }), retries: 0,
    })
    expect(first).toMatchObject({ status: 'ok', contentSource: 'fast_path', plainText: summary })
    const original = await backend.readBackendArticle(input, { fetchImpl: async () => articleResponse() })
    expect(original.contentSource).toBe('readability')
    expect((await cacheArticleOffline({ url })).pinned).toBe(true)

    const row = () => getDatabase().prepare('SELECT * FROM article_cache WHERE url = ?').get(url)!
    const { refresh_error, ...before } = row()
    expect(refresh_error).toBeNull()
    expect(before.offline_pinned).toBe(1)
    for (const fetchImpl of [
      async () => { throw new Error('offline') },
      async () => new Response('Forbidden', { status: 403 }),
      async () => new Response('<html><body>请完成安全验证后继续访问</body></html>'),
      async () => new Response('<html></html>'),
    ]) {
      const next = await backend.readBackendArticle(input, { fetchImpl, retries: 0 })
      expect(next.plainText).toBe(original.plainText)
      expect(next.error).toContain('刷新失败')
      expect(row()).toEqual({ ...before, refresh_error: expect.any(String) })
    }
    backend.closeBackend()
    const noNetwork = vi.fn()
    const reopened = await backend.readBackendArticle({ url }, { fetchImpl: noNetwork, retries: 0 })
    expect(noNetwork).not.toHaveBeenCalled()
    expect(reopened.plainText).toBe(original.plainText)
    const updated = await backend.readBackendArticle(input, { fetchImpl: async () => articleResponse() })
    expect(updated.error).toBeUndefined()
    expect(row()).toMatchObject({ refresh_error: null, offline_pinned: 1 })
  })

  it('超过 24 小时的未固定原文到期重抓，不直接降级成 RSS 节选', async () => {
    const { url } = await syncPartialFeed()
    const original = await backend.readBackendArticle(
      { url, forceRefresh: true }, { fetchImpl: async () => articleResponse() },
    )
    const stale = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString()
    getDatabase().prepare('UPDATE article_cache SET fetched_at = ? WHERE url = ?').run(stale, url)
    const fetchImpl = vi.fn(async () => new Response('Bad Gateway', { status: 502 }))
    const result = await backend.readBackendArticle({ url }, { fetchImpl, retries: 0 })
    expect(fetchImpl).toHaveBeenCalledOnce()
    expect(result).toMatchObject({ plainText: original.plainText, fetchedAt: stale, error: expect.stringContaining('刷新失败') })
  })

  it('并发刷新中先返回的完整正文不会被后到的失败请求覆盖成订阅节选', async () => {
    const { url } = await syncPartialFeed()
    const input = { url, forceRefresh: true }
    const delayed = deferred<Response>()
    const pending = backend.readBackendArticle(input, { fetchImpl: () => delayed.promise, retries: 0 })
    const full = await backend.readBackendArticle(input, { fetchImpl: async () => articleResponse() })
    expect(full.contentSource).toBe('readability')
    delayed.resolve(new Response('Forbidden', { status: 403 }))
    const late = await pending
    expect(late).toMatchObject({ plainText: full.plainText, fetchedAt: full.fetchedAt, contentSource: 'readability' })
    expect((await backend.readBackendArticle({ url, cacheOnly: true })).plainText).toBe(full.plainText)
  })

  it('提取白名单结构化块，剔除脚本注入并解析相对图片 URL 与过滤追踪像素', () => {
    const html = `<!doctype html>
      <html>
        <head><title>深度技术报道：端侧推理演进</title></head>
        <body>
          <nav>首页 / 登录 / 注册</nav>
          <article>
            <h1>深度技术报道：端侧推理演进</h1>
            <p class="byline">作者：编辑部</p>
            <p onclick="alert('xss')">近年来，端侧大模型的量化与内存带宽优化取得了显著突破，越来越多的开发者开始在本地桌面环境中直接部署工作流。</p>
            <script>window.__hacked = true;</script>
            <h2>核心架构变化</h2>
            <blockquote>本地优先并不意味着放弃联网，而是把基础读写与核心缓存牢牢留在用户设备中。</blockquote>
            <img src="/assets/architecture.png" alt="架构图" width="800" height="450" />
            <img src="https://tracker.example.test/pixel.gif" width="1" height="1" />
            <ul>
              <li>第一步：通过本地代理加载外部图片避免 CORS 污染。</li>
              <li>第二步：结构化块渲染，禁止原始 HTML 直接注入。</li>
            </ul>
            <pre><code>const mode = 'local-first'</code></pre>
          </article>
        </body>
      </html>`

    const parsed = extractArticleBlocksFromHtml(html, 'https://news.example.test/posts/101')
    expect(parsed).not.toBeNull()
    expect(parsed!.title).toContain('端侧推理演进')
    expect(parsed!.plainText).not.toContain('__hacked')
    expect(parsed!.blocks.some((b) => b.type === 'heading' && b.text.includes('核心架构变化'))).toBe(true)
    expect(parsed!.blocks.some((b) => b.type === 'blockquote')).toBe(true)
    expect(parsed!.blocks.some((b) => b.type === 'list' && b.items.length === 2)).toBe(true)
    expect(parsed!.blocks.some((b) => b.type === 'code')).toBe(true)

    const images = parsed!.blocks.filter((b) => b.type === 'image')
    expect(images).toHaveLength(1)
    expect(images[0]?.originalUrl).toBe('https://news.example.test/assets/architecture.png')
    expect(images[0]?.proxyUrl).toBe('')
  })

  it('登录墙域名走快速诚实降级通道，不发起违规抓取请求', async () => {
    const fetchSpy = vi.fn()
    const weiboDoc = await backend.readBackendArticle(
      {
        url: 'https://s.weibo.com/weibo?q=%23%E7%83%AD%E6%90%9C%23',
        title: '微博热搜词',
        fallbackExcerpt: '微博公开导语摘要',
      },
      { fetchImpl: fetchSpy, retries: 0 },
    )
    expect(weiboDoc.status).toBe('login_wall')
    expect(weiboDoc.fallbackExcerpt).toBe('微博公开导语摘要')
    expect(fetchSpy).not.toHaveBeenCalled()

    const xDoc = await backend.readBackendArticle(
      { url: 'https://x.com/someone/status/123', title: 'X Post' },
      { fetchImpl: fetchSpy, retries: 0 },
    )
    expect(xDoc.status).toBe('login_wall')
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it.each(['close', 'reopen', 'restore'] as const)('cancels a suspended article fetch after %s', async (action) => {
    const original = getDatabase()
    const response = deferred<Response>()
    const started = deferred<void>()
    const read = backend.readBackendArticle({ url: 'https://article.example.test/in-flight' }, {
      fetchImpl: () => {
        started.resolve()
        return response.promise
      },
      retries: 0,
    })
    let replacement = original
    await started.promise
    if (action === 'restore') {
      const result = restoreFullWorkspaceBackupPayload(buildFullWorkspaceBackup())
      expect(result.ok, result.error).toBe(true)
      expect(getDatabase()).toBe(original)
    } else {
      backend.closeBackend()
      expect(original.isOpen).toBe(false)
      if (action === 'reopen') {
        replacement = getDatabase()
        expect(replacement === original).toBe(false)
      }
    }
    // Exercise the original stderr error (network failure and closed handle)
    // and the success branch that otherwise caches into a replacement handle.
    response.resolve(action === 'close' ? new Response('unavailable', { status: 503 }) : articleResponse())
    await expect(read).resolves.toMatchObject({ status: 'failed', blocks: [], error: expect.stringContaining('已取消') })
    expect((action === 'close' ? getDatabase() : replacement).prepare('SELECT * FROM article_cache').all()).toEqual([])
  })

  it('does not swallow unexpected cache failures on an open database', async () => {
    getDatabase().exec(`CREATE TRIGGER reject_test_cache BEFORE INSERT ON article_cache
      BEGIN SELECT RAISE(ABORT, 'test cache failure'); END;`)
    await expect(backend.readBackendArticle({ url: 'https://article.example.test/cache-error' }, {
      fetchImpl: async () => articleResponse(),
      retries: 0,
    })).rejects.toThrow('test cache failure')
  })

  it('拦截 SSRF 地址、识别 HTTP 403/WAF 挑战并缓存已提取正文', async () => {
    const fetchSpy = vi.fn()
    const blocked = await backend.readBackendArticle(
      { url: 'http://192.168.1.10/admin' },
      { fetchImpl: fetchSpy, retries: 0 },
    )
    expect(blocked.status).toBe('failed')
    expect(blocked.error).toContain('私有网络')
    expect(fetchSpy).not.toHaveBeenCalled()

    const fetch403 = vi.fn().mockResolvedValue(new Response('Forbidden', { status: 403 }))
    const denied = await backend.readBackendArticle(
      { url: 'https://protected.example.test/post/1', fallbackExcerpt: '公开摘要' },
      { fetchImpl: fetch403, retries: 0 },
    )
    expect(denied.status).toBe('login_wall')
    expect(denied.fallbackExcerpt).toBe('公开摘要')

    const fetchWaf = vi.fn().mockResolvedValue(
      new Response('<html><title>访问验证</title><body>请完成安全验证后继续访问</body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      }),
    )
    const wafDoc = await backend.readBackendArticle(
      { url: 'https://waf.example.test/post/2' },
      { fetchImpl: fetchWaf, retries: 0 },
    )
    expect(wafDoc.status).toBe('login_wall')

    const validHtml = `<!doctype html><html><head><title>缓存测试长文</title></head><body><article><h1>缓存测试长文</h1><p>这是一篇符合 Readability 提取标准的技术分析长文，用于验证主进程解析后写入 SQLite article_cache 表并在二次打开时直接命中缓存而无需重复请求远程服务器。</p><p>第二段正文提供更多有效上下文信息以保证长度阈值稳定通过。</p></article></body></html>`
    const fetchValid = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(validHtml, {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
      ),
    )

    const first = await backend.readBackendArticle(
      { url: 'https://article.example.test/post/1' },
      { fetchImpl: fetchValid, retries: 0 },
    )
    expect(first.status).toBe('ok')
    expect(first.blocks.length).toBeGreaterThan(0)
    expect(fetchValid).toHaveBeenCalledTimes(1)

    // 二次读取命中缓存
    const cached = await backend.readBackendArticle(
      { url: 'https://article.example.test/post/1' },
      { fetchImpl: fetchValid, retries: 0 },
    )
    expect(cached.status).toBe('ok')
    expect(cached.plainText).toBe(first.plainText)
    expect(fetchValid).toHaveBeenCalledTimes(1)

    // forceRefresh 强制刷新
    const refreshed = await backend.readBackendArticle(
      { url: 'https://article.example.test/post/1', forceRefresh: true },
      { fetchImpl: fetchValid, retries: 0 },
    )
    expect(refreshed.status).toBe('ok')
    expect(fetchValid).toHaveBeenCalledTimes(2)
  })
})

afterAll(() => {
  backend.closeBackend()
  rmSync(tempRoot, { recursive: true, force: true })
})

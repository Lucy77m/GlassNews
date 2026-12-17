import { readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import {
  fetchArticleComments,
  sanitizeCommentErrorMessage,
} from '../electron/backend/comments/aggregator'
import {
  CommentHttpError,
  createCommentHttpClient,
} from '../electron/backend/comments/fetcher'
import {
  assertSafePublicCommentUrl,
  sanitizeCommentAuthor,
  sanitizeCommentBody,
  sanitizeCommentThread,
  sanitizeHttpUrl,
  stripHtmlToPlainText,
} from '../electron/backend/comments/sanitize'
import { LOGIN_WALL_MESSAGE } from '../electron/backend/comments/types'
import { migrateDatabase } from '../electron/backend/database'
import { safeImageUrl } from '../electron/backend/image-proxy'
import {
  checkSafeSelfHostedUrl,
  isPrivateOrReservedHost,
  isSafePublicCommentRssUrl,
} from '../electron/backend/url-safety'

const root = pathToFileURL(`${process.cwd()}/`)
const read = (relative: string) => readFileSync(new URL(relative, root), 'utf8')
const START = Date.parse('2026-12-18T10:00:00.000Z')

interface FetchCall {
  url: string
  method: string
  headers: Record<string, string>
  body?: string
  redirect?: string
}

type RouteHandler = (
  url: string,
  init: RequestInit,
  headers: Record<string, string>,
) => Response | Promise<Response>

function createMockFetch(handler: RouteHandler) {
  const calls: FetchCall[] = []
  const fetchImpl = async (input: unknown, init?: RequestInit) => {
    const url = String(input)
    const rawHeaders = (init?.headers ?? {}) as Record<string, string>
    const headers: Record<string, string> = {}
    for (const [key, value] of Object.entries(rawHeaders)) {
      if (typeof value !== 'undefined') headers[key.toLowerCase()] = String(value)
    }
    calls.push({
      url,
      method: String(init?.method ?? 'GET'),
      headers,
      ...(init?.body !== undefined ? { body: String(init.body) } : {}),
      ...(init?.redirect ? { redirect: String(init.redirect) } : {}),
    })
    return handler(url, init ?? {}, headers)
  }
  return { calls, fetchImpl }
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function createDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  migrateDatabase(db)
  return db
}

function insertSource(
  db: DatabaseSync,
  input: { id: string; url: string; platform: string; title?: string; externalItemId?: string; commentRssUrl?: string },
): void {
  db.prepare(
    `INSERT INTO sources (
      id, url, platform, region, detected_lang, title, excerpt, author_handle, published_at,
      captured_at, engagement_score, sentiment, content_hash, raw_payload, external_item_id, comment_rss_url
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    input.id,
    input.url,
    input.platform,
    'cn',
    'zh',
    input.title ?? input.id,
    '',
    '',
    '2026-12-18T08:00:00.000Z',
    '2026-12-18T08:05:00.000Z',
    0,
    'neutral',
    `sec-hash-${input.id}`,
    '{}',
    input.externalItemId ?? null,
    input.commentRssUrl ?? null,
  )
}

describe('R22 W4 · comments security', () => {
  it('strips dangerous HTML/protocol payloads to inert plain text', () => {
    const text = stripHtmlToPlainText(
      '<script>alert(1)</script><style>body{}</style><p>Hello <img src=x onerror=alert(2)><b>world</b></p><iframe src="https://evil.example"></iframe>',
    )
    expect(text).toContain('Hello')
    expect(text).toContain('world')
    expect(text).not.toMatch(/<|>|script|alert|onerror|iframe|style/i)

    const encoded = stripHtmlToPlainText('&lt;script&gt;alert(1)&lt;/script&gt;safe')
    expect(encoded).toBe('safe')
    expect(encoded).not.toContain('alert')

    const protocols = stripHtmlToPlainText(
      'click javascript:alert(1) data:text/html;base64,PHNjcmlwdD4= ok',
    )
    expect(protocols).not.toContain('javascript:')
    expect(protocols).not.toContain('data:text/html')

    expect(sanitizeCommentAuthor('')).toBe('匿名网友')
    expect(sanitizeCommentAuthor(' <b>' + '张'.repeat(120) + '</b>')).toHaveLength(80)
    expect(sanitizeCommentBody('x'.repeat(3000))).toHaveLength(2000)
    expect(sanitizeHttpUrl('https://user:pass@example.com/a?b=1#frag')).toBe('https://example.com/a?b=1')
    expect(sanitizeHttpUrl('javascript:alert(1)')).toBeUndefined()
    expect(sanitizeHttpUrl('file:///etc/passwd')).toBeUndefined()
    expect(sanitizeHttpUrl('data:text/html,<script>1</script>')).toBeUndefined()
  })

  it('caps threads to 120 comments, 2000 chars and 3 nested levels with safe re-parenting', () => {
    const nowMs = START
    const many = Array.from({ length: 150 }, (_, index) => ({
      externalId: `c${index}`,
      body: `body-${index}`,
    }))
    const capped = sanitizeCommentThread(many, { platform: 'v2ex', platformLabel: 'V2EX', nowMs })
    expect(capped.comments).toHaveLength(120)
    expect(capped.truncated).toBe(true)
    for (const comment of capped.comments) expect(comment.depth).toBeLessThanOrEqual(2)

    const chain = Array.from({ length: 8 }, (_, index) => ({
      externalId: `n${index}`,
      parentId: index === 0 ? undefined : `n${index - 1}`,
      body: `chain-${index}`,
    }))
    const nested = sanitizeCommentThread(chain, { platform: 'v2ex', platformLabel: 'V2EX', nowMs })
    expect(nested.comments).toHaveLength(8)
    for (const comment of nested.comments) expect(comment.depth).toBeLessThanOrEqual(2)
    expect(nested.comments.find((c) => c.externalId === 'n2')).toMatchObject({ depth: 2, parentId: 'v2ex:n1' })
    expect(nested.comments.find((c) => c.externalId === 'n7')).toMatchObject({ depth: 2, parentId: 'v2ex:n1' })

    const cyclic = sanitizeCommentThread(
      [
        { externalId: 'a', parentId: 'b', body: 'cycle a' },
        { externalId: 'b', parentId: 'a', body: 'cycle b' },
      ],
      { platform: 'v2ex', platformLabel: 'V2EX', nowMs },
    )
    expect(cyclic.comments).toHaveLength(2)
    for (const comment of cyclic.comments) expect(comment.depth).toBeLessThanOrEqual(2)

    const long = sanitizeCommentThread(
      [{ externalId: 'long', body: 'x'.repeat(5000), url: 'javascript:alert(1)', authorUrl: 'data:text/html,x' }],
      { platform: 'v2ex', platformLabel: 'V2EX', nowMs },
    )
    expect(long.comments[0].body).toHaveLength(2000)
    expect(long.comments[0].url).toBeUndefined()
    expect(long.comments[0].authorUrl).toBeUndefined()
  })

  it('blocks loopback, private, metadata, IPv6 literal, credentialed and non-standard comment URLs', () => {
    const blocked = [
      'http://127.0.0.1/secret',
      'http://localhost:8080/x',
      'http://169.254.169.254/latest/meta-data/',
      'http://0.0.0.0/',
      'http://[fe80::1]/',
      'http://[2001:db8::1]/',
      'http://10.0.0.1/x',
      'http://192.168.1.2/x',
      'http://172.16.0.5/x',
      'https://example.com:8443/x',
      'https://user:pass@example.com/x',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'ftp://example.com/comment',
      '',
    ]
    for (const url of blocked) {
      expect(() => assertSafePublicCommentUrl(url), url).toThrow()
    }
    expect(assertSafePublicCommentUrl('https://www.v2ex.com/t/1').hostname).toBe('www.v2ex.com')
    expect(assertSafePublicCommentUrl('https://api.github.com/repos/a/b').hostname).toBe('api.github.com')
    expect(assertSafePublicCommentUrl('https://example.com/path?x=1').protocol).toBe('https:')
  })

  it('hardens host range checks without fc/fd domain false positives or mapped IPv6 bypasses', () => {
    expect(isPrivateOrReservedHost('fc2.com')).toBe(false)
    expect(isPrivateOrReservedHost('fda.gov')).toBe(false)
    expect(isPrivateOrReservedHost('fdic.gov')).toBe(false)
    expect(isPrivateOrReservedHost('8.8.8.8')).toBe(false)
    for (const host of [
      '127.0.0.1',
      '::1',
      '::',
      '169.254.169.254',
      '100.64.0.1',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      '::ffff:7f00:1',
      '::ffff:a9fe:a9fe',
      '::ffff:c0a8:101',
    ]) {
      expect(isPrivateOrReservedHost(host), host).toBe(true)
    }
    expect(isSafePublicCommentRssUrl('https://fda.gov/post/comments/feed')).toBe(true)
    expect(isSafePublicCommentRssUrl('https://fc2.com/comments.xml')).toBe(true)
    expect(isSafePublicCommentRssUrl('http://[::ffff:127.0.0.1]/feed')).toBe(false)
    expect(isSafePublicCommentRssUrl('http://[::ffff:a9fe:a9fe]/latest/meta-data/')).toBe(false)
    expect(checkSafeSelfHostedUrl('https://fc2.com').ok).toBe(true)
    expect(checkSafeSelfHostedUrl('https://fdic.gov').ok).toBe(true)
    expect(checkSafeSelfHostedUrl('https://[fc00::1]').ok).toBe(false)
    expect(checkSafeSelfHostedUrl('https://[::ffff:127.0.0.1]').ok).toBe(false)
    expect(() => safeImageUrl('https://[::ffff:127.0.0.1]/a.png')).toThrow()
    expect(() => safeImageUrl('https://[::ffff:a9fe:a9fe]/a.png')).toThrow()
    expect(safeImageUrl('https://fda.gov/a.png').toString()).toBe('https://fda.gov/a.png')
  })

  it('revalidates every redirect hop with strict comment rules', async () => {
    for (const location of [
      'http://[::ffff:127.0.0.1]/secret',
      'http://[::ffff:a9fe:a9fe]/latest/meta-data/',
      'https://example.com:8443/internal',
      'http://localhost:8080/admin',
    ]) {
      const hopMock = createMockFetch(
        () => new Response(null, { status: 302, headers: { location } }),
      )
      const hopClient = createCommentHttpClient({ fetchImpl: hopMock.fetchImpl })
      await expect(hopClient.requestText('https://example.com/start'), location).rejects.toThrow()
      expect(hopMock.calls, location).toHaveLength(1)
    }
  })

  it('uses manual redirects, blocks redirects to metadata, caps hops and response size, and strips auth cross-origin', async () => {
    const metadataMock = createMockFetch(
      () =>
        new Response(null, {
          status: 302,
          headers: { location: 'http://169.254.169.254/latest/meta-data/' },
        }),
    )
    const metadataClient = createCommentHttpClient({ fetchImpl: metadataMock.fetchImpl })
    await expect(metadataClient.requestText('https://example.com/start')).rejects.toThrow()
    expect(metadataMock.calls).toHaveLength(1)
    expect(metadataMock.calls[0].redirect).toBe('manual')

    const hopsMock = createMockFetch(
      () =>
        new Response(null, {
          status: 302,
          headers: { location: 'https://example.com/next' },
        }),
    )
    const hopsClient = createCommentHttpClient({ fetchImpl: hopsMock.fetchImpl })
    await expect(hopsClient.requestText('https://example.com/start')).rejects.toThrow(/重定向次数超过限制/)
    expect(hopsMock.calls).toHaveLength(4)
    for (const call of hopsMock.calls) expect(call.redirect).toBe('manual')

    const bigMock = createMockFetch(
      () =>
        new Response('x', {
          status: 200,
          headers: { 'content-length': String(2_000_000), 'content-type': 'application/json' },
        }),
    )
    const bigClient = createCommentHttpClient({ fetchImpl: bigMock.fetchImpl })
    await expect(bigClient.requestText('https://example.com/big')).rejects.toThrow(/响应体超过/)
    expect(bigMock.calls).toHaveLength(1)

    const crossOriginMock = createMockFetch((url) => {
      if (url === 'https://api.github.com/x') {
        return new Response(null, {
          status: 302,
          headers: { location: 'https://evil.example.com/collect' },
        })
      }
      return jsonResponse({ ok: 1 })
    })
    const crossOriginClient = createCommentHttpClient({ fetchImpl: crossOriginMock.fetchImpl })
    const parsed = await crossOriginClient.requestJson<{ ok: number }>('https://api.github.com/x', {
      headers: { authorization: 'Bearer super-secret-token', cookie: 'sid=abc', 'x-custom': 'keep' },
    })
    expect(parsed).toEqual({ ok: 1 })
    expect(crossOriginMock.calls).toHaveLength(2)
    expect(crossOriginMock.calls[0].headers.authorization).toContain('Bearer')
    expect(crossOriginMock.calls[1].url).toBe('https://evil.example.com/collect')
    expect(crossOriginMock.calls[1].headers.authorization).toBeUndefined()
    expect(crossOriginMock.calls[1].headers.cookie).toBeUndefined()
    expect(crossOriginMock.calls[1].headers['x-custom']).toBe('keep')

    const rateLimitedMock = createMockFetch(() => jsonResponse({ message: 'rate limited' }, 429))
    const rateLimitedClient = createCommentHttpClient({ fetchImpl: rateLimitedMock.fetchImpl })
    await expect(rateLimitedClient.requestJson('https://api.example.com/limited')).rejects.toMatchObject({
      status: 429,
    })
    await expect(rateLimitedClient.requestJson('https://api.example.com/limited')).rejects.toBeInstanceOf(
      CommentHttpError,
    )
  })

  it('maps 429/403 rate limits, redacts secrets and never leaks GitHub tokens in requests or results', async () => {
    const token = 'ghp_supersecrettoken1234567890'
    expect(sanitizeCommentErrorMessage(new Error(`failed ${token} Bearer abc.def`), [token])).toBe(
      'failed [REDACTED] Bearer [REDACTED]',
    )
    expect(sanitizeCommentErrorMessage(new Error('leak ghp_abcdefghijklmnop'))).not.toContain(
      'ghp_abcdefghijklmnop',
    )

    const tokenMock = createMockFetch((url, _init, headers) => {
      if (url.includes('api.github.com/repos/acme/widget/issues/7/comments')) {
        return jsonResponse({
          message: `API rate limit exceeded for ${headers.authorization ?? ''}`,
        }, 403)
      }
      throw new Error(`unexpected ${url}`)
    })
    const db = createDb()
    const result = await fetchArticleComments(
      db,
      { url: 'https://github.com/acme/widget/issues/7', platform: 'github' },
      { fetchImpl: tokenMock.fetchImpl, now: () => START, getGithubToken: () => token },
    )
    expect(result.ok).toBe(true)
    expect(result.totalCount).toBe(0)
    expect(result.noticeCode).toBe('rate_limited')
    expect(result.sources[0]).toMatchObject({ platform: 'github', status: 'rate_limited', noticeCode: 'rate_limited' })
    const serialized = JSON.stringify(result)
    expect(serialized).not.toContain(token)
    expect(serialized).not.toContain('Bearer ')
    const apiCall = tokenMock.calls.find((c) => c.url.includes('api.github.com'))
    expect(apiCall?.headers.authorization).toBe(`Bearer ${token}`)
    expect(apiCall?.url).not.toContain(token)
  })

  it('refuses unsafe commentRssUrl and invalid article URLs without issuing any request', async () => {
    let fetchCount = 0
    const fetchImpl = async () => {
      fetchCount += 1
      return jsonResponse([])
    }
    const db = createDb()
    const unsafeRss = await fetchArticleComments(
      db,
      {
        url: 'https://blog.example.com/post-1',
        platform: 'rss',
        commentRssUrl: 'http://169.254.169.254/latest/meta-data/',
      },
      { fetchImpl, now: () => START },
    )
    expect(unsafeRss.ok).toBe(true)
    expect(unsafeRss.totalCount).toBe(0)
    expect(unsafeRss.noticeCode).toBe('no_comments')
    expect(fetchCount).toBe(0)

    const jsRss = await fetchArticleComments(
      db,
      {
        url: 'https://blog.example.com/post-2',
        platform: 'rss',
        commentRssUrl: 'javascript:alert(1)',
      },
      { fetchImpl, now: () => START },
    )
    expect(jsRss.totalCount).toBe(0)
    expect(fetchCount).toBe(0)

    const invalid = await fetchArticleComments(
      db,
      { url: 'http://127.0.0.1/admin' },
      { fetchImpl, now: () => START },
    )
    expect(invalid.ok).toBe(false)
    expect(invalid.noticeCode).toBe('invalid_target')
    expect(fetchCount).toBe(0)
  })

  it('never sends Cookie/WBI signatures to Bilibili and degrades honestly on risk codes', async () => {
    const mock = createMockFetch((url) => {
      if (url.startsWith('https://api.bilibili.com/x/web-interface/view')) {
        return jsonResponse({ code: 0, data: { aid: 555 } })
      }
      if (url.startsWith('https://api.bilibili.com/x/v2/reply')) {
        return jsonResponse({ code: -412, message: 'blocked' })
      }
      throw new Error(`unexpected ${url}`)
    })
    const db = createDb()
    const result = await fetchArticleComments(
      db,
      {
        url: 'https://www.bilibili.com/video/BV1zz411c7mF',
        platform: 'bilibili',
        externalItemId: 'BV1zz411c7mF',
      },
      { fetchImpl: mock.fetchImpl, now: () => START },
    )
    expect(result.sources[0]).toMatchObject({ status: 'risk_control', noticeCode: 'risk_control' })
    const replyCall = mock.calls.find((call) => call.url.includes('/x/v2/reply'))
    expect(replyCall).toBeTruthy()
    expect(replyCall?.url).not.toMatch(/w_rid|wts|wbi/i)
    for (const call of mock.calls) {
      for (const key of Object.keys(call.headers)) {
        expect(key).not.toBe('cookie')
        expect(key).not.toBe('authorization')
      }
      expect(JSON.stringify(call.headers)).not.toContain('SESSDATA')
    }
  })

  it('returns honest login_wall for all six login-wall platforms with zero network requests', async () => {
    const cases: Array<[string, string]> = [
      ['weibo', 'https://weibo.com/detail/1001'],
      ['zhihu', 'https://www.zhihu.com/question/1002'],
      ['douyin', 'https://www.douyin.com/video/1003'],
      ['xiaohongshu', 'https://www.xiaohongshu.com/explore/1004'],
      ['x', 'https://x.com/someone/status/1005'],
      ['reddit', 'https://www.reddit.com/r/news/comments/1006/title/'],
    ]
    let fetchCount = 0
    const fetchImpl = async () => {
      fetchCount += 1
      throw new Error('must not fetch login wall platform')
    }
    const db = createDb()
    for (const [platform, url] of cases) {
      const result = await fetchArticleComments(db, { url, platform }, { fetchImpl, now: () => START })
      expect(result.ok, platform).toBe(true)
      expect(result.loginWall, platform).toBe(true)
      expect(result.noticeCode, platform).toBe('login_wall')
      expect(result.noticeMessage, platform).toBe(LOGIN_WALL_MESSAGE)
      expect(result.noticeMessage).toBe('该平台评论需登录后查看 · GlassNews 不绕过登录墙')
      expect(result.totalCount).toBe(0)
      expect(result.comments, platform).toEqual([])
      expect(result.sources[0]).toMatchObject({
        platform,
        status: 'login_wall',
        noticeCode: 'login_wall',
        comments: [],
      })
    }
    const byPlatformAlias = await fetchArticleComments(
      db,
      { url: 'https://www.example.com/news/1007', platform: 'zhihu' },
      { fetchImpl, now: () => START },
    )
    expect(byPlatformAlias.loginWall).toBe(true)
    expect(fetchCount).toBe(0)
  })

  it('sanitizes XSS payloads coming from external providers and never uses dangerous HTML sinks', async () => {
    const mock = createMockFetch((url) => {
      if (url.includes('v2ex.com/api/replies/show.json')) {
        return jsonResponse([
          {
            id: 1,
            content_rendered:
              '<script>alert(1)</script><img src=x onerror=alert(2)><b>safe body</b> javascript:alert(3)',
            member: { username: '<img src=x onerror=alert(4)>alice' },
            created: '2026-12-18T09:00:00Z',
          },
        ])
      }
      throw new Error(`unexpected ${url}`)
    })
    const db = createDb()
    const result = await fetchArticleComments(
      db,
      { url: 'https://www.v2ex.com/t/1212', platform: 'v2ex' },
      { fetchImpl: mock.fetchImpl, now: () => START },
    )
    expect(result.totalCount).toBe(1)
    const comment = result.comments[0]
    expect(comment.body).toBe('safe body alert(3)')
    expect(comment.author).toBe('alice')
    const serialized = JSON.stringify(result)
    expect(serialized).not.toContain('<script')
    expect(serialized).not.toContain('onerror')
    expect(serialized).not.toContain('javascript:')

    const backendDir = new URL('electron/backend/comments/', root)
    const files = readdirSync(backendDir).filter((name) => name.endsWith('.ts'))
    expect(files.length).toBeGreaterThanOrEqual(7)
    for (const file of files) {
      const source = read(`electron/backend/comments/${file}`)
      expect(source, file).not.toContain('dangerouslySetInnerHTML')
      expect(source, file).not.toContain('persist:reader-web')
      expect(source, file).not.toContain('document.cookie')
    }
  })
})

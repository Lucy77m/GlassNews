import { readModuleSource } from './module-source'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { describe, expect, it, vi } from 'vitest'

const electronStub = vi.hoisted(() => ({
  handles: new Map<string, (...args: unknown[]) => unknown>(),
}))

vi.mock('electron', () => ({
  app: { getPath: () => '' },
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => {
      electronStub.handles.set(channel, handler)
    },
  },
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: () => Buffer.from(''),
    decryptString: () => '',
  },
}))

import {
  fetchArticleComments,
  fetchTopicDiscussions,
} from '../electron/backend/comments/aggregator'
import {
  COMMENT_CACHE_MAX_ENTRIES,
  COMMENT_CACHE_TTL_MS,
  buildCommentCacheKey,
  normalizeCommentTargetUrl,
} from '../electron/backend/comments/cache-store'
import {
  COMMENT_SYNTHESIS_DISCLAIMER,
  DEFAULT_COMMENT_SYNTHESIS_BUDGET,
  resolveCommentSynthesisProvider,
  synthesizeComments,
  type StructuredProviderCaller,
} from '../electron/backend/comments/comment-synthesis'
import {
  COMMENT_DOMAIN_MIN_INTERVAL_MS,
  COMMENT_FETCH_MAX_BYTES,
  COMMENT_FETCH_TIMEOUT_MS,
  createCommentHttpClient,
} from '../electron/backend/comments/fetcher'
import { CN_COMMENT_PROVIDERS } from '../electron/backend/comments/providers-cn'
import { GLOBAL_COMMENT_PROVIDERS } from '../electron/backend/comments/providers-global'
import { migrateDatabase } from '../electron/backend/database'
import {
  parseR22ArticleCommentsRequest,
  parseR22CommentSynthesisRequest,
  parseR22TopicDiscussionsRequest,
  registerR22DiscussionsIpc,
} from '../electron/ipc/r22-discussions-ipc'
import type { ArticleCommentsRequest } from '../src/contracts/r22'
import type { MainIpcContext } from '../electron/ipc/types'

const root = pathToFileURL(`${process.cwd()}/`)
const read = (relative: string) => readFileSync(new URL(relative, root), 'utf8')
const lineCount = (relative: string) => read(relative).replace(/\r\n/g, '\n').trimEnd().split('\n').length

const START = Date.parse('2026-12-18T10:00:00.000Z')

interface FetchCall {
  url: string
  method: string
  headers: Record<string, string>
  body?: string
}

type RouteHandler = (url: string, init: Record<string, unknown>, headers: Record<string, string>) => Response | Promise<Response>

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function textResponse(payload: string, contentType = 'application/rss+xml', status = 200): Response {
  return new Response(payload, { status, headers: { 'content-type': contentType } })
}

function createMockFetch(handler: RouteHandler) {
  const calls: FetchCall[] = []
  const fetchImpl = async (input: unknown, init?: RequestInit) => {
    const url = String(input)
    const rawHeaders = (init?.headers ?? {}) as Record<string, string>
    const headers: Record<string, string> = {}
    for (const [key, value] of Object.entries(rawHeaders)) {
      if (typeof value !== 'undefined') headers[key.toLowerCase()] = String(value)
    }
    const call: FetchCall = {
      url,
      method: String(init?.method ?? 'GET'),
      headers,
      ...(init?.body !== undefined ? { body: String(init.body) } : {}),
    }
    calls.push(call)
    return handler(url, { ...(init ?? {}) }, headers)
  }
  return { calls, fetchImpl }
}

function createDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  migrateDatabase(db)
  return db
}

let sourceSeq = 0
function insertSource(
  db: DatabaseSync,
  input: {
    id: string
    url: string
    platform: string
    title?: string
    externalItemId?: string
    commentRssUrl?: string
    sourceLabel?: string
  },
): void {
  sourceSeq += 1
  db.prepare(
    `INSERT INTO sources (
      id, url, platform, region, detected_lang, title, excerpt, author_handle, published_at,
      captured_at, engagement_score, sentiment, content_hash, raw_payload, source_label,
      external_item_id, comment_rss_url
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    `hash-${sourceSeq}`,
    '{}',
    input.sourceLabel ?? null,
    input.externalItemId ?? null,
    input.commentRssUrl ?? null,
  )
}

function insertTopic(db: DatabaseSync, id: string, headline: string, sourceIds: string[]): void {
  db.prepare(
    `INSERT INTO topics (
      id, headline, neutral_summary, domain_theme, tags_json, heat_index, temperature_gap_score,
      temperature_gap_label, sparkline_json, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, headline, '', 'tech', '[]', 50, 10, 'low', '[]', '2026-12-18T09:00:00.000Z')
  const link = db.prepare('INSERT INTO topic_sources (topic_id, source_id) VALUES (?, ?)')
  for (const sourceId of sourceIds) link.run(id, sourceId)
}

function makeClock(start = START) {
  let current = start
  return {
    now: () => current,
    advance: (ms: number) => {
      current += ms
    },
    set: (ms: number) => {
      current = ms
    },
  }
}

describe('R22 W4 · comments engine', () => {
  it('registers 6 CN + 6 global L1 public providers without login-wall shortcuts', () => {
    expect(CN_COMMENT_PROVIDERS.map((p) => p.id)).toEqual([
      'v2ex',
      'sspai',
      'juejin',
      'thepaper',
      'dongqiudi',
      'bilibili',
    ])
    expect(GLOBAL_COMMENT_PROVIDERS.map((p) => p.id)).toEqual([
      'hackernews',
      'lobsters',
      'devto',
      'lemmy',
      'github',
      'commentrss',
    ])
    for (const provider of CN_COMMENT_PROVIDERS) expect(provider.networkTier).toBe('cn-direct')
    for (const provider of GLOBAL_COMMENT_PROVIDERS) {
      expect(['global', 'standard']).toContain(provider.networkTier)
    }
    expect(COMMENT_CACHE_TTL_MS).toBe(20 * 60 * 1000)
    expect(COMMENT_CACHE_MAX_ENTRIES).toBe(1500)
    expect(COMMENT_DOMAIN_MIN_INTERVAL_MS).toBe(800)
    expect(COMMENT_FETCH_MAX_BYTES).toBe(1_572_864)
    expect(COMMENT_FETCH_TIMEOUT_MS).toBe(8000)
    expect(DEFAULT_COMMENT_SYNTHESIS_BUDGET).toBe(4000)
  })

  it('parses all six CN public comment providers (V2EX, SSPai, Juejin, ThePaper, Dongqiudi, Bilibili)', async () => {
    const clock = makeClock()
    const sspaiTimestamp = Math.floor(Date.parse('2026-12-18T09:00:00.000Z') / 1000)
    const mock = createMockFetch((url) => {
      if (url.startsWith('https://www.v2ex.com/api/replies/show.json')) {
        return jsonResponse([
          { id: 11, content: 'hello <b>v2ex</b>', content_rendered: 'hello <b>v2ex</b>', member: { username: 'alice' }, created: '2026-12-18T09:00:00Z', thanks: 3 },
        ])
      }
      if (url.startsWith('https://sspai.com/api/v1/comment/user/article/hot/page/get')) {
        return jsonResponse({ data: { list: [{ id: 21, content: '少数派好文', user: { nickname: 'bob' }, created_time: sspaiTimestamp, praise_count: 4 }] } })
      }
      if (url.startsWith('https://api.juejin.cn/interact_api/v1/comment/list')) {
        return jsonResponse({
          err_no: 0,
          data: {
            comments: [
              {
                comment_id: '31',
                comment_content: '掘金主楼',
                user_info: { user_name: 'carol' },
                ctime: 1766000000000,
                digg_count: 2,
                children: [
                  { comment_id: '32', comment_content: '掘金楼中楼', user_info: { user_name: 'dave' }, ctime: 1766000001000 },
                ],
              },
            ],
          },
        })
      }
      if (url.startsWith('https://api.thepaper.cn/comment/news/comment/talkList')) {
        return jsonResponse({ code: 200, data: { list: [{ id: 'p1', content: '澎湃评论', user: { nickname: 'erin' }, createTime: '2026-12-18T09:10:00Z', praiseTimes: 5 }] } })
      }
      if (url.startsWith('https://api.dongqiudi.com/v2/article/5005/comment')) {
        return jsonResponse({ data: { comments: [{ id: 51, content: '懂球帝评论', user: { nickname: 'frank' }, created_at: '2026-12-18T09:20:00Z', like_count: 1 }] } })
      }
      if (url.startsWith('https://api.bilibili.com/x/web-interface/view')) {
        return jsonResponse({ code: 0, data: { aid: 987654 } })
      }
      if (url.startsWith('https://api.bilibili.com/x/v2/reply')) {
        return jsonResponse({
          code: 0,
          data: {
            replies: [
              {
                rpid: 61,
                content: { message: 'B站主评论' },
                member: { uname: 'grace' },
                ctime: 1766000000,
                like: 7,
                rcount: 1,
                replies: [
                  { rpid: 62, content: { message: 'B站楼中楼' }, member: { uname: 'heidi' }, ctime: 1766000010, like: 1, rcount: 0 },
                ],
              },
            ],
          },
        })
      }
      throw new Error(`unexpected fetch ${url}`)
    })

    const db = createDb()
    const common = { fetchImpl: mock.fetchImpl, now: clock.now }
    const run = (request: ArticleCommentsRequest) => fetchArticleComments(db, request, common)

    const v2ex = await run({ url: 'https://www.v2ex.com/t/1001', platform: 'v2ex' })
    expect(v2ex.ok).toBe(true)
    expect(v2ex.totalCount).toBe(1)
    expect(v2ex.comments[0]).toMatchObject({ platform: 'v2ex', author: 'alice', body: 'hello v2ex', likeCount: 3 })
    expect(mock.calls.find((c) => c.url.includes('replies/show.json'))?.url).toContain('topic_id=1001')

    const sspai = await run({ url: 'https://sspai.com/post/2002', platform: 'sspai' })
    expect(sspai.comments[0]).toMatchObject({ platform: 'sspai', platformLabel: '少数派 SSPai', author: 'bob', body: '少数派好文' })
    expect(sspai.comments[0].publishedAt).toBe('2026-12-18T09:00:00.000Z')

    const juejin = await run({ url: 'https://juejin.cn/post/3003', platform: 'juejin' })
    expect(juejin.totalCount).toBe(2)
    const juejinCall = mock.calls.find((c) => c.url.includes('interact_api/v1/comment/list'))
    expect(juejinCall?.method).toBe('POST')
    expect(juejinCall?.body).toContain('"item_id":"3003"')
    expect(juejin.comments.find((c) => c.externalId === '32')).toMatchObject({
      parentId: 'juejin:31',
      depth: 1,
      body: '掘金楼中楼',
    })

    const thepaper = await run({ url: 'https://www.thepaper.cn/newsDetail_forward_4004', platform: 'thepaper' })
    expect(thepaper.comments[0]).toMatchObject({ platform: 'thepaper', author: 'erin', body: '澎湃评论', likeCount: 5 })
    const thepaperCall = mock.calls.find((c) => c.url.includes('api.thepaper.cn/comment/news/comment/talkList'))
    expect(thepaperCall?.method).toBe('POST')
    expect(thepaperCall?.body).toContain('"contId":"4004"')

    const dongqiudi = await run({ url: 'https://www.dongqiudi.com/articles/5005', platform: 'dongqiudi' })
    expect(dongqiudi.comments[0]).toMatchObject({ platform: 'dongqiudi', author: 'frank', body: '懂球帝评论' })

    const bilibili = await run({
      url: 'https://www.bilibili.com/video/BV1xx411c7mD',
      platform: 'bilibili',
      externalItemId: 'BV1xx411c7mD',
    })
    expect(bilibili.totalCount).toBe(2)
    expect(bilibili.comments.find((c) => c.externalId === '62')).toMatchObject({
      parentId: 'bilibili:61',
      depth: 1,
      body: 'B站楼中楼',
    })
    const replyCall = mock.calls.find((c) => c.url.includes('/x/v2/reply'))
    expect(replyCall?.url).toContain('oid=987654')
    expect(replyCall?.url).toContain('type=1')
    expect(replyCall?.url).toContain('sort=2')
  })

  it('parses all six global/standard providers (HN, Lobsters, DEV.to, Lemmy, GitHub Issues, Comment RSS)', async () => {
    const clock = makeClock()
    const mock = createMockFetch((url) => {
      if (url.startsWith('https://hn.algolia.com/api/v1/items/777')) {
        return jsonResponse({
          id: 777,
          children: [
            {
              id: 1,
              author: 'pg',
              text: 'HN <p>comment</p>',
              created_at: '2026-12-18T08:00:00Z',
              children: [{ id: 2, author: 'bob', text: 'HN nested', created_at: '2026-12-18T08:10:00Z', children: [] }],
            },
            { id: 3, author: 'ghost', text: '[deleted]', children: [] },
          ],
        })
      }
      if (url.startsWith('https://lobste.rs/s/abcd1234.json')) {
        return jsonResponse({
          comments: [
            { short_id: 'c1', comment_plain: 'lobster comment', user: 'lu', created_at: '2026-12-18T08:00:00Z', score: 4, depth: 0 },
          ],
        })
      }
      if (url.startsWith('https://dev.to/api/comments')) {
        return jsonResponse([
          {
            id_code: 'abc1',
            body_html: '<p>dev comment</p>',
            user: { name: 'Dev' },
            created_at: '2026-12-18T08:00:00Z',
            positive_reactions_count: 2,
            children: [
              { id_code: 'abc2', body_html: 'dev child', user: { name: 'Dev2' }, created_at: '2026-12-18T08:05:00Z', children: [] },
            ],
          },
        ])
      }
      if (url.startsWith('https://lemmy.world/api/v3/comment/list')) {
        return jsonResponse({
          comments: [
            {
              comment: { id: 9, content: '<p>lemmy root</p>', path: '0.9', published: '2026-12-18T08:00:00Z' },
              creator: { name: 'l1' },
              counts: { score: 3, child_count: 1 },
            },
            {
              comment: { id: 10, content: '<p>lemmy child</p>', path: '0.9.10', published: '2026-12-18T08:05:00Z' },
              creator: { name: 'l2' },
              counts: { score: 1, child_count: 0 },
            },
          ],
        })
      }
      if (url.startsWith('https://api.github.com/repos/acme/widget/issues/42/comments')) {
        return jsonResponse([
          {
            id: 901,
            body: 'gh comment',
            user: { login: 'octo' },
            created_at: '2026-12-18T08:00:00Z',
            reactions: { total_count: 2 },
            html_url: 'https://github.com/acme/widget/issues/42#issuecomment-901',
          },
        ])
      }
      if (url === 'https://blog.example.com/comments.xml') {
        return textResponse(
          `<?xml version="1.0"?><rss version="2.0" xmlns:wfw="http://wellformedweb.org/CommentAPI/" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><title>Comments</title><item><title>rss comment</title><guid>https://blog.example.com/post-1#c1</guid><link>https://blog.example.com/post-1#c1</link><description>RSS comment body</description><dc:creator>reader</dc:creator><pubDate>Thu, 18 Dec 2026 08:00:00 GMT</pubDate></item></channel></rss>`,
        )
      }
      throw new Error(`unexpected fetch ${url}`)
    })

    const db = createDb()
    const common = { fetchImpl: mock.fetchImpl, now: clock.now }
    const run = (request: ArticleCommentsRequest) => fetchArticleComments(db, request, common)

    const hn = await run({ url: 'https://news.ycombinator.com/item?id=777', platform: 'hn' })
    expect(hn.totalCount).toBe(2)
    expect(hn.comments.find((c) => c.externalId === '2')).toMatchObject({ parentId: 'hackernews:1', depth: 1, body: 'HN nested' })
    expect(hn.comments.find((c) => c.body.includes('HN'))?.body).toBe('HN comment')

    const lobsters = await run({ url: 'https://lobste.rs/s/abcd1234', platform: 'lobsters' })
    expect(lobsters.comments[0]).toMatchObject({ platform: 'lobsters', body: 'lobster comment', likeCount: 4 })

    const devto = await run({ url: 'https://dev.to/alice/my-post-4j7c', platform: 'devto' })
    expect(devto.totalCount).toBe(2)
    expect(devto.comments.find((c) => c.externalId === 'abc2')).toMatchObject({ parentId: 'devto:abc1', depth: 1 })

    const lemmy = await run({ url: 'https://lemmy.world/post/555', platform: 'lemmy' })
    expect(lemmy.totalCount).toBe(2)
    expect(lemmy.comments.find((c) => c.externalId === '10')).toMatchObject({ parentId: 'lemmy:9', depth: 1 })

    const github = await run({ url: 'https://github.com/acme/widget/issues/42', platform: 'github' })
    expect(github.comments[0]).toMatchObject({ platform: 'github', platformLabel: 'GitHub Issues', author: 'octo', body: 'gh comment', likeCount: 2 })
    expect(mock.calls.find((c) => c.url.includes('api.github.com'))?.headers.authorization).toBeUndefined()

    const rss = await run({
      url: 'https://blog.example.com/post-1',
      platform: 'rss',
      commentRssUrl: 'https://blog.example.com/comments.xml',
    })
    expect(rss.totalCount).toBe(1)
    expect(rss.sources[0]).toMatchObject({ platform: 'commentrss', platformLabel: '评论 RSS' })
    expect(rss.comments[0]).toMatchObject({ author: 'reader', body: 'RSS comment body' })
    expect(rss.comments[0].publishedAt).toBe('2026-12-18T08:00:00.000Z')
  })

  it('caches results for 20 minutes and honors allowLiveFetch / forceRefresh', async () => {
    const clock = makeClock()
    let counter = 0
    const mock = createMockFetch((url) => {
      counter += 1
      if (url.includes('replies/show.json')) {
        return jsonResponse([{ id: 1, content: `cached-${counter}`, member: { username: 'u' }, created: '2026-12-18T09:00:00Z' }])
      }
      throw new Error(`unexpected ${url}`)
    })
    const db = createDb()
    const url = normalizeCommentTargetUrl('https://www.v2ex.com/t/7007?utm_source=x#frag')
    expect(url).toBe('https://www.v2ex.com/t/7007')
    const request: ArticleCommentsRequest = { url: 'https://www.v2ex.com/t/7007?utm_source=x#frag', platform: 'v2ex' }

    const offlineMiss = await fetchArticleComments(
      db,
      { ...request, allowLiveFetch: false },
      { fetchImpl: mock.fetchImpl, now: clock.now },
    )
    expect(offlineMiss.ok).toBe(false)
    expect(offlineMiss.noticeCode).toBe('cache_miss')
    expect(mock.calls).toHaveLength(0)

    const live = await fetchArticleComments(db, request, { fetchImpl: mock.fetchImpl, now: clock.now })
    expect(live.ok).toBe(true)
    expect(live.fromCache).toBe(false)
    expect(live.comments[0].body).toBe('cached-1')
    expect(mock.calls).toHaveLength(1)
    const cacheRow = db.prepare('SELECT COUNT(*) AS n FROM external_comment_cache').get() as { n: number }
    expect(Number(cacheRow.n)).toBe(1)

    clock.advance(10 * 60 * 1000)
    const cached = await fetchArticleComments(db, { ...request, allowLiveFetch: false }, { fetchImpl: mock.fetchImpl, now: clock.now })
    expect(cached.ok).toBe(true)
    expect(cached.fromCache).toBe(true)
    expect(cached.sources[0].fromCache).toBe(true)
    expect(mock.calls).toHaveLength(1)

    const forced = await fetchArticleComments(db, { ...request, forceRefresh: true }, { fetchImpl: mock.fetchImpl, now: clock.now })
    expect(forced.comments[0].body).toBe('cached-2')
    expect(mock.calls).toHaveLength(2)

    clock.advance(21 * 60 * 1000)
    const expired = await fetchArticleComments(db, request, { fetchImpl: mock.fetchImpl, now: clock.now })
    expect(expired.fromCache).toBe(false)
    expect(expired.comments[0].body).toBe('cached-3')
    expect(mock.calls).toHaveLength(3)

    // 同一 cache key 写入幂等
    const key = buildCommentCacheKey('article', 'https://www.v2ex.com/t/7007')
    expect(key.startsWith('article:')).toBe(true)
  })

  it('deduplicates concurrent in-flight requests with singleflight', async () => {
    const clock = makeClock()
    const gate = { release: () => {} }
    const mock = createMockFetch(async () => {
      await new Promise<void>((resolve) => {
        gate.release = resolve
      })
      return jsonResponse([{ id: 1, content: 'shared', member: { username: 'sf' }, created: '2026-12-18T09:00:00Z' }])
    })
    const db = createDb()
    const request: ArticleCommentsRequest = { url: 'https://www.v2ex.com/t/8888', platform: 'v2ex' }
    const options = { fetchImpl: mock.fetchImpl, now: clock.now }
    const first = fetchArticleComments(db, request, options)
    const second = fetchArticleComments(db, request, options)
    await vi.waitFor(() => expect(mock.calls.length).toBeGreaterThan(0))
    gate.release()
    const [a, b] = await Promise.all([first, second])
    expect(mock.calls).toHaveLength(1)
    expect(a.totalCount).toBe(1)
    expect(b.totalCount).toBe(1)
  })

  it('enforces 800ms per-domain spacing and single-domain queueing in the HTTP client', async () => {
    const clock = makeClock()
    const sleeps: number[] = []
    const mock = createMockFetch((url) => jsonResponse({ ok: url }))
    const client = createCommentHttpClient({
      fetchImpl: mock.fetchImpl,
      now: clock.now,
      sleep: async (ms) => {
        sleeps.push(ms)
        clock.advance(ms)
      },
    })
    await client.requestJson('https://www.v2ex.com/api/a')
    await client.requestJson('https://www.v2ex.com/api/b')
    clock.advance(300)
    await client.requestJson('https://www.v2ex.com/api/c')
    expect(sleeps).toEqual([800, 500])
    await client.requestJson('https://other.example.com/api/a')
    expect(sleeps).toEqual([800, 500])
    expect(mock.calls).toHaveLength(4)
  })

  it('aggregates L2 sibling sources of the same topic with platform labels and skips login walls', async () => {
    const clock = makeClock()
    const mock = createMockFetch((url) => {
      if (url.includes('v2ex.com/api/replies/show.json')) {
        return jsonResponse([{ id: 1, content: 'v2ex primary', member: { username: 'v' }, created: '2026-12-18T09:00:00Z' }])
      }
      if (url.includes('sspai.com/api/v1/comment')) {
        return jsonResponse({ data: { list: [{ id: 2, content: 'sspai sibling', user: { nickname: 's' }, created_time: 1766000000 }] } })
      }
      if (url.includes('api.juejin.cn/interact_api/v1/comment/list')) {
        return jsonResponse({ err_no: 0, data: { comments: [{ comment_id: '3', comment_content: 'juejin sibling', user_info: { user_name: 'j' }, ctime: 1766000000000 }] } })
      }
      throw new Error(`unexpected fetch ${url}`)
    })
    const db = createDb()
    insertSource(db, { id: 's-v2ex', url: 'https://www.v2ex.com/t/1001', platform: 'v2ex', sourceLabel: 'V2EX 主帖' })
    insertSource(db, { id: 's-sspai', url: 'https://sspai.com/post/2002', platform: 'sspai', sourceLabel: '少数派' })
    insertSource(db, { id: 's-juejin', url: 'https://juejin.cn/post/3003', platform: 'juejin', sourceLabel: '掘金' })
    insertSource(db, { id: 's-zhihu', url: 'https://www.zhihu.com/question/12345', platform: 'zhihu' })
    insertSource(db, { id: 's-other', url: 'https://blog.example.com/post-1', platform: 'rss' })
    insertTopic(db, 'topic-l2', '跨平台热议事件', ['s-v2ex', 's-sspai', 's-juejin', 's-zhihu', 's-other'])

    const result = await fetchArticleComments(
      db,
      { url: 'https://www.v2ex.com/t/1001', platform: 'v2ex' },
      { fetchImpl: mock.fetchImpl, now: clock.now },
    )
    expect(result.ok).toBe(true)
    expect(result.totalCount).toBe(3)
    expect(result.sources).toHaveLength(3)
    expect(result.sources[0]).toMatchObject({
      platform: 'v2ex',
      role: 'primary',
      platformLabel: 'V2EX',
      sourceLabel: 'V2EX 主帖',
    })
    expect(result.sources.find((s) => s.platform === 'sspai')).toMatchObject({
      role: 'sibling',
      platformLabel: '少数派 SSPai',
      sourceLabel: '少数派',
    })
    expect(result.sources.find((s) => s.platform === 'juejin')).toMatchObject({
      role: 'sibling',
      platformLabel: '掘金 Juejin',
      sourceLabel: '掘金',
    })
    expect(mock.calls.some((c) => c.url.includes('zhihu.com'))).toBe(false)
    expect(mock.calls.some((c) => c.url.includes('blog.example.com'))).toBe(false)
  })

  it('keeps multiple commentRss feeds isolated by feed URL without swallowing identical entry ids', async () => {
    const clock = makeClock()
    const feedOne = 'https://blog.example.com/post-9/comments.xml'
    const feedTwo = 'https://sibling.example.com/post-9/comments.xml'
    const feedXml = (body: string) =>
      `<?xml version="1.0"?><rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><title>Comments</title><item><title>c</title><guid>same-id</guid><link>${body === 'feed one' ? 'https://blog.example.com/post-9#c1' : 'https://sibling.example.com/post-9#c1'}</link><description>${body}</description><dc:creator>reader</dc:creator><pubDate>Thu, 18 Dec 2026 08:00:00 GMT</pubDate></item></channel></rss>`
    const mock = createMockFetch((url) => {
      if (url === feedOne) return textResponse(feedXml('feed one'))
      if (url === feedTwo) return textResponse(feedXml('feed two'))
      throw new Error(`unexpected fetch ${url}`)
    })
    const db = createDb()
    insertSource(db, {
      id: 's-rss-main',
      url: 'https://blog.example.com/post-9',
      platform: 'rss',
      commentRssUrl: feedOne,
    })
    insertSource(db, {
      id: 's-rss-sibling',
      url: 'https://sibling.example.com/post-9',
      platform: 'rss',
      commentRssUrl: feedTwo,
    })
    insertTopic(db, 'topic-rss-feeds', 'RSS 多源评论', ['s-rss-main', 's-rss-sibling'])

    const result = await fetchArticleComments(
      db,
      {
        url: 'https://blog.example.com/post-9',
        platform: 'rss',
        sourceId: 's-rss-main',
        commentRssUrl: feedOne,
      },
      { fetchImpl: mock.fetchImpl, now: clock.now },
    )
    expect(result.ok).toBe(true)
    expect(result.totalCount).toBe(2)
    expect(result.comments.map((c) => c.body).sort()).toEqual(['feed one', 'feed two'])
    expect(new Set(result.comments.map((c) => c.id)).size).toBe(2)
    expect(mock.calls.map((c) => c.url).sort()).toEqual([feedOne, feedTwo].sort())
  })

  it('aggregates topic discussions with L3 login-wall honesty and truthful empty states', async () => {
    const clock = makeClock()
    const mock = createMockFetch((url) => {
      if (url.includes('v2ex.com/api/replies/show.json')) {
        return jsonResponse([{ id: 1, content: 'topic v2ex', member: { username: 'v' }, created: '2026-12-18T09:00:00Z' }])
      }
      throw new Error(`unexpected fetch ${url}`)
    })
    const db = createDb()
    insertSource(db, { id: 't-zhihu', url: 'https://www.zhihu.com/question/98765', platform: 'zhihu' })
    insertSource(db, { id: 't-v2ex', url: 'https://www.v2ex.com/t/2002', platform: 'v2ex' })
    insertSource(db, { id: 't-weibo', url: 'https://weibo.com/detail/111', platform: 'weibo' })
    insertSource(db, { id: 't-plain', url: 'https://blog.example.com/plain', platform: 'rss' })
    insertTopic(db, 'topic-l3', '登录墙与空态', ['t-zhihu', 't-v2ex', 't-weibo', 't-plain'])

    const result = await fetchTopicDiscussions(
      db,
      { topicId: 'topic-l3' },
      { fetchImpl: mock.fetchImpl, now: clock.now },
    )
    expect(result.ok).toBe(true)
    expect(result.headline).toBe('登录墙与空态')
    expect(result.totalCount).toBe(1)
    expect(result.loginWall).toBe(true)
    expect(result.sources.map((s) => s.platform).sort()).toEqual(['v2ex', 'weibo', 'zhihu'])
    const zhihu = result.sources.find((s) => s.platform === 'zhihu')
    expect(zhihu).toMatchObject({
      status: 'login_wall',
      noticeCode: 'login_wall',
      noticeMessage: '该平台评论需登录后查看 · GlassNews 不绕过登录墙',
      totalCount: 0,
    })
    expect(mock.calls.some((c) => c.url.includes('zhihu.com'))).toBe(false)
    expect(mock.calls.some((c) => c.url.includes('weibo.com'))).toBe(false)

    const onlyLoginDb = createDb()
    insertSource(onlyLoginDb, { id: 'only-zhihu', url: 'https://www.zhihu.com/question/1', platform: 'zhihu' })
    insertTopic(onlyLoginDb, 'topic-login-only', '仅登录墙来源', ['only-zhihu'])
    const loginOnly = await fetchTopicDiscussions(
      onlyLoginDb,
      { topicId: 'topic-login-only' },
      { fetchImpl: mock.fetchImpl, now: clock.now },
    )
    expect(loginOnly.ok).toBe(true)
    expect(loginOnly.totalCount).toBe(0)
    expect(loginOnly.loginWall).toBe(true)
    expect(loginOnly.noticeCode).toBe('login_wall')
    expect(loginOnly.noticeMessage).toBe('该平台评论需登录后查看 · GlassNews 不绕过登录墙')

    const missing = await fetchTopicDiscussions(db, { topicId: 'topic-missing' }, { fetchImpl: mock.fetchImpl, now: clock.now })
    expect(missing.ok).toBe(false)
    expect(missing.noticeCode).toBe('invalid_target')

    const noMatchDb = createDb()
    insertSource(noMatchDb, { id: 'plain-only', url: 'https://blog.example.com/no-comments', platform: 'rss' })
    insertTopic(noMatchDb, 'topic-plain', '无公开评论入口', ['plain-only'])
    const plain = await fetchTopicDiscussions(noMatchDb, { topicId: 'topic-plain' }, { fetchImpl: mock.fetchImpl, now: clock.now })
    expect(plain.ok).toBe(true)
    expect(plain.totalCount).toBe(0)
    expect(plain.noticeCode).toBe('no_comments')
    expect(plain.noticeMessage).toContain('不会伪造评论或绕过登录墙')
    expect(mock.calls.filter((c) => c.url.includes('blog.example.com'))).toHaveLength(0)
  })

  it('performs HN URL reverse search only when searchHackerNews is explicitly requested', async () => {
    const clock = makeClock()
    const mock = createMockFetch((url) => {
      if (url.includes('v2ex.com/api/replies/show.json')) {
        return jsonResponse([{ id: 1, content: 'v2ex only', member: { username: 'v' }, created: '2026-12-18T09:00:00Z' }])
      }
      if (url.startsWith('https://hn.algolia.com/api/v1/search')) {
        return jsonResponse({
          hits: [
            { objectID: '501', comment_text: 'HN found discussion', author: 'hnuser', created_at: '2026-12-18T09:00:00Z', story_id: '900', story_title: 'Story' },
          ],
        })
      }
      throw new Error(`unexpected fetch ${url}`)
    })
    const db = createDb()
    const url = 'https://www.v2ex.com/t/6006'
    const plain = await fetchArticleComments(db, { url, platform: 'v2ex' }, { fetchImpl: mock.fetchImpl, now: clock.now })
    expect(plain.hackerNewsSearch).toBeUndefined()
    expect(mock.calls.some((c) => c.url.includes('hn.algolia.com'))).toBe(false)

    const withSearch = await fetchArticleComments(
      db,
      { url, platform: 'v2ex', searchHackerNews: true },
      { fetchImpl: mock.fetchImpl, now: clock.now },
    )
    expect(withSearch.hackerNewsSearch).toMatchObject({ platform: 'hackernews', role: 'search', status: 'ok', totalCount: 1 })
    expect(withSearch.hackerNewsSearch?.comments[0]).toMatchObject({
      externalId: '501',
      body: 'HN found discussion',
      url: 'https://news.ycombinator.com/item?id=900',
    })
    expect(withSearch.totalCount).toBe(2)
    const searchCall = mock.calls.find((c) => c.url.includes('hn.algolia.com/api/v1/search'))
    expect(searchCall?.url).toContain('tags=comment')
    expect(searchCall?.url).toContain(encodeURIComponent('https://www.v2ex.com/t/6006'))
  })

  it('degrades honestly when Bilibili returns a non-zero risk-control code', async () => {
    const clock = makeClock()
    const mock = createMockFetch((url) => {
      if (url.startsWith('https://api.bilibili.com/x/web-interface/view')) {
        return jsonResponse({ code: 0, data: { aid: 123 } })
      }
      if (url.startsWith('https://api.bilibili.com/x/v2/reply')) {
        return jsonResponse({ code: -412, message: 'risk control' })
      }
      throw new Error(`unexpected fetch ${url}`)
    })
    const db = createDb()
    const result = await fetchArticleComments(
      db,
      { url: 'https://www.bilibili.com/video/BV1yy411c7mE', platform: 'bilibili', externalItemId: 'BV1yy411c7mE' },
      { fetchImpl: mock.fetchImpl, now: clock.now },
    )
    expect(result.ok).toBe(true)
    expect(result.totalCount).toBe(0)
    expect(result.noticeCode).toBe('risk_control')
    expect(result.sources[0]).toMatchObject({ platform: 'bilibili', status: 'risk_control', noticeCode: 'risk_control' })
    expect(result.sources[0].noticeMessage).toContain('风控')
    expect(result.sources[0].noticeMessage).toContain('不绕过')
    expect(result.sources[0].comments).toEqual([])
  })

  it('synthesizes grounded comment viewpoints with [C1]..[Cn] whitelist, disclaimer and budget limits', async () => {
    const baseProvider = {
      providerId: 'mock-byok',
      kind: 'openai-compatible' as const,
      baseUrl: 'https://api.example.com/v1',
      model: 'mock-model',
      secret: 'sk-mock-secret',
      tokenBudget: 4000,
    }
    const comments = [
      { id: 'v2ex:1', platformLabel: 'V2EX', author: 'alice', body: '支持这个方案，<b>速度</b>更快', likeCount: 3 },
      { id: 'v2ex:2', platformLabel: 'V2EX', author: 'bob', body: '担心隐私风险，需要更多证据', likeCount: 1 },
    ]
    const calls: Array<{ prompt: string; input: Record<string, unknown>; options: Record<string, unknown> | undefined }> = []
    const callProvider: StructuredProviderCaller = async (input, prompt, _secret, options) => {
      calls.push({ prompt, input: input as unknown as Record<string, unknown>, options: options as Record<string, unknown> | undefined })
      return {
        ok: true,
        text: JSON.stringify({
          summary: '网友总体支持，也有人担忧隐私 [C1] 以及未知引用 [C99]。',
          viewpoints: [
            { label: '支持提速', summary: '认为方案速度更快 [C1]', stance: 'support', citedCommentIds: ['C1'] },
            { label: '隐私担忧', summary: '担忧隐私风险', stance: 'concern', citedCommentIds: ['C2'] },
            { label: '无依据观点', summary: '引用不存在评论', stance: 'oppose', citedCommentIds: ['C99'] },
            { label: '空引用观点', summary: '没有任何引用', stance: 'neutral', citedCommentIds: [] },
          ],
        }),
        usage: { promptTokens: 120, completionTokens: 40, totalTokens: 160, estimated: false },
      }
    }
    const result = await synthesizeComments(
      { scope: 'article', title: '测试事件', comments },
      baseProvider,
      { callProvider, now: () => START },
    )
    expect(result.ok).toBe(true)
    expect(result.status).toBe('completed')
    expect(result.disclaimer).toBe(COMMENT_SYNTHESIS_DISCLAIMER)
    expect(result.disclaimer).toBe('基于真实公开评论提炼 · 非模拟推演')
    expect(result.summary).toContain('[C1]')
    expect(result.summary).not.toContain('[C99]')
    expect(result.viewpoints).toHaveLength(2)
    expect(result.viewpoints[0]).toMatchObject({ label: '支持提速', stance: 'support', citedCommentIds: ['v2ex:1'] })
    expect(result.viewpoints[1]).toMatchObject({ stance: 'neutral', citedCommentIds: ['v2ex:2'] })
    expect(result.citations).toEqual([
      { commentId: 'v2ex:1', label: 'C1' },
      { commentId: 'v2ex:2', label: 'C2' },
    ])
    expect(result.citedCommentIds).toEqual(['v2ex:1', 'v2ex:2'])
    expect(result.promptTokens).toBe(120)
    expect(result.completionTokens).toBe(40)
    expect(result.usageEstimated).toBe(false)
    expect(result.model).toBe('mock-model')
    expect(result.providerId).toBe('mock-byok')
    expect(calls[0].prompt).toContain('[C1]')
    expect(calls[0].prompt).toContain('[C2]')
    expect(calls[0].prompt).toContain('测试事件')
    expect(calls[0].prompt).toContain('基于真实公开评论提炼')
    expect(calls[0].input).toMatchObject({ kind: 'openai-compatible', baseUrl: 'https://api.example.com/v1', model: 'mock-model' })
    expect((calls[0].options?.maxOutputTokens as number) >= 256).toBe(true)

    const invalidCall: StructuredProviderCaller = async () => ({
      ok: true,
      text: JSON.stringify({
        summary: '引用 [C99]',
        viewpoints: [{ label: '伪造', summary: '伪造引用', stance: 'support', citedCommentIds: ['C99'] }],
      }),
      usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15, estimated: true },
    })
    const invalidResult = await synthesizeComments({ scope: 'article', title: 't', comments }, baseProvider, {
      callProvider: invalidCall,
      now: () => START,
    })
    expect(invalidResult.ok).toBe(false)
    expect(invalidResult.errorCode).toBe('invalid_citation')
    expect(invalidResult.disclaimer).toBe(COMMENT_SYNTHESIS_DISCLAIMER)

    const malformed = await synthesizeComments({ scope: 'article', title: 't', comments }, baseProvider, {
      callProvider: async () => ({
        ok: true,
        text: 'not json at all',
        usage: { promptTokens: 5, completionTokens: 2, totalTokens: 7, estimated: false },
      }),
      now: () => START,
    })
    expect(malformed.errorCode).toBe('parse_failed')
    expect(malformed.promptTokens).toBe(5)

    const noComments = await synthesizeComments({ scope: 'article', title: 't', comments: [] }, baseProvider, {
      callProvider,
      now: () => START,
    })
    expect(noComments.ok).toBe(false)
    expect(noComments.errorCode).toBe('no_comments')

    const timeoutResult = await synthesizeComments({ scope: 'article', title: 't', comments }, baseProvider, {
      callProvider: async () => ({ ok: false, errorCode: 'provider_timeout', error: 'timeout', aborted: false }),
      now: () => START,
    })
    expect(timeoutResult.ok).toBe(false)
    expect(timeoutResult.errorCode).toBe('provider_timeout')

    const controller = new AbortController()
    controller.abort()
    let calledAfterAbort = false
    const aborted = await synthesizeComments({ scope: 'article', title: 't', comments }, baseProvider, {
      callProvider: async () => {
        calledAfterAbort = true
        return { ok: false, errorCode: 'provider_timeout', error: 'aborted', aborted: true }
      },
      signal: controller.signal,
      now: () => START,
    })
    expect(calledAfterAbort).toBe(false)
    expect(aborted.errorCode).toBe('aborted')

    const longComments = Array.from({ length: 60 }, (_, index) => ({
      id: `c-${index}`,
      body: '很长的评论内容'.repeat(200),
    }))
    let longPrompt = ''
    let longMaxOutput = 0
    const budgetResult = await synthesizeComments(
      { scope: 'article', title: '预算裁剪测试', comments: longComments },
      { ...baseProvider, tokenBudget: 1000 },
      {
        callProvider: async (_input, prompt, _secret, options) => {
          longPrompt = prompt
          longMaxOutput = Number(options?.maxOutputTokens ?? 0)
          return {
            ok: true,
            text: JSON.stringify({ summary: '摘要 [C1]', viewpoints: [{ label: '观点', summary: '内容', stance: 'support', citedCommentIds: ['C1'] }] }),
            usage: { promptTokens: 800, completionTokens: 30, totalTokens: 830, estimated: true },
          }
        },
        now: () => START,
      },
    )
    expect(budgetResult.ok).toBe(true)
    expect(longMaxOutput).toBeGreaterThanOrEqual(256)
    expect(longMaxOutput).toBeLessThanOrEqual(1600)
    expect(longPrompt.length).toBeLessThan(40_000)
    expect(longPrompt).toContain('输出要求')
  })

  it('resolves optional comment synthesis provider strictly from BYOK / Ollama settings', () => {
    const disabled = resolveCommentSynthesisProvider({ byok: { enabled: false } })
    expect(disabled).toMatchObject({ ok: false, errorCode: 'no_provider' })

    const missingKey = resolveCommentSynthesisProvider(
      {
        byok: {
          enabled: true,
          activeProviderId: 'p1',
          providers: [{ id: 'p1', enabled: true, kind: 'openai-compatible', baseUrl: 'https://api.example.com/v1', defaultModel: 'm1' }],
        },
      },
      () => null,
    )
    expect(missingKey).toMatchObject({ ok: false, errorCode: 'no_api_key' })

    const resolved = resolveCommentSynthesisProvider(
      {
        byok: {
          enabled: true,
          activeProviderId: 'p1',
          commentSynthesisTokenBudget: 99999,
          slots: { reportModel: 'p2:custom-model' },
          providers: [
            { id: 'p1', enabled: true, kind: 'openai-compatible', baseUrl: 'https://api.example.com/v1', defaultModel: 'm1' },
            { id: 'p2', enabled: true, kind: 'openai-compatible', baseUrl: 'https://api2.example.com/v1', defaultModel: 'm2' },
          ],
        },
      },
      (id) => (id === 'p2' ? 'sk-secret' : null),
    )
    expect(resolved.ok).toBe(true)
    if (resolved.ok) {
      expect(resolved.provider).toMatchObject({
        providerId: 'p2',
        model: 'custom-model',
        tokenBudget: 32000,
        secret: 'sk-secret',
      })
    }

    const defaultBudget = resolveCommentSynthesisProvider(
      {
        byok: {
          enabled: true,
          providers: [{ id: 'ollama', enabled: true, kind: 'ollama', baseUrl: 'http://127.0.0.1:11434', defaultModel: 'llama3' }],
        },
      },
      () => null,
    )
    expect(defaultBudget.ok).toBe(true)
    if (defaultBudget.ok) {
      expect(defaultBudget.provider.tokenBudget).toBe(4000)
      expect(defaultBudget.provider.secret).toBeUndefined()
    }
  })

  it('wires R22 IPC channels, preload bridge and safe payload parsing without growing main.ts', () => {
    const ipcSource = readModuleSource('electron/ipc/r22-discussions-ipc.ts')
    for (const channel of [
      'r22:comments-fetch-article',
      'r22:comments-fetch-topic',
      'r22:comments-synthesize',
      'r22:feed-groups-list',
      'r22:feed-groups-assign',
    ]) {
      expect(ipcSource).toContain(channel)
    }
    const preloadSource = read('electron/preload.ts')
    for (const channel of [
      'r22:comments-fetch-article',
      'r22:comments-fetch-topic',
      'r22:comments-synthesize',
    ]) {
      expect(preloadSource).toContain(channel)
    }
    expect(preloadSource).toContain('satisfies R22Bridge')
    expect(lineCount('electron/main.ts')).toBeLessThanOrEqual(350)

    const articleReq = parseR22ArticleCommentsRequest({
      url: 'https://www.v2ex.com/t/1',
      title: '标题'.repeat(500),
      sourceId: 's1',
      platform: 'v2ex',
      externalItemId: '1',
      commentRssUrl: 'https://blog.example.com/comments.xml',
      sourceLabel: 'V2EX',
      forceRefresh: 'yes',
      searchHackerNews: true,
      allowLiveFetch: false,
      unexpected: 'drop-me',
    })
    expect(articleReq).toMatchObject({
      url: 'https://www.v2ex.com/t/1',
      platform: 'v2ex',
      searchHackerNews: true,
      allowLiveFetch: false,
      forceRefresh: false,
    })
    expect(articleReq.title?.length).toBe(240)
    expect(JSON.stringify(articleReq)).not.toContain('unexpected')
    expect(parseR22ArticleCommentsRequest({ url: 'https://example.com/a' })).toMatchObject({
      allowLiveFetch: true,
      forceRefresh: false,
      searchHackerNews: false,
    })
    expect(parseR22TopicDiscussionsRequest({ topicId: 't1', forceRefresh: 1 })).toMatchObject({
      topicId: 't1',
      forceRefresh: false,
      allowLiveFetch: true,
    })
    const synth = parseR22CommentSynthesisRequest({
      scope: 'topic',
      title: '标题',
      comments: Array.from({ length: 150 }, (_, index) => ({
        id: `id-${index}`,
        body: '正文'.repeat(3000),
        platformLabel: 'V2EX',
        author: 'u',
        likeCount: 3,
        extra: 'x',
      })),
    })
    expect(synth.scope).toBe('topic')
    expect(synth.comments).toHaveLength(120)
    expect(synth.comments[0].body.length).toBe(4000)
    expect(JSON.stringify(synth)).not.toContain('extra')

    expect(typeof registerR22DiscussionsIpc).toBe('function')
    const ctx = {} as MainIpcContext
    electronStub.handles.clear()
    registerR22DiscussionsIpc(ctx)
    expect([...electronStub.handles.keys()]).toEqual(
      expect.arrayContaining([
        'r22:feed-groups-list',
        'r22:feed-groups-assign',
        'r22:comments-fetch-article',
        'r22:comments-fetch-topic',
        'r22:comments-synthesize',
      ]),
    )
  })
})

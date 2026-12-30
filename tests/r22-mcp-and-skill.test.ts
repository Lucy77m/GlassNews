import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import { mapCliCommand, parseCliArgs, runCli } from '../cli/index'
import { migrateDatabase } from '../electron/backend/database'
import {
  buildCommentCacheKey,
  normalizeCommentTargetUrl,
  writeCommentCache,
} from '../electron/backend/comments/cache-store'
import { GlassNewsCoreService } from '../electron/mcp/core-service'
import { PUBLIC_COMMENT_DISCLAIMER } from '../electron/mcp/handlers/discussions'
import { createMcpProtocolHandler } from '../electron/mcp/protocol'
import {
  MCP_PROMPT_DEFINITIONS,
  MCP_RESOURCE_DEFINITIONS,
  MCP_TOOL_DEFINITIONS,
  getMcpToolDefinition,
} from '../electron/mcp/tools-registry'
import type {
  ArticleCommentsResult,
  CommentSourceResult,
  ExternalComment,
  TopicDiscussionsResult,
} from '../src/contracts/r22'
import { SOURCE_DIRECTORY } from '../src/contracts/desktop-source-directory'

class CaptureWriter {
  text = ''
  write(chunk: string) {
    this.text += chunk
    return true
  }
}

const ARTICLE_URL = 'https://www.v2ex.com/t/1001'
const LIVE_ARTICLE_URL = 'https://www.v2ex.com/t/2002'
const CACHE_MISS_URL = 'https://www.v2ex.com/t/9999'
const LIVE_TOPIC_ID = 'topic-live'
const LIVE_TOPIC_SOURCE_URL = 'https://www.v2ex.com/t/3003'

function makeComment(overrides: Partial<ExternalComment> & Pick<ExternalComment, 'id' | 'platform' | 'platformLabel' | 'author' | 'body'>): ExternalComment {
  return {
    externalId: overrides.id.split(':').pop() ?? overrides.id,
    likeCount: 2,
    replyCount: 0,
    depth: 0,
    ...overrides,
  }
}

function makeSource(platform: CommentSourceResult['platform'], label: string, comments: ExternalComment[], fetchedAt: string): CommentSourceResult {
  return {
    platform,
    platformLabel: label,
    status: 'ok',
    role: 'primary',
    comments,
    totalCount: comments.length,
    truncated: false,
    fromCache: false,
    fetchedAt,
  }
}

function createMockFetch() {
  const calls: string[] = []
  const fetchImpl = async (input: unknown): Promise<Response> => {
    const url = String(input)
    calls.push(url)
    if (url.startsWith('https://www.v2ex.com/api/replies/show.json')) {
      const topicId = new URL(url).searchParams.get('topic_id')
      if (topicId === '2002') {
        return new Response(
          JSON.stringify([
            { id: 201, content: '实时拉取的第一条 <b>V2EX</b> 评论', content_rendered: '实时拉取的第一条 <b>V2EX</b> 评论', member: { username: 'live-alice' }, created: '2026-12-18T09:30:00Z', thanks: 7 },
            { id: 202, content: '实时拉取第二条，含泄漏串 ghp_1234567890abcdef1234', content_rendered: '实时拉取第二条，含泄漏串 ghp_1234567890abcdef1234', member: { username: 'live-bob' }, created: '2026-12-18T09:31:00Z', thanks: 1 },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      if (topicId === '3003') {
        return new Response(
          JSON.stringify([
            { id: 301, content: '话题实时公开讨论', content_rendered: '话题实时公开讨论', member: { username: 'topic-carol' }, created: '2026-12-18T09:32:00Z', thanks: 4 },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
    }
    throw new Error(`unexpected fetch ${url}`)
  }
  return { calls, fetchImpl }
}

function createFixture() {
  const nowMs = Date.now()
  const fetchedAt = new Date(nowMs).toISOString()
  const dir = mkdtempSync(join(tmpdir(), 'gn-r22-mcp-'))
  const dbPath = join(dir, 'glassnews.db')
  const db = new DatabaseSync(dbPath)
  try {
    migrateDatabase(db)
    const insertSource = db.prepare(`
      INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label, external_item_id)
      VALUES (?, ?, ?, 'cn', ?, '', ?, ?, ?, '{}', 'neutral', 'source-published', ?, ?)
    `)
    insertSource.run('src-v2ex-cache', ARTICLE_URL, 'v2ex', 'V2EX 热议：缓存评论', fetchedAt, fetchedAt, 'hash-v2ex-cache', 'V2EX 热议', '1001')
    insertSource.run('src-v2ex-live', LIVE_TOPIC_SOURCE_URL, 'v2ex', '话题实时讨论源', fetchedAt, fetchedAt, 'hash-v2ex-live', '实时讨论源', '3003')
    insertSource.run('src-v2ex-miss', 'https://www.v2ex.com/t/4004', 'v2ex', '未缓存讨论源', fetchedAt, fetchedAt, 'hash-v2ex-miss', '未缓存源', '4004')

    db.prepare(`
      INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
      VALUES (?, ?, '', '[]', 'tech', 80, 0, '', '[]', ?)
    `).run('topic-r22', '缓存话题：公开讨论已就绪', fetchedAt)
    db.prepare(`
      INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
      VALUES (?, ?, '', '[]', 'tech', 60, 0, '', '[]', ?)
    `).run(LIVE_TOPIC_ID, '实时话题：公开讨论待拉取', fetchedAt)
    db.prepare(`
      INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
      VALUES (?, ?, '', '[]', 'tech', 50, 0, '', '[]', ?)
    `).run('topic-miss', '无缓存话题：公开讨论未拉取', fetchedAt)
    db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('topic-r22', 'src-v2ex-cache')
    db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run(LIVE_TOPIC_ID, 'src-v2ex-live')
    db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('topic-miss', 'src-v2ex-miss')

    const cachedV2ex = [
      makeComment({ id: 'v2ex:11', platform: 'v2ex', platformLabel: 'V2EX', author: 'alice', body: '缓存里的第一条公开讨论', likeCount: 9 }),
      makeComment({ id: 'v2ex:12', platform: 'v2ex', platformLabel: 'V2EX', author: 'bob', body: '缓存里的第二条公开讨论', likeCount: 3 }),
    ]
    const cachedHn = [
      makeComment({ id: 'hackernews:21', platform: 'hackernews', platformLabel: 'Hacker News', author: 'carol', body: 'Cached HN public comment', likeCount: 5 }),
    ]
    const cachedSources = [
      makeSource('v2ex', 'V2EX', cachedV2ex, fetchedAt),
      makeSource('hackernews', 'Hacker News', cachedHn, fetchedAt),
    ]
    const allCached = [...cachedV2ex, ...cachedHn]
    const normalizedArticleUrl = normalizeCommentTargetUrl(ARTICLE_URL)
    const articlePayload: ArticleCommentsResult = {
      ok: true,
      scope: 'article',
      targetId: normalizedArticleUrl,
      url: normalizedArticleUrl,
      title: 'V2EX 热议：缓存评论',
      sources: cachedSources,
      comments: allCached,
      totalCount: allCached.length,
      fromCache: false,
      fetchedAt,
    }
    writeCommentCache(db, {
      cacheKey: buildCommentCacheKey('article', normalizedArticleUrl),
      scopeKind: 'article',
      targetId: normalizedArticleUrl,
      payload: articlePayload,
      commentCount: allCached.length,
      nowMs,
    })

    const topicComments = [
      makeComment({ id: 'v2ex:41', platform: 'v2ex', platformLabel: 'V2EX', author: 'dave', body: '话题缓存公开讨论', likeCount: 4 }),
      makeComment({ id: 'hackernews:42', platform: 'hackernews', platformLabel: 'Hacker News', author: 'erin', body: 'Topic cached HN comment', likeCount: 2 }),
    ]
    const topicPayload: TopicDiscussionsResult = {
      ok: true,
      scope: 'topic',
      topicId: 'topic-r22',
      headline: '缓存话题：公开讨论已就绪',
      sources: [makeSource('v2ex', 'V2EX', topicComments, fetchedAt)],
      comments: topicComments,
      totalCount: topicComments.length,
      fromCache: false,
      fetchedAt,
    }
    writeCommentCache(db, {
      cacheKey: buildCommentCacheKey('topic', 'topic-r22'),
      scopeKind: 'topic',
      targetId: 'topic-r22',
      payload: topicPayload,
      commentCount: topicComments.length,
      nowMs,
    })
  } finally {
    db.close()
  }
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({ agentApi: { allowWrites: false } }), 'utf8')
  return {
    dir,
    nowMs,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  }
}

function captureIo() {
  const stdout = new CaptureWriter()
  const stderr = new CaptureWriter()
  return { stdout, stderr, io: { stdout, stderr } }
}

describe('R22 W6 · MCP 51 tools / 9 resources / 7 prompts, CLI and Skill sync', () => {
  it('declares 51 tools (37 read / 11 write / 1 webhook / 2 ai), 9 resources and 7 prompts', () => {
    expect(MCP_TOOL_DEFINITIONS).toHaveLength(51)
    expect(MCP_TOOL_DEFINITIONS.filter((tool) => tool.access === 'read')).toHaveLength(37)
    expect(MCP_TOOL_DEFINITIONS.filter((tool) => tool.access === 'write')).toHaveLength(11)
    expect(MCP_TOOL_DEFINITIONS.filter((tool) => tool.access === 'webhook')).toHaveLength(1)
    expect(MCP_TOOL_DEFINITIONS.filter((tool) => tool.access === 'ai')).toHaveLength(2)
    expect(new Set(MCP_TOOL_DEFINITIONS.map((tool) => tool.name)).size).toBe(51)
    expect(MCP_RESOURCE_DEFINITIONS).toHaveLength(9)
    expect(MCP_RESOURCE_DEFINITIONS.map((resource) => resource.uri)).toContain('glassnews://source-directory')
    expect(MCP_PROMPT_DEFINITIONS).toHaveLength(7)

    const article = getMcpToolDefinition('get_article_comments')
    expect(article).toBeDefined()
    expect(article?.access).toBe('read')
    expect(article?.cli).toBe('comments-article')
    expect(article?.inputSchema.additionalProperties).toBe(false)
    expect(article?.inputSchema.required).toEqual(['url'])
    expect(Object.keys(article?.inputSchema.properties ?? {})).toEqual(
      expect.arrayContaining(['url', 'allowLiveFetch', 'searchHackerNews', 'platform', 'limit']),
    )
    expect(String(article?.description)).toContain('默认只读本地评论缓存')
    for (const forbidden of ['cookie', 'token', 'apikey', 'api_key', 'secret', 'authorization', 'password', 'bearer']) {
      expect(Object.keys(article?.inputSchema.properties ?? {}).map((name) => name.toLowerCase())).not.toContain(forbidden)
    }

    const topic = getMcpToolDefinition('get_topic_discussions')
    expect(topic).toBeDefined()
    expect(topic?.access).toBe('read')
    expect(topic?.cli).toBe('comments-topic')
    expect(topic?.inputSchema.additionalProperties).toBe(false)
    expect(topic?.inputSchema.required).toEqual(['topicId'])

    const directory = getMcpToolDefinition('browse_source_directory')
    expect(directory).toBeDefined()
    expect(directory?.access).toBe('read')
    expect(directory?.cli).toBe('source-directory')
    expect(directory?.inputSchema.additionalProperties).toBe(false)
    expect(Object.keys(directory?.inputSchema.properties ?? {})).toEqual(
      expect.arrayContaining(['query', 'tier', 'category', 'capability', 'language', 'packId', 'limit']),
    )
  })

  it('serves cached article/topic comments without network by default and only live-fetches when explicitly allowed', async () => {
    const fixture = createFixture()
    const mock = createMockFetch()
    try {
      const core = new GlassNewsCoreService({
        dataDir: fixture.dir,
        now: () => fixture.nowMs,
        fetchImpl: mock.fetchImpl as never,
      })

      const cachedArticle = await core.callTool('get_article_comments', { url: ARTICLE_URL })
      expect(cachedArticle.ok).toBe(true)
      if (cachedArticle.ok) {
        const data = cachedArticle.data as {
          ok: boolean
          scope: string
          fromCache: boolean
          cacheMode: string
          allowLiveFetch: boolean
          totalCount: number
          matchedCount: number
          returnedCount: number
          disclaimer: string
          comments: ExternalComment[]
          sources: Array<Record<string, unknown>>
        }
        expect(data.ok).toBe(true)
        expect(data.scope).toBe('article')
        expect(data.fromCache).toBe(true)
        expect(data.cacheMode).toBe('cache-only')
        expect(data.allowLiveFetch).toBe(false)
        expect(data.totalCount).toBe(3)
        expect(data.matchedCount).toBe(3)
        expect(data.returnedCount).toBe(3)
        expect(data.disclaimer).toBe(PUBLIC_COMMENT_DISCLAIMER)
        expect(data.comments).toHaveLength(3)
        expect(data.sources).toHaveLength(2)
        expect(data.sources[0]).not.toHaveProperty('comments')
        expect(data.sources[0]).toMatchObject({ platform: 'v2ex', platformLabel: 'V2EX', status: 'ok' })
      }
      expect(mock.calls).toHaveLength(0)

      const filtered = await core.callTool('get_article_comments', { url: ARTICLE_URL, platform: 'v2ex', limit: 1 })
      expect(filtered.ok).toBe(true)
      if (filtered.ok) {
        const data = filtered.data as {
          matchedCount: number
          returnedCount: number
          platformFilter: string
          comments: ExternalComment[]
        }
        expect(data.platformFilter).toBe('v2ex')
        expect(data.matchedCount).toBe(2)
        expect(data.returnedCount).toBe(1)
        expect(data.comments).toHaveLength(1)
        expect(data.comments[0].platform).toBe('v2ex')
      }

      const cacheMiss = await core.callTool('get_article_comments', { url: CACHE_MISS_URL })
      expect(cacheMiss.ok).toBe(true)
      if (cacheMiss.ok) {
        const data = cacheMiss.data as { ok: boolean; noticeCode?: string; fromCache: boolean; cacheMode: string }
        expect(data.ok).toBe(false)
        expect(data.noticeCode).toBe('cache_miss')
        expect(data.fromCache).toBe(false)
        expect(data.cacheMode).toBe('cache-only')
      }

      const invalidTarget = await core.callTool('get_article_comments', { url: 'http://127.0.0.1/private' })
      expect(invalidTarget.ok).toBe(true)
      if (invalidTarget.ok) {
        const data = invalidTarget.data as { ok: boolean; noticeCode?: string; comments: ExternalComment[] }
        expect(data.ok).toBe(false)
        expect(data.noticeCode).toBe('invalid_target')
        expect(data.comments).toHaveLength(0)
      }
      expect(mock.calls).toHaveLength(0)

      const missingUrl = await core.callTool('get_article_comments', {})
      expect(missingUrl.ok).toBe(false)
      if (!missingUrl.ok) expect(missingUrl.error.code).toBe('INVALID_ARGUMENT')

      const liveArticle = await core.callTool('get_article_comments', { url: LIVE_ARTICLE_URL, allowLiveFetch: true })
      expect(liveArticle.ok).toBe(true)
      const liveArticleJson = JSON.stringify(liveArticle)
      if (liveArticle.ok) {
        const data = liveArticle.data as {
          ok: boolean
          fromCache: boolean
          cacheMode: string
          allowLiveFetch: boolean
          comments: ExternalComment[]
        }
        expect(data.ok).toBe(true)
        expect(data.fromCache).toBe(false)
        expect(data.cacheMode).toBe('live-or-cache')
        expect(data.allowLiveFetch).toBe(true)
        expect(data.comments).toHaveLength(2)
        expect(data.comments[0]).toMatchObject({ platform: 'v2ex', author: 'live-alice', body: '实时拉取的第一条 V2EX 评论' })
        expect(liveArticleJson).not.toContain('ghp_1234567890abcdef1234')
        expect(liveArticleJson).toContain('••••')
      }
      expect(mock.calls.some((url) => url.includes('topic_id=2002'))).toBe(true)
      const callsAfterLive = mock.calls.length
      expect(callsAfterLive).toBe(1)

      const cachedAfterLive = await core.callTool('get_article_comments', { url: LIVE_ARTICLE_URL })
      expect(cachedAfterLive.ok).toBe(true)
      if (cachedAfterLive.ok) {
        const data = cachedAfterLive.data as { ok: boolean; fromCache: boolean; comments: ExternalComment[] }
        expect(data.ok).toBe(true)
        expect(data.fromCache).toBe(true)
        expect(data.comments).toHaveLength(2)
      }
      expect(mock.calls).toHaveLength(callsAfterLive)

      const cachedTopic = await core.callTool('get_topic_discussions', { topicId: 'topic-r22' })
      expect(cachedTopic.ok).toBe(true)
      if (cachedTopic.ok) {
        const data = cachedTopic.data as {
          ok: boolean
          scope: string
          topicId: string
          headline: string
          fromCache: boolean
          cacheMode: string
          comments: ExternalComment[]
          sources: Array<Record<string, unknown>>
        }
        expect(data.ok).toBe(true)
        expect(data.scope).toBe('topic')
        expect(data.topicId).toBe('topic-r22')
        expect(data.headline).toBe('缓存话题：公开讨论已就绪')
        expect(data.fromCache).toBe(true)
        expect(data.cacheMode).toBe('cache-only')
        expect(data.comments).toHaveLength(2)
        expect(data.sources[0]).not.toHaveProperty('comments')
      }

      const topicCacheMiss = await core.callTool('get_topic_discussions', { topicId: 'topic-miss' })
      expect(topicCacheMiss.ok).toBe(true)
      if (topicCacheMiss.ok) {
        const data = topicCacheMiss.data as { ok: boolean; noticeCode?: string; cacheMode: string }
        expect(data.ok).toBe(false)
        expect(data.noticeCode).toBe('cache_miss')
        expect(data.cacheMode).toBe('cache-only')
      }
      expect(mock.calls).toHaveLength(callsAfterLive)

      const liveTopic = await core.callTool('get_topic_discussions', { topicId: LIVE_TOPIC_ID, allowLiveFetch: true })
      expect(liveTopic.ok).toBe(true)
      if (liveTopic.ok) {
        const data = liveTopic.data as {
          ok: boolean
          fromCache: boolean
          comments: ExternalComment[]
          sources: Array<Record<string, unknown>>
        }
        expect(data.ok).toBe(true)
        expect(data.fromCache).toBe(false)
        expect(data.comments).toHaveLength(1)
        expect(data.comments[0]).toMatchObject({ platform: 'v2ex', author: 'topic-carol', body: '话题实时公开讨论' })
        expect(data.sources[0]).not.toHaveProperty('comments')
      }
      expect(mock.calls.some((url) => url.includes('topic_id=3003'))).toBe(true)
      expect(mock.calls).toHaveLength(callsAfterLive + 1)
    } finally {
      fixture.cleanup()
    }
  })

  it('browses the static source directory locally and serves glassnews://source-directory resource', async () => {
    const fixture = createFixture()
    try {
      const core = new GlassNewsCoreService({ dataDir: fixture.dir, now: () => fixture.nowMs })
      const all = await core.callTool('browse_source_directory', {})
      expect(all.ok).toBe(true)
      if (all.ok) {
        const data = all.data as {
          total: number
          matched: number
          returned: number
          truncated: boolean
          filters: Record<string, unknown>
          entries: Array<Record<string, unknown>>
        }
        expect(data.total).toBe(SOURCE_DIRECTORY.length)
        expect(data.matched).toBe(SOURCE_DIRECTORY.length)
        if (SOURCE_DIRECTORY.length > 100) {
          expect(data.returned).toBe(100)
          expect(data.truncated).toBe(true)
        } else {
          expect(data.entries).toHaveLength(SOURCE_DIRECTORY.length)
          expect(data.truncated).toBe(false)
        }
        expect(data.filters).toMatchObject({ tier: 'all', category: 'all', capability: 'all', language: 'all' })
        expect(data.entries[0]).toHaveProperty('id')
        expect(data.entries[0]).toHaveProperty('label')
        expect(data.entries[0]).toHaveProperty('url')
        expect(data.entries[0]).toHaveProperty('capabilities')
      }

      const filtered = await core.callTool('browse_source_directory', {
        tier: 'cn-direct',
        category: 'tech',
        capability: 'fulltext',
        language: 'zh',
        query: '博客园',
        limit: 5,
      })
      expect(filtered.ok).toBe(true)
      if (filtered.ok) {
        const data = filtered.data as { entries: Array<Record<string, unknown>>; matched: number; filters: Record<string, unknown> }
        expect(data.matched).toBeGreaterThanOrEqual(1)
        expect(data.entries.length).toBeLessThanOrEqual(5)
        for (const entry of data.entries) {
          expect(entry.networkTier).toBe('cn-direct')
          expect(entry.category).toBe('tech')
          expect(entry.language).toBe('zh')
          expect(entry.capabilities).toContain('fulltext')
        }
        expect(data.filters).toMatchObject({ query: '博客园', tier: 'cn-direct', category: 'tech', capability: 'fulltext', language: 'zh' })
      }

      const packed = await core.callTool('browse_source_directory', { packId: 'cn-tech-indie' })
      expect(packed.ok).toBe(true)
      if (packed.ok) {
        const data = packed.data as { entries: Array<Record<string, unknown>>; matched: number }
        expect(data.matched).toBeGreaterThanOrEqual(1)
        expect(data.entries.every((entry) => entry.packId === 'cn-tech-indie')).toBe(true)
      }

      const invalidTier = await core.callTool('browse_source_directory', { tier: 'darknet' })
      expect(invalidTier.ok).toBe(false)
      if (!invalidTier.ok) expect(invalidTier.error.code).toBe('INVALID_ARGUMENT')
      const invalidCapability = await core.callTool('browse_source_directory', { capability: 'login-wall' })
      expect(invalidCapability.ok).toBe(false)
      if (!invalidCapability.ok) expect(invalidCapability.error.code).toBe('INVALID_ARGUMENT')

      const resource = await core.readResource('glassnews://source-directory')
      expect(resource.ok).toBe(true)
      if (resource.ok) {
        const data = resource.data as { total: number; entries: Array<Record<string, unknown>> }
        expect(data.total).toBe(SOURCE_DIRECTORY.length)
        expect(data.entries.length).toBeGreaterThan(0)
      }
    } finally {
      fixture.cleanup()
    }
  })

  it('maps R22 CLI commands, serves offline commands and keeps comments cache-only unless --live is passed', async () => {
    expect(mapCliCommand(parseCliArgs(['comments-article', ARTICLE_URL]))).toEqual({
      tool: 'get_article_comments',
      args: { url: ARTICLE_URL },
    })
    expect(mapCliCommand(parseCliArgs([
      'comments-article', ARTICLE_URL, '--live', '--search-hn', '--platform', 'v2ex', '--limit', '20',
    ]))).toEqual({
      tool: 'get_article_comments',
      args: { url: ARTICLE_URL, allowLiveFetch: true, searchHackerNews: true, platform: 'v2ex', limit: 20 },
    })
    expect(mapCliCommand(parseCliArgs(['comments-topic', 'topic-r22', '--live', '--platform', 'hackernews', '--limit', '10']))).toEqual({
      tool: 'get_topic_discussions',
      args: { topicId: 'topic-r22', allowLiveFetch: true, platform: 'hackernews', limit: 10 },
    })
    expect(mapCliCommand(parseCliArgs([
      'source-directory', '--query', '少数派', '--tier', 'cn-direct', '--category', 'tech',
      '--capability', 'comments', '--language', 'zh', '--pack', 'cn-tech-indie', '--limit', '5',
    ]))).toEqual({
      tool: 'browse_source_directory',
      args: {
        query: '少数派',
        tier: 'cn-direct',
        category: 'tech',
        capability: 'comments',
        language: 'zh',
        packId: 'cn-tech-indie',
        limit: 5,
      },
    })
    expect(mapCliCommand(parseCliArgs(['source-directory', '少数派']))).toEqual({
      tool: 'browse_source_directory',
      args: { query: '少数派' },
    })

    const fixture = createFixture()
    try {
      const { stdout, io } = captureIo()
      const cachedRun = await runCli(['comments-article', ARTICLE_URL, '--format', 'json', '--data-dir', fixture.dir], io)
      expect(cachedRun).toBe(0)
      const cachedEnvelope = JSON.parse(stdout.text) as { ok: boolean; data: { ok: boolean; fromCache: boolean; disclaimer: string; comments: unknown[] } }
      expect(cachedEnvelope.ok).toBe(true)
      expect(cachedEnvelope.data.ok).toBe(true)
      expect(cachedEnvelope.data.fromCache).toBe(true)
      expect(cachedEnvelope.data.disclaimer).toBe(PUBLIC_COMMENT_DISCLAIMER)
      expect(cachedEnvelope.data.comments).toHaveLength(3)

      const { stdout: missStdout, io: missIo } = captureIo()
      const missRun = await runCli(['comments-article', CACHE_MISS_URL, '--format', 'json', '--data-dir', fixture.dir], missIo)
      expect(missRun).toBe(0)
      const missEnvelope = JSON.parse(missStdout.text) as { ok: boolean; data: { ok: boolean; noticeCode?: string; cacheMode: string } }
      expect(missEnvelope.ok).toBe(true)
      expect(missEnvelope.data.ok).toBe(false)
      expect(missEnvelope.data.noticeCode).toBe('cache_miss')
      expect(missEnvelope.data.cacheMode).toBe('cache-only')

      const { stdout: topicStdout, io: topicIo } = captureIo()
      const topicRun = await runCli(['comments-topic', 'topic-r22', '--format', 'json', '--data-dir', fixture.dir], topicIo)
      expect(topicRun).toBe(0)
      const topicEnvelope = JSON.parse(topicStdout.text) as { ok: boolean; data: { ok: boolean; comments: unknown[]; sources: Array<Record<string, unknown>> } }
      expect(topicEnvelope.ok).toBe(true)
      expect(topicEnvelope.data.ok).toBe(true)
      expect(topicEnvelope.data.comments).toHaveLength(2)
      expect(topicEnvelope.data.sources[0]).not.toHaveProperty('comments')

      const { stdout: dirStdout, io: dirIo } = captureIo()
      const dirRun = await runCli([
        'source-directory', '--tier', 'global', '--capability', 'comments', '--format', 'json', '--data-dir', fixture.dir,
      ], dirIo)
      expect(dirRun).toBe(0)
      const dirEnvelope = JSON.parse(dirStdout.text) as { ok: boolean; data: { entries: Array<Record<string, unknown>>; matched: number } }
      expect(dirEnvelope.ok).toBe(true)
      expect(dirEnvelope.data.matched).toBeGreaterThanOrEqual(1)
      expect(dirEnvelope.data.entries.every((entry) => entry.networkTier === 'global')).toBe(true)
      expect(dirEnvelope.data.entries.every((entry) => (entry.capabilities as string[]).includes('comments'))).toBe(true)

      const { stdout: tableStdout, io: tableIo } = captureIo()
      const tableRun = await runCli(['source-directory', '--limit', '3', '--format', 'table', '--data-dir', fixture.dir], tableIo)
      expect(tableRun).toBe(0)
      expect(tableStdout.text).toContain('label')
      expect(tableStdout.text).toContain('Solidot')

      const { stdout: helpStdout, io: helpIo } = captureIo()
      const helpRun = await runCli(['help'], helpIo)
      expect(helpRun).toBe(0)
      expect(helpStdout.text).toContain('comments-article')
      expect(helpStdout.text).toContain('comments-topic')
      expect(helpStdout.text).toContain('source-directory')
    } finally {
      fixture.cleanup()
    }
  })

  it('exposes R22 annotations and resources over MCP protocol and keeps Skill docs synced', async () => {
    const fixture = createFixture()
    try {
      const core = new GlassNewsCoreService({ dataDir: fixture.dir, now: () => fixture.nowMs })
      const handler = createMcpProtocolHandler({ core })

      const toolsList = await handler.handleRequest({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
      const tools = (toolsList?.result as {
        tools: Array<{ name: string; annotations: Record<string, unknown> }>
      }).tools
      expect(tools).toHaveLength(51)
      const commentsTool = tools.find((tool) => tool.name === 'get_article_comments')
      expect(commentsTool?.annotations).toMatchObject({
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: true,
        'glassnews/access': 'read',
      })
      const topicTool = tools.find((tool) => tool.name === 'get_topic_discussions')
      expect(topicTool?.annotations).toMatchObject({
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: true,
        'glassnews/access': 'read',
      })
      const directoryTool = tools.find((tool) => tool.name === 'browse_source_directory')
      expect(directoryTool?.annotations).toMatchObject({
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
        'glassnews/access': 'read',
      })

      const resourcesList = await handler.handleRequest({ jsonrpc: '2.0', id: 2, method: 'resources/list' })
      const resources = (resourcesList?.result as { resources: Array<{ uri: string }> }).resources
      expect(resources).toHaveLength(9)
      expect(resources.map((resource) => resource.uri)).toContain('glassnews://source-directory')

      const resourceRead = await handler.handleRequest({
        jsonrpc: '2.0',
        id: 3,
        method: 'resources/read',
        params: { uri: 'glassnews://source-directory' },
      })
      const content = (resourceRead?.result as { contents: Array<{ text: string }> }).contents[0]
      const resourceEnvelope = JSON.parse(content.text) as { ok: boolean; data: { total: number; entries: unknown[] } }
      expect(resourceEnvelope.ok).toBe(true)
      expect(resourceEnvelope.data.total).toBe(SOURCE_DIRECTORY.length)
      expect(resourceEnvelope.data.entries.length).toBeGreaterThan(0)

      const toolCall = await handler.handleRequest({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'get_article_comments', arguments: { url: ARTICLE_URL } },
      })
      const toolResult = toolCall?.result as {
        structuredContent: { ok: boolean; data: { fromCache: boolean; comments: unknown[] } }
        isError: boolean
      }
      expect(toolResult.isError).toBe(false)
      expect(toolResult.structuredContent.ok).toBe(true)
      expect(toolResult.structuredContent.data.fromCache).toBe(true)
      expect(toolResult.structuredContent.data.comments).toHaveLength(3)

      const skill = readFileSync(join(process.cwd(), 'skills/glassnews-assistant/SKILL.md'), 'utf8')
      expect(skill).toContain('37 个只读工具')
      expect(skill).toContain('get_article_comments')
      expect(skill).toContain('get_topic_discussions')
      expect(skill).toContain('browse_source_directory')
      expect(skill).toContain('comments-article')
      expect(skill).toContain('comments-topic')
      expect(skill).toContain('source-directory')
      expect(skill).toContain('allowLiveFetch')
      expect(skill).toContain('绕过任何登录墙')

      const reference = readFileSync(join(process.cwd(), 'skills/glassnews-assistant/references/tools-and-cli.md'), 'utf8')
      expect(reference).toContain('当前共 51 个 MCP 工具（只读 37 / 写 11 / Webhook 推送 1 / AI 2）')
      expect(reference).toContain('9 个 MCP Resource')
      expect(reference).toContain('7 个 MCP Prompts')
      expect(reference).toContain('`glassnews://source-directory`')
      expect(reference).toContain('`get_article_comments`')
      expect(reference).toContain('`glassnews comments-article`')
      expect(reference).toContain('`browse_source_directory`')
    } finally {
      fixture.cleanup()
    }
  })
})

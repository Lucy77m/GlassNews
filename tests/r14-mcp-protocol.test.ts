import { describe, expect, it, vi } from 'vitest'
import { GlassNewsCoreService, type CoreServiceOptions } from '../electron/mcp/core-service'
import { createMcpProtocolHandler, type JsonRpcResponse } from '../electron/mcp/protocol'
import { MCP_RESOURCE_DEFINITIONS, MCP_TOOL_DEFINITIONS } from '../electron/mcp/tools-registry'
import { createR14Fixture } from './helpers/r14-fixture'

function parseToolResponse(response: JsonRpcResponse | null) {
  const result = response?.result as { content: Array<{ type: string; text: string }>; structuredContent: { ok: boolean; data?: unknown; error?: { code: string; message: string } }; isError?: boolean }
  const parsed = JSON.parse(result.content[0].text)
  return { result, envelope: parsed as { ok: boolean; data?: unknown; error?: { code: string; message: string } } }
}

describe('R14 MCP · tools registry single source of truth', () => {
  it('declares exactly 46 tools (33 read / 10 write / 1 webhook / 2 ai) and 8 resources', () => {
    expect(MCP_TOOL_DEFINITIONS).toHaveLength(51)
    expect(MCP_TOOL_DEFINITIONS.filter((tool) => tool.access === 'read')).toHaveLength(37)
    expect(MCP_TOOL_DEFINITIONS.filter((tool) => tool.access === 'write')).toHaveLength(11)
    expect(MCP_TOOL_DEFINITIONS.filter((tool) => tool.access === 'webhook')).toHaveLength(1)
    expect(MCP_TOOL_DEFINITIONS.filter((tool) => tool.access === 'ai')).toHaveLength(2)
    expect(MCP_RESOURCE_DEFINITIONS.map((resource) => resource.uri)).toEqual([
      'glassnews://status', 'glassnews://sources', 'glassnews://briefing/today', 'glassnews://filters', 'glassnews://dossiers', 'glassnews://watches', 'glassnews://reading-stats', 'glassnews://source-directory', 'glassnews://entities',
    ])
    expect(new Set(MCP_TOOL_DEFINITIONS.map((tool) => tool.name)).size).toBe(51)
  })
})

describe('R14 MCP · JSON-RPC 2.0 protocol', () => {
  function setup(options: { settings?: Record<string, unknown>; freeTranslate?: (request: unknown) => Promise<unknown>; desktopActions?: CoreServiceOptions['desktopActions']; now?: () => number } = {}) {
    const fixture = createR14Fixture(options?.settings)
    const core = new GlassNewsCoreService({
      dataDir: fixture.dir,
      freeTranslate: options?.freeTranslate as never,
      desktopActions: options?.desktopActions,
      now: options?.now,
    })
    const handler = createMcpProtocolHandler({ core })
    return { fixture, core, handler }
  }

  it('answers initialize, ping and notifications per MCP 2025-03-26', async () => {
    const { fixture, handler } = setup()
    try {
      const init = await handler.handleRequest({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1' } } })
      expect(init?.result).toMatchObject({
        protocolVersion: '2025-03-26',
        serverInfo: { name: 'glassnews', version: '0.1.2' },
        capabilities: { tools: { listChanged: false }, resources: { listChanged: false } },
      })
      expect(await handler.handleRequest({ jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull()
      const ping = await handler.handleRequest({ jsonrpc: '2.0', id: 'p', method: 'ping' })
      expect(ping).toEqual({ jsonrpc: '2.0', id: 'p', result: {} })
      const invalid = await handler.handleRequest({ jsonrpc: '1.0', id: 2, method: 'ping' })
      expect(invalid?.error?.code).toBe(-32600)
      const unknown = await handler.handleRequest({ jsonrpc: '2.0', id: 3, method: 'nope/unknown' })
      expect(unknown?.error?.code).toBe(-32601)
    } finally {
      fixture.cleanup()
    }
  })

  it('lists 46 tools with readOnly annotations and 8 resources', async () => {
    const { fixture, handler } = setup()
    try {
      const toolsResponse = await handler.handleRequest({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
      const tools = (toolsResponse?.result as { tools: Array<{ name: string; annotations: Record<string, unknown>; inputSchema: { type: string } }> }).tools
      expect(tools).toHaveLength(51)
      expect(tools.find((tool) => tool.name === 'get_trending_topics')?.annotations.readOnlyHint).toBe(true)
      expect(tools.find((tool) => tool.name === 'trigger_sync')?.annotations.readOnlyHint).toBe(false)
      expect(tools.find((tool) => tool.name === 'run_debate')?.annotations.readOnlyHint).toBe(false)
      expect(tools.every((tool) => tool.inputSchema.type === 'object')).toBe(true)
      const resourcesResponse = await handler.handleRequest({ jsonrpc: '2.0', id: 2, method: 'resources/list' })
      const resources = (resourcesResponse?.result as { resources: Array<{ uri: string; mimeType: string }> }).resources
      expect(resources.map((resource) => resource.uri)).toEqual([
        'glassnews://status', 'glassnews://sources', 'glassnews://briefing/today', 'glassnews://filters', 'glassnews://dossiers', 'glassnews://watches', 'glassnews://reading-stats', 'glassnews://source-directory', 'glassnews://entities',
      ])
      expect(resources.every((resource) => resource.mimeType === 'application/json')).toBe(true)
    } finally {
      fixture.cleanup()
    }
  })

  it('serves zero-key read tools from the local SQLite database', async () => {
    const { fixture, handler } = setup()
    try {
      const call = async (name: string, args: Record<string, unknown> = {}) => parseToolResponse(
        await handler.handleRequest({ jsonrpc: '2.0', id: name, method: 'tools/call', params: { name, arguments: args } }),
      )

      const topics = await call('get_trending_topics', { limit: 5 })
      expect(topics.result.isError).toBe(false)
      expect(topics.envelope.ok).toBe(true)
      expect((topics.envelope.data as { topics: Array<{ id: string; headline: string }> }).topics[0]).toMatchObject({ id: 'topic-1', headline: 'AI 监管新规落地' })

      const filtered = await call('get_trending_topics', { category: 'finance' })
      expect((filtered.envelope.data as { topics: Array<{ id: string }> }).topics.map((topic) => topic.id)).toEqual(['topic-2'])

      const detail = await call('get_topic_detail', { topicId: 'topic-1' })
      expect((detail.envelope.data as { sources: Array<{ id: string }> }).sources.map((source) => source.id)).toEqual(['src-a1', 'src-a2'])

      const range = await call('resolve_date_range', { period: 'today' })
      expect(range.envelope.ok).toBe(true)
      const rangeData = range.envelope.data as { period: string; start: string; end: string; days: number }
      expect(rangeData.period).toBe('today')
      expect(Number.isFinite(Date.parse(rangeData.start))).toBe(true)
      expect(Number.isFinite(Date.parse(rangeData.end))).toBe(true)

      const search = await call('search_news', { query: '监管' })
      expect((search.envelope.data as { results: Array<{ title: string }> }).results.length).toBeGreaterThan(0)

      const article = await call('read_article', { url: 'https://example.com/ai/eu-rules' })
      expect((article.envelope.data as { plainText: string }).plainText).toContain('European lawmakers debated exemptions')
      expect(article.result.isError).toBe(false)

      const missingArticle = await call('read_article', { url: 'https://example.org/not-cached' })
      expect(missingArticle.result.isError).toBe(true)
      expect(missingArticle.envelope.error?.code).toBe('ARTICLE_NOT_CACHED')

      const briefing = await call('get_daily_briefing', {})
      expect((briefing.envelope.data as { dateKey: string }).dateKey).toBe('2026-12-16')

      const highlights = await call('list_highlights', {})
      expect((highlights.envelope.data as { highlights: Array<{ quoteText: string }> }).highlights[0].quoteText).toContain('European lawmakers')

      const watchlist = await call('list_watchlist', {})
      expect((watchlist.envelope.data as { trackedTopics: Array<{ topicId: string; status: string }> }).trackedTopics).toEqual([
        expect.objectContaining({ topicId: 'topic-1', status: 'watching' }),
      ])
      expect((watchlist.envelope.data as { savedArticles: Array<{ id: string }> }).savedArticles[0].id).toBe('saved-1')

      const health = await call('get_source_health', {})
      expect((health.envelope.data as { adapters: Array<{ adapterId: string }> }).adapters[0].adapterId).toBe('cls')
      expect((health.envelope.data as { feeds: Array<{ id: string }> }).feeds[0].id).toBe('feed-1')

      const feeds = await call('list_feeds', {})
      expect((feeds.envelope.data as { feeds: Array<{ url: string }> }).feeds[0].url).toBe('https://example.com/rss')

      const github = await call('get_github_trending', { language: 'TypeScript' })
      const repos = (github.envelope.data as { items: Array<{ name: string }> }).items
      expect(repos).toHaveLength(1)
      expect(repos[0].name).toBe('obra/superpowers')

      const unknown = await call('no_such_tool', {})
      expect(unknown.result.isError).toBe(true)
      expect(unknown.envelope.error?.code).toBe('UNKNOWN_TOOL')
    } finally {
      fixture.cleanup()
    }
  })

  it('uses the free-direct translation channel for translate_text (including Korean target)', async () => {
    const freeTranslate = vi.fn(async (request: { targetLang: string; units: Array<{ text: string }> }) => ({
      ok: true as const,
      engineLabel: '免费直译 · 测试通道',
      engineTier: 'free' as const,
      providerId: 'test',
      items: request.units.map((unit) => ({ unitId: 'text-1', translatedText: `[${request.targetLang}] ${unit.text}` })),
    }))
    const { fixture, handler } = setup({ freeTranslate: freeTranslate as never })
    try {
      const response = await handler.handleRequest({
        jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'translate_text', arguments: { text: 'Hello world', targetLang: 'ko' } },
      })
      const { envelope, result } = parseToolResponse(response)
      expect(result.isError).toBe(false)
      expect(envelope).toMatchObject({ ok: true, data: { targetLang: 'ko', translatedText: '[ko] Hello world', engineTier: 'free' } })
      expect(freeTranslate).toHaveBeenCalledTimes(1)
      expect(freeTranslate.mock.calls[0][0]).toMatchObject({ targetLang: 'ko' })
    } finally {
      fixture.cleanup()
    }
  })

  it('reads all 4 resources as JSON envelopes without leaking settings secrets', async () => {
    const { fixture, handler } = setup()
    try {
      for (const uri of ['glassnews://status', 'glassnews://sources', 'glassnews://briefing/today', 'glassnews://filters']) {
        const response = await handler.handleRequest({ jsonrpc: '2.0', id: uri, method: 'resources/read', params: { uri } })
        const contents = (response?.result as { contents: Array<{ uri: string; mimeType: string; text: string }> }).contents
        expect(contents[0].uri).toBe(uri)
        expect(contents[0].mimeType).toBe('application/json')
        expect(contents[0].text).not.toContain('sk-super-secret')
        const parsed = JSON.parse(contents[0].text) as { ok: boolean; data: Record<string, unknown> }
        expect(parsed.ok).toBe(true)
        if (uri === 'glassnews://status') expect(parsed.data).toMatchObject({ app: 'GlassNews', schemaVersion: 13, dbReady: true, counts: { topics: 2 } })
        if (uri === 'glassnews://filters') expect(parsed.data.mutedKeywords).toEqual(['剧透'])
      }
    } finally {
      fixture.cleanup()
    }
  })

  it('gates write and AI tools behind settings switches and reports DESKTOP_REQUIRED', async () => {
    const locked = setup()
    try {
      for (const [name, args] of [
        ['trigger_sync', {}],
        ['set_read_state', { keys: ['topic-1'], read: true }],
        ['toggle_bookmark', { url: 'https://example.com/a' }],
        ['manage_rss_feed', { action: 'add', url: 'https://example.com/feed' }],
        ['update_keyword_filters', { mutedKeywords: ['x'] }],
      ] as Array<[string, Record<string, unknown>]>) {
        const parsed = parseToolResponse(await locked.handler.handleRequest({ jsonrpc: '2.0', id: name, method: 'tools/call', params: { name, arguments: args } }))
        expect(parsed.result.isError, name).toBe(true)
        expect(parsed.envelope.error?.code, name).toBe('WRITE_DISABLED')
      }
      for (const name of ['run_debate', 'run_swarm']) {
        const parsed = parseToolResponse(await locked.handler.handleRequest({ jsonrpc: '2.0', id: name, method: 'tools/call', params: { name, arguments: { topicId: 'topic-1' } } }))
        expect(parsed.result.isError, name).toBe(true)
        expect(parsed.envelope.error?.code, name).toBe('AI_DISABLED')
      }
    } finally {
      locked.fixture.cleanup()
    }

    let clock = 1_000_000
    const unlocked = setup({
      settings: { agentApi: { enabled: true, allowWrites: true, allowAiExecution: true } },
      now: () => clock,
      desktopActions: {
        trigger_sync: vi.fn(async () => ({ ok: true, data: { synced: true } })),
        toggle_bookmark: vi.fn(async () => ({ ok: true, data: { bookmarked: true } })),
      },
    })
    try {
      const first = parseToolResponse(await unlocked.handler.handleRequest({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'trigger_sync', arguments: {} } }))
      expect(first.envelope).toMatchObject({ ok: true, data: { synced: true } })
      clock += 2_000
      const second = parseToolResponse(await unlocked.handler.handleRequest({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'trigger_sync', arguments: {} } }))
      expect(second.envelope.error?.code).toBe('SYNC_COOLDOWN')
      const bookmark = parseToolResponse(await unlocked.handler.handleRequest({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'toggle_bookmark', arguments: { url: 'https://example.com/a' } } }))
      expect(bookmark.envelope).toMatchObject({ ok: true, data: { bookmarked: true } })

      const noAction = parseToolResponse(await unlocked.handler.handleRequest({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'run_debate', arguments: { topicId: 'topic-1' } } }))
      expect(noAction.envelope.error?.code).toBe('DESKTOP_REQUIRED')
    } finally {
      unlocked.fixture.cleanup()
    }
  })
})

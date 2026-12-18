import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import { mapCliCommand, parseCliArgs, runCli } from '../cli/index'
import { migrateDatabase } from '../electron/backend/database'
import { createSearchWatchFeed } from '../electron/backend/search-watch-engine'
import { createWebWatchSource } from '../electron/backend/web-watch-engine'
import { GlassNewsCoreService, type DesktopToolAction } from '../electron/mcp/core-service'
import { createMcpProtocolHandler } from '../electron/mcp/protocol'
import {
  MCP_PROMPT_DEFINITIONS,
  MCP_RESOURCE_DEFINITIONS,
  MCP_TOOL_DEFINITIONS,
  getMcpPromptDefinition,
  getMcpToolDefinition,
} from '../electron/mcp/tools-registry'

const NOW_ISO = '2026-12-17T12:00:00.000Z'

class CaptureWriter {
  text = ''
  write(chunk: string) {
    this.text += chunk
    return true
  }
}

function createR20McpFixture(options: { allowWrites?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'gn-r20-mcp-'))
  const dbPath = join(dir, 'glassnews.db')
  const db = new DatabaseSync(dbPath)
  try {
    migrateDatabase(db)
    db.prepare(`
      INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
      VALUES ('topic-r20', '国产 GPU 良率提升至 72%', '多源报道显示产线良率提升，官方尚未发布季度公告', '[]', 'tech', 88, 0, '', '[]', ?)
    `).run(NOW_ISO)
    db.prepare(`
      INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
      VALUES ('src-cn', ?, 'cls', 'cn', '财联社：国产 GPU 良率提升至 72%', '供应链人士称产线良率达到 72%', ?, ?, 'h-cn', '{}', 'neutral', 'source-published', '财联社')
    `).run('https://www.cls.cn/detail/1001', NOW_ISO, NOW_ISO)
    db.prepare(`
      INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
      VALUES ('src-global', ?, 'reuters', 'global', 'Reuters: China GPU yield climbs', 'Yield reached 72 percent, sources said', ?, ?, 'h-global', '{}', 'neutral', 'source-published', 'Reuters')
    `).run('https://www.reuters.com/tech/gpu-yield', NOW_ISO, NOW_ISO)
    db.prepare(`
      INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
      VALUES ('src-reprint', ?, 'weibo', 'cn', '转发：国产 GPU 良率提升', '二手搬运内容', ?, ?, 'h-reprint', '{}', 'neutral', 'unknown', '微博热搜')
    `).run('https://weibo.com/reprint/1', NOW_ISO, NOW_ISO)
    for (const sourceId of ['src-cn', 'src-global', 'src-reprint']) {
      db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('topic-r20', sourceId)
    }
    db.prepare(`
      INSERT INTO source_provenance(source_id, shingle_sig, reprint_group_key, is_reprint, provenance_kind, rumor_signal, computed_at)
      VALUES
        ('src-cn', '0000000000000001', 'rg-gpu', 0, 'earliest_observed', 'none', ?),
        ('src-global', '0000000000000002', '', 0, 'earliest_observed', 'none', ?),
        ('src-reprint', '0000000000000001', 'rg-gpu', 1, 'syndicated_reprint', 'none', ?)
    `).run(NOW_ISO, NOW_ISO, NOW_ISO)
    db.prepare(`
      INSERT INTO topic_rumor_state(topic_id, rumor_domain, auto_state, updated_at)
      VALUES ('topic-r20', 'tech-ai', 'unverified', ?)
    `).run(NOW_ISO)

    const web = createWebWatchSource(db, {
      name: '示例网页监测',
      pageUrl: 'https://demo.example/list',
      itemSelector: 'article.news-item',
      titleSelector: 'h2',
      linkSelector: 'a[href]',
      summarySelector: 'p',
      dateSelector: 'time',
      category: 'tech',
      region: 'cn',
    }, NOW_ISO)
    if (!web.ok) throw new Error(web.error)
    db.prepare('UPDATE web_watch_sources SET last_error = ?, item_count = 3 WHERE id = ?')
      .run('upstream auth failed: Bearer sk-mcpsecret998877', web.source.id)

    const search = createSearchWatchFeed(db, {
      name: 'AI 监管追踪',
      query: 'AI 监管',
      provider: 'bing-news-rss',
      excludeTerms: ['广告'],
      category: 'ai',
      region: 'global',
      dailyQuotaLimit: 30,
    }, NOW_ISO)
    if (!search.ok) throw new Error(search.error)
    db.prepare('UPDATE search_watch_feeds SET last_error = ?, item_count = 5 WHERE id = ?')
      .run('provider error tvly-mcpsecret123456', search.feed.id)
  } finally {
    db.close()
  }
  writeFileSync(
    join(dir, 'settings.json'),
    JSON.stringify({ agentApi: { allowWrites: options.allowWrites === true } }),
    'utf8',
  )
  return {
    dir,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  }
}

function captureIo() {
  const stdout = new CaptureWriter()
  const stderr = new CaptureWriter()
  return { stdout, stderr, io: { stdout, stderr } }
}

describe('R20 Wave W6 · MCP 46 tools / 8 resources / 6 prompts extensions', () => {
  it('declares 46 tools (33 read / 10 write / 1 webhook / 2 ai), 8 resources and 6 prompts', () => {
    expect(MCP_TOOL_DEFINITIONS).toHaveLength(51)
    expect(MCP_TOOL_DEFINITIONS.filter((t) => t.access === 'read')).toHaveLength(37)
    expect(MCP_TOOL_DEFINITIONS.filter((t) => t.access === 'write')).toHaveLength(11)
    expect(MCP_TOOL_DEFINITIONS.filter((t) => t.access === 'webhook')).toHaveLength(1)
    expect(MCP_TOOL_DEFINITIONS.filter((t) => t.access === 'ai')).toHaveLength(2)
    expect(MCP_RESOURCE_DEFINITIONS).toHaveLength(9)
    expect(MCP_RESOURCE_DEFINITIONS.some((r) => r.uri === 'glassnews://watches')).toBe(true)
    expect(MCP_PROMPT_DEFINITIONS).toHaveLength(7)
    expect(getMcpPromptDefinition('blindspot_analysis')).toBeDefined()
    expect(getMcpPromptDefinition('blindspot_analysis')?.arguments.map((a) => a.name)).toEqual(['topicId'])

    for (const name of ['ask_local_library', 'get_topic_coverage', 'list_web_watches', 'list_search_watches']) {
      const def = getMcpToolDefinition(name)
      expect(def, name).toBeDefined()
      expect(def?.access).toBe('read')
      expect(def?.inputSchema.additionalProperties).toBe(false)
      expect(def?.cli).toBeTruthy()
    }
    const save = getMcpToolDefinition('save_search_watch')
    expect(save?.access).toBe('write')
    expect(save?.cli).toBe('save-search-watch')
    expect(save?.inputSchema.additionalProperties).toBe(false)
    const propertyNames = Object.keys(save?.inputSchema.properties ?? {})
    expect(propertyNames).toContain('customTemplateUrl')
    for (const forbidden of ['apiKey', 'key', 'token', 'secret', 'password', 'bearer', 'authorization']) {
      expect(propertyNames.map((name) => name.toLowerCase())).not.toContain(forbidden.toLowerCase())
    }
  })

  it('serves ask_local_library, get_topic_coverage, list watches, glassnews://watches and blindspot_analysis', async () => {
    const fixture = createR20McpFixture()
    try {
      const core = new GlassNewsCoreService({
        dataDir: fixture.dir,
        now: () => Date.parse('2026-12-17T13:00:00.000Z'),
      })
      const handler = createMcpProtocolHandler({ core })

      const toolsList = await handler.handleRequest({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
      expect((toolsList?.result as { tools: unknown[] }).tools).toHaveLength(51)
      const resourcesList = await handler.handleRequest({ jsonrpc: '2.0', id: 2, method: 'resources/list' })
      expect((resourcesList?.result as { resources: Array<{ uri: string }> }).resources.map((r) => r.uri)).toContain('glassnews://watches')
      const promptsList = await handler.handleRequest({ jsonrpc: '2.0', id: 3, method: 'prompts/list' })
      expect((promptsList?.result as { prompts: unknown[] }).prompts).toHaveLength(7)

      const blindspot = await handler.handleRequest({
        jsonrpc: '2.0',
        id: 4,
        method: 'prompts/get',
        params: { name: 'blindspot_analysis', arguments: { topicId: 'topic-r20' } },
      })
      const blindspotText = (blindspot?.result as { messages?: Array<{ content?: { text?: string } }> })?.messages?.[0]?.content?.text ?? ''
      expect(blindspotText).toContain('国产 GPU 良率提升至 72%')
      expect(blindspotText).toContain('缺失维度：primary, cn_social, tech_dev')
      expect(blindspotText).toContain('不评价任何立场')
      expect(blindspotText).toContain('已折叠相似转载 1 条')

      const missingTopicPrompt = await handler.handleRequest({
        jsonrpc: '2.0',
        id: 5,
        method: 'prompts/get',
        params: { name: 'blindspot_analysis', arguments: {} },
      })
      expect(missingTopicPrompt?.error?.message).toContain('topicId')

      const ask = await core.callTool('ask_local_library', {
        query: '国产 GPU 良率',
        scopeKind: 'topic',
        scopeEntityId: 'topic-r20',
      })
      expect(ask.ok).toBe(true)
      if (ask.ok) {
        const data = ask.data as {
          answer: string
          citations: Array<{ id: string; title: string; rumorState?: string }>
          caveats: string[]
          hasRumorRisk: boolean
          hasUnknownTime: boolean
        }
        expect(data.citations.length).toBeGreaterThanOrEqual(2)
        expect(data.citations[0].id).toBe('S1')
        expect(data.answer).toContain('[S1]')
        expect(data.citations.some((c) => c.title.includes('转发：'))).toBe(false)
        expect(data.citations.some((c) => c.rumorState === 'unverified')).toBe(true)
        expect(data.hasRumorRisk).toBe(true)
        expect(data.caveats.join('\n')).toContain('unverified')
        expect(data.caveats.join('\n')).toContain('已折叠 1 条相似转载')
      }

      const coverage = await core.callTool('get_topic_coverage', { topicId: 'topic-r20' })
      expect(coverage.ok).toBe(true)
      if (coverage.ok) {
        const data = coverage.data as {
          independentSourceCount: number
          collapsedReprintCount: number
          buckets: Array<{ dimension: string; count: number }>
          coveredDimensions: string[]
          missingDimensions: string[]
          blindspots: string[]
          neutralityNote: string
        }
        expect(data.independentSourceCount).toBe(2)
        expect(data.collapsedReprintCount).toBe(1)
        expect(data.buckets).toHaveLength(5)
        expect(data.coveredDimensions).toEqual(expect.arrayContaining(['cn_mainstream', 'global_media']))
        expect(data.missingDimensions).toEqual(expect.arrayContaining(['primary', 'cn_social', 'tech_dev']))
        expect(data.blindspots).toHaveLength(3)
        expect(data.neutralityNote).toContain('不评价任何立场')
      }

      const unknownCoverage = await core.callTool('get_topic_coverage', { topicId: 'topic-nope' })
      expect(unknownCoverage.ok).toBe(false)
      if (!unknownCoverage.ok) expect(unknownCoverage.error.code).toBe('NOT_FOUND')

      const watchesResource = await core.readResource('glassnews://watches')
      expect(watchesResource.ok).toBe(true)
      if (watchesResource.ok) {
        const data = watchesResource.data as {
          counts: { webWatches: number; searchWatches: number }
          providers: Array<{ id: string }>
        }
        expect(data.counts).toEqual({ webWatches: 1, searchWatches: 1 })
        expect(data.providers.map((p) => p.id)).toContain('bing-news-rss')
        expect(data.providers.map((p) => p.id)).toContain('tavily')
      }

      // Secret-looking fragments in stored health errors must be hard-redacted on output.
      const webList = await core.callTool('list_web_watches', {})
      expect(webList.ok).toBe(true)
      const webJson = JSON.stringify(webList)
      expect(webJson).not.toContain('sk-mcpsecret998877')
      expect(webJson).toContain('••••')
      if (webList.ok) {
        const data = webList.data as { webWatches: Array<{ lastError?: string; itemCount: number }> }
        expect(data.webWatches).toHaveLength(1)
        expect(data.webWatches[0].itemCount).toBe(3)
      }

      const searchList = await core.callTool('list_search_watches', { provider: 'bing-news-rss' })
      expect(searchList.ok).toBe(true)
      const searchJson = JSON.stringify(searchList)
      expect(searchJson).not.toContain('tvly-mcpsecret123456')
      if (searchList.ok) {
        const data = searchList.data as { searchWatches: Array<{ requiresUserKey: boolean; provider: string }>; total: number }
        expect(data.total).toBe(1)
        expect(data.searchWatches[0].provider).toBe('bing-news-rss')
        expect(data.searchWatches[0].requiresUserKey).toBe(false)
      }
      const byokFilter = await core.callTool('list_search_watches', { provider: 'tavily' })
      expect(byokFilter.ok).toBe(true)
      if (byokFilter.ok) expect((byokFilter.data as { total: number }).total).toBe(0)
    } finally {
      fixture.cleanup()
    }
  })

  it('gates save_search_watch by allowWrites and rejects credentials / private URLs before dispatch', async () => {
    const blocked = createR20McpFixture({ allowWrites: false })
    try {
      const core = new GlassNewsCoreService({ dataDir: blocked.dir })
      const res = await core.callTool('save_search_watch', { name: 'AI 监管', query: 'AI 监管' })
      expect(res.ok).toBe(false)
      if (!res.ok) expect(res.error.code).toBe('WRITE_DISABLED')
    } finally {
      blocked.cleanup()
    }

    const allowed = createR20McpFixture({ allowWrites: true })
    try {
      const captured: Array<Record<string, unknown>> = []
      const actions: Partial<Record<string, DesktopToolAction>> = {
        save_search_watch: async (args) => {
          captured.push(args)
          return { ok: true, data: { feed: { id: 'sf-created', name: args.name }, created: true } }
        },
      }
      const core = new GlassNewsCoreService({ dataDir: allowed.dir, desktopActions: actions })

      const withApiKey = await core.callTool('save_search_watch', {
        name: 'AI 监管', query: 'AI 监管', apiKey: 'sk-live-123456789',
      })
      expect(withApiKey.ok).toBe(false)
      if (!withApiKey.ok) expect(withApiKey.error.code).toBe('INVALID_ARGUMENT')

      const withToken = await core.callTool('save_search_watch', { name: 'x', query: 'y', bearerToken: 'abc' })
      expect(withToken.ok).toBe(false)
      if (!withToken.ok) expect(withToken.error.code).toBe('INVALID_ARGUMENT')

      for (const unsafeTemplate of [
        'http://127.0.0.1:9000/rss?q={query}',
        'http://169.254.169.254/latest/meta-data?q={query}',
        'http://192.168.1.10/feed?q={query}',
      ]) {
        const res = await core.callTool('save_search_watch', {
          name: '自建 RSS', query: '测试', provider: 'custom-rss-template', customTemplateUrl: unsafeTemplate,
        })
        expect(res.ok, unsafeTemplate).toBe(false)
        if (!res.ok) expect(res.error.code).toBe('INVALID_ARGUMENT')
      }
      const missingPlaceholder = await core.callTool('save_search_watch', {
        name: '自建 RSS', query: '测试', provider: 'custom-rss-template', customTemplateUrl: 'https://news.example/rss',
      })
      expect(missingPlaceholder.ok).toBe(false)
      if (!missingPlaceholder.ok) expect(missingPlaceholder.error.code).toBe('INVALID_ARGUMENT')
      expect(captured).toHaveLength(0)

      const okRes = await core.callTool('save_search_watch', {
        name: 'AI 监管追踪',
        query: 'AI 监管',
        excludeTerms: ['广告', '推广'],
        freshnessDays: 14,
        category: 'ai',
        region: 'global',
        dailyQuotaLimit: 30,
        enabled: true,
      })
      expect(okRes.ok).toBe(true)
      expect(captured).toHaveLength(1)
      expect(captured[0]).toMatchObject({
        name: 'AI 监管追踪',
        query: 'AI 监管',
        excludeTerms: ['广告', '推广'],
        freshnessDays: 14,
        category: 'ai',
        region: 'global',
        dailyQuotaLimit: 30,
        enabled: true,
      })
      expect(Object.keys(captured[0]).some((key) => /api.?key|token|secret|password/i.test(key))).toBe(false)

      const customTemplateRes = await core.callTool('save_search_watch', {
        name: '公开 RSS 模板',
        query: '开源 AI',
        provider: 'custom-rss-template',
        customTemplateUrl: 'https://news.example/rss?q={query}',
        feedId: 'sf-existing',
      })
      expect(customTemplateRes.ok).toBe(true)
      expect(captured).toHaveLength(2)
      expect(captured[1]).toMatchObject({
        feedId: 'sf-existing',
        provider: 'custom-rss-template',
        customTemplateUrl: 'https://news.example/rss?q={query}',
      })
    } finally {
      allowed.cleanup()
    }
  })

  it('maps R20 CLI commands and serves read-only commands offline while gating save-search-watch', async () => {
    expect(mapCliCommand(parseCliArgs(['ask', '国产', 'GPU', '--topic', 'topic-r20']))).toEqual({
      tool: 'ask_local_library',
      args: { query: '国产 GPU', scopeEntityId: 'topic-r20' },
    })
    expect(mapCliCommand(parseCliArgs(['coverage', 'topic-r20']))).toEqual({
      tool: 'get_topic_coverage',
      args: { topicId: 'topic-r20' },
    })
    expect(mapCliCommand(parseCliArgs(['web-watches', '--limit', '10']))).toEqual({
      tool: 'list_web_watches',
      args: { limit: 10 },
    })
    expect(mapCliCommand(parseCliArgs(['search-watches', '--provider', 'tavily']))).toEqual({
      tool: 'list_search_watches',
      args: { provider: 'tavily' },
    })
    const save = mapCliCommand(parseCliArgs([
      'save-search-watch', '--name', '追踪', '--query', 'AI 监管', '--exclude', '广告,推广',
      '--freshness-days', '14', '--quota', '30', '--disabled',
    ]))
    expect(save?.tool).toBe('save_search_watch')
    expect(save?.args).toMatchObject({
      name: '追踪',
      query: 'AI 监管',
      excludeTerms: ['广告', '推广'],
      freshnessDays: 14,
      dailyQuotaLimit: 30,
      enabled: false,
    })

    const fixture = createR20McpFixture({ allowWrites: false })
    try {
      const askRun = await runCli(['ask', '国产 GPU', '--topic', 'topic-r20', '--format', 'json', '--data-dir', fixture.dir], captureIo().io)
      expect(askRun).toBe(0)
      const coverageRun = await runCli(['coverage', 'topic-r20', '--format', 'json', '--data-dir', fixture.dir], captureIo().io)
      expect(coverageRun).toBe(0)
      const webRun = await runCli(['web-watches', '--format', 'json', '--data-dir', fixture.dir], captureIo().io)
      expect(webRun).toBe(0)
      const searchRun = await runCli(['search-watches', '--format', 'json', '--data-dir', fixture.dir], captureIo().io)
      expect(searchRun).toBe(0)

      const { stdout, io } = captureIo()
      const saveRun = await runCli(
        ['save-search-watch', '--name', '追踪', '--query', 'AI 监管', '--format', 'json', '--data-dir', fixture.dir],
        io,
      )
      expect(saveRun).toBe(1)
      const envelope = JSON.parse(stdout.text) as { ok: boolean; data: unknown; error: { code: string } | null }
      expect(envelope).toMatchObject({ ok: false, data: null, error: { code: 'WRITE_DISABLED' } })
    } finally {
      fixture.cleanup()
    }
  })
})

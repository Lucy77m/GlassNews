import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import { mapCliCommand, parseCliArgs, runCli } from '../cli/index'
import { migrateDatabase } from '../electron/backend/database'
import { diffRevisionPair, type RevisionInput } from '../electron/backend/report-diff'
import { computeTopicSimilarity } from '../electron/backend/clustering'
import {
  computeSalientOverlap,
  extractEventActionFamilies,
  extractHeadlineSalientTokens,
  hasGenderCompetitionMismatch,
  isDigestOrRoundup,
  normalizeEnglishToken,
  staticNewsTermWeight,
} from '../electron/backend/clustering-features'
import { ENTITY_MATCHERS, normalizeClusteringText } from '../electron/backend/clustering-ontology'
import {
  buildEmbeddingRequest,
  computeEmbeddingRerank,
  cosineSimilarity,
  isEmbeddingRerankBoundary,
} from '../electron/backend/embedding-reranker'
import { GlassNewsCoreService, type DesktopToolAction } from '../electron/mcp/core-service'
import { createMcpProtocolHandler } from '../electron/mcp/protocol'
import {
  MCP_PROMPT_DEFINITIONS,
  MCP_RESOURCE_DEFINITIONS,
  MCP_TOOL_DEFINITIONS,
  getMcpPromptDefinition,
  getMcpToolDefinition,
} from '../electron/mcp/tools-registry'

const NOW = new Date('2026-12-17T12:00:00.000Z')
const NOW_ISO = NOW.toISOString()

class CaptureWriter {
  text = ''
  write(chunk: string | Uint8Array): boolean {
    this.text += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8')
    return true
  }
}

function revision(id: number, title: string, excerpt: string): RevisionInput {
  return {
    id,
    topicId: 'topic-r21',
    sourceId: 'source-r21',
    label: '测试信源',
    observedAt: NOW_ISO,
    title,
    excerpt,
    url: `https://example.com/r21/${id}`,
    publishedAt: NOW_ISO,
    timeBasis: 'source-published',
  }
}

function entityMatches(text: string, id: string): boolean {
  const matcher = ENTITY_MATCHERS.find((item) => item.id === id)
  return Boolean(matcher && matcher.pattern.test(normalizeClusteringText(text)))
}

function createFixture(options: { allowWrites?: boolean; desktopActions?: Partial<Record<string, DesktopToolAction>> } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'gn-r21-mcp-'))
  const dbPath = join(dir, 'glassnews.db')
  const db = new DatabaseSync(dbPath)
  try {
    migrateDatabase(db)
    db.prepare(`
      INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
      VALUES ('topic-r21', '国产 GPU 良率提升至 72%', '多源报道显示产线良率提升', '[]', 'tech', 88, 0, '', '[]', ?)
    `).run(NOW_ISO)
    db.prepare(`
      INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label, category)
      VALUES ('src-r21', 'https://www.cls.cn/detail/2101', 'cls', 'cn', '国产 GPU 良率提升至 72%', '供应链人士称产线良率达到 72%', ?, ?, 'h-r21', '{}', 'neutral', 'source-published', '财联社', 'tech')
    `).run(NOW_ISO, NOW_ISO)
    db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('topic-r21', 'src-r21')
    db.prepare(`
      INSERT INTO read_items(item_key, kind, read_at) VALUES
        ('url:https://www.cls.cn/detail/2101', 'article', ?),
        ('topic:topic-r21', 'topic', ?)
    `).run(NOW_ISO, NOW_ISO)
    db.prepare(`
      INSERT INTO feed_sync_accounts(id, provider, name, base_url, username, enabled, allow_lan_self_hosted, last_synced_at, last_success_at, last_error, consecutive_failures, item_count, created_at, updated_at)
      VALUES ('acct-r21', 'freshrss', '我的 FreshRSS', 'https://rss.example.com/api/greader.php', 'alice', 1, 0, ?, ?, '', 0, 12, ?, ?)
    `).run(NOW_ISO, NOW_ISO, NOW_ISO, NOW_ISO)
  } finally {
    db.close()
  }
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({
    sources: { networkMode: 'cn-direct' },
    agentApi: { enabled: false, allowWrites: options.allowWrites === true },
  }), 'utf8')
  return {
    dir,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
    options,
  }
}

describe('R21 clustering · general Zero-AI upgrades and report-diff debunk scope', () => {
  it('allows debunk articles to quote rumor wording while keeping dual-status text ambiguous', () => {
    const rumor = revision(1, '传闻：某头部科技公司全面取消远程办公政策', '网络流传消息称某头部科技公司全面取消远程办公政策，引发讨论。')
    const debunk = revision(2, '官方辟谣：网传某头部科技公司全面取消远程办公政策系不实消息', '当事方正式回应称不属实，澄清无此事。')
    const diffs = diffRevisionPair(rumor, debunk)
    expect(diffs.some((item) => item.kind === 'status' && item.key === 'status:debunk')).toBe(true)

    const dualBefore = revision(1, '关于某科技公司传闻的辟谣与核实进展', '报道同时提及网传爆料与官方辟谣声明。')
    const dualAfter = revision(2, '回顾某科技公司传闻与官方辟谣完整时间线', '全文梳理了传闻发酵到官方辟谣否认的全过程。')
    expect(diffRevisionPair(dualBefore, dualAfter)).toEqual([])

    const preRelease = revision(1, '新一代智能手表官方预热将于下周开售', '新一代智能手表：官方预热将于下周开售')
    const onSale = revision(2, '新一代智能手表今日已开售并登陆官方商城', '新一代智能手表：今日已开售并登陆官方商城')
    expect(diffRevisionPair(preRelease, onSale).some((item) => item.key === 'status:release-state')).toBe(true)

    const rejected = revision(1, '生物医药临床试验此前申报材料被拒绝批准', '此前申报材料被拒绝批准')
    const approved = revision(2, '生物医药临床试验最新补充审批已获批启动', '最新补充审批已获批启动')
    expect(diffRevisionPair(rejected, approved).some((item) => item.key === 'status:approval')).toBe(true)
  })

  it('detects multi-item digests, derivational morphology, action predicates and cross-lingual aliases', () => {
    expect(isDigestOrRoundup('GPT-6.3 Astra发布，解锁音频理解；央视曝光 AI 短剧课程骗局；《GTA 6》获 TGA 2026 年度游戏｜极客早知道')).toBe(true)
    expect(isDigestOrRoundup('科技速递：芯片新品发布；车企季度交付创新高')).toBe(true)
    expect(isDigestOrRoundup('某公司发布新一代推理芯片')).toBe(false)

    expect(normalizeEnglishToken('finalizes')).toBe('final')
    expect(normalizeEnglishToken('finalization')).toBe('final')
    expect(normalizeEnglishToken('organizations')).toBe('organ')
    expect(normalizeEnglishToken('optimise')).toBe('optimize')

    expect(extractEventActionFamilies('The Fed Finalizes Bank Capital Rules Over Rare Dissent').has('finalize-rule')).toBe(true)
    expect(extractEventActionFamilies('Agencies issue final rules to modernize the regulatory capital framework').has('finalize-rule')).toBe(true)
    expect(extractEventActionFamilies('监管机构敲定最终规则并发布正式规则').has('finalize-rule')).toBe(true)

    expect(entityMatches('Manchester United suffer defeat', 'manchester united')).toBe(true)
    expect(entityMatches('曼联客场失利', 'manchester united')).toBe(true)
    expect(entityMatches('SNL: Slayyyter performs Crank', 'saturday night live')).toBe(true)
    expect(entityMatches('Saturday Night Live returns', 'saturday night live')).toBe(true)
    expect(entityMatches('Canadian Prime Minister', 'canada')).toBe(true)
    expect(normalizeClusteringText('Tell us who did it')).not.toContain('united states')
    expect(normalizeClusteringText('Tell us who did it')).not.toContain('world health organization')
    expect(normalizeClusteringText('US and WHO officials')).toContain('united states')
    expect(normalizeClusteringText('US and WHO officials')).toContain('world health organization')

    expect(staticNewsTermWeight('year')).toBeLessThan(staticNewsTermWeight('semiconductor'))
    expect(staticNewsTermWeight('gpt-6.3')).toBeGreaterThan(staticNewsTermWeight('week'))
    expect(hasGenderCompetitionMismatch({ womensSport: true, mensSport: false }, { womensSport: false, mensSport: true })).toBe(true)
    expect(hasGenderCompetitionMismatch({ womensSport: true, mensSport: false }, { womensSport: true, mensSport: false })).toBe(false)

    const salientA = extractHeadlineSalientTokens('Man Utd issues after defeat at Palace')
    const salientB = extractHeadlineSalientTokens('Rooney warning to Man Utd')
    expect(computeSalientOverlap(salientA, salientB).shared).toBeGreaterThanOrEqual(2)
  })

  it('prevents body-only entity leakage and digest black holes while merging same-match reports', () => {
    const score = (titleA: string, excerptA: string, titleB: string, excerptB: string) => computeTopicSimilarity(
      { title: titleA, excerpt: excerptA, publishedAt: NOW_ISO, url: 'https://example.com/a' },
      { headline: titleB, neutralSummary: excerptB, updatedAt: NOW_ISO, sourceUrls: ['https://example.com/b'] },
      { windowMs: 48 * 3_600_000 },
    )
    const bodyOnly = score(
      'sqlite-utils 4.4',
      'Release: sqlite-utils 4.4 adds a callback. That feature was suggested by GPT-6.3 Astra to help.',
      'GPT-6.3 Astra杀疯了',
      '216750 讨论 · OpenAI发布GPT-6.3 Astra，额度直接翻三倍、算力惊人。',
    )
    expect(bodyOnly).toBeLessThan(0.24)

    const digest = score(
      'GPT-6.3 Astra is a beast at video creation and 3D modeling',
      'It is quickly becoming apparent that one of the most impressive capabilities of OpenAI new GPT-6.3 Astra is its talent for 2D and 3D animation.',
      'GPT-6.3 Astra发布，解锁音频理解；央视曝光 AI 短剧课程骗局；《GTA 6》获 TGA 2026 年度游戏｜极客早知道',
      'DeepMind 推出 AlphaFold Kinome 模型；曝 Kimi 将发布首款 Flash 模型；消息称苹果新测 4 款 Pro 机型。',
    )
    expect(digest).toBeLessThan(0.24)

    const sameMatch = score(
      'Hull punish Spurs early errors to extend unbeaten run',
      'Hull climb to sixth in the Premier League after capitalising on two first-half errors to beat Tottenham 2-0, extending their unbeaten run to five matches.',
      'Two big mistakes cost Spurs in defeat by Hull - De Zerbi',
      'Tottenham manager Roberto De Zerbi says two big mistakes gifted Hull a 2-0 Premier League win at the MKM Stadium.',
    )
    expect(sameMatch).toBeGreaterThanOrEqual(0.24)

    const womensVsMens = score(
      'Pochettino not surprised by Man Utd issues after defeat at Palace',
      'Head coach Mauricio Pochettino says he is not surprised by what he has seen at Manchester United after a 2-1 defeat at Crystal Palace in the Premier League.',
      'Le Tissier scores at both ends as Man Utd held by Brighton',
      'Manchester United captain Maya le Tissier scores at both ends as her side draw with Brighton in the Women\'s Super League.',
    )
    expect(womensVsMens).toBe(0)
  })
})

describe('R21 embedding reranker · opt-in boundary-only semantic rerank', () => {
  it('stays disabled by default and only triggers in the lexical boundary band', async () => {
    const disabled = await computeEmbeddingRerank('left', 'right', 0.2, {})
    expect(disabled).toMatchObject({ applied: false, reason: 'disabled' })
    expect(isEmbeddingRerankBoundary(0.14)).toBe(true)
    expect(isEmbeddingRerankBoundary(0.36)).toBe(false)
    expect(isEmbeddingRerankBoundary(0.139)).toBe(false)

    const outside = await computeEmbeddingRerank('left', 'right', 0.42, {
      settings: { enabled: true, provider: 'ollama', baseUrl: 'http://127.0.0.1:11434', model: 'nomic-embed-text' },
    })
    expect(outside).toMatchObject({ applied: false, reason: 'not_boundary' })

    const noKey = await computeEmbeddingRerank('left', 'right', 0.2, {
      settings: { enabled: true, provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'text-embedding-3-small' },
    })
    expect(noKey).toMatchObject({ applied: false, reason: 'no_provider' })

    const ssrf = await computeEmbeddingRerank('left', 'right', 0.2, {
      settings: { enabled: true, provider: 'ollama', baseUrl: 'http://169.254.169.254/latest', model: 'm' },
      fetchImpl: vi.fn() as never,
    })
    expect(ssrf).toMatchObject({ applied: false, reason: 'error' })
  })

  it('calls Ollama /api/embed or OpenAI /v1/embeddings, caches vectors and falls back on timeout/error', async () => {
    const ollamaRequest = buildEmbeddingRequest({ provider: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1', model: 'nomic-embed-text' }, ['a', 'b'])
    expect(ollamaRequest.endpoint).toBe('http://127.0.0.1:11434/api/embed')
    expect(ollamaRequest.headers.Authorization).toBeUndefined()
    expect(ollamaRequest.body).toMatchObject({ model: 'nomic-embed-text', input: ['a', 'b'] })

    const openaiRequest = buildEmbeddingRequest({ provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'text-embedding-3-small' }, ['a'], 'sk-test-secret')
    expect(openaiRequest.endpoint).toBe('https://api.openai.com/v1/embeddings')
    expect(openaiRequest.headers.Authorization).toBe('Bearer sk-test-secret')
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1, 6)
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0, 6)

    const db = new DatabaseSync(':memory:')
    db.exec(`
      CREATE TABLE text_embeddings_cache (
        text_hash TEXT PRIMARY KEY, model TEXT NOT NULL, vector_json TEXT NOT NULL,
        dimensions INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, last_used_at TEXT NOT NULL
      )
    `)
    let fetchCalls = 0
    const fetchImpl = vi.fn(async () => {
      fetchCalls += 1
      return {
        ok: true,
        json: async () => ({ embeddings: [[1, 0], [0.8, 0.6]] }),
      } as unknown as Response
    }) as never
    const settings = { enabled: true as const, provider: 'ollama' as const, baseUrl: 'http://127.0.0.1:11434', model: 'nomic-embed-text' }
    const first = await computeEmbeddingRerank('left text', 'right text', 0.2, { settings, fetchImpl, db, now: () => NOW.getTime() })
    expect(first.applied).toBe(true)
    expect(first.cacheHits).toBe(0)
    expect(first.score).toBeCloseTo(0.2 * 0.55 + 0.8 * 0.45, 4)
    expect(fetchCalls).toBe(1)
    const second = await computeEmbeddingRerank('left text', 'right text', 0.2, { settings, fetchImpl, db, now: () => NOW.getTime() })
    expect(second).toMatchObject({ applied: true, cacheHits: 2 })
    expect(second.score).toBeCloseTo(first.score ?? 0, 6)
    expect(fetchCalls).toBe(1)
    const cached = db.prepare('SELECT COUNT(*) AS n FROM text_embeddings_cache').get() as { n: number }
    expect(cached.n).toBe(2)

    const openaiFetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ data: [{ embedding: [1, 0] }, { embedding: [1, 0] }] }),
    }) as unknown as Response) as never
    const openaiResult = await computeEmbeddingRerank('x', 'y', 0.3, {
      settings: { enabled: true, provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'text-embedding-3-small' },
      apiKey: 'sk-test-secret',
      fetchImpl: openaiFetch,
    })
    expect(openaiResult.applied).toBe(true)
    expect(openaiResult.score).toBeCloseTo(0.3 * 0.55 + 0.45, 4)

    const failing = await computeEmbeddingRerank('x', 'y', 0.2, {
      settings,
      fetchImpl: (async () => { throw new Error('boom') }) as never,
    })
    expect(failing).toMatchObject({ applied: false, reason: 'error' })

    const timingOut = await computeEmbeddingRerank('x', 'y', 0.2, {
      settings,
      timeoutMs: 500,
      fetchImpl: ((_url: string, init?: { signal?: AbortSignal }) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('This operation was aborted')))
      })) as never,
    })
    expect(timingOut).toMatchObject({ applied: false, reason: 'timeout' })
    db.close()
  })
})

describe('R21 MCP 46 tools / 8 resources / 6 prompts and pure-Node CLI', () => {
  it('registers 46 tools (33 read / 10 write / 1 webhook / 2 ai), 8 resources and 6 prompts', () => {
    expect(MCP_TOOL_DEFINITIONS).toHaveLength(51)
    expect(MCP_TOOL_DEFINITIONS.filter((tool) => tool.access === 'read')).toHaveLength(37)
    expect(MCP_TOOL_DEFINITIONS.filter((tool) => tool.access === 'write')).toHaveLength(11)
    expect(MCP_TOOL_DEFINITIONS.filter((tool) => tool.access === 'webhook')).toHaveLength(1)
    expect(MCP_TOOL_DEFINITIONS.filter((tool) => tool.access === 'ai')).toHaveLength(2)
    expect(new Set(MCP_TOOL_DEFINITIONS.map((tool) => tool.name)).size).toBe(51)
    expect(MCP_RESOURCE_DEFINITIONS.map((resource) => resource.uri)).toContain('glassnews://reading-stats')
    expect(MCP_RESOURCE_DEFINITIONS.map((resource) => resource.uri)).toContain('glassnews://source-directory')
    expect(MCP_RESOURCE_DEFINITIONS).toHaveLength(9)
    expect(MCP_PROMPT_DEFINITIONS.map((prompt) => prompt.name)).toContain('weekly_intelligence_review')
    expect(MCP_PROMPT_DEFINITIONS).toHaveLength(7)
    for (const name of ['list_feed_sync_accounts', 'get_reading_stats', 'generate_weekly_review']) {
      expect(getMcpToolDefinition(name)?.access).toBe('read')
    }
    for (const name of ['export_briefing_html', 'trigger_local_sync']) {
      const def = getMcpToolDefinition(name)
      expect(def?.access).toBe('write')
      expect(def?.inputSchema.additionalProperties).toBe(false)
    }
    expect(getMcpPromptDefinition('weekly_intelligence_review')?.arguments.map((arg) => arg.name)).toEqual(['weekKey'])
  })

  it('maps new CLI commands and serves read tools, resource, prompt and write gating over CoreService', async () => {
    expect(mapCliCommand(parseCliArgs(['feed-sync-accounts', '--enabled-only', '--limit', '10']))).toMatchObject({
      tool: 'list_feed_sync_accounts', args: { enabledOnly: true, limit: 10 },
    })
    expect(mapCliCommand(parseCliArgs(['reading-stats', '--days', '30']))).toMatchObject({
      tool: 'get_reading_stats', args: { days: 30 },
    })
    expect(mapCliCommand(parseCliArgs(['weekly-review', '--week', '2026-W51', '--limit', '8']))).toMatchObject({
      tool: 'generate_weekly_review', args: { weekKey: '2026-W51', maxTopics: 8 },
    })
    expect(mapCliCommand(parseCliArgs(['export-briefing-html', '--kind', 'daily', '--theme', 'stone-pine', '--filename', 'morning']))).toMatchObject({
      tool: 'export_briefing_html', args: { kind: 'daily', paperTheme: 'stone-pine', filename: 'morning' },
    })
    expect(mapCliCommand(parseCliArgs(['local-sync']))).toMatchObject({ tool: 'trigger_local_sync', args: {} })

    const fixture = createFixture({ allowWrites: true, desktopActions: {} })
    try {
      const core = new GlassNewsCoreService({ dataDir: fixture.dir, now: () => NOW.getTime() })
      const accounts = await core.callTool('list_feed_sync_accounts', {})
      expect(accounts.ok).toBe(true)
      if (accounts.ok) {
        const data = accounts.data as { accounts: Array<Record<string, unknown>>; count: number }
        expect(data.count).toBe(1)
        expect(data.accounts[0]).toMatchObject({ id: 'acct-r21', provider: 'freshrss', name: '我的 FreshRSS', username: 'alice', enabled: true, itemCount: 12 })
        expect(JSON.stringify(data)).not.toMatch(/password|secret|apiToken/i)
      }

      const stats = await core.callTool('get_reading_stats', { days: 7 })
      expect(stats.ok).toBe(true)
      if (stats.ok) {
        const data = stats.data as { stats: { totalRead: number; readToday: number; byDomain: Array<{ domain: string }> } }
        expect(data.stats.totalRead).toBe(2)
        expect(data.stats.readToday).toBe(2)
        expect(data.stats.byDomain[0].domain).toBe('cls.cn')
      }

      const review = await core.callTool('generate_weekly_review', { weekKey: '2026-W51' })
      expect(review.ok).toBe(true)
      if (review.ok) {
        const data = review.data as { review: { weekKey: string; payload: { topTopics: unknown[] } }; persisted: boolean }
        expect(data.review.weekKey).toBe('2026-W51')
        expect(data.persisted).toBe(false)
        expect(data.review.payload.topTopics.length).toBeGreaterThanOrEqual(1)
      }
      const checkDb = new DatabaseSync(join(fixture.dir, 'glassnews.db'))
      try {
        const row = checkDb.prepare('SELECT COUNT(*) AS n FROM weekly_reviews').get() as { n: number }
        expect(row.n).toBe(0)
      } finally {
        checkDb.close()
      }

      const resource = await core.readResource('glassnews://reading-stats')
      expect(resource.ok).toBe(true)

      const prompt = await core.getPrompt('weekly_intelligence_review', { weekKey: '2026-W51' })
      expect(prompt.ok).toBe(true)
      if (prompt.ok) {
        const data = prompt.data as { messages: Array<{ content: { text: string } }> }
        expect(data.messages[0].content.text).toContain('本地周报数据')
        expect(data.messages[0].content.text).toContain('国产 GPU 良率提升至 72%')
      }

      const invalidWeek = await core.callTool('generate_weekly_review', { weekKey: '2026-51' })
      expect(invalidWeek.ok).toBe(false)

      const writer = new CaptureWriter()
      const code = await runCli(['reading-stats', '--data-dir', fixture.dir, '--format', 'json'], { stdout: writer, stderr: writer })
      expect(code).toBe(0)
      expect(JSON.parse(writer.text).ok).toBe(true)
    } finally {
      fixture.cleanup()
    }

    const readOnlyFixture = createFixture({ allowWrites: false })
    try {
      const core = new GlassNewsCoreService({ dataDir: readOnlyFixture.dir, now: () => NOW.getTime() })
      const blocked = await core.callTool('export_briefing_html', { kind: 'daily' })
      expect(blocked.ok).toBe(false)
      if (!blocked.ok) expect(blocked.error.code).toBe('WRITE_DISABLED')
    } finally {
      readOnlyFixture.cleanup()
    }

    const calls: Array<{ name: string; args: Record<string, unknown> }> = []
    const actionFixture = createFixture({
      allowWrites: true,
      desktopActions: {
        export_briefing_html: async (args) => { calls.push({ name: 'export_briefing_html', args }); return { ok: true, data: { fileName: 'morning.html' } } },
        trigger_local_sync: async (args) => { calls.push({ name: 'trigger_local_sync', args }); return { ok: true, data: { ok: true, mode: 'folder' } } },
      },
    })
    try {
      const core = new GlassNewsCoreService({ dataDir: actionFixture.dir, now: () => NOW.getTime(), desktopActions: actionFixture.options.desktopActions })
      const badPath = await core.callTool('export_briefing_html', { kind: 'daily', path: '/etc/passwd' })
      expect(badPath.ok).toBe(false)
      if (!badPath.ok) expect(badPath.error.code).toBe('INVALID_ARGUMENT')
      const traversal = await core.callTool('export_briefing_html', { kind: 'daily', filename: '../../evil' })
      expect(traversal.ok).toBe(false)
      const badKind = await core.callTool('export_briefing_html', { kind: 'pdf' })
      expect(badKind.ok).toBe(false)
      const okExport = await core.callTool('export_briefing_html', { kind: 'daily', dateKey: '2026-12-17', filename: 'morning' })
      expect(okExport.ok).toBe(true)
      expect(calls[0]).toMatchObject({ name: 'export_briefing_html', args: { kind: 'daily', dateKey: '2026-12-17', filename: 'morning' } })

      const badSync = await core.callTool('trigger_local_sync', { folderPath: 'C:/tmp/sync' })
      expect(badSync.ok).toBe(false)
      if (!badSync.ok) expect(badSync.error.code).toBe('INVALID_ARGUMENT')
      const okSync = await core.callTool('trigger_local_sync', {})
      expect(okSync.ok).toBe(true)
      expect(calls[1]).toMatchObject({ name: 'trigger_local_sync', args: {} })
    } finally {
      actionFixture.cleanup()
    }

    const protocol = createMcpProtocolHandler({ core: new GlassNewsCoreService({ dataDir: join(tmpdir(), 'gn-r21-empty') }) })
    const toolsList = await protocol.handleRequest({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
    expect((toolsList?.result as { tools: unknown[] }).tools).toHaveLength(51)
    const promptsList = await protocol.handleRequest({ jsonrpc: '2.0', id: 2, method: 'prompts/list' })
    expect((promptsList?.result as { prompts: unknown[] }).prompts).toHaveLength(7)
    const resourcesList = await protocol.handleRequest({ jsonrpc: '2.0', id: 3, method: 'resources/list' })
    expect((resourcesList?.result as { resources: unknown[] }).resources).toHaveLength(9)
  })
})

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

let mockUserDataDir = ''
vi.mock('electron', () => ({
  app: { getPath: () => mockUserDataDir },
  dialog: {},
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (plain: string) => Buffer.from(`enc:${plain}`, 'utf8'),
    decryptString: (buf: Buffer) => buf.toString('utf8').replace(/^enc:/, ''),
    getSelectedStorageBackend: () => 'gnome_libsecret',
  },
}))

import { migrateDatabase } from '../electron/backend/database'
import { GlassNewsCoreService, type CoreServiceOptions } from '../electron/mcp/core-service'
import { createMcpProtocolHandler } from '../electron/mcp/protocol'
import { MCP_RESOURCE_DEFINITIONS, MCP_TOOL_DEFINITIONS, getMcpToolDefinition } from '../electron/mcp/tools-registry'
import { createAgentWebhookPushController } from '../electron/mcp/webhook-push'
import { mapCliCommand, parseCliArgs, runCli } from '../cli/index'
import type { WebhookChannelMeta } from '../src/contracts/automation'

const NOW = Date.parse('2026-12-16T08:00:00.000Z')

function createV14Fixture(settings?: Record<string, unknown>) {
  const dir = mkdtempSync(join(tmpdir(), 'glassnews-r15-mcp-'))
  const dbPath = join(dir, 'glassnews.db')
  const db = new DatabaseSync(dbPath)
  migrateDatabase(db)
  const insertTopic = db.prepare(
    `INSERT INTO topics (id, headline, neutral_summary, category, domain_theme, tags_json, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  insertTopic.run('topic-1', 'AI 监管新规落地', '多国同步讨论平台责任与开源模型边界。', 'ai', 'governance', '[]', 86.5, 0.32, '中等温差', '[]', '2026-12-16T08:00:00.000Z')
  insertTopic.run('topic-2', '全球芯片供应回暖', '多家厂商上调季度指引。', 'finance', 'finance', '[]', 64.2, 0.12, '低温差', '[]', '2026-12-16T06:00:00.000Z')
  const insertSource = db.prepare(
    `INSERT INTO sources (id, url, platform, region, detected_lang, title, excerpt, author_handle, published_at, captured_at,
      engagement_score, sentiment, content_hash, raw_payload, source_label, category, source_rank, heat_raw, network_tier,
      article_cached, first_seen_at, last_seen_at, consecutive_runs, best_rank, prev_rank, rank_delta)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  insertSource.run(
    's-cn1', 'https://example.cn/ai-rules', 'weibo', 'cn', 'zh', 'AI 监管新规落地：平台责任边界明确', '监管新规要求平台披露算法逻辑。',
    '财联社', '2026-12-16T06:00:00.000Z', '2026-12-16T06:02:00.000Z', 88, 'neutral', 'hash-cn1', '{}', '微博', 'ai',
    10, null, 'cn-direct', 1, '2026-12-16T06:00:00.000Z', '2026-12-16T08:00:00.000Z', 2, 5, 16, 6,
  )
  insertSource.run(
    's-en1', 'https://example.com/ai/eu-rules', 'rss', 'en', 'en', 'EU lawmakers debate open-source AI rules', 'European lawmakers debated exemptions.',
    'Example News', '2026-12-16T07:00:00.000Z', '2026-12-16T07:02:00.000Z', 72, 'positive', 'hash-en1', '{}', 'Example News', 'ai',
    2, null, 'global', 1, '2026-12-16T07:00:00.000Z', '2026-12-16T08:00:00.000Z', 1, 2, null, null,
  )
  insertSource.run(
    's-fin1', 'https://example.cn/chips', 'cls', 'cn', 'zh', '全球芯片供应回暖：多家厂商上调指引', '芯片产业链订单回暖。',
    '财联社', '2026-12-16T05:00:00.000Z', '2026-12-16T05:02:00.000Z', 60, 'neutral', 'hash-fin1', '{}', '财联社', 'finance',
    3, null, 'cn-direct', 1, '2026-12-16T05:00:00.000Z', '2026-12-16T06:00:00.000Z', 1, 3, null, null,
  )
  db.prepare('INSERT INTO topic_sources (topic_id, source_id) VALUES (?, ?)').run('topic-1', 's-cn1')
  db.prepare('INSERT INTO topic_sources (topic_id, source_id) VALUES (?, ?)').run('topic-1', 's-en1')
  db.prepare('INSERT INTO topic_sources (topic_id, source_id) VALUES (?, ?)').run('topic-2', 's-fin1')
  db.exec(`
    INSERT INTO topic_observations
      (topic_id, source_id, board, tier, observed_at, kind, title, rank, rank_delta, eligible)
    VALUES
      ('topic-1', 's-cn1', 'weibo', 'cn-direct', '2026-12-16T06:00:00.000Z', 'discovered', 'AI policy', 16, NULL, 1),
      ('topic-1', 's-cn1', 'weibo', 'cn-direct', '2026-12-16T08:00:00.000Z', 'surge', 'AI policy', 10, 6, 0),
      ('topic-1', 's-en1', 'rss:example', 'global', '2026-12-16T07:00:00.000Z', 'platform', 'EU AI policy', 2, NULL, 1),
      ('topic-2', 's-fin1', 'cls', 'cn-direct', '2026-12-16T05:00:00.000Z', 'discovered', 'Chip supply', 3, NULL, 1)
  `)
  const insertRank = db.prepare(
    `INSERT INTO source_rank_history (id, source_id, platform, rank, heat_raw, engagement_score, observed_at, batch_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  insertRank.run('rh-1', 's-cn1', 'weibo', 16, null, 50, '2026-12-16T06:00:00.000Z', 'batch-1')
  insertRank.run('rh-2', 's-cn1', 'weibo', 10, null, 70, '2026-12-16T07:00:00.000Z', 'batch-2')
  insertRank.run('rh-3', 's-cn1', 'weibo', 5, null, 88, '2026-12-16T08:00:00.000Z', 'batch-3')
  const insertMatch = db.prepare(
    'INSERT INTO rule_matches (rule_id, entity_kind, entity_id, matched_at, actions_json) VALUES (?, ?, ?, ?, ?)',
  )
  insertMatch.run('rule-1', 'topic', 'topic-1', '2026-12-16T07:00:00.000Z', '["autoBookmark"]')
  insertMatch.run('rule-1', 'topic', 'topic-2', '2026-12-16T07:30:00.000Z', '["desktopNotify"]')
  const insertDelivery = db.prepare(
    `INSERT INTO webhook_deliveries (id, dedupe_key, channel_id, channel_type, event_kind, title, status, http_status, error_message, delivered_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  insertDelivery.run('whd-1', 'd-1', 'wh-1', 'feishu', 'rule_match', 'AI 规则命中', 'sent', 200, null, '2026-12-16T07:00:00.000Z')
  insertDelivery.run('whd-2', 'd-2', 'wh-1', 'feishu', 'manual', '手动摘要', 'failed', 500, 'HTTP 500', '2026-12-16T07:05:00.000Z')
  db.close()
  if (settings) writeFileSync(join(dir, 'settings.json'), JSON.stringify(settings))
  return {
    dir,
    dbPath,
    cleanup() {
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

function baseSettings(): Record<string, unknown> {
  return {
    agentApi: { enabled: true, port: 18421, allowWrites: true, allowAiExecution: false, allowWebhookPush: true },
    automation: {
      rules: [
        {
          id: 'rule-1',
          name: 'AI 跨平台大事件',
          enabled: true,
          templateId: 'ai-cross-platform',
          conditions: {
            matchMode: 'all',
            keywords: ['AI'],
            excludeKeywords: [],
            platforms: [],
            categories: ['ai'],
            minPlatformCount: 2,
            lifecycleStates: [],
          },
          actions: {
            routeToChannel: true,
            promotedToSidebar: true,
            pinBoost: false,
            mute: false,
            autoBookmark: true,
            autoOfflineCache: false,
            desktopNotify: false,
            webhookChannelIds: ['wh-1'],
          },
          createdAt: '2026-12-16T01:00:00.000Z',
          updatedAt: '2026-12-16T02:00:00.000Z',
        },
        {
          id: 'rule-2',
          name: '娱乐静默',
          enabled: false,
          conditions: { matchMode: 'all', keywords: [], excludeKeywords: [], platforms: [], categories: ['culture'], lifecycleStates: [] },
          actions: { routeToChannel: false, promotedToSidebar: false, pinBoost: false, mute: true, autoBookmark: false, autoOfflineCache: false, desktopNotify: false, webhookChannelIds: [] },
          createdAt: '2026-12-16T01:00:00.000Z',
          updatedAt: '2026-12-16T02:00:00.000Z',
        },
      ],
      webhooks: [
        {
          id: 'wh-1',
          name: 'Feishu Ops',
          type: 'feishu',
          enabled: true,
          triggers: { dailyBriefing: false, ruleMatches: true, watchedTopics: false, githubReleases: false },
          quietHoursMode: 'off',
          options: { telegramChatId: '12345', ntfyTopic: 'secret-topic', barkGroup: 'private-group', barkLevel: 'active', useProxy: true },
          hasSecretConfigured: true,
          maskedEndpoint: 'https://open.feishu.cn/open-apis/bot/v2/hook/••••',
          createdAt: '2026-12-16T01:00:00.000Z',
          updatedAt: '2026-12-16T02:00:00.000Z',
          // 恶意注入字段必须被 sanitize 丢弃，绝不能出现在任何输出中
          url: 'https://hooks.slack.com/services/SHOULD_NOT_LEAK',
          signingSecret: 'sign-should-not-leak',
        },
      ],
    },
    sources: {
      networkMode: 'global',
      enabledSourcePacks: { 'ai-research': true },
      disabledPackSources: ['pack-lobsters'],
    },
  }
}

function makeCore(dir: string, settings: Record<string, unknown>, extra: Partial<CoreServiceOptions> = {}) {
  return new GlassNewsCoreService({
    dataDir: dir,
    settings,
    now: () => NOW,
    ...extra,
  })
}

function envelopeOf(result: Awaited<ReturnType<GlassNewsCoreService['callTool']>>) {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}: ${result.error.message}`)
  return result.data as Record<string, unknown>
}

describe('R15 MCP · 46 tools / 8 resources registry', () => {
  it('registers 46 tools (33 read / 10 write / 1 webhook / 2 ai) across 8 resources', () => {
    expect(MCP_TOOL_DEFINITIONS).toHaveLength(46)
    expect(MCP_TOOL_DEFINITIONS.filter((tool) => tool.access === 'read')).toHaveLength(33)
    expect(MCP_TOOL_DEFINITIONS.filter((tool) => tool.access === 'write')).toHaveLength(10)
    expect(MCP_TOOL_DEFINITIONS.filter((tool) => tool.access === 'webhook')).toHaveLength(1)
    expect(MCP_TOOL_DEFINITIONS.filter((tool) => tool.access === 'ai')).toHaveLength(2)
    expect(MCP_RESOURCE_DEFINITIONS).toHaveLength(8)
    for (const name of ['get_topic_timeline', 'get_burst_radar', 'list_rules', 'list_source_packs', 'list_webhook_channels', 'send_webhook_digest']) {
      expect(getMcpToolDefinition(name), name).toBeDefined()
    }
    expect(getMcpToolDefinition('send_webhook_digest')?.access).toBe('webhook')
  })

  it('keeps send_webhook_digest schema closed and free of URL / secret parameters', () => {
    const tool = getMcpToolDefinition('send_webhook_digest')!
    expect(tool.inputSchema.additionalProperties).toBe(false)
    expect(tool.inputSchema.required).toEqual(['channelId', 'title'])
    const propertyNames = Object.keys(tool.inputSchema.properties)
    expect(propertyNames).toEqual(['channelId', 'title', 'summary', 'items'])
    for (const forbidden of ['url', 'endpointUrl', 'webhookUrl', 'token', 'secret', 'signingSecret', 'authHeader']) {
      expect(propertyNames).not.toContain(forbidden)
    }
    expect(tool.cli).toBe('push')
    expect(tool.inputSchema.properties).toMatchObject({
      items: { type: 'array', items: { type: 'object', additionalProperties: false } },
    })

    const legacyReadTools = ['get_topic_timeline', 'get_burst_radar', 'list_rules', 'list_source_packs', 'list_webhook_channels']
    for (const name of legacyReadTools) {
      expect(getMcpToolDefinition(name)?.access).toBe('read')
      expect(getMcpToolDefinition(name)?.inputSchema.additionalProperties).toBe(false)
    }
  })

  it('advertises webhook annotations through JSON-RPC tools/list', async () => {
    const fixture = createV14Fixture()
    try {
      const core = makeCore(fixture.dir, baseSettings())
      const handler = createMcpProtocolHandler({ core })
      const response = await handler.handleRequest({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
      const tools = (response?.result as { tools: Array<{ name: string; annotations: Record<string, unknown> }> }).tools
      expect(tools).toHaveLength(46)
      const webhookTool = tools.find((tool) => tool.name === 'send_webhook_digest')!
      expect(webhookTool.annotations).toMatchObject({
        readOnlyHint: false,
        destructiveHint: true,
        openWorldHint: true,
        'glassnews/access': 'webhook',
      })
      expect(tools.find((tool) => tool.name === 'get_topic_timeline')?.annotations.readOnlyHint).toBe(true)
    } finally {
      fixture.cleanup()
    }
  })
})

describe('R15 MCP · zero-key lifecycle, rules, source packs and webhook metadata reads', () => {
  it('serves get_topic_timeline with hops, cross-region lag and rank history', async () => {
    const fixture = createV14Fixture()
    try {
      const core = makeCore(fixture.dir, baseSettings())
      const data = envelopeOf(await core.callTool('get_topic_timeline', { topicId: 'topic-1', limit: 10 }))
      expect(data.topicId).toBe('topic-1')
      expect(data.originPlatform).toBe('weibo')
      expect(data.originRegion).toBe('cn')
      const hops = data.hops as Array<{ platformKey: string; offsetMinutes: number; sourceId: string }>
      expect(hops.map((hop) => hop.platformKey)).toEqual(['weibo', 'rss:Example News'])
      expect(hops[1].offsetMinutes).toBe(60)
      expect(data.crossRegionLag).toMatchObject({ fromRegion: 'cn', toRegion: 'en', lagMinutes: 60 })
      const series = data.rankSeriesBySourceId as Record<string, Array<{ rank: number }>>
      expect(series['s-cn1'].map((point) => point.rank)).toEqual([16, 10, 5])
      const missing = await core.callTool('get_topic_timeline', { topicId: 'missing-topic' })
      expect(missing.ok).toBe(false)
      if (!missing.ok) expect(missing.error.code).toBe('NOT_FOUND')
      const invalid = await core.callTool('get_topic_timeline', {})
      expect(invalid.ok).toBe(false)
      if (!invalid.ok) expect(invalid.error.code).toBe('INVALID_ARGUMENT')
    } finally {
      fixture.cleanup()
    }
  })

  it('serves get_burst_radar with hourly matrix, surging/cross-platform/region-lag lists and category filter', async () => {
    const fixture = createV14Fixture()
    try {
      const core = makeCore(fixture.dir, baseSettings())
      const data = envelopeOf(await core.callTool('get_burst_radar', { windowHours: 24, limit: 5 }))
      expect(data.windowHours).toBe(24)
      expect((data.hourlyMatrix as unknown[]).length).toBe(24)
      const surging = data.surgingTopics as Array<{ topicId: string; lifecycleBadges: string[]; maxRankDelta: number }>
      expect(surging[0]).toMatchObject({ topicId: 'topic-1', maxRankDelta: 6 })
      expect(surging[0].lifecycleBadges).toContain('surging')
      const crossPlatform = data.crossPlatformTopics as Array<{ topicId: string; platformCount: number; spreadMinutes?: number }>
      expect(crossPlatform[0]).toMatchObject({ topicId: 'topic-1', platformCount: 2 })
      expect(crossPlatform[0].spreadMinutes).toBe(60)
      const lag = data.crossRegionLagTopics as Array<{ topicId: string; crossRegionLagMinutes?: number }>
      expect(lag[0]).toMatchObject({ topicId: 'topic-1', crossRegionLagMinutes: 60 })

      const filtered = envelopeOf(await core.callTool('get_burst_radar', { windowHours: 24, category: 'finance', limit: 3 }))
      expect((filtered.newlyAppearedTopics as Array<{ topicId: string }>).map((item) => item.topicId)).toEqual(['topic-2'])
      expect((filtered.surgingTopics as Array<{ topicId: string }>).some((item) => item.topicId === 'topic-1')).toBe(false)
    } finally {
      fixture.cleanup()
    }
  })

  it('serves list_rules with match statistics and never leaks webhook secrets', async () => {
    const fixture = createV14Fixture()
    try {
      const core = makeCore(fixture.dir, baseSettings())
      const data = envelopeOf(await core.callTool('list_rules', {}))
      expect(data.count).toBe(2)
      const rules = data.rules as Array<{ id: string; enabled: boolean; matchesCount: number; lastMatchedAt?: string; actions: Record<string, unknown> }>
      expect(rules[0]).toMatchObject({ id: 'rule-1', enabled: true, matchesCount: 2, lastMatchedAt: '2026-12-16T07:30:00.000Z' })
      expect(rules[0].actions.webhookChannelIds).toEqual(['wh-1'])
      expect(rules[1]).toMatchObject({ id: 'rule-2', enabled: false, matchesCount: 0 })
      const serialized = JSON.stringify(data)
      expect(serialized).not.toContain('sign-should-not-leak')
      expect(serialized).not.toContain('SHOULD_NOT_LEAK')
    } finally {
      fixture.cleanup()
    }
  })

  it('serves list_source_packs and list_webhook_channels with sanitized metadata only', async () => {
    const fixture = createV14Fixture()
    try {
      const core = makeCore(fixture.dir, baseSettings())
      const packsData = envelopeOf(await core.callTool('list_source_packs', {}))
      expect(packsData.currentNetworkMode).toBe('global')
      expect(packsData.availableInCurrentNetworkMode).toBe(true)
      expect(packsData.count).toBe(11)
      const packs = packsData.packs as Array<{ id: string; enabled: boolean; sourceCount: number; feeds: Array<{ id: string; disabled: boolean }> }>
      expect(packs.find((pack) => pack.id === 'ai-research')?.enabled).toBe(true)
      expect(packs.find((pack) => pack.id === 'dev-security')?.enabled).toBe(false)
      expect(packs.find((pack) => pack.id === 'dev-security')?.feeds.find((feed) => feed.id === 'pack-lobsters')?.disabled).toBe(true)

      const channelsData = envelopeOf(await core.callTool('list_webhook_channels', {}))
      expect(channelsData.count).toBe(1)
      const channel = (channelsData.channels as Array<Record<string, unknown>>)[0]
      expect(channel).toMatchObject({
        id: 'wh-1',
        name: 'Feishu Ops',
        type: 'feishu',
        enabled: true,
        hasSecretConfigured: true,
        maskedEndpoint: 'https://open.feishu.cn/open-apis/bot/v2/hook/••••',
        deliveryStats: { sent: 1, failed: 1, skipped: 0, blocked: 0, lastDeliveryAt: '2026-12-16T07:05:00.000Z' },
      })
      expect(channel.safeOptions).toEqual({ barkLevel: 'active', useProxy: true })
      const serialized = JSON.stringify(channelsData)
      for (const secret of ['sign-should-not-leak', 'SHOULD_NOT_LEAK', 'secret-topic', 'private-group', '12345']) {
        expect(serialized, secret).not.toContain(secret)
      }
      expect(serialized).not.toContain('signingSecret')
    } finally {
      fixture.cleanup()
    }
  })
})

describe('R15 MCP · gated webhook push tool', () => {
  const validArgs = {
    channelId: 'wh-1',
    title: 'AI 监管热度摘要',
    summary: '跨平台热度持续上升。',
    items: [
      { title: 'AI 监管新规落地', url: 'https://example.cn/ai-rules', summary: '监管新规要求平台披露算法逻辑。' },
      { title: 'EU lawmakers debate rules' },
    ],
  }

  it('returns WEBHOOK_DISABLED by default and DESKTOP_REQUIRED without a desktop bridge', async () => {
    const fixture = createV14Fixture()
    try {
      const locked = makeCore(fixture.dir, { agentApi: { enabled: true, port: 18421 } })
      const disabled = await locked.callTool('send_webhook_digest', validArgs)
      expect(disabled.ok).toBe(false)
      if (!disabled.ok) expect(disabled.error.code).toBe('WEBHOOK_DISABLED')

      const unlocked = makeCore(fixture.dir, baseSettings())
      const noDesktop = await unlocked.callTool('send_webhook_digest', validArgs)
      expect(noDesktop.ok).toBe(false)
      if (!noDesktop.ok) expect(noDesktop.error.code).toBe('DESKTOP_REQUIRED')
    } finally {
      fixture.cleanup()
    }
  })

  it('strictly validates arguments, rejects extra URL/secret fields and enforces 15s rate limit', async () => {
    const fixture = createV14Fixture()
    try {
      let clock = NOW
      const action = vi.fn(async (args: Record<string, unknown>) => ({ ok: true, data: { status: 'sent', channelId: args.channelId } }))
      const core = makeCore(fixture.dir, baseSettings(), {
        now: () => clock,
        desktopActions: { send_webhook_digest: action },
      })
      const withExtra = await core.callTool('send_webhook_digest', { ...validArgs, url: 'https://evil.example/hook' })
      expect(withExtra.ok).toBe(false)
      if (!withExtra.ok) {
        expect(withExtra.error.code).toBe('INVALID_ARGUMENT')
        expect(withExtra.error.message).toContain('url')
      }
      const badItemUrl = await core.callTool('send_webhook_digest', { ...validArgs, items: [{ title: 'x', url: 'javascript:alert(1)' }] })
      expect(badItemUrl.ok).toBe(false)
      if (!badItemUrl.ok) expect(badItemUrl.error.code).toBe('INVALID_ARGUMENT')
      const tooMany = await core.callTool('send_webhook_digest', {
        ...validArgs,
        items: Array.from({ length: 9 }, (_, i) => ({ title: `item-${i}` })),
      })
      expect(tooMany.ok).toBe(false)
      if (!tooMany.ok) expect(tooMany.error.code).toBe('INVALID_ARGUMENT')
      expect(action).not.toHaveBeenCalled()

      const first = await core.callTool('send_webhook_digest', validArgs)
      expect(first.ok).toBe(true)
      expect(action).toHaveBeenCalledTimes(1)
      expect(action.mock.calls[0][0]).toEqual(validArgs)
      expect(JSON.stringify(first)).not.toContain('https://evil.example/hook')

      const immediate = await core.callTool('send_webhook_digest', validArgs)
      expect(immediate.ok).toBe(false)
      if (!immediate.ok) expect(immediate.error.code).toBe('WEBHOOK_RATE_LIMITED')
      expect(action).toHaveBeenCalledTimes(1)

      clock += 16_000
      const afterCooldown = await core.callTool('send_webhook_digest', validArgs)
      expect(afterCooldown.ok).toBe(true)
      expect(action).toHaveBeenCalledTimes(2)
    } finally {
      fixture.cleanup()
    }
  })
})

describe('R15 desktop webhook push controller · audit, gating and redaction', () => {
  function makeChannel(overrides: Partial<WebhookChannelMeta> = {}): WebhookChannelMeta {
    return {
      id: 'wh-1',
      name: 'Feishu Ops',
      type: 'feishu',
      enabled: true,
      triggers: { dailyBriefing: false, ruleMatches: true, watchedTopics: false, githubReleases: false },
      quietHoursMode: 'off',
      hasSecretConfigured: true,
      maskedEndpoint: 'https://open.feishu.cn/open-apis/bot/v2/hook/••••',
      createdAt: '2026-12-16T01:00:00.000Z',
      updatedAt: '2026-12-16T02:00:00.000Z',
      ...overrides,
    }
  }

  it('writes webhook_deliveries audit rows, returns masked success and enforces channel checks', async () => {
    const db = new DatabaseSync(':memory:')
    migrateDatabase(db)
    try {
      let clock = NOW
      let fetchStatus = 200
      const fetchImpl = vi.fn(async () => new Response('ok', { status: fetchStatus }))
      const channel = makeChannel()
      const settings = {
        agentApi: { allowWebhookPush: true },
        automation: { rules: [], webhooks: [channel] },
      }
      const controller = createAgentWebhookPushController({
        getSettings: () => settings,
        readSecret: () => ({ url: 'https://open.feishu.cn/open-apis/bot/v2/hook/SECRET-HOOK', signingSecret: 'whsec-secret' }),
        db,
        fetchImpl,
        now: () => clock,
      })
      const valid = {
        channelId: 'wh-1',
        title: 'AI 监管热度摘要',
        summary: '跨平台热度持续上升。',
        items: [{ title: 'AI 监管新规落地', url: 'https://example.cn/ai-rules' }],
      }
      const sent = await controller.push(valid)
      expect(sent.ok).toBe(true)
      if (sent.ok) {
        expect(sent.data).toMatchObject({
          channelId: 'wh-1',
          channelName: 'Feishu Ops',
          channelType: 'feishu',
          eventKind: 'manual',
          status: 'sent',
          httpStatus: 200,
          itemCount: 1,
        })
      }
      const sentText = JSON.stringify(sent)
      expect(sentText).not.toContain('SECRET-HOOK')
      expect(sentText).not.toContain('whsec-secret')

      const rows = db.prepare('SELECT dedupe_key, channel_id, event_kind, status, http_status, title FROM webhook_deliveries ORDER BY delivered_at DESC').all() as Array<Record<string, unknown>>
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({ channel_id: 'wh-1', event_kind: 'manual', status: 'sent', http_status: 200, title: 'AI 监管热度摘要' })
      expect(String(rows[0].dedupe_key)).toMatch(/^agent:wh-1:/)

      const limited = await controller.push(valid)
      expect(limited.ok).toBe(false)
      if (!limited.ok) expect(limited.error.code).toBe('WEBHOOK_RATE_LIMITED')

      clock += 16_000
      fetchStatus = 500
      const failed = await controller.push(valid)
      expect(failed.ok).toBe(false)
      if (!failed.ok) expect(failed.error.code).toBe('WEBHOOK_DELIVERY_FAILED')
      const afterFail = db.prepare('SELECT status, error_message FROM webhook_deliveries ORDER BY delivered_at DESC, id DESC').all() as Array<Record<string, unknown>>
      expect(afterFail.some((row) => row.status === 'failed' && String(row.error_message ?? '').includes('500'))).toBe(true)

      const extra = await controller.push({ ...valid, url: 'https://evil.example/hook' })
      expect(extra.ok).toBe(false)
      if (!extra.ok) expect(extra.error.code).toBe('INVALID_ARGUMENT')

      const settingsOff = { ...settings, agentApi: { allowWebhookPush: false } }
      const offController = createAgentWebhookPushController({
        getSettings: () => settingsOff,
        readSecret: () => ({ url: 'https://example.test/hook' }),
        db,
        fetchImpl,
        now: () => clock,
      })
      const disabled = await offController.push(valid)
      expect(disabled.ok).toBe(false)
      if (!disabled.ok) expect(disabled.error.code).toBe('WEBHOOK_DISABLED')

      const unknownController = createAgentWebhookPushController({
        getSettings: () => ({ agentApi: { allowWebhookPush: true }, automation: { rules: [], webhooks: [] } }),
        readSecret: () => ({ url: 'https://example.test/hook' }),
        db,
        fetchImpl,
        now: () => clock,
      })
      const missing = await unknownController.push(valid)
      expect(missing.ok).toBe(false)
      if (!missing.ok) expect(missing.error.code).toBe('CHANNEL_NOT_FOUND')

      const disabledChannelController = createAgentWebhookPushController({
        getSettings: () => ({ agentApi: { allowWebhookPush: true }, automation: { rules: [], webhooks: [makeChannel({ enabled: false })] } }),
        readSecret: () => ({ url: 'https://example.test/hook' }),
        db,
        fetchImpl,
        now: () => clock,
      })
      const channelDisabled = await disabledChannelController.push(valid)
      expect(channelDisabled.ok).toBe(false)
      if (!channelDisabled.ok) expect(channelDisabled.error.code).toBe('CHANNEL_DISABLED')

      const noSecretController = createAgentWebhookPushController({
        getSettings: () => ({ agentApi: { allowWebhookPush: true }, automation: { rules: [], webhooks: [makeChannel()] } }),
        readSecret: () => null,
        db,
        fetchImpl,
        now: () => clock,
      })
      const unconfigured = await noSecretController.push(valid)
      expect(unconfigured.ok).toBe(false)
      if (!unconfigured.ok) expect(unconfigured.error.code).toBe('CHANNEL_NOT_CONFIGURED')
    } finally {
      db.close()
    }
  })
})

describe('R15 CLI · timeline / burst / rules / packs / webhooks / push', () => {
  it('maps the six new CLI subcommands to MCP tools', () => {
    expect(mapCliCommand(parseCliArgs(['timeline', 'topic-1', '--limit', '8']))).toEqual({
      tool: 'get_topic_timeline',
      args: { topicId: 'topic-1', limit: 8 },
    })
    expect(mapCliCommand(parseCliArgs(['burst', '--window-hours', '12', '--category', 'ai', '--limit', '5']))).toEqual({
      tool: 'get_burst_radar',
      args: { windowHours: 12, category: 'ai', limit: 5 },
    })
    expect(mapCliCommand(parseCliArgs(['rules']))).toEqual({ tool: 'list_rules', args: {} })
    expect(mapCliCommand(parseCliArgs(['packs']))).toEqual({ tool: 'list_source_packs', args: {} })
    expect(mapCliCommand(parseCliArgs(['webhooks']))).toEqual({ tool: 'list_webhook_channels', args: {} })
    expect(
      mapCliCommand(
        parseCliArgs([
          'push',
          '--channel',
          'wh-1',
          '--title',
          'AI 监管热度摘要',
          '--summary',
          '跨平台热度持续上升。',
          '--items',
          '[{"title":"AI 监管新规落地","url":"https://example.cn/ai-rules"}]',
        ]),
      ),
    ).toEqual({
      tool: 'send_webhook_digest',
      args: {
        channelId: 'wh-1',
        title: 'AI 监管热度摘要',
        summary: '跨平台热度持续上升。',
        items: [{ title: 'AI 监管新规落地', url: 'https://example.cn/ai-rules' }],
      },
    })
  })

  it('serves the new read tools offline through CLI and gates push by default', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    const fixture = createV14Fixture(baseSettings())
    try {
      const run = async (args: string[]) => {
        let stdout = ''
        let stderr = ''
        const code = await runCli(args, {
          stdout: { write: (chunk: string) => { stdout += chunk; return true } } as never,
          stderr: { write: (chunk: string) => { stderr += chunk; return true } } as never,
        })
        return { code, stdout, stderr }
      }
      const timeline = await run(['timeline', 'topic-1', '--format', 'json', '--data-dir', fixture.dir])
      expect(timeline.code).toBe(0)
      expect(JSON.parse(timeline.stdout).data.hops.length).toBe(2)

      const burst = await run(['burst', '--window-hours', '24', '--format', 'json', '--data-dir', fixture.dir])
      expect(burst.code).toBe(0)
      expect(JSON.parse(burst.stdout).data.surgingTopics[0].topicId).toBe('topic-1')

      const rules = await run(['rules', '--format', 'json', '--data-dir', fixture.dir])
      expect(rules.code).toBe(0)
      expect(JSON.parse(rules.stdout).data.rules[0].id).toBe('rule-1')

      const packs = await run(['packs', '--format', 'json', '--data-dir', fixture.dir])
      expect(packs.code).toBe(0)
      expect(JSON.parse(packs.stdout).data.count).toBe(11)

      const webhooks = await run(['webhooks', '--format', 'json', '--data-dir', fixture.dir])
      expect(webhooks.code).toBe(0)
      expect(JSON.parse(webhooks.stdout).data.channels[0].id).toBe('wh-1')

      const pushLocked = await run([
        'push', '--channel', 'wh-1', '--title', 'AI 监管热度摘要', '--format', 'json', '--data-dir', fixture.dir,
      ])
      expect(pushLocked.code).toBe(1)
      expect(JSON.parse(pushLocked.stdout).error.code).toBe('DESKTOP_REQUIRED')

      const noWebhookSettings = createV14Fixture({ ...baseSettings(), agentApi: { enabled: true, allowWebhookPush: false } })
      try {
        const gated = await run(['push', '--channel', 'wh-1', '--title', 'x', '--format', 'json', '--data-dir', noWebhookSettings.dir])
        expect(gated.code).toBe(1)
        expect(JSON.parse(gated.stdout).error.code).toBe('WEBHOOK_DISABLED')
      } finally {
        noWebhookSettings.cleanup()
      }
    } finally {
      vi.useRealTimers()
      fixture.cleanup()
    }
  })
})

beforeAll(() => {
  mockUserDataDir = mkdtempSync(join(tmpdir(), 'glassnews-r15-electron-'))
})

afterAll(() => {
  try {
    rmSync(mockUserDataDir, { recursive: true, force: true })
  } catch {
    // ignore cleanup failures
  }
})

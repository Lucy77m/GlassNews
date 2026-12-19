import { describe, expect, it, vi } from 'vitest'
import {
  collectRuleActionNames,
  collectRuleWebhookChannelIds,
  deriveRuleEntityKey,
  evaluateAutomationRule,
  evaluateAutomationRules,
  filterSmartChannelCandidates,
  isQuietHoursActive,
  isUnverifiedRumorState,
  isWithinQuietHoursRange,
  localDayKey,
  matchSmartChannel,
  normalizeSmartChannelRumorFilter,
  parseClockMinutes,
  type LocalAutomationRule,
} from '@/core'
import type { AutomationRuleConditions } from '@/contracts/automation'
import {
  InMemoryMobileRepository,
  type MobileSourceRow,
  type MobileTopicRow,
} from '@/mobile/storage'
import type { MobileBgSyncBridge } from '@/mobile/native/bg-sync-bridge'
import {
  buildMobileBackgroundSyncConfig,
  buildMobileSmartChannelStream,
  consumeMobileBackgroundSyncInbox,
  createMobileAutomationRuleFromTemplate,
  deleteMobileAutomationRule,
  deleteMobileSmartChannel,
  evaluateMobileAutomationRulesAfterSync,
  listMobileAutomationRuleTemplates,
  listMobileAutomationRules,
  listMobileRuleMatchLogs,
  listMobileSmartChannels,
  saveMobileAutomationRule,
  saveMobileBackgroundSyncConfig,
  saveMobileSmartChannel,
} from '@/mobile/engine'
import {
  applyMobileSyncEnvelope,
  buildMobileSyncEnvelope,
} from '@/mobile/engine/webdav-sync-service'
import {
  exportMobileBackupV4,
  importMobileBackupV4,
} from '@/mobile/engine/interop-service'

const mkUrl = (host: string, path: string) => `https:/` + `/${host}${path}`

function emptyConditions(overrides: Partial<AutomationRuleConditions> = {}): AutomationRuleConditions {
  return {
    matchMode: 'all',
    keywords: [],
    excludeKeywords: [],
    platforms: [],
    categories: [],
    lifecycleStates: [],
    ...overrides,
  }
}

function coreRule(overrides: Partial<LocalAutomationRule> = {}): LocalAutomationRule {
  return {
    id: 'rule-1',
    name: 'RISC-V rule',
    enabled: true,
    conditions: emptyConditions({ keywords: ['risc-v'] }),
    actions: {
      routeToChannel: false,
      promotedToSidebar: false,
      pinBoost: false,
      mute: false,
      autoBookmark: true,
      autoOfflineCache: false,
      desktopNotify: true,
      webhookChannelIds: ['wh-1'],
    },
    quietHoursStart: null,
    quietHoursEnd: null,
    cooldownMinutes: 0,
    dailyLimit: 0,
    ...overrides,
  }
}

function makeSource(overrides: Partial<MobileSourceRow> & { id: string; title: string; excerpt?: string }): MobileSourceRow {
  return {
    id: overrides.id,
    url: overrides.url ?? mkUrl('example.com', `/${overrides.id}`),
    normalized_url: overrides.normalized_url ?? overrides.url ?? mkUrl('example.com', `/${overrides.id}`),
    platform: overrides.platform ?? 'rss',
    region: 'cn',
    detected_lang: 'zh-CN',
    title: overrides.title,
    excerpt: overrides.excerpt ?? '',
    author_handle: '',
    published_at: overrides.published_at ?? null,
    source_updated_at: null,
    captured_at: overrides.captured_at ?? '2026-06-20T00:00:00.000Z',
    time_basis: 'unknown',
    category: overrides.category ?? 'tech',
    source_rank: overrides.source_rank ?? 1,
    heat_raw: '100',
    network_tier: overrides.network_tier ?? 'cn-direct',
    engagement_score: 50,
    is_ai_related: 0,
    ai_tags_json: '[]',
    culture_tags_json: '[]',
    source_label: overrides.source_label ?? 'Feed A',
    content_hash: overrides.content_hash ?? overrides.id,
    raw_payload: '',
  }
}

function makeTopic(
  id: string,
  headline: string,
  overrides: Partial<MobileTopicRow> = {},
): MobileTopicRow {
  return {
    id,
    headline,
    neutral_summary: overrides.neutral_summary ?? 'summary',
    category: overrides.category ?? 'tech',
    tags_json: overrides.tags_json ?? '[]',
    heat_index: overrides.heat_index ?? 80,
    temperature_gap_score: overrides.temperature_gap_score ?? 0,
    temperature_gap_label: '',
    is_ai_related: overrides.is_ai_related ?? 0,
    ai_tags_json: '[]',
    culture_tags_json: '[]',
    updated_at: overrides.updated_at ?? '2026-06-20T00:00:00.000Z',
  }
}

describe('Mobile Stage A4 W7 — Smart channels, local If-Then rules and background probe', () => {
  it('evaluates smart channel matching across keywords, categories, platforms, heat and rumor filters', () => {
    const candidate = {
      id: 't1',
      headline: 'RISC-V Edge Inference Breakthrough',
      neutralSummary: 'Open source silicon and firmware',
      tags: ['tech', 'ai'],
      category: 'tech',
      isAiRelated: true,
      heatIndex: 86,
      platforms: ['weibo'],
      sources: [{ platform: 'rss', sourceLabel: 'Feed A', title: 'RISC-V story', excerpt: 'details' }],
      rumorState: 'unverified',
    }
    expect(matchSmartChannel({ includeKeywords: ['risc-v'] }, candidate)).toBe(true)
    expect(matchSmartChannel({ includeKeywords: ['nvidia'] }, candidate)).toBe(false)
    expect(matchSmartChannel({ excludeKeywords: ['inference'] }, candidate)).toBe(false)
    expect(matchSmartChannel({ categories: ['ai'] }, candidate)).toBe(true)
    expect(matchSmartChannel({ categories: ['finance'] }, candidate)).toBe(false)
    expect(matchSmartChannel({ platforms: ['weibo'] }, candidate)).toBe(true)
    expect(matchSmartChannel({ platforms: ['rss:feed a'] }, candidate)).toBe(true)
    expect(matchSmartChannel({ platforms: ['baidu'] }, candidate)).toBe(false)
    expect(matchSmartChannel({ minHeatIndex: 90 }, candidate)).toBe(false)
    expect(matchSmartChannel({ minHeatIndex: 80 }, candidate)).toBe(true)
    expect(matchSmartChannel({ rumorFilter: 'exclude_unverified' }, candidate)).toBe(false)
    expect(matchSmartChannel({ rumorFilter: 'only_unverified' }, candidate)).toBe(true)
    expect(matchSmartChannel({ rumorFilter: 'any' }, { ...candidate, rumorState: 'none' })).toBe(true)
    expect(matchSmartChannel({ rumorFilter: 'exclude_unverified' }, { ...candidate, rumorState: 'confirmed' })).toBe(true)
    expect(filterSmartChannelCandidates({ includeKeywords: ['risc-v'] }, [candidate])).toHaveLength(1)

    expect(normalizeSmartChannelRumorFilter('only_unverified')).toBe('only_unverified')
    expect(normalizeSmartChannelRumorFilter('bogus')).toBe('any')
    expect(isUnverifiedRumorState('unverified')).toBe(true)
    expect(isUnverifiedRumorState('confirmed')).toBe(false)
  })

  it('evaluates local If-Then rules deterministically with quiet hours, cooldown, daily limit and dedupe', () => {
    expect(parseClockMinutes('23:00')).toBe(1380)
    expect(parseClockMinutes('7:05')).toBe(425)
    expect(parseClockMinutes('24:00')).toBeNull()
    expect(isWithinQuietHoursRange(1380, 1380, 420)).toBe(true)
    expect(isWithinQuietHoursRange(120, 1380, 420)).toBe(true)
    expect(isWithinQuietHoursRange(600, 1380, 420)).toBe(false)
    expect(isWithinQuietHoursRange(720, 600, 600)).toBe(false)
    expect(isQuietHoursActive('23:00', '07:00', new Date(2026, 5, 20, 23, 30, 0))).toBe(true)
    expect(isQuietHoursActive('23:00', '07:00', new Date(2026, 5, 20, 8, 0, 0))).toBe(false)
    expect(deriveRuleEntityKey({ id: ' t-1 ', headline: 'x' })).toBe('t-1')
    expect(deriveRuleEntityKey({ headline: '  Big   News  ' })).toBe('headline:big news')
    expect(collectRuleActionNames(coreRule().actions)).toEqual(['autoBookmark', 'desktopNotify'])
    expect(collectRuleWebhookChannelIds(coreRule().actions)).toEqual(['wh-1'])
    expect(localDayKey(new Date(2026, 5, 20, 12, 0, 0))).toBe('2026-06-20')

    const cluster = {
      id: 't-1',
      headline: 'RISC-V Edge Inference',
      neutralSummary: 'chip news',
      heatIndex: 88,
      platformCount: 2,
      sources: [{ platform: 'weibo', sourceLabel: 'Weibo', title: 'RISC-V', excerpt: 'chip' }],
    }
    const baseTime = new Date(2026, 5, 20, 12, 0, 0)
    const matched = evaluateAutomationRule(coreRule(), cluster, { now: baseTime })
    expect(matched.matched).toBe(true)
    expect(matched.dedupeKey).toBe('rule-1:t-1')
    expect(matched.actionNames).toEqual(['autoBookmark', 'desktopNotify'])
    expect(matched.webhookChannelIds).toEqual(['wh-1'])

    expect(evaluateAutomationRule(coreRule({ enabled: false }), cluster, { now: baseTime }).blockedBy).toBe('disabled')
    expect(
      evaluateAutomationRule(coreRule({ conditions: emptyConditions({ keywords: ['nope'] }) }), cluster, { now: baseTime }).blockedBy,
    ).toBe('conditions')
    expect(
      evaluateAutomationRule(coreRule(), cluster, {
        now: baseTime,
        history: [{ rule_id: 'rule-1', entity_key: 't-1', matched_at: baseTime.toISOString() }],
      }).blockedBy,
    ).toBe('duplicate')

    const quietTime = new Date(2026, 5, 20, 23, 30, 0)
    expect(
      evaluateAutomationRule(coreRule({ quietHoursStart: '23:00', quietHoursEnd: '07:00' }), cluster, { now: quietTime }).blockedBy,
    ).toBe('quiet_hours')

    const history = [{ rule_id: 'rule-1', entity_key: 'other', matched_at: new Date(baseTime.getTime() - 10 * 60_000).toISOString() }]
    expect(evaluateAutomationRule(coreRule({ cooldownMinutes: 30 }), cluster, { now: baseTime, history }).blockedBy).toBe('cooldown')
    expect(evaluateAutomationRule(coreRule({ cooldownMinutes: 5 }), cluster, { now: baseTime, history }).matched).toBe(true)

    const sameDayHistory = [
      { rule_id: 'rule-1', entity_key: 'a', matched_at: new Date(2026, 5, 20, 9, 0, 0).toISOString() },
      { rule_id: 'rule-1', entity_key: 'b', matched_at: new Date(2026, 5, 20, 10, 0, 0).toISOString() },
    ]
    expect(evaluateAutomationRule(coreRule({ dailyLimit: 2 }), cluster, { now: baseTime, history: sameDayHistory }).blockedBy).toBe('daily_limit')
    expect(evaluateAutomationRule(coreRule({ dailyLimit: 3 }), cluster, { now: baseTime, history: sameDayHistory }).matched).toBe(true)

    const many = evaluateAutomationRules([coreRule(), coreRule({ id: 'rule-2', enabled: false })], cluster, { now: baseTime })
    expect(many.map((r) => r.matched)).toEqual([true, false])
  })

  it('persists smart channels, builds live streams and syncs/tombstones them across devices', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    const saved = await saveMobileSmartChannel(repo, {
      name: 'AI Chips',
      includeKeywords: ['RISC-V', 'risc-v', ' AI '],
      excludeKeywords: ['gossip'],
      categories: ['tech'],
      platforms: ['rss:Feed A'],
      minHeatIndex: 50,
      rumorFilter: 'exclude_unverified',
    })
    expect(saved.ok).toBe(true)
    expect(saved.channel?.includeKeywords).toEqual(['RISC-V', 'AI'])
    expect((await listMobileSmartChannels(repo))).toHaveLength(1)
    expect((await saveMobileSmartChannel(repo, { name: '   ' })).ok).toBe(false)

    await repo.upsertSources([
      makeSource({ id: 's1', title: 'RISC-V Edge Inference', excerpt: 'chips', platform: 'rss', source_label: 'Feed A' }),
      makeSource({ id: 's2', title: 'RISC-V Gossip', excerpt: 'gossip', platform: 'rss', source_label: 'Feed A' }),
      makeSource({ id: 's3', title: 'RISC-V Rumor', excerpt: 'rumor', platform: 'rss', source_label: 'Feed A' }),
    ])
    await repo.replaceTopicsAndLinks(
      [
        makeTopic('t1', 'RISC-V Edge Inference', { heat_index: 90, tags_json: '["ai"]' }),
        makeTopic('t2', 'RISC-V Gossip', { heat_index: 95 }),
        makeTopic('t3', 'RISC-V Rumor', { heat_index: 70 }),
        makeTopic('t4', 'Other Topic', { heat_index: 60 }),
      ],
      [
        { topic_id: 't1', source_id: 's1' },
        { topic_id: 't2', source_id: 's2' },
        { topic_id: 't3', source_id: 's3' },
      ],
    )
    await repo.upsertTopicRumorState({
      topic_id: 't3',
      auto_state: 'unverified',
      effective_state: 'unverified',
      user_override_state: null,
      user_override_note: '',
      user_override_at: null,
      rumor_domain: 'tech-ai',
      before_source_id: 's3',
      before_snippet: 'rumor',
      after_source_id: null,
      after_snippet: null,
      transitioned_at: null,
      updated_at: '2026-06-20T00:00:00.000Z',
    })

    const stream = await buildMobileSmartChannelStream(repo, saved.channel!.id, { now: new Date('2026-06-20T00:00:00.000Z') })
    expect(stream.ok).toBe(true)
    expect(stream.result?.items.map((item) => item.topicId)).toEqual(['t1'])
    expect(stream.result?.evaluatedCount).toBe(4)
    expect(stream.result?.totalMatched).toBe(1)
    expect(stream.result?.items[0]?.platforms).toContain('Feed A')

    await saveMobileSmartChannel(repo, {
      id: saved.channel!.id,
      name: 'AI Chips',
      includeKeywords: ['RISC-V'],
      excludeKeywords: ['gossip'],
      categories: ['tech'],
      platforms: ['rss:Feed A'],
      minHeatIndex: 50,
      rumorFilter: 'exclude_unverified',
      enabled: false,
    })
    const disabledStream = await buildMobileSmartChannelStream(repo, saved.channel!.id)
    expect(disabledStream.result?.items).toEqual([])
    expect(disabledStream.result?.evaluatedCount).toBe(0)
    expect((await buildMobileSmartChannelStream(repo, 'missing-id')).ok).toBe(false)

    // Cross-device sync round trip
    const other = new InMemoryMobileRepository()
    await other.init()
    const envelope = await buildMobileSyncEnvelope(repo, { deviceId: 'phone-1', nowIso: '2026-06-20T00:00:00.000Z' })
    expect(envelope.entities.some((e) => e.kind === 'smart_channel' && e.id === saved.channel!.id)).toBe(true)
    await applyMobileSyncEnvelope(other, envelope, '2026-06-20T00:00:00.000Z')
    expect((await other.getSmartChannel(saved.channel!.id))?.name).toBe('AI Chips')

    await deleteMobileSmartChannel(repo, saved.channel!.id, '2026-06-21T00:00:00.000Z')
    expect(await repo.getSmartChannel(saved.channel!.id)).toBeNull()
    expect((await repo.listTombstones()).some((t) => t.entity_kind === 'smart_channel')).toBe(true)
    const tombstoneEnvelope = await buildMobileSyncEnvelope(repo, { deviceId: 'phone-1', nowIso: '2026-06-21T00:00:00.000Z' })
    await applyMobileSyncEnvelope(other, tombstoneEnvelope, '2026-06-21T00:00:00.000Z')
    expect(await other.getSmartChannel(saved.channel!.id)).toBeNull()
  })

  it('manages local If-Then rules from templates, runs local actions, dedupes logs and exports backup', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    await repo.saveSettings({ quietHoursStart: '00:00', quietHoursEnd: '00:00', dailyNotificationCap: 5 })
    const templates = listMobileAutomationRuleTemplates()
    expect(templates.map((t) => t.id)).toContain('ai-cross-platform')

    const fromTemplate = await createMobileAutomationRuleFromTemplate(repo, 'ai-cross-platform', '2026-06-20T00:00:00.000Z')
    expect(fromTemplate.ok).toBe(true)
    expect(fromTemplate.existed).toBe(false)
    const again = await createMobileAutomationRuleFromTemplate(repo, 'ai-cross-platform', '2026-06-20T00:00:00.000Z')
    expect(again.existed).toBe(true)
    expect((await createMobileAutomationRuleFromTemplate(repo, 'unknown-template')).ok).toBe(false)

    const manual = await saveMobileAutomationRule(repo, {
      name: 'RISC-V rule',
      enabled: true,
      conditions: { matchMode: 'all', keywords: ['RISC-V'], categories: ['tech'] },
      actions: { autoBookmark: true, autoAddToDossier: true, desktopNotify: true },
      quietHoursStart: '00:00',
      quietHoursEnd: '00:00',
      dailyLimit: 5,
    })
    expect(manual.ok).toBe(true)
    expect((await listMobileAutomationRules(repo)).length).toBe(2)

    await repo.upsertSources([
      makeSource({
        id: 'src-1',
        title: 'RISC-V Edge Inference',
        excerpt: 'chips',
        url: mkUrl('example.com', '/riscv'),
        source_label: 'Feed A',
      }),
    ])
    await repo.replaceTopicsAndLinks(
      [makeTopic('topic-1', 'RISC-V Edge Inference', { heat_index: 90, tags_json: '["tech"]' })],
      [{ topic_id: 'topic-1', source_id: 'src-1' }],
    )

    const now = new Date()
    const firstRun = await evaluateMobileAutomationRulesAfterSync(repo, { now, maxOfflinePerRun: 0 })
    expect(firstRun.matched).toBeGreaterThanOrEqual(1)
    expect(firstRun.bookmarksCreated).toBe(1)
    expect(firstRun.dossiersTouched).toBe(1)
    expect(await repo.listBookmarks()).toHaveLength(1)
    expect(await repo.getTopicDossier('dossier-auto-collect')).not.toBeNull()
    expect((await repo.listDossierItems('dossier-auto-collect')).some((i) => i.entity_id === 'topic-1')).toBe(true)
    expect((await listMobileRuleMatchLogs(repo, manual.rule!.id)).length).toBe(1)

    const secondRun = await evaluateMobileAutomationRulesAfterSync(repo, { now })
    expect(secondRun.logged).toBe(0)
    expect(secondRun.bookmarksCreated).toBe(0)

    // Native probe config contains only non-secret fields and https public feeds
    await repo.upsertFeed({ id: 'feed-ok', url: mkUrl('example.com', '/rss.xml'), title: 'OK Feed', category: 'tech', enabled: 1, last_synced_at: null, last_error: null, created_at: '2026-06-20T00:00:00.000Z' })
    await repo.upsertFeed({ id: 'feed-http', url: 'http://example.com/rss.xml', title: 'HTTP Feed', category: 'tech', enabled: 1, last_synced_at: null, last_error: null, created_at: '2026-06-20T00:00:00.000Z' })
    await repo.saveSettings({ backgroundSyncEnabled: true, backgroundSyncIntervalMinutes: 120, notificationsEnabled: true })
    const config = await buildMobileBackgroundSyncConfig(repo, { now: new Date('2026-06-20T00:00:00.000Z') })
    expect(config.enabled).toBe(true)
    expect(config.intervalMinutes).toBe(120)
    expect(config.feeds.map((f) => f.url)).toEqual([mkUrl('example.com', '/rss.xml')])
    const configJson = JSON.stringify(config)
    expect(configJson).not.toMatch(/password|secret|apiKey|token/i)
    expect(config.rules.some((r) => r.id === manual.rule!.id && r.notify)).toBe(true)

    const uploaded: string[] = []
    const bridge: MobileBgSyncBridge = {
      backend: 'android-job-scheduler',
      saveConfig: vi.fn(async (json: string) => {
        uploaded.push(json)
        return true
      }),
      consumeInbox: async () => '',
      ensureNotificationPermission: async () => true,
    }
    const savedConfig = await saveMobileBackgroundSyncConfig(repo, { bridge })
    expect(savedConfig.uploaded).toBe(true)
    expect(uploaded).toHaveLength(1)
    expect(uploaded[0]).not.toMatch(/password|secret|apiKey|token/i)

    const inbox = JSON.stringify({
      items: [
        { id: 'bg-1', ruleId: manual.rule!.id, title: 'Inbox RISC-V item', summary: 'safe summary', url: mkUrl('example.com', '/inbox-1'), source: 'Feed A', matchedAt: now.toISOString() },
        { id: 'bg-2', ruleId: manual.rule!.id, title: 'Unsafe HTTP item', url: 'http://example.com/insecure', source: 'Feed A' },
        { id: 'bg-3', ruleId: manual.rule!.id, title: 'Inbox RISC-V item', url: mkUrl('example.com', '/inbox-1'), source: 'Feed A' },
      ],
    })
    const consumed = await consumeMobileBackgroundSyncInbox(repo, { rawItemsJson: inbox, now })
    expect(consumed.consumed).toBe(3)
    expect(consumed.insertedSources).toBe(1)
    expect(consumed.duplicateSources).toBe(1)
    expect(consumed.skipped).toBe(1)
    expect(consumed.loggedMatches).toBe(1)
    expect((await repo.listSources()).some((s) => s.url === mkUrl('example.com', '/inbox-1'))).toBe(true)

    // Backup v4 exports smart channels/rules (never logs) and imports back
    await saveMobileSmartChannel(repo, { id: 'ch-1', name: 'Channel', includeKeywords: ['RISC-V'] })
    const backup = await exportMobileBackupV4(repo)
    expect(backup.schemaVersion).toBe(4)
    expect(backup.data.a4?.smartChannels.some((c) => c.id === 'ch-1')).toBe(true)
    expect(backup.data.a4?.automationRules.some((r) => r.id === manual.rule!.id)).toBe(true)
    expect(JSON.stringify(backup)).not.toContain('rule_match_logs')
    const fresh = new InMemoryMobileRepository()
    await fresh.init()
    const summary = await importMobileBackupV4(fresh, JSON.stringify(backup))
    expect(summary.ok).toBe(true)
    expect(summary.importedSmartChannels).toBe(1)
    expect(summary.importedAutomationRules).toBeGreaterThanOrEqual(2)
    expect((await fresh.getSmartChannel('ch-1'))?.name).toBe('Channel')

    await deleteMobileAutomationRule(repo, manual.rule!.id)
    expect(await repo.getLocalAutomationRule(manual.rule!.id)).toBeNull()
    expect((await repo.listRuleMatchLogs(manual.rule!.id)).length).toBe(0)
    expect((await repo.listTombstones()).some((t) => t.entity_kind === 'automation_rule')).toBe(true)
  })
})

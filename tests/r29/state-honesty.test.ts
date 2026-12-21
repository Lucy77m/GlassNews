import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import { migrateDatabase } from '../../electron/backend/database'
import { buildFrontPageOverview } from '../../electron/backend/front-page'
import {
  computeClusterLifecycleBadges,
  computeLifecycleBadges,
} from '@/core/report-diff-pure'
import {
  classifyReaderWebError,
  classifySyncFailure,
  createSyncProgressTracker,
  hasBilingualTopic,
  hasSurgingEvidence,
  normalizeReaderWebErrorCode,
  type SyncProgressEvent,
} from '@/core/state-honesty-pure'
import { resolveModelSlotReadiness, summariseModelSlots, type ModelSlotByokLike } from '@/core/model-slot-pure'
import {
  BroadsheetAudioController,
  type SpeechPort,
} from '@/lib/broadsheet-audio'

const now = new Date('2026-12-17T12:00:00.000Z')
const inWindow = '2026-12-17T09:00:00.000Z'
const historyRun = '2026-12-15T10:00:00.000Z'
const cnSettings = { sources: { networkMode: 'cn-direct' } }
let db: DatabaseSync

function seedTopic(id: string, headline: string, options: { category?: string; tier?: 'none' | 'core' | 'broad' } = {}) {
  db.prepare(`INSERT INTO topics
    (id, headline, neutral_summary, tags_json, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at, category, is_ai_related, ai_circle_tier)
    VALUES (?, ?, '', '[]', 50, 0, '', '[]', ?, ?, ?, ?)`)
    .run(id, headline, inWindow, options.category ?? 'hot', options.tier && options.tier !== 'none' ? 1 : 0, options.tier ?? 'none')
}

function seedSource(id: string, topicId: string, options: {
  platform?: string
  region?: 'cn' | 'en' | 'global'
  label?: string
  rank?: number
  rankDelta?: number
  firstSeenAt?: string
  consecutiveRuns?: number
} = {}) {
  const platform = options.platform ?? 'cls'
  db.prepare(`INSERT INTO sources
    (id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label,
     first_seen_at, last_seen_at, consecutive_runs, rank_delta)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', 'neutral', 'source-published', ?, ?, ?, ?, ?)`)
    .run(
      id, `https://example.com/${id}`, platform, options.region ?? 'cn', id, id,
      '2026-12-17T08:00:00.000Z', inWindow, `hash-${id}`, options.label ?? platform,
      options.firstSeenAt ?? '2026-12-16T09:00:00.000Z', options.firstSeenAt ?? '2026-12-16T09:00:00.000Z',
      options.consecutiveRuns ?? 1, options.rankDelta ?? 0,
    )
  db.prepare('INSERT OR IGNORE INTO topic_sources (topic_id, source_id) VALUES (?, ?)').run(topicId, id)
  db.prepare(`INSERT INTO topic_observations
    (topic_id, source_id, board, tier, observed_at, kind, title, prior_title, url, published_at, rank, rank_delta, eligible, excerpt, time_basis)
    VALUES (?, ?, ?, 'cn-direct', ?, 'sample', ?, NULL, ?, NULL, ?, ?, 1, ?, 'source-published')`)
    .run(topicId, id, platform, inWindow, id, `https://example.com/${id}`, options.rank ?? 10, options.rankDelta ?? 0, id)
}

beforeEach(() => {
  db = new DatabaseSync(':memory:')
  migrateDatabase(db)
  db.prepare('INSERT OR IGNORE INTO observation_runs VALUES (?, ?, ?, ?)').run('cls', historyRun, 'success', 'cn-direct')
  db.prepare('INSERT OR IGNORE INTO observation_runs VALUES (?, ?, ?, ?)').run('cls', inWindow, 'success', 'cn-direct')
})
afterEach(() => db.close())

describe('R29 W2 · 飙升与跨平台拆解、无数据可用性', () => {
  it('飙升不再与首启/跨平台等价，只认真实排名跃升或多轮确认的平台跃变', () => {
    expect(computeLifecycleBadges({
      firstSeenAt: '2026-12-17T09:00:00.000Z',
      consecutiveRuns: 1,
      recentPlatformCount: 2,
      rankDelta: 0,
    }, now.getTime())).not.toContain('surging')
    expect(computeLifecycleBadges({ rankDelta: 5 }, now.getTime())).toContain('surging')
    expect(computeLifecycleBadges({ confirmedPlatformJump: true }, now.getTime())).toContain('surging')

    const singleRound = computeClusterLifecycleBadges({
      firstSeenAt: '2026-12-17T09:00:00.000Z',
      sources: [
        { platform: 'weibo', firstSeenAt: '2026-12-17T11:30:00.000Z', consecutiveRuns: 1 },
        { platform: 'zhihu', firstSeenAt: '2026-12-17T11:45:00.000Z', consecutiveRuns: 1 },
      ],
    }, now.getTime())
    expect(singleRound).not.toContain('surging')

    const confirmed = computeClusterLifecycleBadges({
      firstSeenAt: '2026-12-17T09:00:00.000Z',
      sources: [
        { platform: 'weibo', firstSeenAt: '2026-12-17T11:30:00.000Z', consecutiveRuns: 2 },
        { platform: 'zhihu', firstSeenAt: '2026-12-17T11:45:00.000Z', consecutiveRuns: 2 },
      ],
    }, now.getTime())
    expect(confirmed).toContain('surging')
  })

  it('同时暴露飙升与双语同题可用性判定，供界面置灰与隐藏 0/100 使用', () => {
    expect(hasSurgingEvidence({ maxRankDelta: 5, lifecycleBadges: [] })).toBe(true)
    expect(hasSurgingEvidence({ maxRankDelta: 1, lifecycleBadges: ['new'] })).toBe(false)
    expect(hasBilingualTopic({ cnStances: [], enStances: [] })).toBe(false)
    expect(hasBilingualTopic({ cnStances: [{}], enStances: [{}] })).toBe(true)
  })
})

describe('R29 W2 · 今天要闻跟随当前筛选条件动态重算', () => {
  beforeEach(() => {
    seedTopic('ai-core', 'OpenAI 发布新推理模型', { category: 'ai', tier: 'core' })
    seedSource('s-ai-core', 'ai-core', { rank: 1 })
    seedTopic('ai-broad', '豆包评价历史前十的皇帝', { category: 'ai', tier: 'broad' })
    seedSource('s-ai-broad', 'ai-broad', { rank: 2 })

    seedTopic('tech-chips', '英伟达发布新芯片', { category: 'tech' })
    seedSource('s-tech-chips', 'tech-chips', { platform: 'weibo', rank: 3 })
    seedTopic('tech-auto', '新能源汽车销量公布', { category: 'tech' })
    seedSource('s-tech-auto', 'tech-auto', { platform: 'zhihu', rank: 4 })

    seedTopic('en-topic', 'Overseas tech story', { category: 'hot' })
    seedSource('s-en-topic', 'en-topic', { platform: 'hackernews', region: 'en', rank: 1 })

    seedTopic('hot-surge', '排名快速上升事件', { category: 'hot' })
    seedSource('s-hot-surge', 'hot-surge', { platform: 'weibo', rank: 2, rankDelta: 6 })
    seedTopic('hot-cross', '跨平台扩散事件', { category: 'hot' })
    seedSource('s-hot-cross-a', 'hot-cross', { platform: 'weibo', rank: 5 })
    seedSource('s-hot-cross-b', 'hot-cross', { platform: 'zhihu', rank: 6 })
    seedTopic('hot-flat', '普通平稳事件', { category: 'hot' })
    seedSource('s-hot-flat', 'hot-flat', { platform: 'cls', rank: 7 })
    seedTopic('hot-new', '刚刚上榜事件', { category: 'hot' })
    seedSource('s-hot-new', 'hot-new', { platform: 'cls', rank: 8, firstSeenAt: '2026-12-17T11:30:00.000Z' })
  })

  const idsOf = (overview: ReturnType<typeof buildFrontPageOverview>) =>
    [...overview.headlines, ...overview.changes].map((entry) => entry.topicId)

  it('AI 圈默认只含 core，开启泛 AI 后才纳入 broad', () => {
    const defaultAi = idsOf(buildFrontPageOverview(db, cnSettings, { category: 'ai' }, now))
    expect(defaultAi).toContain('ai-core')
    expect(defaultAi).not.toContain('ai-broad')
    const withBroad = idsOf(buildFrontPageOverview(db, cnSettings, { category: 'ai', includeBroadAi: true }, now))
    expect(withBroad).toContain('ai-core')
    expect(withBroad).toContain('ai-broad')
  })

  it('地区、生命周期（新上榜/飙升/跨平台）、子标签、仅看未读均动态重算头版', () => {
    const overseas = idsOf(buildFrontPageOverview(db, cnSettings, { regionFilter: 'en' }, now))
    expect(overseas).toContain('en-topic')
    expect(overseas).not.toContain('ai-core')

    const surging = idsOf(buildFrontPageOverview(db, cnSettings, { category: 'hot', lifecycleFilter: 'surging' }, now))
    expect(surging).toContain('hot-surge')
    expect(surging).not.toContain('hot-flat')

    const cross = idsOf(buildFrontPageOverview(db, cnSettings, { category: 'hot', lifecycleFilter: 'cross' }, now))
    expect(cross).toContain('hot-cross')
    expect(cross).not.toContain('hot-flat')

    const fresh = idsOf(buildFrontPageOverview(db, cnSettings, { category: 'hot', lifecycleFilter: 'new' }, now))
    expect(fresh).toContain('hot-new')
    expect(fresh).not.toContain('hot-flat')

    const chips = idsOf(buildFrontPageOverview(db, cnSettings, { category: 'tech', subfilter: 'chips' }, now))
    expect(chips).toContain('tech-chips')
    expect(chips).not.toContain('tech-auto')

    const unread = idsOf(buildFrontPageOverview(db, cnSettings, { category: 'tech', unreadOnly: true, readTopicIds: ['tech-chips'] }, now))
    expect(unread).not.toContain('tech-chips')
    expect(unread).toContain('tech-auto')
  })

  it('底层源失败原因随覆盖信息透传，供空态直报', () => {
    db.prepare(`INSERT INTO source_adapters_state
      (adapter_id, enabled, network_tier, last_error, consecutive_failures, item_count)
      VALUES ('hackernews', 1, 'global', 'x509: certificate signed by unknown authority', 2, 0)`).run()
    const overview = buildFrontPageOverview(db, cnSettings, {}, now)
    expect(overview.coverage.failureReasons?.some((reason) => reason.includes('hackernews') && reason.includes('x509'))).toBe(true)
  })
})

describe('R29 W2 · 原貌错误码人话与海外失败归因', () => {
  it('把 Chromium 错误码/描述归一为可解释代码并分类', () => {
    expect(normalizeReaderWebErrorCode('net::ERR_CERT_AUTHORITY_INVALID', -202)).toBe('ERR_CERT_AUTHORITY_INVALID')
    expect(normalizeReaderWebErrorCode('', -7)).toBe('ERR_TIMED_OUT')
    expect(normalizeReaderWebErrorCode('', -105)).toBe('ERR_NAME_NOT_RESOLVED')
    expect(normalizeReaderWebErrorCode('', undefined, 'net::ERR_PROXY_CONNECTION_FAILED at loadURL')).toBe('ERR_PROXY_CONNECTION_FAILED')
    expect(normalizeReaderWebErrorCode('proxy-failed')).toBe('proxy-failed')

    expect(classifyReaderWebError('ERR_CERT_DATE_INVALID')).toMatchObject({ category: 'certificate', code: 'ERR_CERT_DATE_INVALID' })
    expect(classifyReaderWebError('ERR_TIMED_OUT').category).toBe('timeout')
    expect(classifyReaderWebError('ERR_PROXY_CONNECTION_FAILED').category).toBe('proxy')
    expect(classifyReaderWebError('proxy-failed').category).toBe('proxy')
    expect(classifyReaderWebError('ERR_CONNECTION_REFUSED').category).toBe('connection')
    expect(classifyReaderWebError('ERR_NAME_NOT_RESOLVED').category).toBe('dns')
  })

  it('同步失败可按证书/代理/超时等类别归因', () => {
    expect(classifySyncFailure('x509: certificate signed by unknown authority')).toBe('certificate')
    expect(classifySyncFailure('ERR_PROXY_CONNECTION_FAILED')).toBe('proxy')
    expect(classifySyncFailure('request timeout')).toBe('timeout')
    expect(classifySyncFailure('HTTP 401 Unauthorized')).toBe('auth')
    expect(classifySyncFailure('HTTP 429 Too Many Requests')).toBe('rate_limit')
    expect(classifySyncFailure('返回 0 条数据', 'parse_empty')).toBe('empty')
    expect(classifySyncFailure('some unknown failure')).toBe('unknown')
  })

  it('同步进度表从 start 递增到 running/done，且回调抛错不阻断同步', () => {
    const events: SyncProgressEvent[] = []
    const tracker = createSyncProgressTracker('global', 3, (event) => events.push(event))
    tracker.start('first')
    tracker.step('first')
    tracker.step('second')
    tracker.step('third')
    tracker.finish()
    expect(events.map((event) => `${event.phase}:${event.completed}/${event.total}`)).toEqual([
      'start:0/3',
      'running:1/3',
      'running:2/3',
      'done:3/3',
      'done:3/3',
    ])
    expect(events[0]?.currentLabel).toBe('first')

    const throwing = createSyncProgressTracker('cn-direct', 1, () => { throw new Error('boom') })
    expect(() => { throwing.start(); throwing.step(); throwing.finish() }).not.toThrow()
  })
})

describe('R29 W2 · 无声线朗读预检、AI 槽位预检与 5 槽位口径', () => {
  it('系统无声线时 playQueue 直接进入诚实错误态，不调用 speak 也不渲染播放中', () => {
    const speak = vi.fn()
    const speech: SpeechPort = {
      hasVoice: () => false,
      speak(segment, rate, handlers) {
        speak(segment, rate, handlers)
        return () => {}
      },
      cancel() {},
    }
    const controller = new BroadsheetAudioController({ speech })
    controller.playQueue('头版五件事', [
      { id: 'a', text: '第一段' },
      { id: 'b', text: '第二段' },
    ])
    expect(speak).not.toHaveBeenCalled()
    expect(controller.getSnapshot()).toMatchObject({
      active: true,
      state: 'paused',
      error: 'no_system_voice',
      notice: 'system-voice-unavailable',
      currentIndex: 0,
      total: 2,
    })
    controller.resume()
    expect(speak).not.toHaveBeenCalled()
    expect(controller.getSnapshot()).toMatchObject({ state: 'paused', error: 'no_system_voice' })
  })

  it('云端槽位未配密钥预检不通过，Ollama 写死本机免密就绪；计数统一为 X/5 槽位', () => {
    const byok: ModelSlotByokLike = {
      providers: [
        { id: 'ollama-local', name: '本机 Ollama', kind: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1', enabled: true },
        { id: 'deepseek', name: '云端研判', kind: 'openai-compatible', baseUrl: 'https://api.deepseek.com', enabled: true },
        { id: 'anthropic', name: 'Anthropic', kind: 'anthropic', baseUrl: 'https://api.anthropic.com', enabled: true },
        { id: 'disabled', name: '停用服务', kind: 'openai-compatible', baseUrl: 'https://example.com', enabled: false },
      ],
      slots: {
        clusterModel: { providerId: 'ollama-local', model: 'qwen4' },
        translateModel: { providerId: 'deepseek', model: 'deepseek-chat' },
        fastDebateModel: { providerId: 'anthropic', model: 'claude-sonnet' },
        swarmAgentModel: { providerId: 'disabled', model: 'gpt-x' },
        reportModel: { providerId: 'missing-provider', model: 'm' },
      },
    }
    const credentials = { deepseek: { configured: true } }
    const debate = resolveModelSlotReadiness(byok, credentials, 'fastDebateModel')
    expect(debate).toMatchObject({ ready: false, reason: 'credential_missing', requiresCredential: true })
    const ollama = resolveModelSlotReadiness(byok, {}, 'clusterModel')
    expect(ollama).toMatchObject({ ready: true, isOllama: true, requiresCredential: false, reason: 'ready' })
    expect(resolveModelSlotReadiness(byok, credentials, 'swarmAgentModel')).toMatchObject({ ready: false, reason: 'provider_disabled' })
    expect(resolveModelSlotReadiness(byok, credentials, 'reportModel')).toMatchObject({ ready: false, reason: 'provider_missing' })

    const summary = summariseModelSlots(byok, credentials)
    expect(summary.total).toBe(5)
    expect(summary.readyCount).toBe(2)
    expect(summary.items.map((item) => item.slotKey)).toEqual([
      'clusterModel', 'translateModel', 'fastDebateModel', 'swarmAgentModel', 'reportModel',
    ])
  })
})

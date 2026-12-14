import { describe, expect, it } from 'vitest'
import {
  computeBilingualGap as computeBackendGap,
  computePolarization as computeBackendPolarization,
  MAX_STEP_SENTIMENT_DELTA,
  normalizeShares,
  parseSwarmBrief,
  parseSwarmInterview,
  parseSwarmSeed,
  parseSwarmStep,
  SwarmParseError,
} from '../electron/backend/swarm-parser'
import {
  alignSnapshotBacktest,
  buildSwarmCapsulePayload,
  buildSwarmDigest,
  computeBilingualGap,
  computePolarization,
  findInflectionPoint,
  resolveAnchorHour,
  resolveSwarmSlot,
  selectActiveSwarmRun,
  shouldAcceptSwarmEvent,
} from '../src/lib/swarm-engine'
import type { BackendSwarmRun } from '../src/contracts/swarm'
import type { SwarmCohortSnapshot } from '../src/contracts/glassnews'
import type { SwarmSeed } from '../src/contracts/swarm'

const SEED_JSON = JSON.stringify({
  cohorts: [
    { name: '工程内核派', regionFocus: 'cn', sharePercent: 34, avgSentiment: -0.2, dominantNarrative: '先看并发尾延迟', rationale: '技术验证优先' },
    { name: '应用开发者', regionFocus: 'cn', sharePercent: 28, avgSentiment: 0.4, dominantNarrative: '关心接入成本' },
    { name: '海外评测社区', regionFocus: 'en', sharePercent: 22, avgSentiment: 0.05, dominantNarrative: '对照基线复算账单' },
    { name: '泛讨论人群', regionFocus: 'global', sharePercent: 16, avgSentiment: 0.1, dominantNarrative: '等直观对比结论' },
  ],
  polarization: 47,
  anchorSummary: '起点观望偏谨慎',
  variables: [
    { label: '开源压测脚本', impactSummary: '疑虑下降' },
    { label: '尾延迟翻倍', impactSummary: '质疑占上风' },
  ],
  posts: [
    { personaName: '阿澄', cohortName: '工程内核派', content: '先看 batch=1 的精度边界' },
    { personaName: '小坞', cohortName: '不存在的群体', content: '先转发看热闹' },
  ],
})

describe('R10 Wave 1 · 推演输出解析与守恒', () => {
  it('normalizes seed shares to exactly 100.0 and clamps sentiment', () => {
    const { seed, anchor } = parseSwarmSeed(SEED_JSON)
    const total = anchor.cohorts.reduce((sum, cohort) => sum + cohort.sharePercent, 0)
    expect(Math.round(total * 10) / 10).toBe(100)
    expect(anchor.cohorts.map((cohort) => cohort.regionFocus)).toEqual([
      'cn',
      'cn',
      'en',
      'global',
    ])
    expect(seed.variables).toHaveLength(2)
    expect(anchor.stepHour).toBe(0)
    expect(anchor.syntheticPosts).toHaveLength(2)
    // 未匹配到群体名的发言必须回落到已有群体，绝不留空 cohortName
    expect(anchor.cohorts.some((cohort) => cohort.name === anchor.syntheticPosts[1].cohortName)).toBe(true)
    expect(anchor.syntheticPosts.every((post) => post.isSynthetic)).toBe(true)
  })

  it('rejects seeds with fewer than three cohorts', () => {
    const thin = JSON.stringify({ cohorts: [{ name: 'A' }, { name: 'B' }] })
    expect(() => parseSwarmSeed(thin)).toThrow(SwarmParseError)
  })

  it('clamps single-step sentiment jumps and backfills missing cohorts', () => {
    const { seed, anchor } = parseSwarmSeed(SEED_JSON)
    const step = parseSwarmStep(
      JSON.stringify({
        cohorts: [
          { id: 'c1', sharePercent: 40, avgSentiment: 0.95, dominantNarrative: '转向确认' },
          { id: 'c2', sharePercent: 35, avgSentiment: 0.2, dominantNarrative: '继续观察' },
        ],
        polarization: 61,
        maxDivergence: '是否相信第三方复算',
        summary: '+12h 极化上升',
        posts: [{ personaName: '阿澄', cohortId: 'c1', content: '独立复算过了' }],
      }),
      { stepHour: 12, seed, previous: anchor },
    )
    const c1 = step.snapshot.cohorts.find((cohort) => cohort.id === 'c1')
    expect(c1).toBeDefined()
    // -0.2 → 0.95 会被钳位到 -0.2 + 0.35
    expect(c1!.avgSentiment).toBeCloseTo(-0.2 + MAX_STEP_SENTIMENT_DELTA, 2)
    expect(step.snapshot.cohorts).toHaveLength(anchor.cohorts.length)
    const total = step.snapshot.cohorts.reduce((sum, cohort) => sum + cohort.sharePercent, 0)
    expect(Math.round(total * 10) / 10).toBe(100)
    expect(step.meta.polarization).toBe(61)
  })

  it('parses briefs and rejects citations outside the topic whitelist', () => {
    const brief = parseSwarmBrief(
      JSON.stringify({
        executiveSummary: '主导群体仍是工程内核派。',
        predictions: [
          { claim: '48 小时内出现第三方复算', checkCriteria: '出现 ≥1 篇独立复算', confidence: '中' },
        ],
      }),
    )
    expect(brief.predictions).toHaveLength(1)

    expect(
      parseSwarmInterview(
        JSON.stringify({ answer: '我们关心尾延迟。', citedSourceIds: ['src-1'] }),
        ['src-1', 'src-2'],
      ),
    ).toEqual({ answer: '我们关心尾延迟。', citedSourceIds: ['src-1'] })

    expect(() =>
      parseSwarmInterview(
        JSON.stringify({ answer: '编造引用', citedSourceIds: ['src-999'] }),
        ['src-1'],
      ),
    ).toThrow('invalid_citation')
  })

  it('deduplicates repeated cohort rows and keeps the 3–5 cohort invariant', () => {
    const { seed, anchor } = parseSwarmSeed(SEED_JSON)
    const step = parseSwarmStep(
      JSON.stringify({
        cohorts: [
          { id: 'c1', sharePercent: 30, avgSentiment: 0.1, dominantNarrative: '重复行一' },
          { id: 'c1', sharePercent: 99, avgSentiment: 0.9, dominantNarrative: '重复行二' },
          { id: 'c2', sharePercent: 26, avgSentiment: 0.1, dominantNarrative: '正常' },
          { id: 'unknown', sharePercent: 20, avgSentiment: 0, dominantNarrative: '应忽略' },
        ],
        polarization: 50,
        maxDivergence: '分歧',
        summary: '摘要',
        posts: [],
      }),
      { stepHour: 12, seed, previous: anchor },
    )
    const ids = step.snapshot.cohorts.map((cohort) => cohort.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toHaveLength(anchor.cohorts.length)
    expect(step.snapshot.cohorts.find((cohort) => cohort.id === 'c1')?.dominantNarrative).toBe('重复行一')
  })

  it('normalizes arbitrary share weights deterministically', () => {
    expect(normalizeShares([10, 10, 10])).toEqual([33.3, 33.3, 33.4])
    expect(normalizeShares([0, 0, 0])).toEqual([33.3, 33.3, 33.4])
    expect(normalizeShares([])).toEqual([])
  })
})

function snapshot(
  hour: number,
  cohorts: Array<[string, number, number, 'cn' | 'en' | 'global']>,
): SwarmCohortSnapshot {
  return {
    stepHour: hour,
    cohorts: cohorts.map(([name, sharePercent, avgSentiment, regionFocus], index) => ({
      id: `c${index + 1}`,
      name,
      regionFocus,
      sharePercent,
      avgSentiment,
      dominantNarrative: name,
      x: 50,
      y: 50,
    })),
    syntheticPosts: [],
  }
}

describe('R10 Wave 3 · 前端推演引擎扩展', () => {
  it('computes polarization from sentiment dispersion without any model call', () => {
    const calm = snapshot(0, [
      ['A', 50, 0.1, 'cn'],
      ['B', 50, 0.1, 'en'],
    ])
    const split = snapshot(24, [
      ['A', 50, 0.8, 'cn'],
      ['B', 50, -0.8, 'en'],
    ])
    expect(computePolarization(calm)).toBe(0)
    expect(computePolarization(split)).toBeGreaterThan(80)
    expect(computeBackendPolarization(split)).toBe(computePolarization(split))
  })

  it('computes the cn/en gap and matches the backend implementation', () => {
    const snap = snapshot(12, [
      ['国内 A', 60, 0.4, 'cn'],
      ['海外 B', 40, -0.2, 'en'],
    ])
    const gap = computeBilingualGap(snap.cohorts)
    expect(gap.hasBoth).toBe(true)
    expect(gap.cnAvg).toBeCloseTo(0.4, 2)
    expect(gap.enAvg).toBeCloseTo(-0.2, 2)
    expect(gap.gapScore).toBe(60)
    expect(computeBackendGap(snap.cohorts).gapScore).toBe(gap.gapScore)

    const cnOnly = snapshot(12, [['国内 A', 100, 0.4, 'cn']])
    expect(computeBilingualGap(cnOnly.cohorts).hasBoth).toBe(false)
  })

  it('aligns real snapshots onto the 0–72h axis for backtest overlay', () => {
    const startedAt = '2026-12-15T00:00:00.000Z'
    const points = alignSnapshotBacktest(
      [
        { id: 's1', createdAt: '2026-12-15T06:00:00.000Z', cnSentimentAvg: 0.2, enSentimentAvg: -0.1, sourceIds: ['a'] },
        { id: 's2', createdAt: '2026-12-17T12:00:00.000Z', cnSentimentAvg: 0.5, enSentimentAvg: 0.25, sourceIds: ['a', 'b'] },
        { id: 's3', createdAt: '2026-12-20T00:00:00.000Z', cnSentimentAvg: 0.9, enSentimentAvg: 0.9, sourceIds: [] },
      ],
      startedAt,
    )
    expect(points.map((point) => point.hour)).toEqual([6, 60])
    expect(points[0].sentiment).toBeCloseTo(0.05, 2)
    expect(points[1].sourceCount).toBe(2)
  })

  it('finds the largest sentiment inflection in the timeline', () => {
    const inflection = findInflectionPoint([
      snapshot(0, [['A', 100, 0.1, 'cn']]),
      snapshot(12, [['A', 100, 0.15, 'cn']]),
      snapshot(24, [['A', 100, -0.5, 'cn']]),
    ])
    expect(inflection?.hour).toBe(24)
    expect(findInflectionPoint([])).toBeNull()
  })
})

const SETTINGS = {
  byok: {
    providers: [
      { id: 'ollama-local', label: '本地模型', kind: 'ollama' as const, baseUrl: 'http://127.0.0.1:11434', enabled: true },
      { id: 'deepseek', label: '云端研判', kind: 'openai-compatible' as const, baseUrl: 'https://api.example.com/v1', enabled: true },
      { id: 'anthropic', label: 'Claude', kind: 'anthropic' as const, baseUrl: 'https://api.anthropic.com/v1', enabled: false },
    ],
    slots: {
      swarmAgentModel: { providerId: 'ollama-local', model: 'qwen4' },
      fastDebateModel: { providerId: 'deepseek', model: 'deepseek-v4-pro' },
      reportModel: { providerId: 'anthropic', model: 'claude-sonnet-5-5' },
    },
  },
}

describe('R10 Wave 3 · 推演模型槽位解析', () => {
  it('uses the swarm slot when it is enabled', () => {
    const slot = resolveSwarmSlot(SETTINGS, {})
    expect(slot.ready).toBe(true)
    expect(slot.providerId).toBe('ollama-local')
    expect(slot.suggestion).toBeUndefined()
  })

  it('prompts a one-click switch when the default Ollama primary coexists with a cloud model', () => {
    const slot = resolveSwarmSlot(SETTINGS, { deepseek: { configured: true } })
    expect(slot.ready).toBe(true)
    expect(slot.providerId).toBe('ollama-local')
    expect(slot.reason).toContain('本地 Ollama')
    expect(slot.suggestion).toMatchObject({ providerId: 'deepseek', label: '云端研判' })
  })

  it('falls back to the fast debate slot and offers a one-click switch', () => {
    const settings = {
      byok: { ...SETTINGS.byok, providers: SETTINGS.byok.providers.map((p) => (p.id === 'ollama-local' ? { ...p, enabled: false } : p)) },
    }
    const slot = resolveSwarmSlot(settings, { deepseek: { configured: true } })
    expect(slot.ready).toBe(true)
    expect(slot.providerId).toBe('deepseek')
    expect(slot.reason).toContain('默认推演模型未启用')
    expect(slot.suggestion?.label).toBe('云端研判')
  })

  it('builds a prediction capsule only from a real model prediction', () => {
    const before = Date.now()
    const capsule = buildSwarmCapsulePayload({
      clusterId: 'topic-swarm',
      clusterHeadline: '开源推理框架并发压测引发争议',
      modelUsed: 'qwen4',
      prediction: {
        claim: '48 小时内出现第三方独立复算',
        checkCriteria: '出现 ≥1 篇带数据的独立复算',
        confidence: '中',
      },
    })
    expect(capsule).toMatchObject({
      clusterId: 'topic-swarm',
      originMode: 'swarm',
      claim: '48 小时内出现第三方独立复算',
      checkCriteria: '出现 ≥1 篇带数据的独立复算',
      confidenceLabel: '推演预测 · 置信度 中',
      modelUsed: 'qwen4',
    })
    const due = Date.parse(capsule.dueAt)
    expect(due).toBeGreaterThanOrEqual(before + 72 * 3_600_000 - 2_000)
    expect(due).toBeLessThanOrEqual(Date.now() + 72 * 3_600_000 + 2_000)
  })

  it('reports not-ready when nothing is configured', () => {
    const settings = {
      byok: { ...SETTINGS.byok, providers: SETTINGS.byok.providers.map((p) => ({ ...p, enabled: false })) },
    }
    const slot = resolveSwarmSlot(settings, {})
    expect(slot.ready).toBe(false)
    expect(slot.reason).toContain('尚未配置可用的推演模型')
  })
})

describe('R10 Wave 1 · 种子类型兼容', () => {
  it('keeps seed cohorts typed with region focus for bilingual modelling', () => {
    const { seed } = parseSwarmSeed(SEED_JSON)
    const typed: SwarmSeed = {
      ...seed,
      bilingual: { hasBoth: true, cnAvg: 0.1, enAvg: -0.1, gapScore: 20 },
      debateSeed: undefined,
    }
    expect(typed.cohorts.filter((cohort) => cohort.regionFocus === 'cn')).toHaveLength(2)
  })
})

describe('R10 Phase 1 · 实时记录选择与分叉摘要回溯', () => {
  const run = (id: string, overrides: Partial<BackendSwarmRun> = {}): BackendSwarmRun => ({
    id,
    topicId: 'topic-swarm',
    providerId: 'ollama-local',
    providerKind: 'ollama',
    model: 'qwen4',
    status: 'completed',
    depth: 'standard',
    shockHour: 0,
    tokenBudget: 16000,
    tokensUsed: 1000,
    usageEstimated: false,
    startedAt: '2026-12-15T00:00:00.000Z',
    ...overrides,
  })

  const liveDoc = (hour: number): NonNullable<BackendSwarmRun['doc']> => ({
    seed: {
      cohorts: [],
      variables: [],
      anchorSummary: '起点',
      anchorPolarization: 46,
      bilingual: { hasBoth: false, cnAvg: 0, enAvg: 0, gapScore: 0 },
    },
    anchors: [0, 12, 24, 48, 72],
    timeline: [
      {
        stepHour: hour,
        cohorts: [
          { id: 'c1', name: '群体一', regionFocus: 'cn', sharePercent: 100, avgSentiment: 0.1, dominantNarrative: '关注', x: 50, y: 50 },
        ],
        syntheticPosts: [],
      },
    ],
    steps: [],
    brief: '实时总评',
    predictions: [],
  })

  it('shows the live run while running even when older history exists', () => {
    const old = run('old')
    const live = run('live', { status: 'running', doc: liveDoc(12) })
    expect(
      selectActiveSwarmRun({ running: true, runs: [old], selectedRunId: 'old', liveRun: live })?.id,
    ).toBe('live')
    expect(
      selectActiveSwarmRun({ running: true, runs: [], selectedRunId: '', liveRun: null }),
    ).toBeNull()
    expect(
      selectActiveSwarmRun({ running: true, runs: [old], selectedRunId: 'old', liveRun: null })?.id,
    ).toBe('old')
  })

  it('falls back to the live run after completion until persisted history catches up', () => {
    const live = run('new-run', { status: 'completed', doc: liveDoc(24) })
    expect(
      selectActiveSwarmRun({ running: false, runs: [], selectedRunId: 'new-run', liveRun: live })?.id,
    ).toBe('new-run')
    expect(
      selectActiveSwarmRun({ running: false, runs: [], selectedRunId: 'old', liveRun: live }),
    ).toBeNull()
  })

  it('resolves interview anchors to the latest real step not later than the requested hour', () => {
    const timeline = [0, 12, 24, 48, 72].map((hour) => ({
      stepHour: hour,
      cohorts: [],
      syntheticPosts: [],
    }))
    expect(resolveAnchorHour(timeline, 36)).toBe(24)
    expect(resolveAnchorHour(timeline, 64)).toBe(48)
    expect(resolveAnchorHour(timeline, 0)).toBe(0)
    expect(resolveAnchorHour(timeline, 72)).toBe(72)
    expect(resolveAnchorHour([], 30)).toBe(30)
  })

  it('accepts progress events only from the current topic and owned run', () => {
    const base = { eventTopicId: 'topic-a', eventRunId: 'run-1', clusterId: 'topic-a', running: true, liveRunId: '' }
    expect(shouldAcceptSwarmEvent(base)).toBe(true)
    expect(shouldAcceptSwarmEvent({ ...base, eventTopicId: 'topic-b' })).toBe(false)
    expect(shouldAcceptSwarmEvent({ ...base, eventTopicId: undefined })).toBe(false)
    expect(shouldAcceptSwarmEvent({ ...base, running: false, liveRunId: 'run-1' })).toBe(true)
    expect(shouldAcceptSwarmEvent({ ...base, running: false, liveRunId: 'run-other' })).toBe(false)
  })

  it('reads fork conditions from the persisted doc instead of UI state', () => {
    const digest = buildSwarmDigest({
      id: 'fork-1',
      model: 'qwen4',
      depth: 'standard',
      startedAt: '2026-12-15T00:00:00.000Z',
      tokensUsed: 800,
      usageEstimated: false,
      parentRunId: 'base-1',
      shockHour: 12,
      doc: {
        seed: {
          variables: [{ id: 'v1', label: '旧条件' }],
          cohorts: [{ name: '群体一', regionFocus: 'cn' }],
        },
        timeline: liveDoc(24).timeline,
        steps: [],
        brief: '分叉总评',
        predictions: [],
        fork: {
          conditions: ['独立云厂商测出尾延迟翻倍'],
          notes: ['竞品临时发布对标版本'],
        },
      },
    })
    expect(digest?.fork).toEqual({
      parentRunId: 'base-1',
      shockHour: 12,
      conditions: ['独立云厂商测出尾延迟翻倍', '突发事件：竞品临时发布对标版本'],
    })
  })
})

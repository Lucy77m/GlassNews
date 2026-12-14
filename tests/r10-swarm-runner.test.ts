import { createServer, type Server } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AddressInfo } from 'node:net'
import type { TopicCluster } from '../src/contracts/glassnews'

let currentTempDir = mkdtempSync(join(tmpdir(), 'glassnews-r10-runner-'))

vi.mock('electron', () => ({
  app: {
    getPath: () => currentTempDir,
    getVersion: () => '0.1.0-r10-test',
  },
  dialog: { showSaveDialog: vi.fn(), showOpenDialog: vi.fn() },
  safeStorage: {
    isEncryptionAvailable: () => false,
  },
  net: { fetch: (...args: unknown[]) => globalThis.fetch(args[0] as never, args[1] as never) },
}))

const CLUSTER: TopicCluster = {
  id: 'topic-swarm',
  headline: '开源推理框架并发压测引发争议',
  neutralSummary: '社区围绕并发尾延迟与成本说法出现分歧。',
  tags: ['推理', '开源'],
  heatIndex: 88,
  temperatureGapScore: 32,
  temperatureGapLabel: '中外关注点不同',
  sparkline24h: [1, 2, 3],
  cnStances: [
    {
      platform: 'zhihu',
      region: 'cn',
      sentimentScore: 0.12,
      heatShare: 42,
      stanceSummary: '国内更关心显存与部署成本',
      representativeQuotes: [{ text: '先看本地能不能跑', sourceId: 'src-1', url: 'https://example.org/1' }],
    },
  ],
  enStances: [
    {
      platform: 'hn',
      region: 'en',
      sentimentScore: -0.08,
      heatShare: 26,
      stanceSummary: '海外更关心单位 token 成本',
      representativeQuotes: [{ text: 'need independent benchmark', sourceId: 'src-2', url: 'https://example.org/2' }],
    },
  ],
  sources: [
    {
      id: 'src-1',
      platform: 'zhihu',
      region: 'cn',
      title: '国内开发者实测并发延迟',
      excerpt: '实测显示批处理增益有限。',
      url: 'https://example.org/1',
      publishedAt: '2026-12-14T10:00:00.000Z',
      engagementScore: 90,
      sentiment: 'mixed',
    },
    {
      id: 'src-2',
      platform: 'hn',
      region: 'en',
      title: 'Independent benchmark thread',
      excerpt: 'Numbers do not reproduce.',
      url: 'https://example.org/2',
      publishedAt: '2026-12-14T09:00:00.000Z',
      engagementScore: 70,
      sentiment: 'neutral',
    },
  ],
  hasDebate: true,
  hasSwarm: false,
  updatedAt: '2026-12-14T12:00:00.000Z',
}

vi.mock('../electron/backend/topic-store', () => ({
  getBackendTopicDetail: () => ({ cluster: CLUSTER, snapshots: [], changes: [] }),
}))

vi.mock('../electron/backend/debate-runner', () => ({
  listBackendDebateRuns: () => [
    {
      id: 'debate-1',
      topicId: 'topic-swarm',
      providerId: 'deepseek',
      providerKind: 'openai-compatible',
      model: 'deepseek-v4-pro',
      status: 'completed',
      startedAt: '2026-12-14T12:00:00.000Z',
      output: {
        messages: [],
        consensus: ['都认可需要独立复算'],
        coreDivergences: ['成本下降是否可持续'],
        branches72h: [
          {
            title: '第三方复算出现',
            probabilityRange: '40%-55%',
            triggerSignal: '出现独立复算帖',
            outcomeSummary: '争议收敛',
          },
        ],
      },
    },
  ],
}))

import { closeDatabase, migrateDatabase, getDatabase } from '../electron/backend/database'
import { runSwarm } from '../electron/backend/swarm-runner'
import { askSwarmInterview } from '../electron/backend/swarm-interview'
import {
  clearSwarmInterviews,
  deleteSwarmRun,
  finishSwarmRun,
  getSwarmRun,
  insertSwarmRun,
  listSwarmInterviews,
  listSwarmRuns,
  pruneSwarmHistory,
  SWARM_HISTORY_LIMIT,
} from '../electron/backend/swarm-store'

type MockState = {
  calls: string[]
  usage: { prompt: number; completion: number }
  badCitation: boolean
  badBrief: boolean
}

const state: MockState = {
  calls: [],
  usage: { prompt: 120, completion: 80 },
  badCitation: false,
  badBrief: false,
}
let server: Server
let baseUrl = ''

function seedPayload(): string {
  return JSON.stringify({
    cohorts: [
      { name: '工程内核派', regionFocus: 'cn', sharePercent: 30, avgSentiment: -0.15, dominantNarrative: '先看并发尾延迟' },
      { name: '应用开发者', regionFocus: 'cn', sharePercent: 26, avgSentiment: 0.35, dominantNarrative: '关心接入成本' },
      { name: '海外评测社区', regionFocus: 'en', sharePercent: 24, avgSentiment: -0.05, dominantNarrative: '对照基线复算' },
      { name: '泛讨论人群', regionFocus: 'global', sharePercent: 20, avgSentiment: 0.1, dominantNarrative: '等直观对比' },
    ],
    polarization: 46,
    anchorSummary: '起点观望偏谨慎',
    variables: [
      { label: '团队开源压测脚本', impactSummary: '技术疑虑下降' },
      { label: '独立云厂商测出尾延迟翻倍', impactSummary: '质疑占上风' },
    ],
    posts: [{ personaName: '阿澄', cohortName: '工程内核派', content: '先看 batch=1 的精度边界' }],
  })
}

function stepPayload(hour: number): string {
  const drift = hour / 100
  return JSON.stringify({
    cohorts: [
      { id: 'c1', sharePercent: 29, avgSentiment: -0.1 + drift, dominantNarrative: '复核并发数据' },
      { id: 'c2', sharePercent: 27, avgSentiment: 0.4 + drift, dominantNarrative: '关注接入成本' },
      { id: 'c3', sharePercent: 24, avgSentiment: -0.02 + drift, dominantNarrative: '对照基线' },
      { id: 'c4', sharePercent: 20, avgSentiment: 0.12 + drift, dominantNarrative: '等对比结论' },
    ],
    polarization: 40 + Math.round(hour / 4),
    maxDivergence: `+${hour}h 是否采信第三方复算`,
    summary: `+${hour}h 态势更新`,
    posts: [{ personaName: '阿澄', cohortId: 'c1', content: `+${hour}h 我仍先看实测` }],
  })
}

function briefPayload(): string {
  return JSON.stringify({
    executiveSummary: '主导群体仍是工程内核派，最大风险是成本说法无法复现。',
    predictions: [
      { claim: '48 小时内出现独立复算', checkCriteria: '出现 ≥1 篇第三方复算', confidence: '中' },
    ],
  })
}

function interviewPayload(): string {
  return JSON.stringify({
    answer:
      '我们这一群体此刻最担心的是尾延迟无法复现，会先等第三方复算结果再决定是否切换底座。',
    citedSourceIds: state.badCitation ? ['src-999'] : ['src-1'],
  })
}

beforeAll(async () => {
  server = createServer((request, response) => {
    let body = ''
    request.on('data', (chunk) => {
      body += chunk
    })
    request.on('end', () => {
      try {
        const parsed = JSON.parse(body) as { messages?: Array<{ content?: string }> }
        const prompt = parsed.messages?.[0]?.content ?? ''
        state.calls.push(prompt)
        const content = prompt.includes('模拟群体访谈')
          ? interviewPayload()
          : prompt.includes('Stage 3')
            ? state.badBrief
              ? JSON.stringify({ executiveSummary: '' })
              : briefPayload()
            : prompt.includes('Stage 2')
              ? stepPayload(Number(prompt.match(/\+(\d+)h）的群体状态/)?.[1] ?? 12))
              : seedPayload()
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(
          JSON.stringify({
            message: { content },
            prompt_eval_count: state.usage.prompt,
            eval_count: state.usage.completion,
          }),
        )
      } catch {
        response.writeHead(500, { 'content-type': 'application/json' })
        response.end('{"error":"bad request"}')
      }
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(async () => {
  closeDatabase()
  await new Promise<void>((resolve) => server.close(() => resolve()))
  rmSync(currentTempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
})

beforeEach(() => {
  state.calls = []
  state.usage = { prompt: 120, completion: 80 }
  state.badCitation = false
  state.badBrief = false
  closeDatabase()
  migrateDatabase(getDatabase())
})

const INPUT = {
  clusterId: 'topic-swarm',
  providerId: 'ollama-local',
  baseUrl: '',
  model: 'qwen4',
  kind: 'ollama' as const,
  depth: 'standard' as const,
}

describe('R10 Wave 1 · 推演运行器（本地回环实测）', () => {
  it('runs anchor → steps → brief and persists a complete run', async () => {
    const events: Array<{ kind: string; stepHour?: number; topicId?: string; seed?: unknown; anchors?: number[] }> = []
    const result = await runSwarm(
      { ...INPUT, baseUrl },
      {
        emit: (event) => {
          events.push({
            kind: event.kind,
            stepHour: event.stepHour,
            topicId: event.topicId,
            seed: event.seed,
            anchors: event.anchors,
          })
        },
      },
    )

    expect(result.ok).toBe(true)
    expect(result.status).toBe('completed')
    expect(result.doc?.timeline).toHaveLength(5)
    expect(result.doc?.timeline.map((step) => step.stepHour)).toEqual([0, 12, 24, 48, 72])
    for (const step of result.doc!.timeline) {
      const total = step.cohorts.reduce((sum, cohort) => sum + cohort.sharePercent, 0)
      expect(Math.round(total * 10) / 10).toBe(100)
    }
    expect(result.doc?.brief).toContain('主导群体')
    expect(result.doc?.predictions).toHaveLength(1)
    // 1 seed + 4 steps + 1 brief
    expect(state.calls).toHaveLength(6)
    // Debate 接力：Seed 提示里必须带入上一步研判的核心分歧
    expect(state.calls[0]).toContain('成本下降是否可持续')
    expect(state.calls[0]).toContain('出现独立复算帖')
    expect(result.tokensUsed).toBe(6 * 200)
    expect(result.usageEstimated).toBe(false)
    expect(events[0].kind).toBe('stage')
    expect(events.every((event) => event.topicId === 'topic-swarm')).toBe(true)
    const anchorEvent = events.find((event) => event.kind === 'step' && event.stepHour === 0)
    expect(anchorEvent?.seed).toBeTruthy()
    expect(anchorEvent?.anchors).toEqual([0, 12, 24, 48, 72])
    expect(events.some((event) => event.kind === 'step' && event.stepHour === 72)).toBe(true)
    expect(events[events.length - 1].kind).toBe('done')

    const stored = getSwarmRun(result.runId!)
    expect(stored?.status).toBe('completed')
    expect(stored?.tokensUsed).toBe(1200)
    expect(stored?.doc?.timeline).toHaveLength(5)
    expect(stored?.depth).toBe('standard')
  })

  it('inherits the parent base for forks and only pays for steps after the shock hour', async () => {
    const baseline = await runSwarm({ ...INPUT, baseUrl })
    state.calls = []
    const forked = await runSwarm(
      {
        ...INPUT,
        baseUrl,
        parentRunId: baseline.runId,
        shockHour: 12,
        variableIds: ['v1'],
        customNotes: ['监管临时约谈平台'],
      },
      {},
    )
    expect(forked.ok).toBe(true)
    expect(forked.doc?.timeline).toHaveLength(5)
    // 只跑 +12/+24/+48/+72 与总评；+0h 锚点零消耗继承
    expect(state.calls).toHaveLength(5)
    expect(state.calls[0]).not.toContain('Stage 1')
    expect(forked.doc?.timeline[0].cohorts[0].avgSentiment).toBeCloseTo(
      baseline.doc!.timeline[0].cohorts[0].avgSentiment,
      2,
    )
    expect(state.calls[0]).toContain('监管临时约谈平台')
    const stored = getSwarmRun(forked.runId!)
    expect(stored?.parentRunId).toBe(baseline.runId)
    expect(stored?.shockHour).toBe(12)
  })

  it('stops on abort and keeps completed steps on disk', async () => {
    const controller = new AbortController()
    const result = await runSwarm(
      { ...INPUT, baseUrl },
      {
        signal: controller.signal,
        emit: (event) => {
          if (event.kind === 'step' && event.stepHour === 0) controller.abort()
        },
      },
    )
    expect(result.ok).toBe(false)
    expect(result.status).toBe('aborted')
    expect(result.errorCode).toBe('aborted')
    expect(result.doc?.timeline).toHaveLength(1)
    expect(state.calls).toHaveLength(1)
    const stored = getSwarmRun(result.runId!)
    expect(stored?.status).toBe('aborted')
    expect(stored?.doc?.timeline).toHaveLength(1)
  })

  it('hard-stops at the real token budget while preserving earlier steps', async () => {
    state.usage = { prompt: 2600, completion: 400 }
    const result = await runSwarm({ ...INPUT, baseUrl }, { tokenBudget: 4000 })
    expect(result.ok).toBe(false)
    expect(result.status).toBe('aborted')
    expect(result.errorCode).toBe('budget_exhausted')
    expect(result.tokensUsed).toBe(3000)
    expect(result.doc?.timeline).toHaveLength(1)
    expect(state.calls).toHaveLength(1)
    const stored = getSwarmRun(result.runId!)
    expect(stored?.status).toBe('aborted')
    expect(stored?.errorCode).toBe('budget_exhausted')
    expect(stored?.doc?.timeline).toHaveLength(1)
  })

  it('forks at +0h without losing the inherited anchor', async () => {
    const baseline = await runSwarm({ ...INPUT, baseUrl })
    state.calls = []
    const forked = await runSwarm({
      ...INPUT,
      baseUrl,
      parentRunId: baseline.runId,
      shockHour: 0,
      variableIds: ['v2'],
    })
    expect(forked.ok).toBe(true)
    expect(forked.doc?.timeline).toHaveLength(5)
    expect(forked.doc?.timeline[0].cohorts.length).toBeGreaterThan(0)
    expect(forked.doc?.timeline[0].cohorts[0].avgSentiment).toBeCloseTo(
      baseline.doc!.timeline[0].cohorts[0].avgSentiment,
      2,
    )
    // +0h 锚步元信息必须随继承保留，且首步提示词使用基准锚点的真实极化度与分歧
    expect(forked.doc?.steps[0]).toEqual(baseline.doc?.steps[0])
    expect(state.calls[0]).toContain('极化度：46/100')
    expect(state.calls[0]).toContain('起点观望偏谨慎')
    // +0h 继承，其余 4 个锚点 + 总评
    expect(state.calls).toHaveLength(5)
    expect(forked.doc?.timeline.at(-1)?.cohorts.length).toBeGreaterThan(0)
  })

  it('persists fork conditions and custom notes into the run document', async () => {
    const baseline = await runSwarm({ ...INPUT, baseUrl })
    const forked = await runSwarm({
      ...INPUT,
      baseUrl,
      parentRunId: baseline.runId,
      shockHour: 0,
      variableIds: ['v2'],
      customNotes: ['竞品临时发布对标版本'],
    })
    expect(forked.ok).toBe(true)
    const stored = getSwarmRun(forked.runId!)
    expect(stored?.doc?.fork).toEqual({
      parentRunId: baseline.runId,
      shockHour: 0,
      variableIds: ['v2'],
      conditions: ['独立云厂商测出尾延迟翻倍'],
      notes: ['竞品临时发布对标版本'],
    })
  })

  it('locks fork depth to the parent run even when the request asks for another depth', async () => {
    const baseline = await runSwarm({ ...INPUT, baseUrl })
    state.calls = []
    const forked = await runSwarm({
      ...INPUT,
      baseUrl,
      depth: 'quick',
      parentRunId: baseline.runId,
      shockHour: 24,
      variableIds: ['v2'],
    })
    expect(forked.ok).toBe(true)
    expect(getSwarmRun(forked.runId!)?.depth).toBe('standard')
    expect(forked.doc?.anchors).toEqual([0, 12, 24, 48, 72])
    expect(forked.doc?.timeline.map((step) => step.stepHour)).toEqual([0, 12, 24, 48, 72])
    // 只跑 +24/+48/+72 与总评
    expect(state.calls).toHaveLength(4)
  })

  it('forks at +24h and reuses both +0h and +12h base steps', async () => {
    const baseline = await runSwarm({ ...INPUT, baseUrl })
    state.calls = []
    const forked = await runSwarm({
      ...INPUT,
      baseUrl,
      parentRunId: baseline.runId,
      shockHour: 24,
      variableIds: ['v2'],
      customNotes: ['竞品临时发布对标版本'],
    })
    expect(forked.ok).toBe(true)
    expect(forked.doc?.timeline.map((step) => step.stepHour)).toEqual([0, 12, 24, 48, 72])
    // 只跑 +24/+48/+72 与总评
    expect(state.calls).toHaveLength(4)
    expect(forked.doc?.timeline[1].cohorts[0].avgSentiment).toBeCloseTo(
      baseline.doc!.timeline[1].cohorts[0].avgSentiment,
      2,
    )
  })

  it('degrades summary failures into a completed run with a warning instead of dropping steps', async () => {
    state.badBrief = true
    const result = await runSwarm({ ...INPUT, baseUrl })
    expect(result.ok).toBe(true)
    expect(result.status).toBe('completed')
    expect(result.doc?.timeline).toHaveLength(5)
    expect(result.doc?.predictions).toEqual([])
    expect(result.doc?.summaryWarning).toContain('总评输出未通过校验')
    expect(result.doc?.brief).toContain('总评生成失败')
    const stored = getSwarmRun(result.runId!)
    expect(stored?.status).toBe('completed')
    expect(stored?.doc?.summaryWarning).toBeTruthy()
  })

  it('rejects invalid, running or cross-topic parent runs instead of silently running a baseline', async () => {
    const completed = await runSwarm({ ...INPUT, baseUrl })
    state.calls = []
    insertSwarmRun({
      id: 'run-foreign',
      topicId: 'topic-other',
      providerId: 'ollama-local',
      providerKind: 'ollama',
      model: 'qwen4',
      depth: 'standard',
      shockHour: 0,
      tokenBudget: 16000,
      startedAt: new Date().toISOString(),
    })
    getDatabase().prepare("UPDATE swarm_runs SET status = 'completed' WHERE id = 'run-foreign'").run()
    const foreign = await runSwarm({ ...INPUT, baseUrl, parentRunId: 'run-foreign' })
    expect(foreign.ok).toBe(false)
    expect(foreign.errorCode).toBe('parent_invalid')
    expect(foreign.error).toContain('不属于当前专题')

    insertSwarmRun({
      id: 'run-failed-parent',
      topicId: 'topic-swarm',
      providerId: 'ollama-local',
      providerKind: 'ollama',
      model: 'qwen4',
      depth: 'standard',
      shockHour: 0,
      tokenBudget: 16000,
      startedAt: new Date().toISOString(),
    })
    getDatabase().prepare("UPDATE swarm_runs SET status = 'failed' WHERE id = 'run-failed-parent'").run()
    const failed = await runSwarm({ ...INPUT, baseUrl, parentRunId: 'run-failed-parent' })
    expect(failed.ok).toBe(false)
    expect(failed.errorCode).toBe('parent_invalid')

    insertSwarmRun({
      id: 'run-busy-parent',
      topicId: 'topic-swarm',
      providerId: 'ollama-local',
      providerKind: 'ollama',
      model: 'qwen4',
      depth: 'standard',
      shockHour: 0,
      tokenBudget: 16000,
      startedAt: new Date().toISOString(),
    })
    const busy = await runSwarm({ ...INPUT, baseUrl, parentRunId: 'run-busy-parent' })
    expect(busy.ok).toBe(false)
    expect(busy.errorCode).toBe('run_in_progress')
    expect(state.calls).toHaveLength(0)
    expect(completed.ok).toBe(true)
  })

  it('deletes a run tree with all forks and interviews, refusing runs that are still active', async () => {
    const baseline = await runSwarm({ ...INPUT, baseUrl })
    const fork = await runSwarm({
      ...INPUT,
      baseUrl,
      parentRunId: baseline.runId,
      shockHour: 0,
      variableIds: ['v2'],
    })
    const nested = await runSwarm({
      ...INPUT,
      baseUrl,
      parentRunId: fork.runId,
      shockHour: 0,
      variableIds: ['v2'],
    })
    expect(nested.ok).toBe(true)
    await askSwarmInterview({
      clusterId: 'topic-swarm',
      runId: baseline.runId!,
      cohortId: 'c1',
      question: '你们最担心什么？',
      stepHour: 24,
      providerId: 'ollama-local',
      baseUrl,
      model: 'qwen4',
      kind: 'ollama',
    })
    expect(listSwarmInterviews(baseline.runId!)).toHaveLength(1)

    getDatabase().prepare("UPDATE swarm_runs SET status = 'running' WHERE id = ?").run(nested.runId!)
    expect(deleteSwarmRun(baseline.runId!)).toBe(false)
    expect(getSwarmRun(baseline.runId!)).not.toBeNull()
    getDatabase().prepare("UPDATE swarm_runs SET status = 'completed' WHERE id = ?").run(nested.runId!)

    expect(deleteSwarmRun(baseline.runId!)).toBe(true)
    expect(getSwarmRun(baseline.runId!)).toBeNull()
    expect(getSwarmRun(fork.runId!)).toBeNull()
    expect(getSwarmRun(nested.runId!)).toBeNull()
    expect(listSwarmInterviews(baseline.runId!)).toEqual([])
  })

  it('lists lightweight summaries with fork conditions while detail carries the full doc', async () => {
    // 运行器按 mock 议题固定写入 topic-swarm，先清空本文件累积的历史记录再断言数量。
    getDatabase().exec('DELETE FROM swarm_interviews; DELETE FROM swarm_runs')
    const baseline = await runSwarm({ ...INPUT, baseUrl })
    const forked = await runSwarm({
      ...INPUT,
      baseUrl,
      parentRunId: baseline.runId,
      shockHour: 0,
      variableIds: ['v2'],
      customNotes: ['竞品临时发布对标版本'],
    })
    const summaries = listSwarmRuns('topic-swarm', { includeDoc: false })
    const summary = summaries.find((run) => run.id === forked.runId)
    expect(summaries).toHaveLength(2)
    expect(summary?.doc).toBeUndefined()
    expect(summary?.fork).toEqual({
      parentRunId: baseline.runId,
      shockHour: 0,
      variableIds: ['v2'],
      conditions: ['独立云厂商测出尾延迟翻倍'],
      notes: ['竞品临时发布对标版本'],
    })
    const detail = getSwarmRun(forked.runId!)
    expect(detail?.doc?.timeline.length).toBeGreaterThan(0)
    expect(detail?.fork).toEqual(summary?.fork)
    // 默认列表保持完整记录，兼容内部/测试调用方
    expect(listSwarmRuns('topic-swarm')[0]?.doc?.timeline.length).toBeGreaterThan(0)
  })

  it('caps per-topic history by pruning oldest leaf runs and their interviews', () => {
    const topicId = 'topic-cap'
    const total = SWARM_HISTORY_LIMIT + 3
    for (let i = 0; i < total; i++) {
      const id = `run-cap-${String(i).padStart(3, '0')}`
      insertSwarmRun({
        id,
        topicId,
        providerId: 'ollama-local',
        providerKind: 'ollama',
        model: 'qwen4',
        depth: 'quick',
        shockHour: 0,
        tokenBudget: 16_000,
        startedAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
      })
      finishSwarmRun({ runId: id, status: 'completed', tokensUsed: 10, usageEstimated: false, durationMs: 1 })
    }
    const oldestId = 'run-cap-000'
    getDatabase()
      .prepare(
        `INSERT INTO swarm_interviews (
          id, run_id, cohort_id, cluster_id, question, answer, cited_source_ids_json,
          step_hour, model, created_at
        ) VALUES ('iv-cap', ?, 'c1', ?, '问题', '回答', '[]', 24, 'qwen4', ?)`,
      )
      .run(oldestId, topicId, new Date().toISOString())

    expect(pruneSwarmHistory(topicId)).toBe(3)
    const remaining = listSwarmRuns(topicId)
    expect(remaining).toHaveLength(SWARM_HISTORY_LIMIT)
    expect(remaining.map((run) => run.id)).not.toContain(oldestId)
    expect(remaining.map((run) => run.id)).toContain(`run-cap-${String(total - 1).padStart(3, '0')}`)
    expect(listSwarmInterviews(oldestId)).toHaveLength(0)
    // 未超上限再次调用不产生删除
    expect(pruneSwarmHistory(topicId)).toBe(0)
  })

  it('never prunes a parent run that still anchors a fork', () => {
    const topicId = 'topic-parent'
    insertSwarmRun({
      id: 'run-parent',
      topicId,
      providerId: 'ollama-local',
      providerKind: 'ollama',
      model: 'qwen4',
      depth: 'quick',
      shockHour: 0,
      tokenBudget: 16_000,
      startedAt: '2026-01-01T00:00:00.000Z',
    })
    finishSwarmRun({ runId: 'run-parent', status: 'completed', tokensUsed: 10, usageEstimated: false, durationMs: 1 })
    insertSwarmRun({
      id: 'run-child',
      topicId,
      providerId: 'ollama-local',
      providerKind: 'ollama',
      model: 'qwen4',
      depth: 'quick',
      parentRunId: 'run-parent',
      shockHour: 0,
      tokenBudget: 16_000,
      startedAt: '2026-01-01T01:00:00.000Z',
    })
    finishSwarmRun({ runId: 'run-child', status: 'completed', tokensUsed: 10, usageEstimated: false, durationMs: 1 })
    expect(pruneSwarmHistory(topicId, 1)).toBe(0)
    expect(listSwarmRuns(topicId)).toHaveLength(2)
  })

  it('rejects concurrent runs for the same topic', async () => {    const db = getDatabase()
    db.prepare(
      `INSERT INTO swarm_runs (id, topic_id, provider_id, provider_kind, model, status, depth,
        shock_hour, token_budget, tokens_used, usage_estimated, started_at)
       VALUES ('run-busy', 'topic-swarm', 'ollama-local', 'ollama', 'qwen4', 'running', 'standard', 0, 16000, 0, 0, ?)`,
    ).run(new Date().toISOString())
    const result = await runSwarm({ ...INPUT, baseUrl })
    expect(result.ok).toBe(false)
    expect(result.errorCode).toBe('run_in_progress')
    expect(state.calls).toHaveLength(0)
  })
})

describe('R10 Wave 1 · 模拟群体访谈（引用白名单 + 落盘）', () => {
  it('persists interviews per (run, cohort) and rejects out-of-topic citations', async () => {
    const run = await runSwarm({ ...INPUT, baseUrl })
    const runId = run.runId!

    const ok = await askSwarmInterview({
      clusterId: 'topic-swarm',
      runId,
      cohortId: 'c1',
      question: '你们最担心什么？',
      stepHour: 24,
      activeVariables: ['团队开源压测脚本'],
      providerId: 'ollama-local',
      baseUrl,
      model: 'qwen4',
      kind: 'ollama',
    })
    expect(ok.ok).toBe(true)
    expect(ok.citedSourceIds).toEqual(['src-1'])
    const rows = listSwarmInterviews(runId, 'c1')
    expect(rows).toHaveLength(1)
    expect(rows[0].answer).toContain('尾延迟')
    expect(rows[0].stepHour).toBe(24)
    expect(rows[0].tokenBudget).toBe(4000)
    expect(rows[0].tokensUsed).toBeGreaterThan(0)
    const rejected=await askSwarmInterview({clusterId:'topic-swarm',runId,cohortId:'c1',question:'预算测试',stepHour:24,
      providerId:'ollama-local',baseUrl,model:'qwen4',kind:'ollama'}, {tokenBudget:1})
    expect(rejected.errorCode).toBe('budget_exhausted')

    state.badCitation = true
    const bad = await askSwarmInterview({
      clusterId: 'topic-swarm',
      runId,
      cohortId: 'c1',
      question: '可以引用站外结论吗？',
      stepHour: 24,
      providerId: 'ollama-local',
      baseUrl,
      model: 'qwen4',
      kind: 'ollama',
    })
    expect(bad.ok).toBe(false)
    expect(bad.errorCode).toBe('invalid_citation')
    expect(listSwarmInterviews(runId, 'c1')).toHaveLength(1)

    expect(clearSwarmInterviews(runId, 'c1')).toBe(1)
    expect(listSwarmInterviews(runId, 'c1')).toHaveLength(0)
  })

  it('rejects interviews for runs without any produced step', async () => {
    const result = await askSwarmInterview({
      clusterId: 'topic-swarm',
      runId: 'missing-run',
      cohortId: 'c1',
      question: '在吗？',
      providerId: 'ollama-local',
      baseUrl,
      model: 'qwen4',
      kind: 'ollama',
    })
    expect(result.ok).toBe(false)
    expect(result.errorCode).toBe('topic_missing')
  })

  it('rejects interviews whose run belongs to another topic or is still running/failed', async () => {
    const run = await runSwarm({ ...INPUT, baseUrl })
    const mismatch = await askSwarmInterview({
      clusterId: 'topic-other',
      runId: run.runId!,
      cohortId: 'c1',
      question: '你们怎么看？',
      stepHour: 24,
      providerId: 'ollama-local',
      baseUrl,
      model: 'qwen4',
      kind: 'ollama',
    })
    expect(mismatch.ok).toBe(false)
    expect(mismatch.error).toContain('不匹配')

    getDatabase().prepare("UPDATE swarm_runs SET status = 'running' WHERE id = ?").run(run.runId!)
    const running = await askSwarmInterview({
      clusterId: 'topic-swarm',
      runId: run.runId!,
      cohortId: 'c1',
      question: '你们怎么看？',
      stepHour: 24,
      providerId: 'ollama-local',
      baseUrl,
      model: 'qwen4',
      kind: 'ollama',
    })
    expect(running.ok).toBe(false)
    expect(running.errorCode).toBe('run_in_progress')

    getDatabase().prepare("UPDATE swarm_runs SET status = 'failed' WHERE id = ?").run(run.runId!)
    const failed = await askSwarmInterview({
      clusterId: 'topic-swarm',
      runId: run.runId!,
      cohortId: 'c1',
      question: '你们怎么看？',
      stepHour: 24,
      providerId: 'ollama-local',
      baseUrl,
      model: 'qwen4',
      kind: 'ollama',
    })
    expect(failed.ok).toBe(false)
    expect(failed.errorCode).toBe('run_not_ready')
    expect(listSwarmInterviews(run.runId!)).toHaveLength(0)
  })
})

describe('R10 Wave 1 · 时间步快照解析辅助', () => {
  it('keeps synthetic posts marked as synthetic', async () => {
    const result = await runSwarm({ ...INPUT, baseUrl })
    const posts = (result.doc?.timeline ?? []).flatMap((snapshot) => snapshot.syntheticPosts)
    expect(posts.length).toBeGreaterThan(0)
    expect(posts.every((post) => post.isSynthetic === true)).toBe(true)
  })
})

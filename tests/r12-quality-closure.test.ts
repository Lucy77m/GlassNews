import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ root: '' }))
vi.mock('electron', () => ({
  app: {
    getPath: () => {
      if (!state.root) state.root = mkdtempSync(join(tmpdir(), 'gn-r12-closure-'))
      return state.root
    },
    getVersion: () => '0.1.0',
  },
  dialog: {},
  safeStorage: { isEncryptionAvailable: () => false },
}))

import { closeDatabase, getDatabase } from '../electron/backend/database'
import { saveSource, listBackendClusters } from '../electron/backend/topic-store'
import { syncBackendAdapter, syncBackendFeed } from '../electron/backend/sync-engine'
import { reclusterRecentTopics } from '../electron/backend/recluster'
import { captureBackendSource } from '../electron/backend/topic-store'
import { askSwarmInterview, listFailedInterviewUsage } from '../electron/backend/swarm-interview'
import type { SourceItem } from '../src/contracts/glassnews'
import type { BackendDebateRun } from '../src/contracts/backend'
import { mergeDebateRunsForTopic } from '../src/lib/debate-session'
import { submitStandaloneCapture } from '../src/lib/capture-standalone'

afterEach(() => {
  closeDatabase()
  if (state.root) {
    try {
      rmSync(state.root, { recursive: true, force: true, maxRetries: 3, retryDelay: 30 })
    } catch {
      // ignore windows file locks
    }
    state.root = ''
  }
})

afterAll(() => {
  closeDatabase()
})

const sampleSource = (overrides: Partial<SourceItem> = {}): SourceItem => ({
  id: 'r12-src-1',
  platform: 'rss',
  region: 'cn',
  title: 'R12 诚实更新统计样例',
  excerpt: '原始摘要',
  url: 'https://example.org/r12-honest-update',
  publishedAt: '2026-12-15T01:00:00.000Z',
  capturedAt: '2026-12-15T01:00:00.000Z',
  engagementScore: 50,
  sentiment: 'neutral',
  category: 'tech',
  networkTier: 'cn-direct',
  ...overrides,
})

function seedCompletedSwarmRun(clusterId: string, runId: string): void {
  const doc = {
    seed: {
      cohorts: [
        {
          id: 'c1',
          name: '谨慎观察者',
          regionFocus: 'cn',
          sharePercent: 100,
          avgSentiment: 0,
          dominantNarrative: '等待实证',
        },
      ],
      variables: [],
      anchorSummary: '锚点',
      anchorPolarization: 20,
      bilingual: { hasBoth: false, cnAvg: 0, enAvg: 0, gapScore: 0 },
    },
    anchors: [0],
    timeline: [
      {
        stepHour: 0,
        cohorts: [
          { id: 'c1', name: '谨慎观察者', sharePercent: 100, avgSentiment: 0, dominantNarrative: '等待实证', x: 0, y: 0 },
        ],
        syntheticPosts: [],
      },
    ],
    steps: [{ stepHour: 0, polarization: 20, maxDivergence: '证据不足', summary: '锚点摘要' }],
    brief: '摘要',
    predictions: [],
  }
  const now = new Date().toISOString()
  getDatabase()
    .prepare(
      `INSERT INTO swarm_runs (id, topic_id, provider_id, provider_kind, model, status, depth,
        shock_hour, token_budget, tokens_used, usage_estimated, started_at, completed_at, duration_ms, payload_json)
       VALUES (?, ?, 'p1', 'ollama', 'm', 'completed', 'standard', 0, 4000, 10, 0, ?, ?, 100, ?)`,
    )
    .run(runId, clusterId, now, now, JSON.stringify(doc))
}

describe('R12 Wave 1B: quality closure', () => {
  it('marks unchanged sources as not changed and counts RSS updates honestly', async () => {
    const first = saveSource(sampleSource(), {})
    expect(first).toMatchObject({ inserted: true, changed: false })
    const second = saveSource(sampleSource({ capturedAt: '2026-12-15T02:00:00.000Z' }), {})
    expect(second).toMatchObject({ inserted: false, changed: false })
    const changed = saveSource(sampleSource({ excerpt: '更新后的摘要' }), {})
    expect(changed).toMatchObject({ inserted: false, changed: true })

    const url = 'https://example.org/r12-feed.xml'
    const feed = (description: string) =>
      `<rss><item><title>R12 同步计数热点</title><link>https://example.org/r12-feed-item</link><description>${description}</description></item></rss>`
    const fetchImpl = async () => new Response(feed('第一版摘要'), { status: 200 })
    const imported = await syncBackendFeed(url, undefined, { fetchImpl, retries: 0, bypassCooldown: true })
    expect(imported).toMatchObject({ ok: true, imported: 1, updated: 0 })
    const unchanged = await syncBackendFeed(url, undefined, { fetchImpl, retries: 0, bypassCooldown: true })
    expect(unchanged).toMatchObject({ ok: true, imported: 0, updated: 0 })
    const changedFetch = async () => new Response(feed('第二版摘要变更'), { status: 200 })
    const changedSync = await syncBackendFeed(url, undefined, {
      fetchImpl: changedFetch,
      retries: 0,
      bypassCooldown: true,
    })
    expect(changedSync).toMatchObject({ ok: true, imported: 0, updated: 1 })

    const weiboFetch = async () =>
      new Response(
        JSON.stringify({
          data: {
            realtime: [
              { word: '新能源汽车出口创新高', num: 1850000, category: '财经', label_name: '热' },
            ],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } },
      )
    const adapterFirst = await syncBackendAdapter('weibo', {
      fetchImpl: weiboFetch,
      retries: 0,
      bypassCooldown: true,
    })
    expect(adapterFirst).toMatchObject({ ok: true, imported: 1, updated: 0 })
    const adapterRepeat = await syncBackendAdapter('weibo', {
      fetchImpl: weiboFetch,
      retries: 0,
      bypassCooldown: true,
    })
    expect(adapterRepeat).toMatchObject({ ok: true, imported: 0, updated: 0 })
  })

  it('orders backend clusters by heat index without pinning manual topics first', () => {
    const manual = saveSource(
      sampleSource({
        id: 'r12-manual-low', platform: 'manual', url: 'https://example.org/r12-manual-low',
        title: '手动导入的低热度专题', excerpt: '手动素材',
      }),
      { manual: true },
    )
    const hot = saveSource(
      sampleSource({
        id: 'r12-hot-high', platform: 'rss', url: 'https://example.org/r12-hot-high',
        title: '高热度的公开热点专题', excerpt: '公开热点',
      }),
      {},
    )
    const db = getDatabase()
    db.prepare('UPDATE topics SET heat_index = 10 WHERE id = ?').run(manual.topicId)
    db.prepare('UPDATE topics SET heat_index = 900 WHERE id = ?').run(hot.topicId)
    const ordered = listBackendClusters()
    expect(ordered.map((cluster) => cluster.id)).toEqual([hot.topicId, manual.topicId])
  })

  it('marks every persisted source field variant as changed', () => {
    const variants: Array<{ name: string; overrides: Partial<SourceItem>; rawPayload?: unknown }> = [
      { name: 'sourceLabel', overrides: { sourceLabel: '自定义来源标签' } },
      { name: 'cultureTags', overrides: { title: '电影票房新动态样例' } },
      { name: 'excerpt', overrides: { excerpt: '变更后的摘要内容' } },
      { name: 'engagementScore', overrides: { engagementScore: 51 } },
      { name: 'sourceRank', overrides: { sourceRank: 3 } },
      { name: 'heatRaw', overrides: { heatRaw: '120万' } },
      { name: 'category', overrides: { category: 'finance' } },
      { name: 'isAiRelated', overrides: { isAiRelated: true } },
      { name: 'aiTags', overrides: { aiTags: ['openai'] } },
      { name: 'networkTier', overrides: { networkTier: 'global' } },
      {
        name: 'publishedAt',
        overrides: { publishedAt: '2026-12-15T03:00:00.000Z' },
        rawPayload: { publishedAt: '2026-12-15T03:00:00.000Z' },
      },
    ]
    variants.forEach((variant, index) => {
      const base = sampleSource({
        id: `r12-field-${index}`,
        url: `https://example.org/r12-field-${index}`,
        title: `字段样例 ${index}`,
        excerpt: '基础摘要',
      })
      const raw = variant.rawPayload ?? {}
      expect(saveSource(base, raw), variant.name).toMatchObject({ inserted: true, changed: false })
      expect(saveSource({ ...base, ...variant.overrides }, raw).changed, variant.name).toBe(true)
    })
  })

  it('keeps derived metrics consistent after recluster while preserving protected rows', () => {
    const db = getDatabase()
    const now = new Date(Date.now() - 60 * 60_000).toISOString()
    const insertTopic = db.prepare(
      `INSERT INTO topics (id, headline, neutral_summary, tags_json, heat_index, temperature_gap_score,
        temperature_gap_label, sparkline_json, updated_at) VALUES (?, ?, '', '[]', 0, 0, '', '[]', ?)`,
    )
    const insertSource = db.prepare(
      `INSERT INTO sources (id, url, title, excerpt, platform, region, published_at, captured_at,
        sentiment, content_hash, raw_payload, category, is_ai_related)
       VALUES (?, ?, ?, ?, 'rss', 'cn', ?, ?, 'neutral', ?, '{}', ?, ?)`,
    )
    const title = '英伟达发布新一代 Blackwell 芯片'
    for (const id of ['merge-a', 'merge-b']) {
      insertTopic.run(id, title, now)
      insertSource.run(`src-${id}`, `https://example.org/${id}`, title, '同一事件报道', now, now, `h-${id}`, 'ai', 1)
      db.prepare('INSERT INTO topic_sources (topic_id, source_id) VALUES (?, ?)').run(id, `src-${id}`)
    }
    insertTopic.run('protected-topic', '受保护议题', now)
    insertSource.run('src-protected', 'https://example.org/protected', '受保护议题', '保留', now, now, 'h-protected', 'tech', 0)
    db.prepare('INSERT INTO topic_sources (topic_id, source_id) VALUES (?, ?)').run('protected-topic', 'src-protected')
    db.prepare('INSERT INTO workspace_state VALUES (1, ?, ?)').run(
      JSON.stringify({ trackings: { 'protected-topic': { status: 'watching' } } }),
      now,
    )
    const protectedBefore = db.prepare("SELECT * FROM topics WHERE id = 'protected-topic'").get()

    const result = reclusterRecentTopics({ windowHours: 72 })
    expect(result.ok).toBe(true)
    expect(db.prepare("SELECT * FROM topics WHERE id = 'protected-topic'").get()).toEqual(protectedBefore)

    const mergedTopicId = db.prepare("SELECT topic_id FROM topic_sources WHERE source_id = 'src-merge-a'").get()?.topic_id as string
    const mergedTopicB = db.prepare("SELECT topic_id FROM topic_sources WHERE source_id = 'src-merge-b'").get()?.topic_id as string
    expect(mergedTopicId).toBe(mergedTopicB)
    const mergedRow = db.prepare('SELECT * FROM topics WHERE id = ?').get(mergedTopicId)
    expect(Number(mergedRow?.heat_index)).toBeGreaterThan(0)
    expect(Number(mergedRow?.temperature_gap_score)).toBeGreaterThanOrEqual(0)
    expect(Number(mergedRow?.is_ai_related)).toBe(1)
    expect(String(mergedRow?.headline)).toContain('Blackwell')
    expect(String(mergedRow?.updated_at)).toBe(now)
    expect(Array.isArray(JSON.parse(String(mergedRow?.sparkline_json)))).toBe(true)
  })

  it('returns aborted on cancelled interviews and persists failed usage for readback', async () => {
    const captured = await captureBackendSource({ rawInput: '量子计算新进展专题', targetMode: 'new' })
    const clusterId = captured.cluster!.id
    const runId = 'run-r12-interview'
    seedCompletedSwarmRun(clusterId, runId)

    const controller = new AbortController()
    controller.abort()
    const aborted = await askSwarmInterview(
      {
        clusterId,
        runId,
        cohortId: 'c1',
        question: '你们当前最担心什么？',
        stepHour: 0,
        providerId: 'p1',
        baseUrl: 'http://127.0.0.1:9',
        model: 'm',
        kind: 'ollama',
      },
      { signal: controller.signal, tokenBudget: 4000 },
    )
    expect(aborted).toMatchObject({ ok: false, errorCode: 'aborted', error: '访谈已取消' })
    expect(listFailedInterviewUsage(runId, 'c1')).toHaveLength(0)

    const server: Server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          message: { content: 'not-json' },
          prompt_eval_count: 30,
          eval_count: 12,
        }),
      )
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    try {
      const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
      const invalid = await askSwarmInterview(
        {
          clusterId,
          runId,
          cohortId: 'c1',
          question: '你们会改变判断吗？',
          stepHour: 0,
          providerId: 'p1',
          baseUrl,
          model: 'm',
          kind: 'ollama',
        },
        { tokenBudget: 4000 },
      )
      expect(invalid).toMatchObject({
        ok: false,
        errorCode: 'invalid_json',
        tokensUsed: 42,
        usageEstimated: false,
      })
      const usage = listFailedInterviewUsage(runId, 'c1')
      expect(usage).toHaveLength(1)
      expect(usage[0]).toMatchObject({ runId, cohortId: 'c1', tokensUsed: 42, usageEstimated: false })
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })

  it('distinguishes loopback provider timeout from user cancellation without writing failed usage', async () => {
    const captured = await captureBackendSource({ rawInput: '访谈超时与取消专题', targetMode: 'new' })
    const clusterId = captured.cluster!.id
    const runId = 'run-r12-interview-timeout'
    seedCompletedSwarmRun(clusterId, runId)
    const input = {
      clusterId,
      runId,
      cohortId: 'c1',
      question: '如果证据继续不足，你们会怎样调整判断？',
      stepHour: 0,
      providerId: 'p1',
      model: 'm',
      kind: 'ollama' as const,
    }

    const hanging = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.write('{')
    })
    await new Promise<void>((resolve) => hanging.listen(0, '127.0.0.1', resolve))
    try {
      const baseUrl = `http://127.0.0.1:${(hanging.address() as AddressInfo).port}`
      const timedOut = await askSwarmInterview(
        { ...input, baseUrl },
        { tokenBudget: 4000, timeoutMs: 60 },
      )
      expect(timedOut).toMatchObject({
        ok: false,
        errorCode: 'provider_timeout',
        error: '模型请求超时',
      })
      expect(listFailedInterviewUsage(runId, 'c1')).toHaveLength(0)
    } finally {
      hanging.closeAllConnections?.()
      await new Promise<void>((resolve) => hanging.close(() => resolve()))
    }

    let markRequestSeen: () => void = () => {}
    const requestSeen = new Promise<void>((resolve) => { markRequestSeen = resolve })
    const slow = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.write('{')
      markRequestSeen()
    })
    await new Promise<void>((resolve) => slow.listen(0, '127.0.0.1', resolve))
    try {
      const baseUrl = `http://127.0.0.1:${(slow.address() as AddressInfo).port}`
      const controller = new AbortController()
      const pending = askSwarmInterview(
        { ...input, baseUrl },
        { tokenBudget: 4000, signal: controller.signal },
      )
      await requestSeen
      controller.abort()
      const cancelled = await pending
      expect(cancelled).toMatchObject({
        ok: false,
        errorCode: 'aborted',
        error: '访谈已取消',
      })
      expect(listFailedInterviewUsage(runId, 'c1')).toHaveLength(0)
    } finally {
      slow.closeAllConnections?.()
      await new Promise<void>((resolve) => slow.close(() => resolve()))
    }
  })

  it('keeps standalone capture input on backend failure and only notifies the main window after persistence succeeds', async () => {
    const submitCapture = vi.fn(async (_payload: unknown) => true)
    const capture = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: '本地数据库写入失败' })
      .mockResolvedValueOnce({
        ok: true,
        cluster: { id: 'topic-r12-saved' },
        source: { id: 'src-r12-saved' },
      })
    const payload = { action: 'save' as const, targetMode: 'new' as const, rawInput: '独立快捕失败重试样例' }
    const deps = { backend: { capture }, desktop: { submitCapture } }
    await expect(submitStandaloneCapture(payload, deps)).rejects.toThrow('本地数据库写入失败')
    expect(submitCapture).not.toHaveBeenCalled()

    await expect(submitStandaloneCapture(payload, deps)).resolves.toMatchObject({
      saved: { clusterId: 'topic-r12-saved', createdNew: true },
      notified: true,
    })
    expect(submitCapture).toHaveBeenCalledTimes(1)
    expect(submitCapture.mock.calls[0]?.[0]).toMatchObject({
      rawInput: '独立快捕失败重试样例',
      saved: { clusterId: 'topic-r12-saved', createdNew: true },
    })
  })

  it('merges debate runs per topic without dropping other topics after background completion', () => {
    const run = (id: string, topicId: string, startedAt: string): BackendDebateRun => ({
      id,
      topicId,
      providerId: 'p',
      providerKind: 'ollama',
      model: 'm',
      status: 'completed',
      startedAt,
    })
    const existing = [run('run-b', 'topic-b', '2026-12-15T10:00:00.000Z')]
    const merged = mergeDebateRunsForTopic(existing, 'topic-a', [
      run('run-a1', 'topic-a', '2026-12-15T09:00:00.000Z'),
      run('run-a2', 'topic-a', '2026-12-15T11:00:00.000Z'),
    ])
    expect(merged.map((item) => item.id)).toEqual(['run-a2', 'run-b', 'run-a1'])
  })
})

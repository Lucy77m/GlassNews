import { createElement, act } from 'react'
import { createRoot } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BackendChangeRecord, BackendDebateResult, BackendDebateRun, BackendSnapshotRecord } from '@/contracts/backend'
import type { SwarmCohortSnapshot, TopicCluster } from '@/contracts/glassnews'
import type { SwarmFailedInterviewUsage, SwarmInterviewRecord } from '@/contracts/swarm'
import { useBackendSync } from '@/app/hooks/useBackendSync'
import { useTopicHistory } from '@/app/hooks/useTopicHistory'
import { useDebateRunner } from '@/app/hooks/useDebateRunner'
import { QuickCaptureModal } from '@/components/modals/QuickCaptureModal'
import { InterviewDrawer } from '@/components/drawers/InterviewDrawer'
import { DualForkChart } from '@/views/swarm/DualForkChart'
import { createBrowserPlatformAdapter, resetPlatformAdapter, setPlatformAdapter } from '@/platform'
import { cloneDefaultSettings } from '@/settings/defaults'
import { fixtureSystemUiLocale } from './helpers/system-ui-locale'

let root: ReturnType<typeof createRoot> | undefined

function mount() {
  const { document, window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
  vi.stubGlobal('document', document)
  vi.stubGlobal('window', window)
  for (const key of [
    'HTMLElement', 'HTMLInputElement', 'HTMLTextAreaElement', 'HTMLButtonElement',
    'HTMLFieldSetElement', 'HTMLSelectElement', 'HTMLFormElement', 'SVGElement', 'Node',
  ]) {
    const ctor = (window as unknown as Record<string, unknown>)[key]
    if (ctor) vi.stubGlobal(key, ctor)
  }
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 0))
  vi.stubGlobal('cancelAnimationFrame', clearTimeout)
  const host = document.querySelector('#root') as HTMLElement
  root = createRoot(host)
  return { host, window }
}

function makeCluster(id: string, overrides: Partial<TopicCluster> = {}): TopicCluster {
  return {
    id,
    headline: `专题 ${id}`,
    neutralSummary: '摘要',
    tags: [],
    heatIndex: 100,
    temperatureGapScore: 0,
    temperatureGapLabel: '',
    sparkline: [],
    category: 'tech',
    cultureTags: [],
    updatedAt: '2026-12-15T00:00:00.000Z',
    sources: [
      {
        id: `src-${id}`,
        platform: 'rss',
        region: 'cn',
        title: `来源 ${id}`,
        excerpt: '摘要',
        url: `https://example.org/${id}`,
        publishedAt: '2026-12-15T00:00:00.000Z',
        engagementScore: 1,
        sentiment: 'neutral',
        networkTier: 'cn-direct',
      },
    ],
    cnStances: [],
    enStances: [],
    ...overrides,
  } as unknown as TopicCluster
}

function installBackend(overrides: Record<string, unknown>) {
  const adapter = createBrowserPlatformAdapter()
  setPlatformAdapter({
    ...adapter,
    backend: { ...adapter.backend, ...overrides },
  } as ReturnType<typeof createBrowserPlatformAdapter>)
}

async function flush() {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}
afterEach(async () => {
  if (root) await act(() => root?.unmount())
  root = undefined
  resetPlatformAdapter()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Phase 1: pagination, watchlist history and ensure-cluster semantics', () => {
  it('loads more pages, reports hasMore honestly, and keeps the window when settings identity changes', async () => {
    const total = 450
    const rowsFor = (limit: number) => Array.from({ length: Math.min(total, limit) }, (_, i) => makeCluster(`c-${i}`))
    const listClusters = vi.fn(async (page?: { offset: number; limit: number }) => rowsFor(page?.limit ?? 200))
    installBackend({
      listClusters,
      getSyncStatus: async () => [],
      listAdapterStatuses: async () => [],
      listFeeds: async () => [],
    })
    let latest: ReturnType<typeof useBackendSync> | undefined
    function Fixture({ settings }: { settings: ReturnType<typeof cloneDefaultSettings> }) {
      latest = useBackendSync({ settings, isCaptureWindow: false, view: 'realtime' })
      return null
    }

    const { host } = mount()
    const settings = cloneDefaultSettings()
    await act(async () => root!.render(createElement(Fixture, { settings })))
    await flush()

    expect(listClusters).toHaveBeenCalledTimes(1)
    expect(listClusters).toHaveBeenLastCalledWith({ offset: 0, limit: 200 })
    expect(latest!.backendClusters).toHaveLength(200)
    expect(latest!.hasMoreClusters).toBe(true)
    expect(latest!.clustersRevision).toBe(1)

    await act(async () => {
      expect(await latest!.loadMoreBackendClusters()).toBe(true)
    })
    expect(listClusters).toHaveBeenLastCalledWith({ offset: 0, limit: 400 })
    expect(latest!.backendClusters).toHaveLength(400)
    expect(latest!.hasMoreClusters).toBe(true)
    expect(latest!.clustersRevision).toBe(2)

    await act(async () => {
      expect(await latest!.loadMoreBackendClusters()).toBe(true)
    })
    expect(listClusters).toHaveBeenLastCalledWith({ offset: 0, limit: 600 })
    expect(latest!.backendClusters).toHaveLength(450)
    expect(latest!.hasMoreClusters).toBe(false)

    await act(async () => {
      expect(await latest!.loadMoreBackendClusters()).toBe(false)
    })
    expect(listClusters).toHaveBeenLastCalledWith({ offset: 0, limit: 800 })
    expect(latest!.backendClusters).toHaveLength(450)

    const callsBeforeSettingsChange = listClusters.mock.calls.length
    const nextSettings = cloneDefaultSettings()
    nextSettings.sources.mutedKeywords = ['新屏蔽词']
    await act(async () => root!.render(createElement(Fixture, { settings: nextSettings })))
    await flush()
    expect(listClusters.mock.calls.length).toBe(callsBeforeSettingsChange)
    expect(latest!.backendClusters).toHaveLength(450)
    expect(host).toBeTruthy()
  })

  it('distinguishes ensure-cluster added/already/filtered/missing statuses', async () => {
    const details = new Map<string, TopicCluster>([
      ['visible', makeCluster('visible')],
      ['muted', makeCluster('muted', { headline: '疫苗相关专题' })],
      ['overseas', makeCluster('overseas', {
        sources: [{
          id: 'src-overseas', platform: 'rss', region: 'en', title: 'Overseas', excerpt: 'x',
          url: 'https://example.org/overseas', publishedAt: '2026-12-15T00:00:00.000Z',
          engagementScore: 1, sentiment: 'neutral', networkTier: 'global',
        }],
      })],
    ])
    const getTopicDetail = vi.fn(async (id: string) => {
      const cluster = details.get(id)
      return cluster ? { cluster, snapshots: [], changes: [] } : null
    })
    installBackend({
      listClusters: async () => [makeCluster('seed')],
      getSyncStatus: async () => [],
      listAdapterStatuses: async () => [],
      listFeeds: async () => [],
      getTopicDetail,
    })
    let latest: ReturnType<typeof useBackendSync> | undefined
    function Fixture({ settings }: { settings: ReturnType<typeof cloneDefaultSettings> }) {
      latest = useBackendSync({ settings, isCaptureWindow: false, view: 'realtime' })
      return null
    }
    mount()
    const settings = cloneDefaultSettings()
    settings.sources.networkMode = 'cn-direct'
    settings.sources.mutedKeywords = ['疫苗']
    await act(async () => root!.render(createElement(Fixture, { settings })))
    await flush()

    await act(async () => {
      expect(await latest!.ensureBackendCluster('visible')).toBe('added')
    })
    await act(async () => {
      expect(await latest!.ensureBackendCluster('visible')).toBe('already')
    })
    await act(async () => {
      expect(await latest!.ensureBackendCluster('muted')).toBe('filtered')
    })
    await act(async () => {
      expect(await latest!.ensureBackendCluster('overseas')).toBe('filtered')
    })
    await act(async () => {
      expect(await latest!.ensureBackendCluster('missing')).toBe('missing')
    })
    expect(latest!.backendClusters.some((item) => item.id === 'visible')).toBe(true)
    expect(latest!.backendClusters.some((item) => item.id === 'muted')).toBe(false)
    expect(latest!.backendClusters.some((item) => item.id === 'overseas')).toBe(false)
  })

  it('batch-loads watchlist history once, clears empty selections and refetches on sync revision', async () => {
    const change = { id: 'ch-1', topicId: 'a', summary: '变化', createdAt: '2026-12-15T00:00:00.000Z' } as BackendChangeRecord
    const snapshot = { id: 'snap-1', topicId: 'x', createdAt: '2026-12-15T00:00:00.000Z' } as BackendSnapshotRecord
    const listChanges = vi.fn(async (topicId?: string | string[]) => {
      if (topicId === 'x') return [change]
      return [change]
    })
    const listSnapshots = vi.fn(async () => [snapshot])
    installBackend({ listChanges, listSnapshots })

    let latest: ReturnType<typeof useTopicHistory> | undefined
    function Fixture(props: { id?: string; watchlist: boolean; watchedTopicIds?: string[]; revision?: number }) {
      latest = useTopicHistory(props.id, props.watchlist, props.watchedTopicIds ?? [], props.revision ?? 0)
      return null
    }
    mount()
    await act(async () => root!.render(createElement(Fixture, {
      watchlist: true, watchedTopicIds: ['b', 'a'], revision: 1,
    })))
    await flush()
    expect(listChanges).toHaveBeenCalledTimes(1)
    expect(listChanges).toHaveBeenLastCalledWith(['a', 'b'])
    expect(listSnapshots).not.toHaveBeenCalled()
    expect(latest!.backendChanges).toHaveLength(1)

    await act(async () => root!.render(createElement(Fixture, {
      watchlist: true, watchedTopicIds: [], revision: 1,
    })))
    await flush()
    expect(listChanges).toHaveBeenCalledTimes(1)
    expect(latest!.backendChanges).toEqual([])
    expect(latest!.backendSnapshots).toEqual([])

    await act(async () => root!.render(createElement(Fixture, {
      watchlist: true, watchedTopicIds: ['c'], revision: 2,
    })))
    await flush()
    expect(listChanges).toHaveBeenCalledTimes(2)
    expect(listChanges).toHaveBeenLastCalledWith(['c'])

    await act(async () => root!.render(createElement(Fixture, {
      id: 'x', watchlist: false, revision: 2,
    })))
    await flush()
    expect(listChanges).toHaveBeenLastCalledWith('x')
    expect(listSnapshots).toHaveBeenLastCalledWith('x')
    expect(latest!.backendSnapshots).toHaveLength(1)
  })
})

describe('Phase 2: regressions', () => {
  it('merges background debate completion per topic after switching topics', async () => {
    const runB: BackendDebateRun = {
      id: 'run-b', topicId: 'topic-b', providerId: 'p', providerKind: 'ollama',
      model: 'm', status: 'completed', startedAt: '2026-12-15T10:00:00.000Z',
    }
    const runA: BackendDebateRun = {
      id: 'run-a', topicId: 'topic-a', providerId: 'p', providerKind: 'ollama',
      model: 'm', status: 'completed', startedAt: '2026-12-15T11:00:00.000Z',
    }
    let resolveRun!: (value: BackendDebateResult) => void
    let aCalls = 0
    const listDebateRuns = vi.fn(async (topicId?: string) => {
      if (topicId === 'topic-a') {
        aCalls += 1
        return aCalls === 1 ? [] : [runA]
      }
      return [runB]
    })
    const runDebate = vi.fn(() => new Promise<BackendDebateResult>((resolve) => { resolveRun = resolve }))
    installBackend({ listDebateRuns, runDebate })

    let latest: ReturnType<typeof useDebateRunner> | undefined
    function Fixture({ cluster }: { cluster: TopicCluster }) {
      latest = useDebateRunner({ settings: cloneDefaultSettings(), activeCluster: cluster })
      return null
    }
    mount()
    const clusterA = makeCluster('topic-a')
    const clusterB = makeCluster('topic-b')
    await act(async () => root!.render(createElement(Fixture, { cluster: clusterA })))
    await flush()
    expect(latest!.backendDebateRuns.map((run) => run.id)).toEqual(['run-b'])

    let pending: Promise<void> | undefined
    await act(async () => {
      pending = latest!.runActiveDebate()
    })
    expect(latest!.debateRunning).toBe(true)

    // 切到专题 B 后，A 的后台研判才完成：结果只能增量合并，不得吞掉 B 的历史。
    await act(async () => root!.render(createElement(Fixture, { cluster: clusterB })))
    await flush()
    await act(async () => {
      resolveRun({
        ok: true,
        clusterId: 'topic-a',
        runId: 'run-a',
        modelUsed: 'm',
        durationMs: 10,
        output: {
          messages: [{ observerRole: 'insider', observerName: '内部', stanceTag: '建设', content: '判断', citedSourceIds: [], round: 1 }],
          consensus: [],
          coreDivergences: [],
          branches72h: [],
        },
      })
      await pending
    })
    expect(latest!.backendDebateRuns.map((run) => run.id)).toEqual(['run-a', 'run-b'])
    expect(latest!.debateRunning).toBe(false)
  })

  it('keeps clipboard copy failures handled in the article toolbar', async () => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    const toolbar = readFileSync(resolve(__dirname, '..', 'src/components/reader/ArticleToolbar.tsx'), 'utf8')
    expect(toolbar).toMatch(/writeText\(built\.markdown\)[\s\S]*?\.then\(\(\) => onToast\?\.\(t\('common\.markdownNoteCopied'\), 'success'\)\)[\s\S]*?\.catch\(\(\) => onToast\?\.\(t\('modals\.copyFailedPleaseCheckClipboard'\), 'error'\)\)/)
  })

  it('keeps quick-capture input and inline error when submission fails, then clears on success', async () => {
    fixtureSystemUiLocale('zh-CN')
    const onSubmit = vi.fn()
      .mockRejectedValueOnce(new Error('本地数据库写入失败'))
      .mockResolvedValueOnce(undefined)
    const { host, window } = mount()
    await act(async () => root!.render(createElement(QuickCaptureModal, {
      clusters: [],
      defaultClusterId: '',
      onClose: vi.fn(),
      onSubmit,
    })))
    const textarea = host.querySelector('textarea') as HTMLTextAreaElement
    expect(textarea).toBeTruthy()
    const demoButton = Array.from(host.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('填入演示占位链接'),
    ) as HTMLButtonElement
    expect(demoButton).toBeTruthy()
    await act(async () => {
      demoButton.dispatchEvent(new window.Event('click', { bubbles: true }))
      await Promise.resolve()
    })
    expect(textarea.value).toBe('https://demo.invalid/demo-source')
    const saveButton = Array.from(host.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('存入稍后读'),
    ) as HTMLButtonElement
    expect(saveButton).toBeTruthy()
    expect(saveButton.disabled).toBe(false)
    await act(async () => {
      saveButton.dispatchEvent(new window.Event('click', { bubbles: true }))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(textarea.value).toBe('https://demo.invalid/demo-source')
    const alert = host.querySelector('[role="alert"]')
    expect(alert?.textContent).toContain('本地数据库写入失败')
    expect(alert?.textContent).toContain('输入已保留')

    await act(async () => {
      saveButton.dispatchEvent(new window.Event('click', { bubbles: true }))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(onSubmit).toHaveBeenCalledTimes(2)
    expect(textarea.value).toBe('')
    expect(host.querySelector('[role="alert"]')).toBeNull()
  })

  it('shows interview usage/failed usage and holds cancel state until the request settles', async () => {
    fixtureSystemUiLocale('zh-CN')
    const cluster = makeCluster('topic-i')
    const cohort = {
      id: 'c1', name: '谨慎观察者', sharePercent: 100, avgSentiment: 0.12,
      dominantNarrative: '等待实证', x: 0, y: 0,
    }
    const record: SwarmInterviewRecord = {
      id: 'i1', runId: 'run-1', cohortId: 'c1', clusterId: cluster.id,
      question: '你们担心什么？', answer: '担心证据不足', citedSourceIds: [],
      stepHour: 24, model: 'qwen4', createdAt: '2026-12-15T00:00:00.000Z',
      tokenBudget: 4000, tokensUsed: 42, usageEstimated: false,
    }
    const failed: SwarmFailedInterviewUsage = {
      id: 'f1', runId: 'run-1', cohortId: 'c1', tokensUsed: 30,
      usageEstimated: false, tokenBudget: 4000, createdAt: '2026-12-15T00:00:00.000Z',
    }
    let resolveAsk!: (value: Awaited<ReturnType<ReturnType<typeof createBrowserPlatformAdapter>['swarm']['ask']>>) => void
    const ask = vi.fn((input: { previewOnly?: boolean }) => {
      if (input.previewOnly) return Promise.resolve({ ok: true, promptEstimate: 123 })
      return new Promise<{ ok: boolean; error?: string; errorCode?: string }>((resolve) => { resolveAsk = resolve })
    })
    const abortInterview = vi.fn(async () => true)
    const adapter = createBrowserPlatformAdapter()
    setPlatformAdapter({
      ...adapter,
      swarm: {
        ...adapter.swarm,
        ask: ask as unknown as typeof adapter.swarm.ask,
        abortInterview,
        listInterviews: async () => [record],
        listFailedInterviewUsage: async () => [failed],
        clearInterviews: async () => true,
      },
    } as ReturnType<typeof createBrowserPlatformAdapter>)

    const { host, window } = mount()
    await act(async () => root!.render(createElement(InterviewDrawer, {
      cluster,
      cohort: cohort as unknown as SwarmCohortSnapshot['cohorts'][number],
      stepHour: 24,
      runId: 'run-1',
      onClose: vi.fn(),
    })))
    await flush()
    expect(host.textContent).toContain('实际 42/4000 tokens')
    expect(host.textContent).toContain('已记录 1 次失败/越界请求，共消耗 30 tokens')

    const quickQuestion = Array.from(host.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('你们此刻最担心的是什么？'),
    ) as HTMLButtonElement
    expect(quickQuestion).toBeTruthy()
    await act(async () => {
      quickQuestion.dispatchEvent(new window.Event('click', { bubbles: true }))
      await Promise.resolve()
    })
    expect(host.textContent).toContain('正在以该群体视角生成回答…')

    const cancelButton = Array.from(host.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('取消访谈'),
    ) as HTMLButtonElement
    expect(cancelButton).toBeTruthy()
    await act(async () => {
      cancelButton.dispatchEvent(new window.Event('click', { bubbles: true }))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(abortInterview).toHaveBeenCalledWith('run-1', 'c1')
    expect(host.textContent).toContain('正在取消访谈…')

    await act(async () => {
      resolveAsk({ ok: false, error: '访谈已取消', errorCode: 'aborted' })
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(host.textContent).toContain('访谈已取消')
    expect(host.textContent).not.toContain('正在取消访谈…')
    expect(host.textContent).not.toContain('正在以该群体视角生成回答…')
  })

  it('handles blank-area clicks and keyboard selection on dual-fork chart', async () => {
    fixtureSystemUiLocale('zh-CN')
    const cohortFor = (sentiment: number): SwarmCohortSnapshot => ({
      stepHour: 0,
      cohorts: [{ id: 'c1', name: '群体', sharePercent: 100, avgSentiment: sentiment, dominantNarrative: 'n', x: 0, y: 0 }],
      syntheticPosts: [],
    })
    const baseline = [0, 24, 48, 72].map((hour) => ({ ...cohortFor(hour / 100), stepHour: hour }))
    const onSelectHour = vi.fn()
    const { host, window } = mount()
    await act(async () => root!.render(createElement(DualForkChart, {
      baseline,
      currentHour: 24,
      onSelectHour,
    })))
    const svg = host.querySelector('svg') as SVGSVGElement
    expect(svg).toBeTruthy()
    const blank = svg.querySelector('rect[role="button"]') as SVGRectElement
    expect(blank).toBeTruthy()

    await act(async () => {
      blank.dispatchEvent(new window.Event('click', { bubbles: true }))
    })
    expect(onSelectHour).not.toHaveBeenCalled()

    const container = host.querySelector('div.w-full') as HTMLDivElement
    container.getBoundingClientRect = () => ({ left: 0, top: 0, width: 580, height: 186, right: 580, bottom: 186, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
    const move = new window.Event('pointermove', { bubbles: true })
    Object.defineProperty(move, 'clientX', { value: 225 })
    await act(async () => {
      container.dispatchEvent(move)
      await Promise.resolve()
    })
    expect(host.textContent).toContain('预览 +24h')

    await act(async () => {
      blank.dispatchEvent(new window.Event('click', { bubbles: true }))
    })
    expect(onSelectHour).toHaveBeenLastCalledWith(24)

    const nodes = Array.from(svg.querySelectorAll('g[role="button"]')) as SVGGElement[]
    expect(nodes.length).toBeGreaterThan(0)
    const firstNode = nodes[0]
    const enter = new window.Event('keydown', { bubbles: true })
    Object.defineProperty(enter, 'key', { value: 'Enter' })
    await act(async () => {
      firstNode.dispatchEvent(enter)
    })
    expect(onSelectHour).toHaveBeenCalledTimes(2)
    expect(onSelectHour).toHaveBeenLastCalledWith(0)

    const space = new window.Event('keydown', { bubbles: true })
    Object.defineProperty(space, 'key', { value: ' ' })
    await act(async () => {
      firstNode.dispatchEvent(space)
    })
    expect(onSelectHour).toHaveBeenCalledTimes(3)
    expect(onSelectHour).toHaveBeenLastCalledWith(0)

    const other = new window.Event('keydown', { bubbles: true })
    Object.defineProperty(other, 'key', { value: 'Escape' })
    await act(async () => {
      firstNode.dispatchEvent(other)
    })
    expect(onSelectHour).toHaveBeenCalledTimes(3)
  })
})

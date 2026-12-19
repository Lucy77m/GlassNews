import { readModuleSource } from './module-source'
import { readdirSync, readFileSync } from 'node:fs'
import { extractSharedPublicUrl } from '../src/mobile/native/share-target-bridge'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { capsules, clusters, debates, swarms } from '@/data/mock'
import { computeRegionMetrics } from '@/lib/cluster-metrics'
import { computeCalibration } from '@/lib/calibration'
import { computeDueAtFromPreset, resolveReviewBucket, sortCapsulesByUrgency } from '@/lib/review-queue'
import { buildReviewMarkdown, buildCapsuleMarkdown } from '@/lib/export-markdown'
import { computeForkedSwarm } from '@/lib/swarm-engine'
import { createSerializedSave } from '@/lib/serialized-save'
import { awaitRequest } from '@/lib/abortable-request'
import { createBrowserPlatformAdapter } from '@/platform'
import { createWorkspaceFromSeeds, sanitizeWorkspace } from '@/lib/workspace-store'

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

function readByokSectionSources(root: string): string {
  const sectionDir = resolve(root, 'src/components/settings/sections')
  const byokDir = resolve(sectionDir, 'byok')
  return [
    readFileSync(resolve(sectionDir, 'ByokSection.tsx'), 'utf8'),
    ...readdirSync(byokDir).map((name) => readFileSync(resolve(byokDir, name), 'utf8')),
  ].join('\n')
}

describe('frontend reliability regressions', () => {
  it('keeps the recovery panel inside AppShell with all three recovery actions', () => {
    const root = resolve(__dirname, '..')
    const app = readFileSync(resolve(root, 'src/app/App.tsx'), 'utf8')

    // No early bare <ContentState> return for recovery: that stripped the frameless
    // titlebar and <WindowControls /> and left users with a dead end.
    const earlyRecoveryReturn = app.match(/if \(persistence\.recovery\)\s*\{\s*return <ContentState/)
    expect(earlyRecoveryReturn).toBeNull()

    const router = readFileSync(resolve(root, 'src/app/components/ActiveViewRouter.tsx'), 'utf8')
    const recovery = readFileSync(resolve(root, 'src/app/components/WorkspaceRecoveryView.tsx'), 'utf8')
    const workspace = readFileSync(resolve(root, 'src/app/hooks/useDesktopWorkspace.ts'), 'utf8')
    expect(app).toMatch(/<AppShell[\s\S]*?<ActiveViewRouter[\s\S]*?<\/AppShell>/)
    expect(router).toContain('<WorkspaceRecoveryView')
    expect(router).toContain('onReset={props.handleBackupAndReset}')
    expect(recovery).toContain("t('common.exportDiagnosticReport')")
    expect(recovery).toContain("t('common.backupAndReset')")
    expect(recovery).toContain("t('common.reload')")
    expect(workspace).toContain('resetWorkspaceStore')

    // Both entry points and the main view have an ErrorBoundary fallback.
    const main = readFileSync(resolve(root, 'src/main.tsx'), 'utf8')
    const mobileMain = readFileSync(resolve(root, 'src/mobile/main.tsx'), 'utf8')
    const errorBoundary = readFileSync(resolve(root, 'src/components/common/ErrorBoundary.tsx'), 'utf8')
    expect(main).toContain('<ErrorBoundary')
    expect(mobileMain).toContain('<ErrorBoundary')
    expect(errorBoundary).toContain("tr('common.reloadApp')")
    expect(errorBoundary).toContain('closeWindow')
    expect(errorBoundary).toContain('<details')
  })

  it('keeps measured extreme shares and exposes absent statistics', () => {
    const cluster = clusters[0]
    const skewed = computeRegionMetrics({ ...cluster, cnStances: [{ ...cluster.cnStances[0], heatShare: 99 }], enStances: [{ ...cluster.enStances[0], heatShare: 1 }] })
    expect(skewed.cnSharePct).toBe(99)
    expect(skewed.enSharePct).toBe(1)
    const absent = computeRegionMetrics({ ...cluster, cnStances: [], enStances: [], sources: [] })
    expect(absent.cnSharePct).toBeNull()
    expect(absent.cnAvgSentiment).toBeNull()
    expect(absent.leadCnQuote).toBeNull()
  })

  it('accepts quotes only when the source exists in the same topic', () => {
    const cluster = { ...clusters[0], sources: [] }
    expect(computeRegionMetrics(cluster).leadCnQuote).toBeNull()
    expect(computeRegionMetrics(cluster).leadEnQuote).toBeNull()
  })

  it('exports current materials while analysis is absent or belongs to another topic', () => {
    for (const debate of [undefined, debates[1]]) {
      const markdown = buildReviewMarkdown(clusters[0], debate)
      expect(markdown).toContain('当前议题尚无研判结果')
      expect(markdown).toContain(clusters[0].sources[0].title)
      expect(markdown).not.toContain(debates[1].verdict.consensus[0])
    }
  })

  it('uses actual confidence means with correct boundaries and missing-score exclusion', () => {
    const values = [0, 49, 50, 64, 65, 74, 75, 100, undefined, NaN, 101, -1]
    const result = computeCalibration(values.map((confidenceScore, index) => ({ ...capsules[0], id: String(index), confidenceScore, status: 'verified_true' })))
    expect(result.buckets.map((bucket) => bucket.count)).toEqual([2, 2, 2, 2])
    expect(result.buckets.map((bucket) => bucket.nominal)).toEqual([24.5, 57, 69.5, 87.5])
    expect(result.excludedCount).toBe(4)
  })

  it('separates malformed dates and sorts ties deterministically', () => {
    const now = new Date('2026-12-13T03:00:00Z')
    const broken = { ...capsules[0], id: 'broken', dueAt: 'invalid' }
    const valid = { ...capsules[0], dueAt: '2026-12-14T00:00:00Z' }
    expect(resolveReviewBucket(broken, now)).toBe('invalid_date')
    expect(sortCapsulesByUrgency([broken, { ...valid, id: 'b' }, { ...valid, id: 'a' }], now).map((item) => item.id)).toEqual(['a', 'b', 'broken'])
    expect(() => computeDueAtFromPreset('custom', now, '')).toThrow('有效的到期时间')
  })

  it('does not bucket already-verified capsules with a malformed dueAt as invalid_date', () => {
    const now = new Date('2026-12-13T03:00:00Z')
    for (const status of ['verified_true', 'verified_partial', 'verified_reversed', 'verified_unclear'] as const) {
      const settled = { ...capsules[0], status, dueAt: 'not-a-date' }
      expect(resolveReviewBucket(settled, now)).not.toBe('invalid_date')
    }
  })

  it('escapes YAML scalars and blockquotes multi-line summaries without dangling tags', () => {
    const tricky = {
      ...clusters[0],
      headline: '标题 "引号" 与: 冒号',
      neutralSummary: '第一行\n第二行\n第三行',
      tags: [],
    }
    const md = buildReviewMarkdown(tricky, undefined)
    // title scalar is JSON-quoted; embedded quotes are escaped, not raw.
    expect(md).toContain(`title: ${JSON.stringify(tricky.headline)}`)
    // Every summary line is prefixed with "> ".
    expect(md).toContain('> 第一行\n> 第二行\n> 第三行')
    // Empty custom tags do not leave a dangling "  - " entry.
    expect(md).not.toMatch(/  - \n/)
  })

  it('keeps commas inside evidence URLs (split on newlines only)', () => {
    const root = resolve(__dirname, '..')
    const ledger = readFileSync(resolve(root, 'src/views/ledger/LedgerView.tsx'), 'utf8')
    expect(ledger).not.toMatch(/\.split\(\/\[\\r\\n,，\]\+\/\)/)
    expect(ledger).toMatch(/\.split\(\/\[\\r\\n\]\+\/\)/)
  })

  it('applies all custom simulation notes and deduplicates repeated notes', () => {
    const notes = ['公开实测通过', '项目延期风险']
    const result = computeForkedSwarm(swarms[0], [], notes)
    expect(result.executiveBrief).toContain(notes[0])
    expect(result.executiveBrief).toContain(notes[1])
    expect(result.forkedTimeline).not.toEqual(computeForkedSwarm(swarms[0], [], notes[1]).forkedTimeline)
    expect(result).toEqual(computeForkedSwarm(swarms[0], [], [...notes, notes[0]]))
  })

  it('preserves malformed browser storage bytes on read failure', async () => {
    const raw = '{broken'
    const removeItem = vi.fn()
    vi.stubGlobal('localStorage', { getItem: () => raw, removeItem })
    await expect(createBrowserPlatformAdapter().workspace.load()).rejects.toThrow()
    expect(removeItem).not.toHaveBeenCalled()
  })

  it('preserves empty arrays and rejects unsafe runtime overrides', () => {
    const empty = createWorkspaceFromSeeds([], [])
    expect(sanitizeWorkspace(empty).capsules).toEqual([])
    expect(() => sanitizeWorkspace({ ...empty, clusterOverrides: { any: { sources: null } } })).toThrow('结构损坏')
  })

  it('serializes slow writes and coalesces pending snapshots', async () => {
    vi.useFakeTimers()
    let release: () => void = () => {}
    const write = vi.fn<(value: number) => Promise<void>>().mockImplementationOnce(() => new Promise<void>((resolve) => { release = resolve })).mockResolvedValue(undefined)
    const save = createSerializedSave(write, vi.fn())
    save.schedule(1)
    await vi.advanceTimersByTimeAsync(150)
    save.schedule(2)
    save.schedule(3)
    await vi.advanceTimersByTimeAsync(150)
    expect(write.mock.calls).toEqual([[1]])
    release()
    await vi.advanceTimersByTimeAsync(0)
    expect(write.mock.calls).toEqual([[1], [3]])
  })

  it('retains the latest failed snapshot for retry', async () => {
    vi.useFakeTimers()
    const write = vi.fn<(value: number) => Promise<void>>().mockRejectedValueOnce(new Error('disk full')).mockResolvedValue(undefined)
    const report = vi.fn()
    const save = createSerializedSave(write, report)
    save.schedule(7)
    await vi.advanceTimersByTimeAsync(150)
    expect(report).toHaveBeenLastCalledWith('error', 'disk full')
    save.retry()
    await vi.advanceTimersByTimeAsync(0)
    expect(write.mock.calls).toEqual([[7], [7]])
    expect(report).toHaveBeenLastCalledWith('saved')
  })

  it('discards queued writes before a reset', async () => {
    vi.useFakeTimers()
    const write = vi.fn<(value: number) => Promise<void>>().mockResolvedValue(undefined)
    const save = createSerializedSave(write, vi.fn())
    save.schedule(1)
    await save.discardPending()
    await vi.runAllTimersAsync()
    expect(write).not.toHaveBeenCalled()
  })

  it('never forges source URLs for plain-text captures', () => {
    // Desktop workspace actions
    const wsActions = readFileSync(resolve(__dirname, '..', 'src/lib/workspace-actions.ts'), 'utf8')
    expect(wsActions).not.toContain("'https://glassnews.local/manual'")
    // Mobile custom RSS channel action never forges manual URLs
    const mobileChannels = readFileSync(resolve(__dirname, '..', 'src/mobile/views/MobileChannelsTab.tsx'), 'utf8')
    expect(mobileChannels).not.toContain("'https://glassnews.local/manual'")
    // A1 replaced the old mobile-actions capture path with the Android share bridge.
    // Check the actual boundary: plain text must not gain an invented URL.
    expect(extractSharedPublicUrl('A note without a source URL')).toBeNull()
    expect(extractSharedPublicUrl('Read https://example.test/shared for details')).toBe('https://example.test/shared')
    // Quick-capture sample link is a clearly-marked placeholder, not a real-looking example.com link
    const quickCapture = readModuleSource('src/components/modals/QuickCaptureModal.tsx')
    expect(quickCapture).not.toContain('example.com/signals')
    expect(quickCapture).toContain('demo.invalid')
  })

  it('renders explicit demo markers and empty chart states instead of fabricated data', () => {
    const root = resolve(__dirname, '..')
    const swarm = readFileSync(resolve(root, 'src/views/swarm/SwarmView.tsx'), 'utf8')
    expect(swarm).not.toMatch(/预计消耗上限|预计消耗不超过/)
    // R10 起推演走真实模型，不得再出现「未调用模型」的演示口径，但必须保留合成内容标识。
    expect(swarm).not.toContain('未调用模型')
    expect(swarm).toContain("t('aiDesk.simulationDeductionUnrealSpeech')")
    expect(swarm).toContain("t('aiDesk.conditionalForkingSinceH'")

    const debate = readFileSync(resolve(root, 'src/views/debate/DebateView.tsx'), 'utf8')
    expect(debate).toContain("t('aiDesk.simulationDemonstration')")
    expect(debate).not.toContain("observerName: '风险审视'")

    const sparkline = readFileSync(resolve(root, 'src/components/charts/AreaSparkline.tsx'), 'utf8')
    expect(sparkline).not.toMatch(/values\.length\s*>=\s*2\s*\?\s*values\s*:/)
    expect(sparkline).toContain('values.length < 2')

    const calibration = readFileSync(resolve(root, 'src/views/ledger/CalibrationDiagram.tsx'), 'utf8')
    expect(calibration).toContain('activeBuckets.length > 0')
  })

  it('cancels requests immediately and ignores later resolutions', async () => {
    const controller = new AbortController()
    let release: (value: number) => void = () => {}
    const pending = awaitRequest(new Promise<number>((resolve) => { release = resolve }), controller.signal)
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    release(10)
  })

  it('times out requests without leaving an unhandled rejection', async () => {
    vi.useFakeTimers()
    const pending = awaitRequest(new Promise(() => {}), undefined, 50)
    const result = expect(pending).rejects.toThrow('超时')
    await vi.advanceTimersByTimeAsync(50)
    await result
  })

  it('edits BYOK baseUrl through a blur-committed draft instead of writing on every keystroke', () => {
    const root = resolve(__dirname, '..')
    const byok = readByokSectionSources(root)

    // 输入半截 URL 不得直接落库（曾导致服务商被误删/地址被截断）。
    expect(byok).toContain('baseUrlDraftById')
    expect(byok).toContain('const commitBaseUrlDraft')
    expect(byok).toContain('onBlur={() => commitBaseUrlDraft(provider)}')
    expect(byok).toContain('baseUrlDraftById[provider.id] ?? provider.baseUrl')
    expect(byok).not.toMatch(/onChange=\{\(e\) =>[\s\S]{0,240}?patchProvider\(provider\.id, \{ baseUrl/)

    // 校验失败必须 role="alert"，且错误态不得在输入时静默吞掉服务商。
    expect(byok).toContain('role="alert"')
    expect(byok).toContain("t('settings.theInterfaceAddressMustStart')")
  })

  it('keys probe/save busy state per provider so one IPC failure cannot wedge the buttons', () => {
    const root = resolve(__dirname, '..')
    const byok = readByokSectionSources(root)

    // 单锁 probeBusyId 会让任一 provider 的调用卡死全部按钮；必须按 id 记录。
    expect(byok).toContain('probeBusyById')
    expect(byok).not.toMatch(/probeBusyId\b(?!\w*:)/)
    expect(byok.match(/finally \{/g)?.length).toBeGreaterThanOrEqual(4)
    expect(byok).toContain('savingKeyProviderId')
    expect(byok).toContain('savingDeepLKey')
    // 空密钥不得静默保存。
    expect(byok).toContain("t('settings.pleasePasteTheApiKey')")
    expect(byok).toContain("t('settings.pleasePasteTheDeeplAuth')")
    // 删除服务商与清除密钥必须 await 后才提示成功。
    expect(byok).toMatch(/await removeProviderCredential\(/)
  })

  it('scopes overlay crashes to a local ErrorBoundary instead of killing the shell', () => {
    const root = resolve(__dirname, '..')
    const app = readFileSync(resolve(root, 'src/app/components/WorkspaceModals.tsx'), 'utf8')
    const boundary = readFileSync(resolve(root, 'src/components/common/ErrorBoundary.tsx'), 'utf8')

    expect(app).toContain("scope={t('common.floatingWindow')}")
    expect(app).toContain('layout="overlay"')
    expect(boundary).toContain("layout?: 'inline' | 'overlay'")
    // 浮层兜底必须脱离流式布局，否则会被 fixed 浮层容器裁掉。
    expect(boundary).toContain('fixed inset-0 z-[70]')
  })

  it('guards debate re-entry, drops stale responses and merges runs per topic', () => {
    const root = resolve(__dirname, '..')
    const app = readFileSync(resolve(root, 'src/app/hooks/useDebateRunner.ts'), 'utf8')

    expect(app).toContain('debateInFlightRef')
    expect(app).toContain('debateRequestSeqRef')
    expect(app).toContain('mergeBackendDebateRuns')
    expect(app).toContain('mergeDebateRunsForTopic')
    // 单专题查询结果绝不能整表覆盖全局运行历史。
    expect(app).not.toMatch(/setBackendDebateRuns\(await/)
    const session = readFileSync(resolve(root, 'src/lib/debate-session.ts'), 'utf8')
    expect(session).toMatch(/filter\(\(run\) => run\.topicId !== topicId\)/)
    // 切换专题必须清空过期错误。
    expect(app).toMatch(/\}, \[activeCluster\?\.id, mergeBackendDebateRuns\]\)/)
  })

  it('escapes YAML special characters in capsule markdown and keeps comma URLs intact', () => {
    const base = capsules[0]
    const tricky = {
      ...base,
      clusterHeadline: '标题 "引号" 与: 冒号',
      checkCriteria: '第一行\n第二行',
      confidenceLabel: '置信度: 未评估',
      evidenceUrls: ['https://example.test/a?x=1,y=2&z=3'],
    }
    const md = buildCapsuleMarkdown(tricky)

    // 所有标量字段都必须 JSON 引号包裹，冒号/引号/换行不会破坏 frontmatter。
    expect(md).toContain(`title: ${JSON.stringify(`预测记录 · ${tricky.clusterHeadline}`)}`)
    expect(md).toContain(`confidence: ${JSON.stringify(tricky.confidenceLabel)}`)
    expect(md).toMatch(/^status: ".+"$/m)
    expect(md).toMatch(/^origin: ".+"$/m)
    expect(md).toMatch(/^model: ".+"$/m)

    // 含逗号的 URL 不得被截断，也不得被额外包裹引号。
    expect(md).toContain('- https://example.test/a?x=1,y=2&z=3')
    expect(md).not.toContain('https://example.test/a?x=1\n')
  })
})

import { act, createElement as h, type ComponentProps, type ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DebateSession, PredictionCapsule } from '@/contracts/glassnews'
import type { BackendSwarmRun } from '@/contracts/swarm'
import type { AiDeskView } from '@/views/ai-desk/AiDeskView'
import { debates } from '@/data/mock/debates'
import { createBrowserPlatformAdapter, setPlatformAdapter } from '@/platform'
import { NOW, dispatch, installDom, makeCluster, required, typeInto } from './support/desktop-shell'

vi.mock('@/components/dossier/AddToDossierButton', () => ({ AddToDossierButton: () => null }))
vi.mock('@/components/liquid-glass', () => ({
  GlassButton: ({ children, onClick }: { children: ReactNode; onClick?: () => void }) => h('button', { type: 'button', onClick }, children),
  GlassCounter: ({ value }: { value: number }) => h('span', null, value),
  GlassSlideToConfirm: ({ children }: { children: ReactNode }) => h('div', null, children),
  GlassTabs: () => h('div', { 'data-glass-tabs': '' }),
}))

type DeskProps = ComponentProps<typeof AiDeskView>
let host: HTMLElement
let root: Root
let createRoot: typeof import('react-dom/client').createRoot
const noop = () => {}
const idle = async () => {}
const topic = makeCluster('topic-a', '城市轨道资料更新', 80)
const other = makeCluster('topic-b', '图书馆延长开放时间', 60)

const capsule = (id: string, extra: Partial<PredictionCapsule> = {}): PredictionCapsule => ({
  id, clusterId: topic.id, clusterHeadline: topic.headline, originMode: 'debate', claim: '预测 ' + id, checkCriteria: '核验 ' + id,
  confidenceLabel: '中', createdAt: NOW, dueAt: '2027-01-0' + id, status: 'pending', ...extra,
})
const swarmRun: BackendSwarmRun = {
  id: 'run-1', topicId: topic.id, providerId: 'p', providerKind: 'ollama', model: 'local-model', status: 'completed', depth: 'quick',
  shockHour: 0, tokenBudget: 4000, tokensUsed: 900, usageEstimated: false, startedAt: NOW,
  doc: {
    seed: { cohorts: [], variables: [], anchorSummary: '', anchorPolarization: 0, bilingual: { hasBoth: false, cnAvg: 0, enAvg: 0, gapScore: 0 } },
    timeline: [{ stepHour: 0, cohorts: [], syntheticPosts: [] }, { stepHour: 72, cohorts: [], syntheticPosts: [] }],
    anchors: [0, 72], brief: '', predictions: [],
  } as unknown as BackendSwarmRun['doc'],
}
const runner = (runs: BackendSwarmRun[] = []): DeskProps['swarmRunner'] => ({
  runs, forks: [], activeRun: runs[0] ?? null, baselineRun: runs[0] ?? null, selectedRunId: runs[0]?.id ?? '', running: false, stageLabel: '',
  depth: 'quick', slot: { ready: false, providerId: '', model: '', kind: 'ollama', baseUrl: '' }, tokensUsed: 0, tokenBudget: 4000,
  usageEstimated: false, setDepth: noop, selectRun: noop, startBaseline: idle, startFork: idle, abort: idle, removeRun: idle, reload: idle,
} as DeskProps['swarmRunner'])
const props = (extra: Partial<DeskProps> = {}): DeskProps => ({
  tab: 'debate', capsules: [], clusters: [topic, other], ledgerCapsules: [], activeCluster: topic, ledgerClusters: [topic, other],
  ledgerQueueFilter: 'all', ledgerQueueToken: 0, showDueBanner: false, debateRuns: [], debateRunning: false, hasAiProvider: true,
  swarmStepHour: 6, swarmBacktest: [], swarmRunner: runner(), onOpenSwarm: noop, onSwarmInterview: noop, onApplySuggestedSwarmModel: noop,
  onOpenModelSettings: noop, onGoRealtime: noop, onExpandRightRail: noop, onSelectCluster: noop, onResetDomain: noop, onSaveCapsule: noop,
  onRunDebate: noop, onRestoreDebateRun: noop, onMuteReminders7d: noop, onVerifyCapsule: noop, onSnoozeCapsule: noop, onResumeCapsule: noop,
  onDeleteCapsule: noop, onCorrectDueDate: noop, onToast: noop, ...extra,
})
const session = (isDemo: boolean): DebateSession => ({ ...debates[0], id: 'run-x', clusterId: topic.id, isDemo })

const button = (name: string | RegExp, parent: ParentNode = host) => {
  const found = Array.from(parent.querySelectorAll<HTMLButtonElement>('button')).find((node) => {
    const text = (node.getAttribute('aria-label') ?? node.textContent ?? '').trim()
    return typeof name === 'string' ? text === name : name.test(text)
  })
  if (!found) throw new Error('Missing button: ' + name)
  return found
}
const field = (label: RegExp, parent: ParentNode = host) => {
  const found = Array.from(parent.querySelectorAll<HTMLLabelElement>('label')).find((node) => label.test(node.textContent ?? ''))
  if (!found) throw new Error('Missing field: ' + label)
  return required<HTMLTextAreaElement>('#' + found.getAttribute('for')!.replace(/:/g, '\\:'), parent)
}
/** React hands the first text of a new text area over as its default value, which linkedom does not show as the value. */
const typed = (control: HTMLTextAreaElement) => control.value || control.defaultValue
const errorOf = (control: Element) => (control.getAttribute('aria-describedby') ?? '').split(' ')
  .map((id) => document.getElementById(id)).find((node) => node?.getAttribute('role') === 'alert')?.textContent
const rail = () => required('[data-workspace-rail]', host)
const render = async (extra: Partial<DeskProps> = {}) => {
  const { AiDeskView: Desk } = await import('@/views/ai-desk/AiDeskView')
  const { ConfirmDialogHost } = await import('@/components/common/ConfirmDialogHost')
  await act(async () => { root.render(h('div', null, h(Desk, props(extra)), h(ConfirmDialogHost))) })
}

beforeEach(async () => {
  host = installDom().host
  createRoot = (await import('react-dom/client')).createRoot
  root = createRoot(host)
  setPlatformAdapter(createBrowserPlatformAdapter())
})
afterEach(async () => {
  await act(() => root.unmount())
  vi.unstubAllGlobals()
})

describe('R31 W4 AI desk without content', () => {
  it.each([
    ['debate without a topic', { tab: 'debate', activeCluster: null }],
    ['debate that has not run', { tab: 'debate' }],
    ['simulation without a topic', { tab: 'swarm', activeCluster: null }],
    ['simulation that has not run', { tab: 'swarm' }],
    ['review without any record', { tab: 'ledger' }],
  ] as Array<[string, Partial<DeskProps>]>)('%s gives the page to the main column and offers a next step', async (_name, extra) => {
    await render(extra)
    expect(rail().getAttribute('aria-hidden')).toBe('true')
    expect(rail().textContent).toBe('')
    const main = required('[data-workspace-main]', host)
    expect(main.querySelector('.gn-content-state[data-kind="empty"]')).not.toBeNull()
    expect(main.querySelectorAll('button').length).toBeGreaterThan(0)
    expect(main.querySelector('.gn-sheet .gn-sheet')).toBeNull()
  })

  it.each([
    ['debate', { tab: 'debate' }],
    ['simulation', { tab: 'swarm' }],
  ] as Array<[string, Partial<DeskProps>]>)('says that earlier %s runs could not be read instead of showing none', async (_name, extra) => {
    const reload = vi.fn()
    await render({ ...extra, onReloadDebateRuns: reload, swarmRunner: { ...runner(), historyFailed: true, reload: async () => { reload() } } })
    const failure = required('.gn-content-state[data-kind="error"]', host)
    expect(failure.textContent).toMatch(/没能读取以前的/)
    expect(host.textContent).not.toMatch(/还没有这条议题的推演记录|该议题暂无研判内容/)
    await dispatch('click', button('重试', failure))
    expect(reload).toHaveBeenCalledOnce()
  })

  it('reads the earlier runs again after a failed read', async () => {
    const adapter = createBrowserPlatformAdapter()
    let broken = true
    const answer = async () => { if (broken) throw new Error('locked'); return [] }
    setPlatformAdapter({ ...adapter, backend: { ...adapter.backend, listDebateRuns: answer }, swarm: { ...adapter.swarm, listRuns: answer } })
    const { useDebateRunner } = await import('@/app/hooks/useDebateRunner')
    const { useSwarmRunner } = await import('@/app/hooks/useSwarmRunner')
    const { cloneDefaultSettings } = await import('@/settings/constants')
    const settings = cloneDefaultSettings()
    let debate!: ReturnType<typeof useDebateRunner>
    let swarm!: ReturnType<typeof useSwarmRunner>
    const Probe = () => {
      debate = useDebateRunner({ settings, activeCluster: topic })
      swarm = useSwarmRunner({ cluster: topic, settings, credentials: {} } as Parameters<typeof useSwarmRunner>[0])
      return null
    }
    await act(async () => { root.render(h(Probe)) })
    expect(debate.retryDebateHistory).toBeTypeOf('function')
    expect(swarm.historyFailed).toBe(true)
    broken = false
    await act(async () => { debate.retryDebateHistory!(); await swarm.reload() })
    expect(debate.retryDebateHistory).toBeUndefined()
    expect(swarm.historyFailed).toBe(false)
  })

  it('hides the switch for a side column that does not exist', async () => {
    const { aiDeskHasRail } = await import('@/views/ai-desk/ai-desk-rail')
    const base = { tab: 'debate' as const, clusters: [topic], cluster: topic, debate: session(false), swarmRun: null, recordCount: 0 }
    expect(aiDeskHasRail(base)).toBe(true)
    expect(aiDeskHasRail({ ...base, debate: undefined })).toBe(false)
    expect(aiDeskHasRail({ ...base, cluster: other })).toBe(false)
    expect(aiDeskHasRail({ ...base, clusters: [] })).toBe(false)
    expect(aiDeskHasRail({ ...base, tab: 'swarm' })).toBe(false)
    expect(aiDeskHasRail({ ...base, tab: 'swarm', swarmRun })).toBe(true)
    expect(aiDeskHasRail({ ...base, tab: 'ledger' })).toBe(false)
    expect(aiDeskHasRail({ ...base, tab: 'ledger', recordCount: 1 })).toBe(true)
  })
})

describe('R31 W4 debate', () => {
  it('offers the scripted follow-up only on demonstration results', async () => {
    await render({ activeDebate: session(true) })
    expect(host.querySelector('input[aria-label="输入追问内容"]')).not.toBeNull()
    await render({ activeDebate: session(false) })
    expect(host.querySelector('input[aria-label="输入追问内容"]')).toBeNull()
    expect(host.textContent).not.toContain('演示追问')
  })

  it('says why a run failed next to the result it kept, with a way to go on', async () => {
    const onRunDebate = vi.fn()
    await render({ activeDebate: session(false), debateError: '服务返回 503', onRunDebate })
    const alert = required('.gn-state-line .gn-content-state[data-kind="error"]', host)
    expect(alert.textContent).toContain('服务返回 503')
    await dispatch('click', button('重试', alert))
    expect(onRunDebate).toHaveBeenCalledOnce()
  })
})

describe('R31 W4 simulation', () => {
  it('asks inside the app before deleting a run', async () => {
    const removeRun = vi.fn(idle)
    const native = vi.fn()
    vi.stubGlobal('confirm', native)
    Object.assign(window, { confirm: native })
    await render({ tab: 'swarm', swarmRunner: { ...runner([swarmRun]), removeRun } })
    await dispatch('click', button('删除当前推演记录'))
    expect(native).not.toHaveBeenCalled()
    const dialog = required('[role="alertdialog"]')
    expect(dialog.textContent).toContain(topic.headline)
    expect(removeRun).not.toHaveBeenCalled()
    await dispatch('click', button('删除', dialog))
    expect(removeRun).toHaveBeenCalledExactlyOnceWith('run-1')
  })

  it('explains a repeated event at the field itself', async () => {
    await render({ tab: 'swarm', swarmRunner: runner([swarmRun]) })
    const input = () => required<HTMLInputElement>('input[aria-label="输入自定义突发事件"]', host)
    await typeInto(input(), '停运')
    await dispatch('click', button('添加'))
    await typeInto(input(), '停运')
    await dispatch('click', button('添加'))
    expect(input().getAttribute('aria-invalid')).toBe('true')
    expect(errorOf(input())).toBeTruthy()
  })
})

describe('R31 W4 forecast review form', () => {
  const records = [capsule('1'), capsule('2')]
  const open = async (extra: Partial<DeskProps> = {}) => {
    await render({ tab: 'ledger', ledgerCapsules: records, ...extra })
    await dispatch('click', button('核验结果'))
  }

  it('shows an empty note and a bad link where they were typed', async () => {
    const onVerifyCapsule = vi.fn()
    await open({ onVerifyCapsule })
    await dispatch('click', button('提交核验'))
    expect(field(/复盘说明/).getAttribute('aria-invalid')).toBe('true')
    expect(errorOf(field(/复盘说明/))).toBeTruthy()
    expect(field(/参考证据链接/).getAttribute('aria-invalid')).toBeNull()
    await typeInto(field(/复盘说明/), '依据公开公告')
    expect(field(/复盘说明/).getAttribute('aria-invalid')).toBeNull()
    await typeInto(field(/参考证据链接/), 'example.org/no-scheme')
    await dispatch('click', button('提交核验'))
    expect(errorOf(field(/参考证据链接/))).toContain('example.org/no-scheme')
    expect(onVerifyCapsule).not.toHaveBeenCalled()
    await typeInto(field(/参考证据链接/), 'https://example.org/a?x=1,2')
    await dispatch('click', button('提交核验'))
    expect(onVerifyCapsule).toHaveBeenCalledExactlyOnceWith('1', {
      status: 'verified_true', verificationNote: '依据公开公告', evidenceUrls: ['https://example.org/a?x=1,2'], missedVariables: [],
    })
  })

  it('keeps typed text when another record is opened and asks before throwing it away', async () => {
    await open()
    await typeInto(field(/复盘说明/), '写到一半')
    await dispatch('click', button(/预测 2/))
    expect(host.textContent).not.toContain('写到一半')
    await dispatch('click', button(/预测 1/))
    expect(typed(field(/复盘说明/))).toBe('写到一半')
    await dispatch('click', button('取消'))
    await dispatch('click', button('取消', required('[role="alertdialog"]')))
    expect(typed(field(/复盘说明/))).toBe('写到一半')
    await dispatch('click', button('取消'))
    await dispatch('click', button('放弃修改', required('[role="alertdialog"]')))
    expect(host.querySelector('textarea')).toBeNull()
  })

  it('tells an empty filter apart from an empty notebook', async () => {
    await render({ tab: 'ledger', ledgerCapsules: records })
    await dispatch('click', button(/已核验/))
    const state = required('[data-workspace-main] .gn-content-state', host)
    await dispatch('click', button('查看全部预测记录', state))
    expect(host.querySelectorAll('[data-ledger-record]')).toHaveLength(2)
  })
})

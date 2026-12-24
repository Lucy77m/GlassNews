import { act, createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FrontPageEntry, FrontPageOverview } from '@/contracts/front-page'
import type { TopicCluster } from '@/contracts/glassnews'
import { dispatch, installDom, makeCluster, mountDesktop, NOW, required } from './support/desktop-shell'

vi.mock('@/components/liquid-glass/controls/glass/useGlassCanvas', () => ({
  useGlassCanvas: () => ({ canvasRef: null, invalidate: () => {}, stats: () => ({}) }),
}))

const SUMMARY = '两家研究机构公布了联合测试的完整数据，低温环境下的容量保持率比上一代高出一成。'
const model = { ...makeCluster('topic-model', '国产模型研究进展', 99, 'tech'), neutralSummary: SUMMARY }
const phone = makeCluster('topic-phone', '新款手机续航实测', 80, 'tech')
const market = makeCluster('topic-market', '央行公布季度数据', 70, 'finance')

const entry = (cluster: TopicCluster, version: number, kind: FrontPageEntry['kind'] = 'headline'): FrontPageEntry => ({
  kind, topicId: cluster.id, headline: cluster.headline, version, latestObservedAt: NOW, reasons: [],
})
const edition = (headlines: FrontPageEntry[], changes: FrontPageEntry[] = []): FrontPageOverview => ({
  generatedAt: NOW, hasHistory: true, headlines, changes,
  coverage: { windowHours: 24, successfulBoards: 1, failedBoards: 0, partial: false, stale: false },
})

let host: HTMLElement
let clusters: TopicCluster[]
let overview: FrontPageOverview
let desktop: Awaited<ReturnType<typeof mountDesktop>>
const acknowledge = vi.fn(async (_receipts: { topicId: string; version: number }[]) => {})

const rows = () => Array.from(host.querySelectorAll<HTMLElement>('[data-pulse-key-row]')).map((node) => node.dataset.pulseKeyRow)
const rowOf = (cluster: TopicCluster) => required(`[data-pulse-key-row="${cluster.id}"]`, host)
const byName = (name: string | RegExp, parent: ParentNode = host) => Array.from(parent.querySelectorAll<HTMLButtonElement>('button'))
  .find((node) => {
    const text = (node.getAttribute('aria-label') ?? node.textContent ?? '').trim()
    return typeof name === 'string' ? text === name : name.test(text)
  })
const need = (name: string | RegExp, parent: ParentNode = host) => {
  const found = byName(name, parent)
  if (!found) throw new Error('Missing button: ' + name)
  return found
}
const click = (name: string | RegExp, parent?: ParentNode) => dispatch('click', need(name, parent))
const group = (label: string) => host.querySelector(`[role="group"][aria-label="${label}"]`)
const headlines = () => Array.from(host.querySelectorAll('ul[aria-label="今天要闻"] li'))
const undo = () => dispatch('click', required('[role="status"] button', host))
const openMenu = async (cluster: TopicCluster) => {
  await click(/^更多操作/, rowOf(cluster).closest('article')!)
  return required('[data-editorial-context-menu]')
}

beforeEach(async () => {
  host = installDom().host
  vi.useFakeTimers()
  acknowledge.mockReset().mockResolvedValue(undefined)
  clusters = [model, phone, market]
  overview = edition([entry(model, 11), entry(phone, 12)], [entry(market, 13, 'change')])
  desktop = await mountDesktop(host, {
    clusters: () => clusters,
    settings: (seed) => { seed.reading.frontPageDefault = 'overview'; seed.reading.defaultDomain = 'all' },
    desktopBridges: {
      frontPage: { getFrontPageOverview: async () => overview, getReportDifference: async () => null },
      progress: { acknowledgeProgress: acknowledge },
      r20: { copilot: { getTopicCoverage: async (topicId: string) => ({
        topicId, buckets: [], missingDimensions: [], independentSourceCount: 1, collapsedReprintCount: 0,
      }) } },
    },
  })
})

afterEach(async () => {
  await desktop.unmount()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('R31 W3 list controls', () => {
  it('keeps region, status and rumor filters behind one button that counts what is active', async () => {
    expect(group('热点状态筛选')).toBeNull()
    expect(host.textContent).not.toContain('解锁「飙升」')
    expect(byName('隐藏未证传闻')).toBeUndefined()
    await click(/^筛选/)
    expect(need(/^筛选/).getAttribute('aria-expanded')).toBe('true')
    const status = group('热点状态筛选')!
    expect(host.textContent).toContain('解锁「飙升」')
    const locked = need('飙升', status)
    expect(locked.getAttribute('aria-disabled')).toBe('true')
    expect(locked.getAttribute('aria-describedby')).toBeTruthy()
    await dispatch('click', locked)
    expect(locked.getAttribute('aria-pressed')).toBe('false')
    await click('隐藏未证传闻')
    await click('跨平台', status)
    expect(need(/^筛选/).textContent).toMatch(/2$/)
    expect(need(/^筛选/).getAttribute('aria-label')).toContain('2')
    await click('清除筛选', required('[data-pulse-filter-panel]', host))
    expect(need(/^筛选/).textContent).not.toMatch(/\d/)
    expect(desktop.store.getSettingsSnapshot().settings.reading.hideUnverifiedRumorsInWire).toBe(false)
  })

  it('closes the panel with Escape and returns to its button without leaving the page', async () => {
    await click(/^筛选/)
    await dispatch('keydown', required('[data-pulse-filter-panel] button', host), { key: 'Escape' })
    expect(host.querySelector('[data-pulse-filter-panel]')).toBeNull()
    expect(document.activeElement).toBe(need(/^筛选/))
  })
})

describe('R31 W3 topic rows', () => {
  it('gives the title the full width and moves everything but read and more into the menu', async () => {
    expect(rowOf(phone).className).not.toMatch(/\bpr-(1[0-9]|[2-9][0-9])\b/)
    const actions = required('[data-row-actions]', rowOf(phone).closest('article')!)
    expect(actions.querySelectorAll('button')).toHaveLength(2)
    expect(rowOf(phone).textContent).not.toContain('已读')
    await click(/^标为已读/, actions)
    expect(rowOf(phone).textContent).toContain('已读')
    const menu = await openMenu(phone)
    const ids = Array.from(menu.querySelectorAll('[data-editorial-action]')).map((node) => node.getAttribute('data-editorial-action'))
    for (const id of ['open-tab', 'read', 'follow', 'bookmark', 'hide-topic', 'copy-link', 'curation-mute']) expect(ids).toContain(id)
  })

  it('hides a topic with a five-second undo that restores only that topic', async () => {
    await desktop.run(() => desktop.store.updateSettings((previous) => ({
      ...previous, reading: { ...previous.reading, hiddenTopicIds: ['another-hidden-topic'] },
    })))
    await dispatch('click', required('[data-editorial-action="hide-topic"]', await openMenu(phone)))
    expect(rows()).toEqual([model.id, market.id])
    await undo()
    expect(rows()).toEqual([model.id, phone.id, market.id])
    expect(desktop.store.getSettingsSnapshot().settings.reading.hiddenTopicIds).toEqual(['another-hidden-topic'])
  })
})

describe('R31 W3 front page', () => {
  it('leads with one large headline and its real summary, and leaves the others plain', async () => {
    const [lead, second] = headlines()
    expect(required('button', lead).className).toContain('gn-headline')
    expect(required('[data-front-page-deck]', lead).textContent).toBe(SUMMARY)
    expect(required('button', second).className).not.toContain('gn-headline')
    expect(host.querySelectorAll('[data-front-page-deck]')).toHaveLength(1)
    expect(host.querySelectorAll('ul[aria-label="重要变化"] li')).toHaveLength(1)
  })

  it('shows no summary when the topic only repeats its headline', async () => {
    clusters = [{ ...model, neutralSummary: model.headline }, phone, market]
    await desktop.run((workspace) => workspace.refreshBackendState())
    expect(host.querySelector('[data-front-page-deck]')).toBeNull()
  })

  it('marks an item as seen only after the undo window has passed', async () => {
    await click('已看完', headlines()[0])
    expect(headlines()).toHaveLength(1)
    expect(acknowledge).not.toHaveBeenCalled()
    await undo()
    expect(headlines()).toHaveLength(2)
    await act(() => vi.advanceTimersByTimeAsync(6000))
    expect(acknowledge).not.toHaveBeenCalled()

    await click('已看完', headlines()[0])
    await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(acknowledge).toHaveBeenCalledExactlyOnceWith([{ topicId: model.id, version: 11 }])
    expect(headlines()).toHaveLength(1)
  })

  it('brings the item back and says so when saving the seen mark fails', async () => {
    acknowledge.mockRejectedValueOnce(new Error('disk'))
    await click('已看完', headlines()[0])
    await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(headlines()).toHaveLength(2)
    expect(host.querySelector('[role="alert"]')).not.toBeNull()
  })

  it('shows source coverage only while one story is open', async () => {
    expect(host.querySelector('[data-coverage-blindspot-strip]')).toBeNull()
    await dispatch('click', rowOf(phone))
    expect(host.querySelectorAll('[data-coverage-blindspot-strip]')).toHaveLength(1)
    await click('返回头版概览')
    expect(host.querySelector('[data-coverage-blindspot-strip]')).toBeNull()
  })
})

describe('R31 W3 leaving and coming back', () => {
  const away = async () => {
    await desktop.run((workspace) => workspace.navigateView('watchlist'))
    expect(host.querySelector('[data-pulse-key-rail]')).toBeNull()
    await desktop.run((workspace) => workspace.navigateView('realtime'))
  }

  it('keeps the filters, the unread switch and the open story', async () => {
    await click(/^仅看未读/)
    await click(/^筛选/)
    await click('跨平台', group('热点状态筛选')!)
    await away()
    expect(need(/^仅看未读/).getAttribute('aria-pressed')).toBe('true')
    expect(need(/^筛选/).textContent).toMatch(/1$/)
  })

  it('returns to the story that was open, and to the front page when that was open', async () => {
    await away()
    expect(byName('返回头版概览')).toBeUndefined()
    await dispatch('click', rowOf(phone))
    await away()
    expect(byName('返回头版概览')).toBeDefined()
    expect(desktop.workspace().activeCluster?.id).toBe(phone.id)
  })

  it('starts clean when another category was chosen in between', async () => {
    await dispatch('click', rowOf(phone))
    await desktop.run((workspace) => workspace.navigateView('watchlist'))
    await desktop.run((workspace) => workspace.handleDomainSelect('finance'))
    await desktop.run((workspace) => workspace.navigateView('realtime'))
    expect(rows()).toEqual([market.id])
    expect(desktop.workspace().activeCluster?.id).toBe(market.id)
  })

  it('never swaps the open story for another one when a refresh drops it', async () => {
    await dispatch('click', rowOf(phone))
    clusters = [model, market]
    await desktop.run((workspace) => workspace.refreshBackendState())
    expect(rows()).toEqual([model.id, market.id])
    expect(desktop.workspace().activeCluster?.id).toBe(phone.id)
    expect(required('[data-pulse-key-main]', host).textContent).toContain(phone.headline)
    expect(host.querySelector('[data-pulse-key-row][aria-current="true"]')).toBeNull()
    await click('返回头版概览')
    expect(desktop.workspace().activeCluster?.id).toBe(model.id)
  })
})

describe('R31 W3 top bar', () => {
  it('offers the hotspot refresh only on the realtime page', async () => {
    const { TopUtilityBar } = await import('@/components/shell/TopUtilityBar')
    const slot = document.createElement('div')
    document.body.append(slot)
    const bar = createRoot(slot)
    const noop = () => {}
    const render = (view: 'realtime' | 'channels' | 'github' | 'watchlist' | 'ai_desk', settingsOpen = false) => act(async () => {
      bar.render(h(TopUtilityBar, {
        view, settingsOpen, cluster: null, domainFilter: 'all', onResetDomain: noop, rightRailCollapsed: false,
        onToggleRightRail: noop, onOpenContrast: noop, onOpenCapture: noop, onOpenExport: noop, onSyncAll: noop, onCloseSettings: noop,
      }))
    })
    await render('realtime')
    expect(byName('刷新热点', slot)).toBeDefined()
    for (const view of ['channels', 'github', 'watchlist', 'ai_desk'] as const) {
      await render(view)
      expect(byName('刷新热点', slot), view).toBeUndefined()
      expect(byName('顶栏更多', slot), view).toBeDefined()
    }
    await render('realtime', true)
    expect(byName('刷新热点', slot)).toBeUndefined()
    await act(() => bar.unmount())
  })
})

import { act, createElement as h, Fragment } from 'react'
import type { Root } from 'react-dom/client'
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseHTML } from 'linkedom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ArticleDocument } from '@/contracts/backend'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import type { ChannelEntry } from '@/lib/channel-directory'
import type { DesktopSettingsV1 } from '@/settings/schema'

vi.mock('@/components/liquid-glass/controls/glass/useGlassCanvas', () => ({
  useGlassCanvas: () => ({ canvasRef: null, invalidate: () => {}, stats: () => ({}) }),
}))

const NOW = '2026-12-21T00:00:00Z'
const SOURCE_A = 'adapter:juejin'
const SOURCE_B = 'adapter:ithome'
const SOURCE_OTHER = 'adapter:sspai'
const noop = () => {}

function makeSource(id: string, platform: SourceItem['platform'], title: string): SourceItem {
  return {
    id, platform, title, sourceLabel: platform, url: 'https://example.org/' + id,
    region: 'cn', excerpt: 'Local test article', publishedAt: NOW, engagementScore: 4,
    sentiment: 'neutral', category: 'tech', networkTier: 'cn-direct',
  }
}
const sourceA = makeSource('first-story', 'juejin', 'OpenAI 发布新的模型研究')
const sourceB = makeSource('second-story', 'ithome', '国产手机续航实测')
const sourceOther = makeSource('third-story', 'sspai', '开源本地工具周报')

function makeCluster(id: string, source: SourceItem, heatIndex: number): TopicCluster {
  return {
    id, headline: source.title, neutralSummary: source.excerpt, tags: [],
    category: 'tech', heatIndex, temperatureGapScore: 0, temperatureGapLabel: '', sparkline24h: [],
    cnStances: [], enStances: [], sources: [source], hasDebate: false, hasSwarm: false, updatedAt: NOW,
  }
}
const first = makeCluster('topic-alpha', sourceA, 99)
const second = makeCluster('topic-beta', sourceB, 51)
const third = makeCluster('topic-gamma', sourceOther, 28)
const allClusters = [first, second, third]

const channel: ChannelEntry = {
  key: SOURCE_A, id: 'juejin', label: '掘金', category: 'tech', region: 'cn', kind: 'media',
  badgeText: '掘', hasError: false, itemCount: 1,
}
const fixtureDocument: ArticleDocument = {
  url: sourceA.url, urlHash: 'fixture-channel-document', title: sourceA.title, siteName: channel.label,
  blocks: [{ type: 'paragraph', text: '已手动打开的信源正文' }],
  plainText: '已手动打开的信源正文', fallbackExcerpt: '已手动打开的信源正文', fetchedAt: NOW, status: 'ok', contentSource: 'readability',
}

let dir: string
let settingsFile: string
let host: HTMLElement
let root: Root | undefined
const fetchWatch = vi.fn().mockRejectedValue(new Error('No network in the curation fixture'))
const listChannelItems = vi.fn(async () => [sourceA])
const settingsRead = vi.fn(async () => JSON.parse(readFileSync(settingsFile, 'utf8')))
const settingsWrite = vi.fn(async (value: DesktopSettingsV1) => writeFileSync(settingsFile, JSON.stringify(value), 'utf8'))

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'gn-r30-curation-unit-'))
  settingsFile = join(dir, 'synthetic-settings.json')
  const { document: doc, window: win } = parseHTML('<html><body><div id="root"></div></body></html>')
  Object.defineProperty(doc, 'oninput', { value: null })
  let focused: HTMLElement | null = null
  Object.defineProperty(doc, 'activeElement', { get: () => focused ?? doc.body })
  vi.stubGlobal('document', doc)
  vi.stubGlobal('window', win)
  for (const name of ['Element', 'HTMLElement', 'Node', 'HTMLButtonElement', 'HTMLInputElement', 'HTMLSelectElement', 'HTMLTextAreaElement', 'HTMLFieldSetElement', 'HTMLFormElement', 'HTMLOutputElement', 'HTMLMeterElement', 'HTMLProgressElement', 'MutationObserver', 'HTMLIFrameElement']) {
    vi.stubGlobal(name, (win as unknown as Record<string, unknown>)[name] ?? class {})
  }
  vi.stubGlobal('innerWidth', 1180)
  vi.stubGlobal('innerHeight', 760)
  vi.stubGlobal('devicePixelRatio', 1)
  vi.stubGlobal('matchMedia', (media: string) => ({ media, matches: false, addEventListener: noop, removeEventListener: noop }))
  vi.stubGlobal('navigator', { language: 'zh-CN', languages: ['zh-CN'], userAgent: 'GlassNews fixture' })
  vi.stubGlobal('fetch', fetchWatch)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', noop)
  vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement) { focused = this })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => (
    { left: 20, right: 150, top: 25, bottom: 65, width: 130, height: 40 } as DOMRect
  ))
  host = doc.getElementById('root')!
  vi.useFakeTimers()
})

afterEach(async () => {
  await stop()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  // Both paths are freshly created for this test, and cleanup is non-recursive.
  try { unlinkSync(settingsFile) } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  rmdirSync(dir)
})

async function stop() {
  if (root) await act(() => root?.unmount())
  root = undefined
}

async function buildRenderer(firstBoot: boolean) {
  // A fresh application module graph on each mount; loadSyncCache is intentionally empty.
  vi.resetModules()
  const platform = await import('@/platform')
  const { cloneDefaultSettings } = await import('@/settings/constants')
  if (firstBoot) {
    const seed = cloneDefaultSettings()
    seed.appearance.language = 'zh-CN'
    seed.reading.defaultDomain = 'tech'
    seed.sources.refreshIntervalMin = 0
    seed.sources.enabledAdapters.juejin = true
    seed.translation.autoTranslateOnOpen = false
    seed.translation.autoTranslateListTitles = false
    writeFileSync(settingsFile, JSON.stringify(seed), 'utf8')
  }
  const adapter = platform.createBrowserPlatformAdapter()
  adapter.desktop = {
    platform: 'win32', onCaptureSubmitted: () => noop, onNavigateReviewQueue: () => noop,
  } as unknown as typeof adapter.desktop
  adapter.settings = {
    ...adapter.settings, load: settingsRead, save: settingsWrite,
    loadSyncCache: () => null, saveSyncCache: noop,
  }
  adapter.backend = { ...adapter.backend, listClusters: async () => allClusters, listChannelItems, readArticle: async () => fixtureDocument }
  platform.setPlatformAdapter(adapter)
  const store = await import('@/settings/store')
  const toast = await import('@/lib/toast-store')
  const editorial = await import('@/lib/editorial-context-menu')
  const { EditorialContextMenu } = await import('@/components/common/EditorialContextMenu')
  const { ToastViewport } = await import('@/components/common/ToastViewport')
  const { useDesktopWorkspace } = await import('@/app/hooks/useDesktopWorkspace')
  const { ActiveViewRouter } = await import('@/app/components/ActiveViewRouter')
  // Let the actual lazy view modules finish loading before exercising React's routed UI.
  await Promise.all([import('@/views/pulse/PulseView'), import('@/views/channels/ChannelsView')])
  const { PersonalCurationRulesPanel } = await import('@/components/settings/sections/sources/PersonalCurationRulesPanel')
  function Shell() {
    const workspace = useDesktopWorkspace(false)
    return h(Fragment, null,
      h('nav', { 'aria-label': 'Synthetic navigation controls' },
        h('button', { id: 'fixture-tech', onClick: () => { workspace.navigateView('realtime'); workspace.handleDomainSelect('tech') } }, 'Tech'),
        h('button', { id: 'fixture-all', onClick: () => { workspace.navigateView('realtime'); workspace.handleDomainSelect('all') } }, 'All'),
        h('button', { id: 'fixture-channel', onClick: () => { workspace.navigateView('channels'); workspace.openChannelEntry(channel, sourceA.url) } }, 'Manual channel')),
      h(ActiveViewRouter, workspace), h(EditorialContextMenu), h(ToastViewport),
      h(PersonalCurationRulesPanel, { settings: workspace.settings, statuses: workspace.adapterStatuses }))
  }
  const { createRoot } = await import('react-dom/client')
  root = createRoot(host)
  await act(async () => { root?.render(h(Shell)) })
  expect(store.getSettingsSnapshot().hydrated).toBe(true)
  expect(hotspotTitles(), host.textContent?.slice(0, 400)).not.toHaveLength(0)
  return { store, toast, editorial }
}

async function dispatch(type: string, target: EventTarget, extra: Record<string, unknown> = {}) {
  const event = new window.Event(type, { bubbles: true, cancelable: true })
  Object.assign(event, extra)
  await act(async () => { target.dispatchEvent(event) })
  return event
}

function required<T extends Element>(selector: string, parent: ParentNode = document): T {
  const node = parent.querySelector<T>(selector)
  if (!node) throw new Error('Missing curation action or surface: ' + selector)
  return node
}

function hotspot(title: string) {
  const row = Array.from(host.querySelectorAll('[data-editorial-trigger="hotspot"]')).find((node) => node.textContent?.includes(title))
  if (!row) throw new Error('Fixture headline is absent: ' + title)
  return row
}

function hotspotTitles() {
  return Array.from(host.querySelectorAll('[data-editorial-trigger="hotspot"]'))
    .map((row) => allClusters.find((cluster) => row.textContent?.includes(cluster.headline))?.id)
}

async function menuAction(id: string, title: string) {
  await dispatch('contextmenu', hotspot(title), { clientX: 100, clientY: 100 })
  const menu = required<HTMLElement>('[data-editorial-context-menu][role="menu"]')
  await dispatch('click', required('[data-editorial-action="' + id + '"]', menu))
}

function persisted(): DesktopSettingsV1 {
  return JSON.parse(readFileSync(settingsFile, 'utf8')) as DesktopSettingsV1
}

describe('R30 W2 personal curation through the real Windows renderer wiring', () => {
  it('immediately excludes this category and Undo only restores its own topic', async () => {
    const { store, toast } = await buildRenderer(true)
    expect(hotspotTitles()).toEqual([first.id, second.id, third.id])
    await menuAction('curation-remove-category', first.headline)
    expect(store.getSettingsSnapshot().settings.reading.categoryExclusions?.tech).toEqual([first.id])
    expect(hotspotTitles()).toEqual([second.id, third.id])

    await dispatch('click', required('#fixture-all'))
    expect(hotspotTitles()).toEqual([first.id, second.id, third.id])
    await dispatch('click', required('#fixture-tech'))
    expect(hotspotTitles()).toEqual([second.id, third.id])
    const undo = toast.getToast()
    expect(undo?.durationMs).toBe(5000)
    expect(undo?.onAction).toBeTypeOf('function')
    await act(() => store.updateSettings((previous) => ({
      ...previous,
      reading: { ...previous.reading, categoryExclusions: {
        ...previous.reading.categoryExclusions, tech: [first.id, second.id], finance: ['other-category-topic'],
      } },
      sources: { ...previous.sources, demotedSources: [SOURCE_OTHER] },
    })))
    expect(hotspotTitles()).toEqual([third.id])
    await act(() => vi.advanceTimersByTimeAsync(4999))
    const undoButton = required('[role="status"] button')
    expect(undoButton.textContent).toBe('撤销')
    await dispatch('click', undoButton)
    expect(hotspotTitles()).toEqual([first.id, third.id])
    expect(store.getSettingsSnapshot().settings.reading.categoryExclusions).toEqual({
      tech: [second.id], finance: ['other-category-topic'],
    })
    expect(store.getSettingsSnapshot().settings.sources.demotedSources).toEqual([SOURCE_OTHER])
    await act(() => store.flushSettings())
    expect(persisted().reading.categoryExclusions).toEqual({ tech: [second.id], finance: ['other-category-topic'] })
    expect(fetchWatch).not.toHaveBeenCalled()
  })

  it('opens literal title chips via the inline menu and expires a five-second paper Undo', async () => {
    const { store, toast } = await buildRenderer(true)
    const inline = required('button[aria-label="更多个人筛选操作"]', hotspot(first.headline).closest('article')!)
    await dispatch('click', inline)
    const menu = required('[data-editorial-context-menu][role="menu"]')
    await dispatch('click', required('[data-editorial-action="curation-keywords"]', menu))
    const tokenSelector = '[data-editorial-action="curation-block:OpenAI"]'
    const chip = required(tokenSelector, menu)
    expect(chip.textContent).toContain('屏蔽')
    expect(chip.textContent).toContain('OpenAI')
    await dispatch('click', chip)
    expect(hotspotTitles()).toEqual([second.id, third.id])
    expect(store.getSettingsSnapshot().settings.sources.mutedKeywords).toContain('OpenAI')
    const action = toast.getToast()?.onAction
    expect(action).toBeTypeOf('function')
    const paperToast = required('[role="status"]:has(button)')
    expect(paperToast.hasAttribute('data-glass-host')).toBe(false)
    await act(() => vi.advanceTimersByTimeAsync(4999))
    expect(toast.getToast()?.onAction).toBe(action)
    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(toast.getToast()).toBeNull()
    await act(() => { action?.() })
    expect(store.getSettingsSnapshot().settings.sources.mutedKeywords).toContain('OpenAI')
    expect(hotspotTitles()).toEqual([second.id, third.id])

    await menuAction('curation-keywords', third.headline)
    const boost = required('[data-editorial-action^="curation-boost:"]')
    const keyword = boost.getAttribute('data-editorial-action')!.slice('curation-boost:'.length)
    expect(third.headline).toContain(keyword)
    await dispatch('click', boost)
    expect(store.getSettingsSnapshot().settings.sources.boostKeywords).toContain(keyword)
    expect(hotspotTitles()).toEqual([third.id, second.id])
    await dispatch('click', required('[role="status"] button'))
    expect(store.getSettingsSnapshot().settings.sources.boostKeywords).not.toContain(keyword)
    expect(store.getSettingsSnapshot().settings.sources.mutedKeywords).toContain('OpenAI')
    expect(hotspotTitles()).toEqual([second.id, third.id])
    expect(fetchWatch).not.toHaveBeenCalled()
  })

  it('demotes then mutes without deleting; a fresh load preserves rules and the manual channel still shows the source', async () => {
    const firstBoot = await buildRenderer(true)
    expect(hotspotTitles()).toEqual([first.id, second.id, third.id])
    await menuAction('curation-demote', first.headline)
    expect(hotspotTitles()).toEqual([second.id, third.id, first.id])
    expect(firstBoot.store.getSettingsSnapshot().settings.sources.demotedSources).toEqual([SOURCE_A])
    await menuAction('curation-mute', first.headline)
    expect(hotspotTitles()).toEqual([second.id, third.id])
    expect(firstBoot.store.getSettingsSnapshot().settings.sources.mutedSources).toEqual([SOURCE_A])

    await act(() => firstBoot.store.flushSettings())
    expect(persisted().sources.mutedSources).toEqual([SOURCE_A])
    expect(persisted().sources.demotedSources).toEqual([SOURCE_A])
    const loads = settingsRead.mock.calls.length
    await stop()
    const secondBoot = await buildRenderer(false)
    expect(settingsRead.mock.calls.length).toBeGreaterThan(loads)
    expect(secondBoot.store.getSettingsSnapshot().settings.sources.mutedSources).toEqual([SOURCE_A])
    expect(hotspotTitles()).toEqual([second.id, third.id])

    await dispatch('click', required('#fixture-channel'))
    expect(listChannelItems).toHaveBeenCalledWith(expect.objectContaining({ platform: 'juejin', anchorUrl: sourceA.url }))
    expect(required('[data-editorial-trigger="channel"]').textContent).toContain(sourceA.title)
    expect(host.textContent).toContain('已手动打开的信源正文')
    await dispatch('click', required('#fixture-tech'))
    const panel = required('[data-r30-personal-curation][data-settings-anchor="sources-personal-curation"]')
    await dispatch('click', required('[aria-expanded="false"]', panel))
    const muted = required('[data-r30-curation-kind="muted"]', panel)
    const restore = required('[data-r30-curation-restore]', muted)
    expect(restore.getAttribute('aria-label')).toContain(channel.label)
    await dispatch('click', restore)
    expect(secondBoot.store.getSettingsSnapshot().settings.sources.mutedSources).toEqual([])
    expect(secondBoot.store.getSettingsSnapshot().settings.sources.demotedSources).toEqual([SOURCE_A])
    expect(hotspotTitles()).toEqual([second.id, third.id, first.id])
    await act(() => secondBoot.store.flushSettings())
    expect(persisted().sources.mutedSources).toEqual([])
    expect(persisted().sources.demotedSources).toEqual([SOURCE_A])
    const demoted = required('[data-r30-curation-kind="demoted"]', panel)
    await dispatch('click', required('[data-r30-curation-clear]', demoted))
    expect(hotspotTitles()).toEqual([first.id, second.id, third.id])
    await act(() => secondBoot.store.flushSettings())
    expect(persisted().sources.demotedSources).toEqual([])
    expect(fetchWatch).not.toHaveBeenCalled()
  })
})

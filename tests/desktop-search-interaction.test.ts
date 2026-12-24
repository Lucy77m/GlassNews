import { act, createElement, Fragment, useRef, useState, type ComponentProps } from 'react'
import type { Root } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CommandPaletteModal } from '@/components/modals/CommandPaletteModal'
import { ArticleFindBar } from '@/components/reader/ArticleFindBar'
import { useReaderFindShortcut } from '@/components/reader/hooks/useArticleReaderTools'
import { WorkspaceModals } from '@/app/components/WorkspaceModals'
import { useGlobalShortcuts } from '@/app/hooks/useGlobalShortcuts'
import type { FrontPageBridge } from '@/contracts/front-page'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import type { SearchHit, SearchQueryResult } from '@/contracts/r8'
import { resetReaderTabsForTests } from '@/lib/reader-tabs'
import type { ActiveCategoryKey, ViewId } from '@/lib/workspace-filters'
import { createBrowserPlatformAdapter, resetPlatformAdapter, setPlatformAdapter } from '@/platform'
import { cloneDefaultSettings } from '@/settings/constants'
import { PulseView } from '@/views/pulse/PulseView'
import { resetPulseSession } from '@/views/pulse/pulse-session'
import { fixtureSystemUiLocale } from './helpers/system-ui-locale'

let root: Root
let host: HTMLElement

beforeEach(async () => {
  resetPulseSession()
  const { document, window } = parseHTML('<html><body><div id="root"></div></body></html>')
  // React detects native input-event support once when the client loads.
  Object.defineProperty(document, 'oninput', { value: null })
  vi.stubGlobal('document', document)
  vi.stubGlobal('window', window)
  for (const ctor of ['Element', 'Node', 'HTMLElement', 'HTMLInputElement', 'HTMLButtonElement',
    'HTMLSelectElement', 'HTMLTextAreaElement', 'MutationObserver', 'HTMLFieldSetElement', 'HTMLFormElement',
    'HTMLOutputElement', 'HTMLMeterElement', 'HTMLProgressElement']) {
    vi.stubGlobal(ctor, (window as unknown as Record<string, unknown>)[ctor] ?? class {})
  }
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', () => {})
  host = document.getElementById('root')!
  const { createRoot } = await import('react-dom/client')
  root = createRoot(host)
  vi.useFakeTimers()
})

afterEach(async () => {
  await act(() => root.unmount())
  resetReaderTabsForTests()
  resetPlatformAdapter()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function press(target: EventTarget, key: string, props: Partial<KeyboardEvent> = {}) {
  const event = new window.Event('keydown', { bubbles: true, cancelable: true })
  Object.assign(event, {
    key, code: key.length === 1 ? 'Key' + key.toUpperCase() : key,
    ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...props,
  })
  await act(async () => { target.dispatchEvent(event) })
  return event.defaultPrevented
}

async function fill(value: string, input = host.querySelector('input')!) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  await act(() => {
    setter.call(input, value)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}

function hit(id: string): SearchQueryResult {
  return {
    query: id, mode: 'fts5', totalIndexed: 2, tookMs: 1,
    hits: [{ docId: 'topic:' + id, kind: 'topic', entityId: id, title: id, snippet: '', score: 1 }],
  }
}

async function renderPalette(systemLanguage = 'zh-CN', clusters: TopicCluster[] = []) {
  fixtureSystemUiLocale(systemLanguage)
  const adapter = createBrowserPlatformAdapter()
  const query = vi.spyOn(adapter.search, 'query')
  const fallback = vi.spyOn(adapter.backend, 'searchLocal')
  const readArticle = vi.spyOn(adapter.backend, 'readArticle')
  setPlatformAdapter(adapter)
  const onSelectCluster = vi.fn()
  const onClose = vi.fn()
  const onOpenSettings = vi.fn()
  await act(() => root.render(createElement(CommandPaletteModal, {
    clusters, view: 'realtime', activeClusterId: '', paperTheme: 'studio-white',
    focusMode: false, rightRailCollapsed: false, onSelectReading: vi.fn(), onSelectDebate: vi.fn(),
    onSelectView: vi.fn(), onSelectPaperTheme: vi.fn(), onToggleFocusMode: vi.fn(),
    onToggleRightRail: vi.fn(), onOpenContrast: vi.fn(), onOpenCapture: vi.fn(),
    onOpenExport: vi.fn(), onOpenHelp: vi.fn(), onOpenSettings, onClose, onSelectCluster,
  })))
  return { input: host.querySelector('input')!, onSelectCluster, onClose, onOpenSettings, query, fallback, readArticle }
}

async function debounce() {
  await act(() => vi.advanceTimersByTimeAsync(110))
}

describe('command palette: keyboard selection and local search', () => {
  it('shows one jump per topic or canonical URL and leaves raw engine timings in a tooltip', async () => {
    const { query, input, onSelectCluster } = await renderPalette()
    const topic = hit('needle').hits[0]!
    const source: SearchHit = { ...topic, docId: 'source:s1', kind: 'source', entityId: 's1',
      topicId: 'needle', url: 'https://example.org/story', platform: 'hn' }
    const alias: SearchHit = { ...source, docId: 'source:s2', entityId: 's2', topicId: undefined,
      url: 'https://example.org/story?utm_source=test#section' }
    const preview: SearchHit = { ...source, docId: 'article:cached', kind: 'article' }
    query.mockResolvedValue({ ...hit('needle'), tookMs: 334, hits: [alias, source, topic, preview] })
    await fill('needle')
    await debounce()
    expect([...host.querySelectorAll('[role="option"]')].map(b => b.id)).toEqual([
      'command-search-topic:needle', 'command-search-article:cached',
    ])
    expect(host.querySelector('[role="status"]')?.textContent).toBe('2 项结果')
    expect(host.querySelector('[role="status"]')?.getAttribute('title')).toBe('FTS5 · 334ms')
    expect(host.textContent).not.toMatch(/FTS5|334ms/)
    await press(input, 'Enter')
    expect(onSelectCluster).toHaveBeenCalledExactlyOnceWith('needle')
  })

  it('keeps individual sibling articles in the source scope and never merges by headline alone', async () => {
    const { query } = await renderPalette()
    const source: SearchHit = { ...hit('needle').hits[0]!, kind: 'source', entityId: 's1',
      docId: 'source:s1', topicId: 't1', url: 'https://example.org/a', platform: 'hn' }
    const sibling = { ...source, entityId: 's2', docId: 'source:s2', url: 'https://example.org/b' }
    const unrelated = { ...source, entityId: 's3', docId: 'source:s3', topicId: undefined, url: undefined }
    query.mockResolvedValue({ ...hit('needle'), hits: [source, sibling, unrelated] })
    const scope = [...host.querySelectorAll<HTMLButtonElement>('[role="group"] button')].find(b => b.textContent === '信源')!
    await act(() => scope.click())
    await fill('needle')
    await debounce()
    expect(query).toHaveBeenCalledWith(expect.objectContaining({ scope: 'sources' }))
    expect(host.querySelectorAll('[role="option"]')).toHaveLength(3)
  })

  it('keeps an explicit live-topic choice when indexed aliases replace its original option id', async () => {
    const topics: TopicCluster[] = ['needle-a', 'needle-b'].map(id => ({
      id, headline: id, neutralSummary: '', tags: [], heatIndex: 1, temperatureGapScore: 0,
      temperatureGapLabel: '', sparkline24h: [], cnStances: [], enStances: [], sources: [],
      hasDebate: false, hasSwarm: false, updatedAt: '2026-01-01T00:00:00Z',
    }))
    const { query, input, onSelectCluster } = await renderPalette('zh-CN', topics)
    const result = hit('needle-search-only')
    query.mockResolvedValue({ ...result, hits: [...result.hits, ...hit('needle-b').hits] })
    await fill('needle')
    await press(input, 'ArrowDown')
    expect(input.getAttribute('aria-activedescendant')).toBe('command-topic-needle-b')
    await debounce()
    expect(host.querySelectorAll('[role="option"]')).toHaveLength(3)
    expect(input.getAttribute('aria-activedescendant')).toBe('command-search-topic:needle-b')
    await press(input, 'Enter')
    expect(onSelectCluster).toHaveBeenCalledExactlyOnceWith('needle-b')
  })

  it('uses the English fallback on a system with an unsupported display language', async () => {
    await renderPalette('fr-FR')
    expect(document.documentElement.dataset.locale).toBe('en-US')
    expect(host.querySelector('[role="group"][aria-label="Search scope"]')).not.toBeNull()
  })

  it('lets Enter activate a scope button instead of running the first result', async () => {
    const { query, fallback, onClose } = await renderPalette()
    const saved = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === '收藏')!
    expect(await press(saved, 'Enter')).toBe(false)
    expect(onClose).not.toHaveBeenCalled()
    // linkedom does not synthesize the native button click after Enter.
    await act(() => saved.click())
    query.mockResolvedValue({ ...hit('收藏'), hits: [], totalIndexed: 0 })
    await fill('收藏')
    await debounce()
    expect(query).toHaveBeenCalledWith(expect.objectContaining({ query: '收藏', scope: 'saved' }))
    expect(fallback).not.toHaveBeenCalled()
    expect(host.querySelectorAll('[role="option"]')).toHaveLength(0)
    expect(host.textContent).toContain('所选范围内没有匹配结果')
  })

  it('never opens stale results during debounce or after a delayed search resolves', async () => {
    const { query, onSelectCluster, input, fallback } = await renderPalette()
    let resolveDelayed!: (result: SearchQueryResult) => void
    const delayed = new Promise<SearchQueryResult>((resolve) => { resolveDelayed = resolve })
    query.mockResolvedValueOnce(hit('前一篇')).mockReturnValueOnce(delayed).mockResolvedValueOnce(hit('新文章'))
    await fill('前一篇')
    await debounce()
    expect(host.textContent).toContain('前一篇')
    await fill('下一篇')
    expect(host.textContent).not.toContain('前一篇')
    expect(host.querySelector('[role="listbox"]')?.getAttribute('aria-busy')).toBe('true')
    await press(input, 'Enter')
    expect(onSelectCluster).not.toHaveBeenCalled()
    await debounce()
    await fill('新文章')
    await debounce()
    await act(async () => resolveDelayed({ ...hit('下一篇'), hits: [], totalIndexed: 0 }))
    expect(fallback).not.toHaveBeenCalled()
    expect(host.textContent).toContain('新文章')
    await press(input, 'Enter', { isComposing: true })
    expect(onSelectCluster).not.toHaveBeenCalled()
    await press(input, 'Enter')
    expect(onSelectCluster).toHaveBeenCalledExactlyOnceWith('新文章')
  })

  it('keeps an explicitly selected command as asynchronous local hits arrive', async () => {
    const { query, onOpenSettings, input } = await renderPalette()
    query.mockResolvedValueOnce(hit('设置'))
    await fill('打开工作台设置')
    await press(input, 'ArrowDown')
    const chosen = input.getAttribute('aria-activedescendant')
    expect(chosen).toBe('command-action-settings')
    await debounce()
    expect(input.getAttribute('aria-activedescendant')).toBe(chosen)
    await press(input, 'Enter')
    expect(onOpenSettings).toHaveBeenCalledOnce()
  })

  it('reads a cached body without a channel or live URL request; both Back and Escape preserve the search', async () => {
    const { input, query, readArticle, onClose, onSelectCluster } = await renderPalette()
    const url = 'https://example.org/retired'
    const term = 'C++'
    const title = '本机存档'
    const plainText = '中文 C++ <img src="https://example.org/private.jpg"> 内容'
    query.mockResolvedValue({
      ...hit(term),
      hits: [{ docId: 'article:hash', entityId: 'hash', kind: 'article', url, title, snippet: term, score: 1 }],
    })
    readArticle.mockResolvedValueOnce({
      url, urlHash: 'hash', title, status: 'ok', plainText, blocks: [], fetchedAt: '2026-01-01T00:00:00Z',
    }).mockRejectedValueOnce(new Error('cache unavailable'))
    const scope = () => Array.from(host.querySelectorAll('button')).find((b) => b.textContent === '正文')!
    await act(() => scope().click())
    await fill(term)
    await debounce()
    await press(input, 'Enter')
    expect(readArticle).toHaveBeenCalledExactlyOnceWith({ url, cacheOnly: true })
    expect(host.querySelector('article h1')?.textContent).toBe(title)
    expect(host.querySelector('[data-cached-body]')?.textContent).toBe(plainText)
    expect(host.querySelector('mark')?.textContent).toBe(term)
    expect(host.querySelector('img')).toBeNull()
    await press(window, 'Escape')
    expect(onClose).not.toHaveBeenCalled()
    expect(host.querySelector('input')?.value).toBe(term)
    expect(scope().getAttribute('aria-pressed')).toBe('true')
    await act(() => host.querySelector<HTMLButtonElement>('[role="option"]')!.click())
    expect(host.textContent).toContain('未联网重新抓取')
    expect(host.querySelector('[data-cached-body]')).toBeNull()
    const back = Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes('返回搜索结果'))!
    await act(() => back.click())
    expect(scope().getAttribute('aria-pressed')).toBe('true')
    expect(query).toHaveBeenCalledOnce()
    expect(onSelectCluster).not.toHaveBeenCalled()
    await press(window, 'Escape')
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('shows a manual source without routing into an unrelated feed', async () => {
    const { input, query, readArticle, onClose } = await renderPalette()
    query.mockResolvedValue({
      ...hit('手动'),
      hits: [{ docId: 'source:1', entityId: '1', kind: 'source', platform: 'manual',
        title: '手动资料', snippet: '仅存本机的摘录', score: 1 }],
    })
    await fill('手动')
    await debounce()
    await press(input, 'Enter')
    expect(onClose).not.toHaveBeenCalled()
    expect(readArticle).not.toHaveBeenCalled()
    expect(host.querySelector('article')?.textContent).toContain('仅存本机的摘录')
  })

  it('distinguishes failure from no matches and retries without losing the query', async () => {
    const { query, input } = await renderPalette()
    query.mockRejectedValueOnce(new Error('busy')).mockResolvedValueOnce(hit('跨平台检索'))
    await fill('跨平台检索')
    await debounce()
    expect(host.textContent).not.toContain('未找到匹配')
    const retry = Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes('重试'))!
    await act(() => retry.click())
    await debounce()
    expect(input.value).toBe('跨平台检索')
    expect(host.textContent).toContain('跨平台检索')
    expect(host.textContent).not.toContain('检索失败')
  })
})

async function renderTopicWorkspace({ indexedOnly = false, initialView = 'realtime' }: {
  indexedOnly?: boolean; initialView?: ViewId
} = {}) {
  fixtureSystemUiLocale('en-US')
  const settings = cloneDefaultSettings()
  settings.reading.onboardingDismissed = true
  settings.translation = { ...settings.translation, targetLang: 'ja', displayMode: 'original',
    autoTranslateOnOpen: false, autoTranslateListTitles: false }
  const capturedAt = '2026-01-01T00:00:00Z'
  const source: SourceItem = {
    id: 'source-1', url: 'https://example.invalid/captured', platform: 'manual', region: 'en',
    title: 'Captured reader title', excerpt: 'Local excerpt', publishedAt: capturedAt, engagementScore: 1, sentiment: 'neutral',
  }
  const topic: TopicCluster = {
    id: 'topic-1', headline: source.title, neutralSummary: '', tags: [], heatIndex: 1, temperatureGapScore: 0,
    temperatureGapLabel: '', sparkline24h: [], cnStances: [], enStances: [], sources: [source], hasDebate: false,
    hasSwarm: false, updatedAt: capturedAt,
  }
  const bridge: FrontPageBridge = {
    getFrontPageOverview: async () => ({ generatedAt: capturedAt, hasHistory: false, headlines: [], changes: [],
      coverage: { windowHours: 24, successfulBoards: 1, failedBoards: 0, partial: false, stale: false } }),
    getReportDifference: async () => null,
  }
  vi.stubGlobal('glassNewsDesktop', { frontPage: bridge })
  const localSession = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => localSession.get(key) ?? null,
    setItem: (key: string, value: string) => localSession.set(key, value),
    removeItem: (key: string) => localSession.delete(key),
  })
  const fetch = vi.fn().mockRejectedValue(new Error('Renderer fixture does not access the network'))
  vi.stubGlobal('fetch', fetch)
  const adapter = createBrowserPlatformAdapter()
  const translate = vi.spyOn(adapter.translation, 'translateBatch')
  const query = vi.spyOn(adapter.search, 'query')
  const fallback = vi.spyOn(adapter.backend, 'searchLocal')
  const readArticle = vi.spyOn(adapter.backend, 'readArticle').mockResolvedValue({
    status: 'ok', url: source.url, urlHash: 'fixture', title: source.title, fetchedAt: capturedAt,
    plainText: 'Reader body from local capture.', blocks: [{ type: 'paragraph', text: 'Reader body from local capture.' }],
  })
  setPlatformAdapter(adapter)
  const noop = () => {}
  const asyncNoop = async () => {}
  const closed = { mounted: false, exiting: false }
  const initScope = { isCaptureWindow: false, settings, topicEditor: null, focusMode: false, settingsOpen: false,
    setAiDeskTab: noop, setSettingsRailCollapsed: noop, setSettingsOpen: noop, setDrawer: noop, setQuickCaptureOpen: noop,
    setExportOpen: noop, setHelpOpen: noop, setBriefingOpen: noop, setLedgerQueueFilter: noop, setLedgerQueueToken: noop,
    exitFocusMode: noop, toggleFocusMode: noop, toggleWorkspaceRightRail: noop, toggleSidebar: noop, handleCaptureSubmit: asyncNoop }
  const ensure = vi.fn()
  function Workspace() {
    const [view, navigateView] = useState<ViewId>(initialView)
    const [domain, setDomainFilter] = useState<ActiveCategoryKey>('all')
    const [selectedClusterId, setSelectedClusterId] = useState('')
    const [clusters, setClusters] = useState<TopicCluster[]>(indexedOnly ? [] : [topic])
    const [palette, setCommandPaletteOpen] = useState(false)
    const activeCluster = clusters.find((cluster) => cluster.id === selectedClusterId) ?? null
    useGlobalShortcuts({ ...initScope, view, navigateView, setCommandPaletteOpen, filteredClusters: clusters,
      activeCluster, hasAnyOverlay: palette })
    const ensureBackendCluster = async (id: string): Promise<'added' | 'missing'> => {
      ensure(id)
      if (id !== topic.id) return 'missing'
      setClusters([topic])
      return 'added'
    }
    // Keep inactive overlays unmounted; this exercises the shipping palette and Pulse components.
    const modalProps: ComponentProps<typeof WorkspaceModals> = { ...initScope, view, navigateView, persistence: { status: 'idle' },
      setDomainFilter, setSelectedClusterId, setCommandPaletteOpen, ensureBackendCluster,
      commandPalettePresence: { mounted: palette, exiting: false }, drawerPresence: closed,
      capturePresence: closed, exportPresence: closed, helpPresence: closed, briefingOpen: false,
      domainFilter: domain, activeCustomTopic: undefined,
      focusMode: false, rightRailCollapsed: false, filteredClusters: clusters, activeCluster,
      keywordFiltered: { visible: clusters.map((cluster) => ({ ...cluster, ruleBoosted: false })), mutedCount: 0 },
      openChannelsAt: noop,
      setBackendDebates: noop, setWatchTab: noop, setReadingTarget: noop, savedArticles: [], customTopics: [],
      setSettingsSection: noop, openSourcesSettings: noop, alerts: [], dismissAlert: noop, clearAlerts: noop,
      syncAllSources: asyncNoop, handleSwitchNetworkMode: noop, visibleSnapshots: [], visibleChanges: [],
      effectiveClusters: clusters, customTopicIndex: [], activeDebate: undefined, activeDrawerPayload: null,
      resolveEffectiveCluster: (id) => clusters.find((cluster) => cluster.id === id) ?? null,
      captureShortcutLabel: settings.shortcuts.globalCapture, openAiDeskDebate: noop, closeTopicEditor: noop,
      saveCustomTopic: noop, handleSelectPaperTheme: noop, translationEngineReady: false, openTranslationSettings: noop,
      activeClusterHasBilingual: false, swarmDigest: null,
      swarmRunner: {
        runs: [], forks: [], activeRun: null, baselineRun: null, selectedRunId: '', running: false, stageLabel: '',
        depth: 'standard', slot: { ready: false, providerId: '', model: '', kind: 'openai-compatible', baseUrl: '' },
        tokensUsed: 0, tokenBudget: 0, usageEstimated: false,
        setDepth: noop, selectRun: noop, startBaseline: asyncNoop, startFork: asyncNoop, abort: asyncNoop,
        removeRun: asyncNoop, reload: asyncNoop,
      },
    }
    return createElement(Fragment, null,
      createElement('output', { id: 'workspace-route', title: view }, selectedClusterId),
      view === 'realtime' && createElement(PulseView, {
        settings, clusters, domainFilter: domain, selectedClusterId, onSelectCluster: setSelectedClusterId,
        customTopicMatches: new Map(), trackings: {}, unreadCountByTopic: {}, savedUrls: new Set<string>(),
        onEditTopic: noop, getTopicActions: () => [], onSubfilterMenuOpenChange: noop, onResetDomain: () => setDomainFilter('all'),
        onSetTrackingStatus: noop, onTogglePin: noop, onSaveSnapshot: noop, onToggleSaveArticle: noop, onSyncAll: noop,
        onOpenChangeLog: noop, onContrast: noop, onDebate: noop, onOpenChannels: noop, onOpenSourcesSettings: noop, onCapture: noop,
      }),
      createElement(WorkspaceModals, modalProps),
    )
  }
  await act(() => root.render(createElement(Workspace)))
  return { fetch, translate, query, fallback, readArticle, ensure, source, topic }
}

async function chooseWorkspaceResult(result: SearchHit, scope: 'Hotspot' | 'text') {
  expect(await press(window, 'k', { ctrlKey: true })).toBe(true)
  await vi.waitFor(async () => {
    await act(async () => {}) // Let the palette's lazy module resolve.
    expect(host.querySelector('dialog input')).not.toBeNull()
  })
  const scopeButton = [...host.querySelectorAll<HTMLButtonElement>('[aria-label="Search scope"] button')]
    .find((button) => button.textContent === scope)!
  await act(() => scopeButton.click())
  const input = host.querySelector<HTMLInputElement>('dialog input')!
  await fill(result.title, input)
  await debounce()
  expect(input.getAttribute('aria-activedescendant')).toBe(`command-search-${result.docId}`)
  if (result.matchedTranslation) expect(host.querySelector('dialog')?.textContent).toContain('Hit translation')
  await press(input, 'Enter')
}

function expectCapturedReader() {
  const body = host.querySelector('[data-reader-tab-deck] [data-reader-body]')
  expect(body?.textContent ?? '', 'explicitly selected topic must render the Reader body').toContain('Reader body from local capture.')
}

describe('desktop Ctrl+K topic routing', () => {
  it.each(['realtime', 'channels'] as const)('opens the first indexed topic in the Reader from %s', async (initialView) => {
    const { source, topic, query, fallback, ensure, readArticle, translate, fetch } = await renderTopicWorkspace({ indexedOnly: true, initialView })
    const result = hit(topic.id)
    const found = { ...result.hits[0]!, title: topic.headline, matchedTranslation: true }
    query.mockResolvedValue({ ...result, hits: [found] })
    expect(host.querySelector('#workspace-route')?.textContent).toBe('')
    expect(host.querySelector('[data-reader-tab-deck]')).toBeNull()
    await chooseWorkspaceResult(found, 'Hotspot')
    expect(query).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ scope: 'topics' }))
    expect(fallback).not.toHaveBeenCalled()
    expect(ensure).toHaveBeenCalledExactlyOnceWith(topic.id)
    expect(host.querySelector('#workspace-route')?.textContent).toBe(topic.id)
    expect(host.querySelector('#workspace-route')?.getAttribute('title')).toBe('realtime')
    expectCapturedReader()
    expect(readArticle).toHaveBeenCalledWith(expect.objectContaining({ url: source.url }))
    expect(host.querySelector('dialog')).toBeNull()
    expect(document.documentElement.dataset.locale).toBe('en-US')
    expect(translate).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('keeps automatic first selection on the overview and cache previews separate, but reopens the same topic explicitly', async () => {
    const { source, topic, query, readArticle, ensure, translate, fetch } = await renderTopicWorkspace()
    const overviewVisible = () => host.querySelector('[data-front-page-scroll]')?.closest('.hidden') === null
    expect(host.querySelector('#workspace-route')?.textContent).toBe(topic.id)
    expect(overviewVisible()).toBe(true)
    expect(host.querySelector('[data-reader-tab-deck]')).toBeNull()
    const article: SearchHit = { ...hit('preview').hits[0]!, docId: 'article:preview', title: 'Indexed cached body', kind: 'article', url: source.url }
    query.mockResolvedValueOnce({ ...hit('preview'), hits: [article] })
    await chooseWorkspaceResult(article, 'text')
    expect(query).toHaveBeenLastCalledWith(expect.objectContaining({ scope: 'articles' }))
    expect(readArticle).toHaveBeenCalledExactlyOnceWith({ url: source.url, cacheOnly: true })
    expect(host.querySelector('dialog [data-cached-body]')).not.toBeNull()
    expect(host.querySelector('[data-reader-tab-deck]')).toBeNull()
    await act(() => host.querySelector<HTMLButtonElement>('[aria-label="Close search panel"]')!.click())

    const result = hit(topic.id)
    const found = { ...result.hits[0]!, title: topic.headline }
    query.mockResolvedValue({ ...result, hits: [found] })
    await chooseWorkspaceResult(found, 'Hotspot')
    expectCapturedReader()
    const back = [...host.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent === 'Back to front page overview')!
    await act(() => back.click())
    expect(host.querySelector('[data-reader-tab-deck]')).toBeNull()
    expect(overviewVisible()).toBe(true)
    expect(host.querySelector('#workspace-route')?.textContent).toBe(topic.id)
    await chooseWorkspaceResult(found, 'Hotspot')
    expectCapturedReader()
    expect(ensure).not.toHaveBeenCalled()
    expect(translate).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('local article find', () => {
  it('keeps the focus-mode and capture shortcuts separate, and ignores background, web and IME input', async () => {
    const setTocOpen = vi.fn()
    const setFindOpen = vi.fn()
    function Reader(props: { blocked: boolean; inWebMode: boolean; captureShortcut?: string }) {
      const articleRootRef = useRef<HTMLElement>(null)
      useReaderFindShortcut({ ...props, articleRootRef, setTocOpen, setFindOpen })
      return createElement('article', { ref: articleRootRef })
    }
    const available = { blocked: false, inWebMode: false }
    await act(() => root.render(createElement(Reader, available)))
    for (const props of [{ shiftKey: true }, { altKey: true }, { isComposing: true }, { keyCode: 229 }]) {
      await press(window, 'f', { ctrlKey: true, ...props })
    }
    expect(setFindOpen).not.toHaveBeenCalled()
    expect(await press(window, 'f', { ctrlKey: true })).toBe(true)
    expect(setFindOpen).toHaveBeenCalledExactlyOnceWith(true)
    expect(setTocOpen).toHaveBeenCalledExactlyOnceWith(false)
    setFindOpen.mockClear()
    await act(() => root.render(createElement(Reader, { ...available, blocked: true })))
    await press(window, 'f', { ctrlKey: true })
    await act(() => root.render(createElement(Reader, { ...available, captureShortcut: 'CommandOrControl+F' })))
    await press(window, 'f', { ctrlKey: true })
    expect(setFindOpen).not.toHaveBeenCalled()
    setFindOpen.mockClear()
    setTocOpen.mockClear()
    await act(() => root.render(createElement(Reader, { ...available, inWebMode: true })))
    await press(window, 'f', { ctrlKey: true })
    // R20: web mode keeps the same Ctrl+F entry and drives native findInPage via ReaderFindLayer.
    expect(setFindOpen).toHaveBeenCalledExactlyOnceWith(true)
    expect(setTocOpen).toHaveBeenCalledWith(false)
  })

  it('does not let IME confirmation or cancellation navigate results or close the find bar', async () => {
    const onPrev = vi.fn()
    const onNext = vi.fn()
    const onClose = vi.fn()
    Object.assign(HTMLInputElement.prototype, { select: vi.fn() })
    await act(() => root.render(createElement(ArticleFindBar, {
      query: '本机', matchCount: 2, activeIndex: 0, onQueryChange: vi.fn(), onPrev, onNext, onClose,
    })))
    const input = host.querySelector('input')!
    await press(input, 'Enter', { isComposing: true })
    await press(input, 'Enter', { keyCode: 229 })
    await press(input, 'Escape', { isComposing: true })
    expect(onNext).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    await press(input, 'Enter')
    await press(input, 'Enter', { shiftKey: true })
    await press(host.querySelector('button')!, 'Escape')
    expect(onPrev).toHaveBeenCalledOnce()
    expect(onNext).toHaveBeenCalledOnce()
    expect(onClose).toHaveBeenCalledOnce()
  })
})

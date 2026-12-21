import { act, createElement as h, Fragment, type ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EditorialContextMenu } from '@/components/common/EditorialContextMenu'
import { ReaderTabDeck } from '@/components/reader/ReaderTabDeck'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import type { SavedArticleItem, WorkspaceV1 } from '@/contracts/workspace'
import {
  cleanEditorialLink, dismissEditorialMenu, editorialMarkdownLink, editorialMenuPosition, editorialTriggerProps,
  useEditorialMenuOpen, type EditorialSubject,
} from '@/lib/editorial-context-menu'
import { EditorialWorkspaceContext, openEditorialReaderTab, resolveEditorialTopic, type EditorialWorkspace } from '@/lib/editorial-workspace'
import { getReaderTabsSnapshot, resetReaderTabsForTests } from '@/lib/reader-tabs'
import { getToast, dismissToast } from '@/lib/toast-store'
import { markSavedArticleUnread } from '@/lib/workspace-actions'
import { createBrowserPlatformAdapter, resetPlatformAdapter, setPlatformAdapter, type PlatformAdapter } from '@/platform'
import { cloneDefaultSettings } from '@/settings/constants'
import { ChannelRow } from '@/views/channels/ChannelRow'
import { LiveWireRail } from '@/views/pulse/LiveWireRail'
import { SavedArticlePane } from '@/views/watchlist/SavedArticlePane'
import { SavedRow } from '@/views/watchlist/WatchlistRows'
import { fixtureSystemUiLocale } from '../helpers/system-ui-locale'

vi.mock('@/components/liquid-glass/controls/glass/useGlassCanvas', () => ({
  useGlassCanvas: () => ({ canvasRef: null, invalidate: () => {}, stats: () => ({}) }),
}))

const source: SourceItem = {
  id: 'entry-1', title: 'Local fixture [title]', url: 'https://example.org/report/?utm_source=fixture&item=1#part',
  excerpt: 'Test excerpt', publishedAt: '2026-12-20T00:00:00Z', platform: 'hn', region: 'en', sentiment: 'neutral',
  engagementScore: 10, sourceLabel: 'Fixture',
}
const secondary = { ...source, id: 'entry-2', title: 'Other tab', url: 'https://example.org/second' }
const savedSince = '2026-12-21T00:00:00Z'
const saved: SavedArticleItem = {
  ...source, clusterId: 'topic-1', savedAt: savedSince, readAt: savedSince, note: 'Preserve this metadata', tags: ['reference'],
}
const cluster: TopicCluster = {
  id: 'topic-1', headline: 'Local fixture topic', neutralSummary: 'Summary', tags: [], heatIndex: 20,
  temperatureGapScore: 0, temperatureGapLabel: '', sparkline24h: [], cnStances: [], enStances: [],
  sources: [source], hasDebate: false, hasSwarm: false, updatedAt: savedSince,
}
const writeText = vi.fn(async (_value: string) => {})
const saves = vi.fn()
const track = vi.fn()
const noop = () => {}
let root: Root
let host: HTMLElement

const surface = () => document.querySelector<HTMLElement>('[data-editorial-context-menu]')!
const trigger = (kind: string) => host.querySelector<HTMLElement>('[data-editorial-trigger="' + kind + '"]')!
const action = (name: string) => surface().querySelector<HTMLButtonElement>('[data-editorial-action="' + name + '"]')!

function windows(readerWeb?: Partial<NonNullable<NonNullable<PlatformAdapter['desktop']>['readerWeb']>>) {
  const adapter = createBrowserPlatformAdapter()
  adapter.desktop = { platform: 'win32', readerWeb } as PlatformAdapter['desktop']
  setPlatformAdapter(adapter)
}

function fixtureWorkspace(): EditorialWorkspace {
  return {
    saved: [saved], savedUrls: new Set([source.url]), clusters: [cluster], trackings: {},
    track, toggleSave: saves,
    readState: {
      readKeys: new Set(), hydrated: true,
      isClusterRead: () => false, isSourceRead: () => true,
      markClusterRead: vi.fn(), markClusterUnread: vi.fn(), toggleClusterRead: vi.fn(),
      markSourceRead: vi.fn(), markSourceUnread: vi.fn(), toggleSourceRead: vi.fn(),
      markManyRead: vi.fn(), markManyUnread: vi.fn(), reload: vi.fn(async () => {}),
    },
  }
}

beforeEach(async () => {
  const { document: doc, window: fakeWindow } = parseHTML('<html><body><div id="root"></div></body></html>')
  Object.defineProperty(doc, 'oninput', { value: null })
  let active: HTMLElement | null = null
  Object.defineProperty(doc, 'activeElement', { get: () => active ?? doc.body })
  vi.stubGlobal('document', doc)
  vi.stubGlobal('window', fakeWindow)
  for (const name of ['Element', 'HTMLElement', 'Node', 'HTMLButtonElement', 'HTMLInputElement', 'HTMLSelectElement', 'HTMLTextAreaElement', 'HTMLFieldSetElement', 'HTMLFormElement', 'HTMLOutputElement', 'HTMLMeterElement', 'HTMLProgressElement', 'MutationObserver', 'HTMLIFrameElement']) {
    vi.stubGlobal(name, (fakeWindow as unknown as Record<string, unknown>)[name] ?? class {})
  }
  vi.stubGlobal('innerWidth', 1180)
  vi.stubGlobal('innerHeight', 760)
  vi.stubGlobal('navigator', { userAgent: 'GlassNews fixture', clipboard: { writeText } })
  vi.stubGlobal('glassNewsDesktop', undefined)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', noop)
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Fixture does not use the network')))
  vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement) { active = this })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const menu = this.hasAttribute('data-editorial-context-menu')
    return { left: 10, right: 10 + (menu ? 280 : 100), top: 24, bottom: 24 + (menu ? 220 : 34),
      width: menu ? 280 : 100, height: menu ? 220 : 34 } as DOMRect
  })
  fixtureSystemUiLocale('zh-CN')
  dismissToast()
  windows()
  host = doc.getElementById('root')!
  root = (await import('react-dom/client')).createRoot(host)
})

afterEach(async () => {
  await act(() => {
    dismissEditorialMenu()
    root.unmount()
  })
  resetReaderTabsForTests()
  resetPlatformAdapter()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

function OverlayObserver() {
  return h('span', { 'data-observed-overlay': String(useEditorialMenuOpen()) })
}

async function render(content: ReactNode, workspace?: EditorialWorkspace) {
  await act(() => root.render(h(EDITORIAL_TEST_HOST, { content, workspace })))
}
function EDITORIAL_TEST_HOST({ content, workspace }: { content: ReactNode; workspace?: EditorialWorkspace }) {
  return h(EditorialWorkspaceContext.Provider, { value: workspace }, h(Fragment, null,
    content, h(OverlayObserver), h(EditorialContextMenu), h('button', { id: 'outside' }, 'Outside')))
}

async function event(type: string, node: EventTarget, extras: Record<string, unknown> = {}) {
  const input = new window.Event(type, { bubbles: true, cancelable: true })
  Object.assign(input, extras)
  await act(() => { node.dispatchEvent(input) })
  return input
}
const context = (node: EventTarget) => event('contextmenu', node, { clientX: 1178, clientY: 757 })
const key = (node: EventTarget, value: string, extra?: Record<string, unknown>) => event('keydown', node, { key: value, ...extra })

describe('R30 Windows editorial context menu', () => {
  it('opens a real channel row, clamps against both edges, isolates shortcuts and restores focus', async () => {
    const onSelect = vi.fn(), onOpenInNewTab = vi.fn(), onToggleRead = vi.fn(), onToggleSave = vi.fn()
    const workspace = fixtureWorkspace()
    await render(h(ChannelRow, {
      item: source, index: 0, settings: cloneDefaultSettings(), active: false, read: false, saved: false,
      onSelect, onOpenInNewTab, onToggleRead, onToggleSave,
    }), workspace)
    const row = trigger('channel')
    row.focus()
    expect((await context(row)).defaultPrevented).toBe(true)
    expect(surface().getAttribute('role')).toBe('menu')
    expect(surface().getAttribute('data-glass-host')).toBeNull()
    expect([surface().style.left, surface().style.top]).toEqual(['892px', '532px'])
    expect(host.querySelector('[data-observed-overlay]')?.getAttribute('data-observed-overlay')).toBe('true')
    expect(document.activeElement).toBe(action('open-tab'))
    await key(window, 'End')
    expect(document.activeElement).toBe(action('copy-markdown'))
    await key(window, 'ArrowDown')
    expect(document.activeElement).toBe(action('open-tab'))
    await key(window, 'ArrowDown')
    expect(document.activeElement).toBe(action('read'))
    await key(window, 'Home')
    expect(document.activeElement).toBe(action('open-tab'))
    await key(window, 'ArrowUp')
    expect(document.activeElement).toBe(action('copy-markdown'))
    await key(window, 'Home')
    await key(window, 'Enter')
    expect(surface()).toBeNull()
    expect(document.activeElement).toBe(row)
    expect(onOpenInNewTab).toHaveBeenCalledExactlyOnceWith(source)
    expect(onSelect).not.toHaveBeenCalled()
    expect(onToggleRead).not.toHaveBeenCalled()
    expect(onToggleSave).not.toHaveBeenCalled()
    await key(row, 'F10', { shiftKey: true })
    expect(surface()).not.toBeNull()
    await act(() => action('follow').click())
    expect(track).toHaveBeenCalledExactlyOnceWith(cluster.id, 'watching')
    await context(row)
    await key(window, 'Escape')
    expect(surface()).toBeNull()
    expect(document.activeElement).toBe(row)
    await context(row)
    await event('pointerdown', host.querySelector('#outside')!)
    expect(surface()).toBeNull()
    expect(host.querySelector('[data-observed-overlay]')?.getAttribute('data-observed-overlay')).toBe('false')
  })

  it('keeps the original-page suppression active before exposing or focusing the paper', async () => {
    let acknowledge!: (value: boolean) => void
    const setVisible = vi.fn(() => new Promise<boolean>((done) => { acknowledge = done }))
    windows({ setVisible })
    await render(h('button', editorialTriggerProps('hotspot', () => ({ title: source.title, url: source.url })), source.title))
    const row = trigger('hotspot')
    row.focus()
    await context(row)
    expect(setVisible).toHaveBeenCalledExactlyOnceWith(false)
    expect(surface().getAttribute('aria-hidden')).toBe('true')
    expect(document.activeElement).toBe(row)
    expect(host.querySelector('[data-observed-overlay]')?.getAttribute('data-observed-overlay')).toBe('true')
    await act(() => acknowledge(true))
    expect(surface().hasAttribute('aria-hidden')).toBe(false)
    expect(document.activeElement).toBe(action('copy-link'))
    await context(row)
    await key(window, 'Escape')
    await act(() => acknowledge(false))
    expect(surface()).toBeNull()
  })

  it('binds a hotspot to its real topic, primary source, and existing dossier operation', async () => {
    const addItem = vi.fn(async () => ({ id: 'added-local' }))
    const list = vi.fn(async () => [{ id: 'fixture-dossier', title: 'Example dossier' }])
    vi.stubGlobal('glassNewsDesktop', { dossier: { list, addItem } })
    const onToggleWatch = vi.fn()
    const workspace = { ...fixtureWorkspace(), savedUrls: new Set<string>() }
    await render(h(LiveWireRail, {
      settings: cloneDefaultSettings(), regionFilter: 'all', onRegionChange: noop, showRegions: false,
      clusters: [cluster], selectedClusterId: cluster.id, sortMode: 'heat', onSortChange: noop,
      trackings: {}, unreadCountByTopic: {}, onToggleWatch, onOpenSourcesSettings: noop,
      onSelectCluster: vi.fn(), translationVisible: false,
    }), workspace)
    await context(trigger('hotspot'))
    await act(() => action('follow').click())
    expect(onToggleWatch).toHaveBeenCalledExactlyOnceWith(cluster.id)
    await context(trigger('hotspot'))
    await act(() => action('bookmark').click())
    expect(saves).toHaveBeenCalledExactlyOnceWith(source, cluster.id)
    await context(trigger('hotspot'))
    await act(() => action('dossier').click())
    expect(list).toHaveBeenCalledExactlyOnceWith({ limit: 30 })
    expect(document.activeElement).toBe(action('back'))
    await act(() => action('dossier-choice').click())
    expect(addItem).toHaveBeenCalledExactlyOnceWith('fixture-dossier', {
      itemKind: 'topic', entityId: cluster.id, title: cluster.headline, url: source.url, excerpt: cluster.neutralSummary,
    })
    expect(surface()).toBeNull()
  })

  it('opens the saved entry in the mounted reader deck and keeps toolbar/title actions live', async () => {
    const workspace = fixtureWorkspace()
    const onToggleSave = vi.fn()
    const secondSaved = { ...saved, ...secondary, note: 'Different saved note' }
    const settings = cloneDefaultSettings()
    const savedArticles = [saved, secondSaved]
    const savedUrlSet = new Set(savedArticles.map((item) => item.url))
    await render(h(Fragment, null,
      h(SavedRow, {
        item: secondSaved, active: false, isRead: true, onSelect: vi.fn(),
        onRemove: onToggleSave, onOpenInNewTab: openEditorialReaderTab,
      }),
      h(SavedArticlePane, {
        activeSaved: saved, savedArticles, savedUrlSet, settings,
        onToggleSaveArticle: onToggleSave, onOpenDebate: vi.fn(),
      }),
    ), workspace)
    expect(getReaderTabsSnapshot().tabs).toHaveLength(1)
    await context(trigger('saved'))
    await act(() => action('open-tab').click())
    expect(getReaderTabsSnapshot().tabs).toHaveLength(2)
    expect(host.querySelector('[data-reader-tab-deck] [role="tab"][aria-selected="true"]')?.textContent).toBe(secondary.title)
    expect(trigger('title').textContent).toBe(secondary.title)
    await context(trigger('toolbar'))
    expect(action('read')).not.toBeNull()
    await act(() => action('read').click())
    expect(workspace.readState.markSourceUnread).toHaveBeenCalledWith(expect.objectContaining({ url: secondary.url }))
    await context(trigger('title'))
    await act(() => action('copy-link').click())
    expect(writeText).toHaveBeenCalledExactlyOnceWith(secondary.url)
  })

  it('uses the same real tab action for current reader without cloning an existing tab', async () => {
    const settings = cloneDefaultSettings()
    await render(h(ReaderTabDeck, { source, settings, isSaved: false, onToggleSave: noop }))
    await context(trigger('toolbar'))
    await act(() => action('open-tab').click())
    expect(getReaderTabsSnapshot().tabs).toHaveLength(1)
    await context(trigger('title'))
    await act(() => action('copy-markdown').click())
    expect(writeText).toHaveBeenCalledExactlyOnceWith('[Local fixture \\[title\\]](https://example.org/report/?item=1#part)')
  })

  it('does not bind non-Windows or editable controls and reports clipboard refusal honestly', async () => {
    const adapter = createBrowserPlatformAdapter()
    setPlatformAdapter(adapter)
    expect(editorialTriggerProps('title', () => ({ title: 'Plain fixture' }))).toBeUndefined()
    windows()
    const subject: EditorialSubject = { title: source.title, url: source.url }
    await render(h('div', editorialTriggerProps('toolbar', () => subject),
      h('input', { 'aria-label': 'Fixture input' })))
    const input = host.querySelector('input')!
    expect((await context(input)).defaultPrevented).toBe(false)
    expect(surface()).toBeNull()
    await context(trigger('toolbar'))
    writeText.mockRejectedValueOnce(new Error('Clipboard refused'))
    await act(() => action('copy-link').click())
    expect(getToast()?.message).toBe('没能复制到剪贴板')
  })
})

describe('editorial action guards', () => {
  it('keeps semantic URL components and escapes Markdown without altering article identity', () => {
    const link = cleanEditorialLink('https://example.org/report(a)/?id=2&id=1&utm_campaign=test&keep=%20#section')
    expect(link).toBe('https://example.org/report(a)/?id=2&id=1&keep=%20#section')
    expect(cleanEditorialLink('file:///C:/fixture/article.txt')).toBeUndefined()
    expect(cleanEditorialLink('not a URL')).toBeUndefined()
    expect(editorialMarkdownLink('Title [one]\nnew line', link!)).toBe(
      '[Title \\[one\\] new line](https://example.org/report%28a%29/?id=2&id=1&keep=%20#section)',
    )
    expect(editorialMenuPosition({ x: -10, y: -20 }, { width: 500, height: 500 }, { width: 300, height: 300 }))
      .toEqual({ x: 8, y: 8 })
  })

  it('does not offer guessed follow targets and clears only the chosen saved read timestamp', () => {
    expect(resolveEditorialTopic([cluster], { id: 'other', url: source.url })).toBe(cluster.id)
    expect(resolveEditorialTopic([cluster, { ...cluster, id: 'also-match' }], source)).toBeUndefined()
    expect(resolveEditorialTopic([cluster], secondary)).toBeUndefined()
    const another = { ...saved, ...secondary }
    const state = { savedArticles: [saved, another] } as WorkspaceV1
    const updated = markSavedArticleUnread(state, saved.url)
    expect(updated.savedArticles?.[0]).toEqual({ ...saved, readAt: undefined })
    expect(updated.savedArticles?.[1]).toBe(another)
    expect(markSavedArticleUnread(updated, saved.url)).toBe(updated)
  })
})

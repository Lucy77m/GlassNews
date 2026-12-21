import { act, createElement as h, useState } from 'react'
import type { Root } from 'react-dom/client'
import { DatabaseSync } from 'node:sqlite'
import { parseHTML } from 'linkedom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import type { ReadStateController } from '@/lib/use-read-state'
import type { ReadingProgress, ReadingProgressWriteInput } from '@/contracts/r8'
import type { PlatformAdapter } from '@/platform'
import { matchingResumeProgress, resolveResumeOffset, selectContinueReading } from '@/lib/continue-reading'
import { readerEscapeLayer, resolveReadingFlowKey } from '@/lib/reading-flow-keys'
import { getClusterReadKeys, isClusterReadInSet, isSourceReadInSet, normalizeReadUrl, toUrlReadKey } from '@/lib/read-state-keys'
import { migrateDatabase } from '../../electron/backend/database'
import { getReadingProgress, listReadingProgress, saveReadingProgress } from '../../electron/backend/reading-progress'
import { fixtureSystemUiLocale } from '../helpers/system-ui-locale'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))
vi.mock('@/components/liquid-glass/controls/glass/useGlassCanvas', () => ({
  useGlassCanvas: () => ({ canvasRef: null, invalidate: () => {}, stats: () => ({}) }),
}))

const AT = '2026-12-21T13:00:00.000Z'
const LATER = '2026-12-22T13:00:00.000Z'
const noop = () => {}
const makeArticle = (id: string): SourceItem => ({
  id, platform: 'hn', title: 'Synthetic Article ' + id, excerpt: 'Local test only',
  url: `https://example.test/articles/${id}`, publishedAt: AT, region: 'en', engagementScore: 0, sentiment: 'neutral',
})
const makeTopic = (id: string, sources: SourceItem[], heat: number): TopicCluster => ({
  id, headline: 'Synthetic Topic ' + id, neutralSummary: 'Local test only', tags: [], category: 'tech',
  heatIndex: heat, temperatureGapScore: 0, temperatureGapLabel: '', sparkline24h: [],
  cnStances: [], enStances: [], sources, hasDebate: false, hasSwarm: false, updatedAt: AT,
})
const fixtureProgress = (id: string, scrollRatio: number, updatedAt = AT): ReadingProgress => {
  const articleUrl = `https://example.test/${id}?utm_source=example`
  return { articleUrl, normalizedUrl: normalizeReadUrl(articleUrl), scrollRatio, blockIndex: 1, scrollTop: 250, updatedAt }
}

describe('R30 W3 reading action contracts', () => {
  it('leaves controls, IME, blocked overlays and repeats of mutating shortcuts alone', () => {
    const baseline = { defaultPrevented: false, isComposing: false, keyCode: 0, ctrlKey: false,
      metaKey: false, altKey: false, shiftKey: false, repeat: false, target: null }
    expect(resolveReadingFlowKey({ ...baseline, key: 'j', repeat: true })).toBe('next')
    expect(resolveReadingFlowKey({ ...baseline, key: 'Enter' })).toBe('open')
    expect(resolveReadingFlowKey({ ...baseline, key: ']' })).toBe('next-tab')
    for (const override of [{ isComposing: true }, { keyCode: 229 }, { ctrlKey: true }, { shiftKey: true },
      { defaultPrevented: true }, { repeat: true }, { target: { tagName: 'INPUT' } as unknown as EventTarget }]) {
      expect(resolveReadingFlowKey({ ...baseline, key: 's', ...override })).toBeUndefined()
    }
    expect(resolveReadingFlowKey({ ...baseline, key: 'Escape' }, true)).toBeUndefined()
    expect(readerEscapeLayer({ more: true, related: true, exit: true })).toBe('more')
    expect(readerEscapeLayer({ original: true, related: true, exit: true })).toBe('original')
    expect(readerEscapeLayer({ related: true, exit: true })).toBe('related')
  })

  it('filters before taking five and restores exact URLs and offsets without fabricating history or titles', () => {
    const values = [fixtureProgress('too-low', 0.049), fixtureProgress('too-high', 0.901),
      fixtureProgress('bad-date', 0.3, 'not-a-date'), fixtureProgress('done', 1),
      fixtureProgress('five', 0.05), fixtureProgress('ninety', 0.9), fixtureProgress('middle', 0.5),
      fixtureProgress('another', 0.4), fixtureProgress('last', 0.85), fixtureProgress('new-first', 0.2, LATER)]
    const selected = selectContinueReading(values)
    expect(selected).toHaveLength(5)
    expect(selected[0].source.title).toBe('example.test/new-first')
    expect(selected[0].source.publishedAt).toBe('')
    expect(selected.some(({ progress }) => progress.scrollRatio === 0.05)).toBe(true)
    expect(selected.every(({ progress }) => progress.scrollRatio <= 0.9)).toBe(true)
    const intent = { progress: fixtureProgress('five', 0.05), nonce: 1 }
    expect(matchingResumeProgress(intent, 'https://example.test/five?utm_campaign=other')).toBe(intent.progress)
    expect(matchingResumeProgress(intent, 'https://example.test/not-five')).toBeUndefined()
    expect(resolveResumeOffset(intent.progress, 900, 340)).toBe(340)
    expect(resolveResumeOffset(intent.progress, 200)).toBe(200)
    expect(resolveResumeOffset({ ...intent.progress, scrollTop: 0 }, 600)).toBe(30)
  })

  it('uses the existing SQLite progress row for exact completion and deletion; stale commands write nothing', () => {
    const db = new DatabaseSync(':memory:')
    try {
      migrateDatabase(db)
      const a = fixtureProgress('a', 0.2)
      const b = fixtureProgress('b', 0.6)
      saveReadingProgress(a, db, AT)
      saveReadingProgress(b, db, AT)
      const complete: ReadingProgressWriteInput = { action: 'complete', articleUrl: a.articleUrl, expectedUpdatedAt: AT }
      expect(saveReadingProgress(complete, db, LATER)).toMatchObject({ scrollRatio: 1, blockIndex: 1, scrollTop: 250, updatedAt: LATER })
      expect(saveReadingProgress({ action: 'remove', articleUrl: a.articleUrl, expectedUpdatedAt: AT }, db)).toBeNull()
      expect(getReadingProgress(a.articleUrl, db)?.scrollRatio).toBe(1)
      expect(saveReadingProgress({ action: 'remove', articleUrl: b.articleUrl, expectedUpdatedAt: AT }, db)?.scrollRatio).toBe(0.6)
      expect(listReadingProgress(500, db).map(({ normalizedUrl }) => normalizedUrl)).toEqual([a.normalizedUrl])
      expect(db.prepare("SELECT value FROM schema_meta WHERE key='version'").get()?.value).toBe('24')
    } finally {
      db.close()
    }
  })
})

describe('R30 W3 Windows reader keyboard handoff', () => {
  let root: Root
  let host: HTMLElement
  let adapter: PlatformAdapter
  let activeElement: HTMLElement | null
  let resetPlatform: () => void
  let frameId = 0
  const pending = new Map<number, FrameRequestCallback>()
  const documentRead = vi.fn()
  const dossierAdd = vi.fn()
  const saveToggle = vi.fn()
  const trackToggle = vi.fn()
  const first = makeArticle('first')
  const second = makeArticle('second')
  const third = makeArticle('third')
  const clusterA = makeTopic('A', [first], 85)
  const clusterB = makeTopic('B', [second, third], 65)
  const fixtures = [clusterA, clusterB]
  const bodyBlocks = [{ type: 'paragraph' as const, text: 'One real fixture paragraph.' },
    { type: 'paragraph' as const, text: 'Second fixture paragraph.' }]

  beforeEach(async () => {
    const { document: doc, window: dom } = parseHTML('<html><body><div id="root"></div></body></html>')
    Object.defineProperty(doc, 'oninput', { value: null })
    activeElement = null
    Object.defineProperty(doc, 'activeElement', { get: () => activeElement ?? doc.body })
    vi.stubGlobal('document', doc)
    vi.stubGlobal('window', dom)
    for (const name of ['Element', 'HTMLElement', 'Node', 'HTMLButtonElement', 'HTMLInputElement', 'HTMLSelectElement',
      'HTMLTextAreaElement', 'HTMLIFrameElement', 'HTMLFormElement', 'HTMLFieldSetElement', 'HTMLProgressElement', 'MutationObserver']) {
      vi.stubGlobal(name, (dom as unknown as Record<string, unknown>)[name] ?? class {})
    }
    vi.stubGlobal('navigator', { userAgent: 'GlassNews isolated fallback' })
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => { pending.set(++frameId, fn); return frameId })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => pending.delete(id))
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('No network in isolated test')))
    vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function(this: HTMLElement) { activeElement = this })
    Object.defineProperty(HTMLElement.prototype, 'getClientRects', {
      configurable: true,
      value() { return this.closest('[hidden],[aria-hidden="true"]') ? [] : [{ width: 400, height: 100 }] },
    })
    Object.defineProperty(dom, 'glassNewsDesktop', {
      configurable: true,
      value: { dossier: { list: async () => [], addItem: dossierAdd.mockReset() }, progress: { listCatchUp: async () => [] } },
    })
    fixtureSystemUiLocale('zh-CN')
    const platform = await import('@/platform')
    adapter = platform.createBrowserPlatformAdapter()
    adapter.desktop = { platform: 'win32' } as PlatformAdapter['desktop']
    adapter.backend.readArticle = documentRead.mockReset().mockImplementation(async ({ url }: { url: string }) => ({
      urlHash: 'fixture', url, status: 'ok', title: 'Synthetic Article', fetchedAt: AT,
      plainText: bodyBlocks.map(({ text }) => text).join('\n'), blocks: bodyBlocks,
    }))
    platform.setPlatformAdapter(adapter)
    resetPlatform = platform.resetPlatformAdapter
    const { clearReaderTabsInDeck } = await import('@/lib/reader-tabs')
    clearReaderTabsInDeck()
    saveToggle.mockReset()
    trackToggle.mockReset()
    host = doc.getElementById('root')!
    root = (await import('react-dom/client')).createRoot(host)
  })

  afterEach(async () => {
    await act(() => root.unmount())
    pending.clear()
    resetPlatform()
    Reflect.deleteProperty(window, 'glassNewsDesktop')
    Reflect.deleteProperty(HTMLElement.prototype, 'getClientRects')
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  async function frames(rounds = 4) {
    for (let i = 0; i < rounds && pending.size; i++) {
      const callbacks = [...pending.values()]
      pending.clear()
      await act(async () => { callbacks.forEach((callback) => callback(i * 17)) })
    }
  }

  function element<T extends HTMLElement>(selector: string): T {
    const node = host.querySelector<T>(selector)
    if (!node) throw new Error('Missing fixture element ' + selector)
    return node
  }

  async function key(keyName: string, from?: HTMLElement, extra: Record<string, unknown> = {}) {
    const event = new window.Event('keydown', { bubbles: true, cancelable: true })
    Object.assign(event, { key: keyName, code: keyName, keyCode: 0, isComposing: false,
      ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, repeat: false, ...extra })
    await act(async () => { (from ?? document.activeElement ?? document.body).dispatchEvent(event) })
    return event
  }

  function readModel() {
    const keys = new Set<string>()
    const mark = (items: string[]) => items.forEach((item) => keys.add(item))
    const unmark = (items: string[]) => items.forEach((item) => keys.delete(item))
    const readState: ReadStateController = {
      readKeys: keys, hydrated: true, reload: async () => {},
      markClusterRead: vi.fn((item) => mark(getClusterReadKeys(item))),
      markClusterUnread: vi.fn((item) => unmark(getClusterReadKeys(item))),
      markSourceRead: vi.fn((item) => mark([toUrlReadKey(item.url)])),
      markSourceUnread: vi.fn((item) => unmark([toUrlReadKey(item.url)])),
      toggleSourceRead: noop, toggleClusterRead: noop, markManyRead: mark, markManyUnread: unmark,
      isClusterRead: (item) => isClusterReadInSet(item, keys), isSourceRead: (item) => isSourceReadInSet(item, keys),
    }
    return readState
  }

  it('moves the actual rail focus without reading, enters the multi-source article, cycles live tabs and escapes to its origin', async () => {
    const [view, settings, contexts, tabs] = await Promise.all([
      import('@/views/pulse/PulseView'), import('@/settings/defaults'), import('@/lib/editorial-workspace'), import('@/lib/reader-tabs'),
    ])
    const readState = readModel()
    function Fixture() {
      const [id, select] = useState(clusterA.id)
      return h(contexts.EditorialWorkspaceContext.Provider, { value: {
        readState, clusters: fixtures, saved: [], savedUrls: new Set<string>(), trackings: {}, track: trackToggle, toggleSave: saveToggle,
      } }, h(view.PulseView, {
        clusters: fixtures, domainFilter: 'all', customTopicMatches: new Map(),
        settings: settings.DEFAULT_SETTINGS, trackings: {}, unreadCountByTopic: {}, savedUrls: new Set<string>(),
        selectedClusterId: id, onSelectCluster: select, readState, onEditTopic: noop,
        getTopicActions: () => [], onSubfilterMenuOpenChange: noop, onResetDomain: noop,
        onSetTrackingStatus: trackToggle, onTogglePin: noop, onSaveSnapshot: noop, onToggleSaveArticle: saveToggle, onSyncAll: noop,
        onOpenChangeLog: noop, onContrast: noop, onDebate: noop, onOpenChannels: noop, onOpenSourcesSettings: noop, onCapture: noop,
      }))
    }

    await act(async () => { root.render(h(Fixture)) })
    expect(element('[data-pulse-key-row="A"]').getAttribute('aria-current')).toBe('true')
    expect(element('[data-r30-reading-flow]').dataset.r30ReadingSource).toBe(first.id)
    expect((await key('j')).defaultPrevented).toBe(true)
    await frames()
    expect(element('[data-pulse-key-cursor="true"]').dataset.pulseKeyRow).toBe('B')
    expect(document.activeElement).toBe(element('[data-pulse-key-row="B"]'))
    expect(element('[data-pulse-key-row="A"]').getAttribute('aria-current')).toBe('true')
    expect(readState.markClusterRead).not.toHaveBeenCalled()
    await key('Enter')
    await frames()
    expect(element('[data-pulse-key-row="B"]').getAttribute('aria-current')).toBe('true')
    expect(element('[data-r30-reading-flow]').dataset.r30ReadingSource).toBe(second.id)
    expect(document.activeElement).toBe(element('[data-r30-reading-flow]'))
    expect(readState.markClusterRead).toHaveBeenCalledExactlyOnceWith(clusterB)
    await key('s')
    expect(saveToggle).toHaveBeenCalledExactlyOnceWith(second, clusterB.id)
    await key('m')
    expect(readState.markSourceUnread).toHaveBeenCalledExactlyOnceWith(second)

    await act(async () => { tabs.openReaderTabInDeck(first) })
    expect(tabs.getReaderTabsSnapshot().tabs).toHaveLength(2)
    expect((await key('[', element('[data-r30-reading-flow]'))).defaultPrevented).toBe(true)
    await frames()
    expect(element('[data-r30-reading-flow]').dataset.r30ReadingSource).toBe(second.id)
    expect((await key(']', element('[data-r30-reading-flow]'))).defaultPrevented).toBe(true)
    await frames()
    expect(element('[data-r30-reading-flow]').dataset.r30ReadingSource).toBe(first.id)
    await key('w', element('[data-r30-reading-flow]'))
    expect(trackToggle).toHaveBeenCalledExactlyOnceWith(clusterA.id, 'watching')

    await key('d', element('[data-r30-reading-flow]'))
    await frames()
    expect(element('[data-r30-reader-dossier]').getAttribute('aria-expanded')).toBe('true')
    expect(dossierAdd).not.toHaveBeenCalled()
    await key('Escape', element('[role="menu"] input'))
    expect(element('[data-r30-reader-dossier]').getAttribute('aria-expanded')).not.toBe('true')
    expect(host.querySelector('[data-r30-reading-flow]')).not.toBeNull()
    await key('Escape', element('[data-r30-reading-flow]'))
    await frames()
    expect(host.querySelector('[data-r30-reading-flow]')).toBeNull()
    expect(document.activeElement).toBe(element('[data-pulse-key-row="B"]'))
  })

  it('opens one saved 5% article, positions its actual block, then handles finish/remove without silently altering other progress', async () => {
    const { ProgressWorkspace } = await import('@/views/pulse/ProgressWorkspace')
    const { DEFAULT_SETTINGS } = await import('@/settings/defaults')
    const db = new DatabaseSync(':memory:')
    try {
      migrateDatabase(db)
      const a = fixtureProgress('at-five', 0.05)
      const b = fixtureProgress('at-ninety', 0.9, LATER)
      const excluded = fixtureProgress('below-five', 0.04, LATER)
      for (const row of [a, b, excluded]) saveReadingProgress(row, db, row.updatedAt)
      const progressSave = vi.fn(async (input: ReadingProgressWriteInput) => saveReadingProgress(input, db, '2026-12-23T13:00:00.000Z'))
      adapter.readingProgress = { get: async (url) => getReadingProgress(url, db), list: async (limit) => listReadingProgress(limit, db), save: progressSave }
      await act(() => root.render(h(ProgressWorkspace, { settings: { ...DEFAULT_SETTINGS, reading: { ...DEFAULT_SETTINGS.reading, recordHistory: false } },
        mode: 'catch-up', savedUrls: new Set<string>(), onSave: noop })))
      expect(host.querySelectorAll('[data-continue-open]')).toHaveLength(2)
      const card = Array.from(host.querySelectorAll<HTMLButtonElement>('[data-continue-open]')).find((item) => item.textContent?.includes('at-five'))!
      await act(() => card.click())
      const body = element<HTMLDivElement>('[data-reader-body]')
      Object.defineProperties(body, { scrollHeight: { value: 1200 }, clientHeight: { value: 200 }, scrollTop: { configurable: true, writable: true, value: 0 } })
      Object.defineProperty(body, 'getBoundingClientRect', { value: () => ({ top: 100 }) })
      Object.defineProperty(element('[data-block-index="1"]'), 'getBoundingClientRect', { value: () => ({ top: 425 }) })
      await frames()
      expect(body.scrollTop).toBe(325)
      expect(progressSave).not.toHaveBeenCalled()
      await key('Escape', element('[data-r30-reading-flow]'))
      await frames()
      expect(document.activeElement).toBe(card)
      const item = card.closest('li')!
      await act(() => item.querySelector<HTMLButtonElement>('[data-continue-complete]')!.click())
      expect(progressSave).toHaveBeenLastCalledWith({ action: 'complete', articleUrl: a.articleUrl, expectedUpdatedAt: AT })
      expect(getReadingProgress(a.articleUrl, db)?.scrollRatio).toBe(1)
      await act(() => element<HTMLButtonElement>('[data-continue-remove]').click())
      expect(progressSave).toHaveBeenLastCalledWith({ action: 'remove', articleUrl: b.articleUrl, expectedUpdatedAt: LATER })
      expect(getReadingProgress(b.articleUrl, db)).toBeNull()
      expect(getReadingProgress(excluded.articleUrl, db)?.scrollRatio).toBe(0.04)
      expect(host.querySelectorAll('[data-continue-open]')).toHaveLength(0)
    } finally {
      db.close()
    }
  })
})

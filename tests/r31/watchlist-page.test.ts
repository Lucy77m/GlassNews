import { act, createElement as h, type ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SavedArticleItem } from '@/contracts/workspace'
import { createBrowserPlatformAdapter, setPlatformAdapter } from '@/platform'
import { cloneDefaultSettings } from '@/settings/constants'
import { dispatch, installDom, required, typeInto } from './support/desktop-shell'

vi.mock('@/components/reader/ArticleReaderPane', () => ({ ArticleReaderPane: () => h('article', { 'data-reader': '' }) }))
vi.mock('@/components/dossier/AddToDossierButton', () => ({ AddToDossierButton: () => null }))

const highlights = { list: vi.fn(), update: vi.fn(), remove: vi.fn() }
const highlight = (id: string, note = '') => ({
  id, articleUrl: 'https://example.org/' + id, articleTitle: '标题 ' + id, quoteText: '摘录 ' + id, note, color: 'amber',
  category: 'fact', createdAt: '2026-12-20T00:00:00Z', updatedAt: '2026-12-20T00:00:00Z',
})
const stats = {
  windowDays: 7, totalRead: 12, readLast7d: 8, readLast30d: 11, streakDays: 3, daily: [{ date: '2026-12-20', count: 8 }],
  byCategory: [], byDomain: [], noisySources: [],
}

let host: HTMLElement
let root: Root
// React looks at the document when it loads, so it has to load after the test document exists.
let createRoot: typeof import('react-dom/client').createRoot
const state = (kind: string) => host.querySelector<HTMLElement>(`.gn-content-state[data-kind="${kind}"]`)
const button = (name: string | RegExp, parent: ParentNode = host) => {
  const found = Array.from(parent.querySelectorAll<HTMLButtonElement>('button')).find((node) => {
    const text = (node.getAttribute('aria-label') ?? node.textContent ?? '').trim()
    return typeof name === 'string' ? text === name : name.test(text)
  })
  if (!found) throw new Error('Missing button: ' + name)
  return found
}
const render = (node: ReactNode) => act(async () => { root.render(node) })
const settle = (ms = 300) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const bridge = (value: object) => Object.assign(window, { glassNewsDesktop: value })

beforeEach(async () => {
  host = installDom().host
  vi.useFakeTimers()
  createRoot = (await import('react-dom/client')).createRoot
  root = createRoot(host)
  const adapter = createBrowserPlatformAdapter()
  setPlatformAdapter({ ...adapter, highlights: { ...adapter.highlights, ...highlights } })
  highlights.list.mockReset().mockResolvedValue([highlight('a'), highlight('b')])
  highlights.update.mockReset()
  highlights.remove.mockReset().mockResolvedValue(true)
})
afterEach(async () => {
  await act(() => root.unmount())
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('R31 W4 reading statistics', () => {
  const card = async () => h((await import('@/components/watchlist/ReadingStatsCard')).ReadingStatsCard)

  it('takes one line until the reader asks for the details', async () => {
    bridge({ r21: { stats: { getReadingStats: async () => stats } } })
    await render(await card())
    const region = required('section[aria-label="本地阅读统计"]', host)
    expect(region.textContent).toContain('累计阅读')
    expect(region.textContent).toContain('12')
    expect(region.querySelector('svg[role="img"]')).toBeNull()
    const more = button(/阅读统计/, region)
    expect(more.getAttribute('aria-expanded')).toBe('false')
    await dispatch('click', more)
    expect(region.querySelector('svg[role="img"]')).not.toBeNull()
  })

  it('tells a failed read apart from an empty history and offers a retry', async () => {
    const getReadingStats = vi.fn().mockRejectedValueOnce(new Error('locked')).mockResolvedValue(stats)
    bridge({ r21: { stats: { getReadingStats } } })
    await render(await card())
    expect(host.textContent).not.toContain('暂无本地阅读记录')
    await dispatch('click', button('重试'))
    expect(host.textContent).toContain('累计阅读')
  })
})

describe('R31 W4 highlights', () => {
  async function mount() {
    const { HighlightsMainPane } = await import('@/views/watchlist/HighlightsTab')
    const { HighlightsRail } = await import('@/views/watchlist/HighlightsRail')
    const { useHighlightsWallState } = await import('@/views/watchlist/useHighlightsWallState')
    function Wall() {
      const wall = useHighlightsWallState(true)
      return h('div', null, h('aside', null, h(HighlightsRail, { state: wall })), h('main', null, h(HighlightsMainPane, {
        state: wall, savedUrlSet: new Set<string>(), onToggleSaveArticle: () => {}, onGoRealtime: () => {},
      })))
    }
    await render(h(Wall))
    await settle()
  }

  it('shows a failed read as a failure with a retry, never as an empty collection', async () => {
    highlights.list.mockRejectedValueOnce(new Error('locked'))
    await mount()
    expect(host.textContent).not.toContain('暂无高亮摘录')
    expect(state('error')).not.toBeNull()
    await dispatch('click', button('重试'))
    await settle()
    expect(host.textContent).toContain('摘录 a')
  })

  it('offers to clear the filter that hides every highlight', async () => {
    await mount()
    await typeInto(required<HTMLInputElement>('aside input[type="search"]', host), '没有这个词')
    await dispatch('click', button('清除筛选', required('aside', host)))
    expect(required('aside', host).textContent).toContain('摘录 b')
  })

  it('keeps an unsaved note while another highlight is open', async () => {
    await mount()
    await typeInto(required<HTMLTextAreaElement>('#gn-hl-wall-note', host), '还没保存')
    await dispatch('click', button(/摘录 b/, required('aside', host)))
    expect(required<HTMLTextAreaElement>('#gn-hl-wall-note', host).value).toBe('')
    await dispatch('click', button(/摘录 a/, required('aside', host)))
    expect(required<HTMLTextAreaElement>('#gn-hl-wall-note', host).value).toBe('还没保存')
  })

  it('keeps three visible actions, moves the rest into a menu and confirms a deletion', async () => {
    const { useConfirmRequest } = await import('@/lib/confirm-store')
    const seen: { current: ReturnType<typeof useConfirmRequest> } = { current: null }
    function Probe() { seen.current = useConfirmRequest(); return null }
    await mount()
    const probe = document.createElement('div')
    const probeRoot = createRoot(probe)
    await act(async () => { probeRoot.render(h(Probe)) })
    await dispatch('click', button(/^更多操作/, required('main', host)))
    for (const name of ['导出汇总 .md', '写入笔记库', '原网页']) button(name)
    await dispatch('click', button('删除'))
    expect(highlights.remove).not.toHaveBeenCalled()
    expect(seen.current?.title).toContain('标题 a')
    await act(async () => { seen.current!.settle(true) })
    expect(highlights.remove).toHaveBeenCalledWith('a')
    await act(() => probeRoot.unmount())
  })
})

describe('R31 W4 reading history', () => {
  const pane = async () => h((await import('@/views/watchlist/ReadingHistoryPane')).ReadingHistoryPane, { settings: cloneDefaultSettings() })
  const entry = { normalizedUrl: 'u', url: 'https://example.org/u', title: '读过的文章', platform: 'rss', lastReadAt: '2026-12-20T00:00:00Z',
    firstReadAt: '2026-12-20T00:00:00Z', visitCount: 1, progressRatio: 0.5 }

  it('uses the shared states for a failure and for an empty search', async () => {
    const list = vi.fn().mockResolvedValueOnce({ ok: false, error: '数据库被占用' }).mockResolvedValue({ ok: true, items: [], total: 0 })
    bridge({ r23: { readingHistory: { list } } })
    await render(await pane())
    await settle()
    expect(state('error')!.textContent).toContain('数据库被占用')
    await dispatch('click', button('重试', state('error')!))
    await settle()
    expect(state('empty')).not.toBeNull()
    await typeInto(required<HTMLInputElement>('input[type="search"]', host), '查无')
    await settle()
    await dispatch('click', button('清除筛选'))
    expect(required<HTMLInputElement>('input[type="search"]', host).value).toBe('')
  })

  it('names the article on every row action and asks before clearing everything', async () => {
    const clear = vi.fn(async () => ({ ok: true }))
    bridge({ r23: { readingHistory: { list: async () => ({ ok: true, items: [entry], total: 1 }), clear } } })
    const { useConfirmRequest } = await import('@/lib/confirm-store')
    const seen: { current: ReturnType<typeof useConfirmRequest> } = { current: null }
    function Probe() { seen.current = useConfirmRequest(); return null }
    await render(h('div', null, h(Probe), await pane()))
    await settle()
    expect(button(/^删除这条阅读记录/).getAttribute('aria-label')).toContain('读过的文章')
    await dispatch('click', button('清空全部'))
    expect(clear).not.toHaveBeenCalled()
    expect(seen.current?.body).toBeTruthy()
    await act(async () => { seen.current!.settle(true) })
    expect(clear).toHaveBeenCalledOnce()
  })
})

describe('R31 W4 saved articles', () => {
  const saved = (id: string, note = ''): SavedArticleItem => ({
    id, url: 'https://example.org/' + id, title: '收藏 ' + id, excerpt: '', platform: 'rss', savedAt: '2026-12-20T00:00:00Z', note, tags: ['硬件'],
  } as SavedArticleItem)

  it('keeps an unsaved bookmark note while another article is open', async () => {
    const { SavedArticleMetaBar } = await import('@/views/watchlist/SavedArticleMetaBar')
    const show = (item: SavedArticleItem) => render(h(SavedArticleMetaBar, { item, onUpdateMeta: () => {} }))
    await show(saved('a', '旧备注'))
    await typeInto(required<HTMLTextAreaElement>('textarea', host), '新备注')
    await show(saved('b', '另一条'))
    expect(required<HTMLTextAreaElement>('textarea', host).value).toBe('另一条')
    await show(saved('a', '旧备注'))
    expect(required<HTMLTextAreaElement>('textarea', host).value).toBe('新备注')
  })

  it('lays row actions out like every other list', async () => {
    const { SavedRow } = await import('@/views/watchlist/WatchlistRows')
    await render(h(SavedRow, { item: saved('a'), active: false, isRead: false, onSelect: () => {}, onRemove: () => {} }))
    expect(required('.gn-feed-row', host).className).not.toMatch(/\bpr-/)
    expect(host.querySelectorAll('[data-row-actions] button')).toHaveLength(1)
  })
})

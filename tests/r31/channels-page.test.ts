import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SourceItem } from '@/contracts/glassnews'
import type { ChannelEntry } from '@/lib/channel-directory'
import { dispatch, installDom, makeCluster, makeSource, mountDesktop, required, typeInto } from './support/desktop-shell'

vi.mock('@/components/liquid-glass/controls/glass/useGlassCanvas', () => ({
  useGlassCanvas: () => ({ canvasRef: null, invalidate: () => {}, stats: () => ({}) }),
}))

const channel: ChannelEntry = {
  key: 'adapter:juejin', id: 'juejin', label: '掘金', category: 'tech', region: 'cn', kind: 'media',
  badgeText: '掘', hasError: false, itemCount: 2,
}
const first = makeSource('first', '国产模型研究进展')
const second: SourceItem = { ...makeSource('second', '新款手机续航实测'), audioUrl: 'https://example.org/second.mp3' }

let host: HTMLElement
let desktop: Awaited<ReturnType<typeof mountDesktop>>
const listChannelItems = vi.fn(async (): Promise<SourceItem[]> => [first, second])
const listChannelPreviews = vi.fn(async (): Promise<{ previews: unknown[] }> => ({ previews: [] }))
const batchMarkRead = vi.fn(async (_input: unknown) => ({ ok: true, affected: 1 }))

const main = () => required('section[aria-label="频道正文阅读区"]', host)
const rail = () => required('aside[aria-label="频道文章列表"]', host)
const state = (kind: string, parent: ParentNode = host) => parent.querySelector<HTMLElement>(`.gn-content-state[data-kind="${kind}"]`)
const named = (name: string | RegExp, parent: ParentNode = host) => {
  const found = Array.from(parent.querySelectorAll<HTMLButtonElement>('button')).find((node) => {
    const text = (node.getAttribute('aria-label') ?? node.textContent ?? '').trim()
    return typeof name === 'string' ? text === name : name.test(text)
  })
  if (!found) throw new Error('Missing button: ' + name)
  return found
}
const openChannel = (url?: string, entry: ChannelEntry = channel) => desktop.run((workspace) => {
  workspace.navigateView('channels')
  workspace.openChannelEntry(entry, url)
})

beforeEach(async () => {
  host = installDom().host
  vi.useFakeTimers()
  listChannelItems.mockReset().mockResolvedValue([first, second])
  listChannelPreviews.mockReset().mockResolvedValue({ previews: [] })
  batchMarkRead.mockClear()
  desktop = await mountDesktop(host, {
    clusters: () => [makeCluster('topic', '国产模型研究进展', 90)],
    backend: { listChannelItems, listChannelPreviews } as never,
    desktopBridges: { r21: { stats: { batchMarkRead } } },
  })
})

afterEach(async () => {
  await desktop.unmount()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('R31 W4 channel article states', () => {
  it('says why a failed read failed and retries the same read', async () => {
    listChannelItems.mockRejectedValue(new Error('disk'))
    await openChannel()
    const failed = state('error', main())!
    expect(failed.getAttribute('role')).toBe('alert')
    expect(failed.textContent).toContain('频道读取失败')
    expect(rail().textContent).not.toContain('当前频道暂无条目')
    const calls = listChannelItems.mock.calls.length
    listChannelItems.mockResolvedValue([first, second])
    await dispatch('click', named('重试', failed))
    expect(listChannelItems.mock.calls.length).toBeGreaterThan(calls)
    expect(state('error')).toBeNull()
    expect(rail().textContent).toContain(first.title)
  })

  it('shows loading, then an empty channel with its refresh', async () => {
    let finish!: (rows: SourceItem[]) => void
    listChannelItems.mockImplementation(() => new Promise((resolve) => { finish = resolve }))
    await openChannel()
    expect(state('loading', main())).not.toBeNull()
    await act(async () => finish([]))
    expect(state('loading')).toBeNull()
    expect(named('刷新本源', state('empty', main())!)).toBeDefined()
  })

  it('names the missing network and keeps a retry', async () => {
    vi.stubGlobal('navigator', { ...navigator, onLine: false })
    listChannelItems.mockResolvedValue([])
    await openChannel()
    const offline = state('offline', main())!
    expect(offline.textContent).toContain('没有网络')
    expect(named('重试', offline)).toBeDefined()
  })

  it('offers to clear the filter that emptied the list', async () => {
    await openChannel()
    await typeInto(required<HTMLInputElement>('input[type="search"]', rail()), '不存在的词')
    const empty = state('empty', rail())!
    await dispatch('click', named('清除筛选', empty))
    expect(rail().textContent).toContain(first.title)
  })
})

describe('R31 W4 channel list', () => {
  it('gives the title the full width and keeps two row actions, plus the podcast on rows that have one', async () => {
    await openChannel()
    const rows = Array.from(rail().querySelectorAll<HTMLElement>('.gn-feed-row'))
    expect(rows).toHaveLength(2)
    for (const row of rows) expect(row.className).not.toMatch(/\bpr-(1[0-9]|[2-9][0-9])\b/)
    const actions = Array.from(rail().querySelectorAll('[data-row-actions]'))
    expect(actions[0].querySelectorAll('button')).toHaveLength(2)
    expect(actions[1].querySelector('[data-podcast-listen]')).not.toBeNull()
    await dispatch('click', named(/^更多操作/, actions[0]))
    const ids = Array.from(host.ownerDocument.querySelectorAll('[data-editorial-action]')).map((node) => node.getAttribute('data-editorial-action'))
    for (const id of ['open-tab', 'read', 'bookmark', 'copy-link']) expect(ids).toContain(id)
  })

  it('keeps every bulk action in one menu and reloads the read marks after a bulk change', async () => {
    await openChannel()
    expect(rail().textContent).not.toContain('24 小时前已读')
    await dispatch('click', named('列表操作', rail()))
    const menu = required('[role="menu"]', rail())
    for (const label of ['全部标已读', '24 小时前已读', '7 天前已读', '整理模式']) expect(named(label, menu)).toBeDefined()
    await dispatch('click', named('24 小时前已读', menu))
    expect(batchMarkRead).toHaveBeenCalledWith({ scope: 'older_than_24h' })
  })

  it('puts the organizing checkbox in front of the title and leaves the mode from the action bar', async () => {
    await openChannel()
    await dispatch('click', named('列表操作', rail()))
    await dispatch('click', named('整理模式', rail()))
    expect(rail().querySelectorAll('input[type="checkbox"]')).toHaveLength(2)
    expect(rail().querySelector('[data-row-actions]')).toBeNull()
    await dispatch('click', named('退出整理', required('[data-r21-organize-bar]', rail())))
    expect(rail().querySelectorAll('input[type="checkbox"]')).toHaveLength(0)
  })
})

describe('R31 W4 newsstand states', () => {
  const newsstand = () => required('section[aria-label="报摊总览"]', host)
  const openNewsstand = () => desktop.run((workspace) => {
    workspace.navigateView('channels')
    workspace.setNewsstandFilter('all')
    workspace.setChannelMode('overview')
  })

  it('replaces the grid with a retry when no preview could be read', async () => {
    listChannelPreviews.mockRejectedValue(new Error('locked'))
    await openNewsstand()
    const failed = state('error', newsstand())!
    expect(failed.textContent).toContain('本地数据服务')
    expect(newsstand().querySelector('article')).toBeNull()
    listChannelPreviews.mockResolvedValue({ previews: [] })
    await dispatch('click', named('重试', failed))
    expect(state('error')).toBeNull()
    expect(newsstand().querySelector('article')).not.toBeNull()
  })

  it('keeps the cards on screen while previews are read again', async () => {
    listChannelPreviews.mockResolvedValue({ previews: [{ platform: 'juejin', items: [first], itemCount: 1 }] })
    await openNewsstand()
    expect(newsstand().textContent).toContain(first.title)
    listChannelPreviews.mockImplementation(() => new Promise(() => {}))
    await desktop.run((workspace) => workspace.setNewsstandFilter('tech'))
    expect(newsstand().querySelector('article')).not.toBeNull()
    expect(newsstand().querySelector('.animate-pulse')).toBeNull()
  })

  it('gives an empty category a way to add sources', async () => {
    await openNewsstand()
    await desktop.run((workspace) => workspace.setNewsstandFilter('mine'))
    expect(named('打开信源管理', state('empty', newsstand())!)).toBeDefined()
  })
})

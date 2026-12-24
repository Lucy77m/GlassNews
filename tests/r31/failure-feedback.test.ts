import { act, createElement as h, Fragment } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SourceItem } from '@/contracts/glassnews'
import { buttonByText, dispatch, installDom, makeCluster, makeSource, mountDesktop, required } from './support/desktop-shell'

vi.mock('@/components/liquid-glass/controls/glass/useGlassCanvas', () => ({
  useGlassCanvas: () => ({ canvasRef: null, invalidate: () => {}, stats: () => ({}) }),
}))

let host: HTMLElement
beforeEach(() => {
  host = installDom().host
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('R31 W1 adding to a dossier never fails silently', () => {
  const list = vi.fn()
  const create = vi.fn()
  const addItem = vi.fn()
  const onAdded = vi.fn()
  let root: Root

  beforeEach(async () => {
    vi.resetModules()
    for (const mock of [list, create, addItem, onAdded]) mock.mockReset()
    list.mockResolvedValue([{ id: 'd1', title: '月度选题', itemCount: 2 }])
    Object.assign(window, { glassNewsDesktop: { dossier: { list, create, addItem } } })
    const { AddToDossierButton } = await import('@/components/dossier/AddToDossierButton')
    const { ToastViewport } = await import('@/components/common/ToastViewport')
    const { createRoot } = await import('react-dom/client')
    root = createRoot(host)
    await act(async () => root.render(h(Fragment, null,
      h(AddToDossierButton, { itemKind: 'saved', entityId: 's1', title: '国产模型研究进展', onAdded }), h(ToastViewport))))
    await dispatch('click', required('[data-testid="add-to-dossier-btn"]'))
  })
  afterEach(() => act(() => root.unmount()))

  const alertText = () => host.querySelector('[role="alert"]')?.textContent ?? ''
  const addExisting = () => dispatch('click', buttonByText('月度选题'))

  it.each([
    ['a rejected write', () => addItem.mockRejectedValueOnce(new Error('database is locked'))],
    ['a declined write', () => addItem.mockResolvedValueOnce(null)],
  ])('shows the failure and allows a retry after %s', async (_name, fail) => {
    fail()
    await addExisting()
    expect(alertText()).toContain('未能加入选题单')
    addItem.mockResolvedValueOnce({ id: 'item-1' })
    await addExisting()
    expect(host.textContent).toContain('已加入选题单：月度选题')
    expect(onAdded).toHaveBeenCalledTimes(1)
  })

  it('does not claim success or create a second dossier when only the item failed', async () => {
    create.mockResolvedValue({ id: 'd2', title: '国产模型研究进展' })
    addItem.mockRejectedValueOnce(new Error('disk full'))
    await dispatch('click', buttonByText('新建并加入'))
    expect(host.textContent).not.toContain('已加入选题单')
    expect(alertText()).toContain('已新建选题单，但未能加入内容')
    addItem.mockResolvedValueOnce({ id: 'item-1' })
    await dispatch('click', buttonByText('新建并加入'))
    expect(create).toHaveBeenCalledTimes(1)
    expect(addItem).toHaveBeenLastCalledWith('d2', expect.objectContaining({ entityId: 's1' }))
    expect(host.textContent).toContain('已加入选题单')
  })

  it('distinguishes an unreadable dossier list from an empty one', async () => {
    await dispatch('click', required('[data-testid="add-to-dossier-btn"]'))
    list.mockRejectedValueOnce(new Error('unreadable'))
    await dispatch('click', required('[data-testid="add-to-dossier-btn"]'))
    await dispatch('click', buttonByText('读取选题单失败，重试'))
    expect(buttonByText('月度选题')).toBeDefined()
  })
})

describe('R31 W1 channel paging sits after the articles it extends', () => {
  it('renders load more after the last row and keeps the failure reason with a retry', async () => {
    const page = (offset: number): SourceItem[] => Array.from({ length: 80 }, (_, index) =>
      makeSource('row-' + (offset + index), '频道条目 ' + (offset + index)))
    let failing = false
    const listChannelItems = vi.fn(async ({ offset = 0 }: { offset?: number }) => {
      if (failing) throw new Error('offline')
      return offset ? page(offset).slice(0, 5) : page(0)
    })
    const desktop = await mountDesktop(host, {
      clusters: () => [makeCluster('topic-model', '国产模型研究进展', 99)],
      backend: { listChannelItems: listChannelItems as never },
    })
    await desktop.run((workspace) => workspace.openChannelsAt('juejin'))
    // linkedom compares node depth instead of document order, so read the order from one query.
    const isAfterRows = (button: Element) => {
      const order = Array.from(host.querySelectorAll('[data-editorial-trigger="channel"], button'))
      return order.slice(order.indexOf(button)).every((element) => !element.matches('[data-editorial-trigger="channel"]'))
    }
    expect(isAfterRows(buttonByText('加载更多'))).toBe(true)

    failing = true
    await dispatch('click', buttonByText('加载更多'))
    const retry = buttonByText('重试', required('[data-channel-paging]'))
    expect(isAfterRows(retry)).toBe(true)
    expect(required('[data-channel-paging] [role="alert"]').textContent).toContain('读取失败')
    failing = false
    await dispatch('click', retry)
    expect(listChannelItems).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 80 }))
    expect(host.querySelector('[data-channel-paging]')).toBeNull()
    await desktop.unmount()
  })
})

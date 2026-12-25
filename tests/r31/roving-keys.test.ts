import { act, createElement as h, Fragment, type ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buttonByText, dispatch, installDom, makeSource, required } from './support/desktop-shell'

let host: HTMLElement
let root: Root
const render = (node: ReactNode) => act(async () => root.render(node))
const focused = () => document.activeElement as HTMLElement
const key = (name: string, extra: Record<string, unknown> = {}) => dispatch('keydown', focused(), { key: name, ...extra })
const all = (selector: string, parent: ParentNode = document) => Array.from(parent.querySelectorAll<HTMLElement>(selector))
const stops = (selector: string) => all(selector).filter((node) => node.getAttribute('tabindex') !== '-1').map((node) => node.textContent)

beforeEach(async () => {
  host = installDom().host
  root = (await import('react-dom/client')).createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('R31 W5 arrow keys on tabs and segments', () => {
  it('keeps one tab stop in the side column tabs and moves with every direction, Home and End', async () => {
    const { ContextTabs } = await import('@/components/shell/ContextTabs')
    const onChange = vi.fn()
    const show = (value: string) => render(h(ContextTabs<string>, {
      label: '收藏', value, items: [['a', '甲'], ['b', '乙'], ['c', '丙']], onChange: (next: string) => { onChange(next); void show(next) },
    }))
    await show('a')
    expect(stops('[role="tab"]')).toEqual(['甲'])
    required('[role="tab"]').focus()
    for (const [name, text] of [['ArrowDown', '乙'], ['ArrowRight', '丙'], ['ArrowDown', '甲'], ['ArrowUp', '丙'], ['Home', '甲'], ['End', '丙'], ['ArrowLeft', '乙']]) {
      expect((await key(name)).defaultPrevented).toBe(true)
      expect(focused().textContent).toBe(text)
    }
    expect(onChange).toHaveBeenLastCalledWith('b')
    expect(stops('[role="tab"]')).toEqual(['乙'])
  })

  it('leaves the keys alone while composing or with a modifier', async () => {
    const { SegmentedControl } = await import('@/components/settings/controls/SegmentedControl')
    const onChange = vi.fn()
    await render(h(SegmentedControl<string>, { ariaLabel: '密度', value: 'a', onChange, options: [{ value: 'a', label: '甲' }, { value: 'b', label: '乙' }] }))
    required('[role="radio"]').focus()
    for (const extra of [{ isComposing: true }, { altKey: true }, { ctrlKey: true }]) expect((await key('ArrowRight', extra)).defaultPrevented).toBe(false)
    expect(onChange).not.toHaveBeenCalled()
    await key('End')
    expect(onChange).toHaveBeenLastCalledWith('b')
    expect(focused().textContent).toBe('乙')
  })

  it('moves between open articles without loading each one on the way', async () => {
    const { ReaderTabDeck } = await import('@/components/reader/ReaderTabDeck')
    const tabs = await import('@/lib/reader-tabs')
    tabs.clearReaderTabsInDeck()
    for (const id of ['一', '二', '三']) tabs.openReaderTabInDeck(makeSource(id, '文章' + id))
    await render(h(ReaderTabDeck, { source: null, renderReader: ({ source }: { source: { title: string } }) => h('p', null, source.title) } as never))
    const active = required('[role="tab"][aria-selected="true"]')
    expect(stops('[role="tab"]')).toEqual([active.textContent])
    active.focus()
    await key('Home')
    expect(focused().textContent).toBe('文章一')
    await key('ArrowRight')
    expect(focused().textContent).toBe('文章二')
    expect(required('[role="tab"][aria-selected="true"]')).toBe(active)
    await dispatch('click', focused())
    expect(required('[role="tab"][aria-selected="true"]').textContent).toBe('文章二')
    tabs.clearReaderTabsInDeck()
  })
})

describe('R31 W5 arrow keys in menus', () => {
  it('enters the menu on its first item, skips what is unavailable and leaves with Tab', async () => {
    const { MoreActions, MenuItem } = await import('@/components/common/MoreActions')
    const run = vi.fn()
    await render(h(MoreActions, { label: '更多', children: h(Fragment, null, h(MenuItem, { onClick: run }, '导出'), h(MenuItem, { disabled: true }, '分享'),
      h(MenuItem, { checked: true }, '宋体'), h(MenuItem, null, '删除')) }))
    const trigger = required('button', host)
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu')
    await dispatch('click', trigger)
    expect(focused().textContent).toBe('导出')
    await key('ArrowDown')
    expect(focused().textContent).toBe('宋体')
    expect(focused().getAttribute('role')).toBe('menuitemradio')
    expect(focused().getAttribute('aria-checked')).toBe('true')
    await key('End')
    expect(focused().textContent).toBe('删除')
    await key('ArrowDown')
    expect(focused().textContent).toBe('导出')
    expect(run).not.toHaveBeenCalled()
    await key('Tab')
    expect(document.querySelector('[role="menu"]')).toBeNull()
    expect(focused()).toBe(trigger)
  })

  it('gives the right-click menu the same keys and a menu role', async () => {
    const { ContextActions } = await import('@/components/common/ContextActions')
    await render(h('button', { type: 'button' }, '行'))
    const opener = required('button', host)
    const run = vi.fn()
    await render(h('div', null, h(ContextActions, { anchor: { x: 1, y: 1, opener }, onClose: () => {},
      actions: [{ label: '置顶', run }, { label: '上移', run, disabled: true }, { label: '隐藏', run }] })))
    const menu = required('[role="menu"]')
    expect(all('[role="menuitem"]', menu)).toHaveLength(3)
    expect(focused().textContent).toBe('置顶')
    await key('ArrowUp')
    expect(focused().textContent).toBe('隐藏')
  })

  it('moves through the dossiers from the title field and keeps the field keys', async () => {
    Object.assign(window, { glassNewsDesktop: { dossier: {
      list: async () => ['甲', '乙'].map((title, index) => ({ id: String(index), title, itemCount: index })),
    } } })
    const bridge = await import('@/platform/dossier-bridge')
    if (!bridge.getDossierBridge()) throw new Error('fixture bridge name changed')
    const { AddToDossierButton } = await import('@/components/dossier/AddToDossierButton')
    await render(h(AddToDossierButton, { itemKind: 'topic', entityId: 'x', title: '文章' }))
    await dispatch('click', required('[data-testid="add-to-dossier-btn"]'))
    await act(async () => {})
    expect(document.querySelector('[role="menu"] input')).toBeNull()
    required('.gn-dossier-popover input').focus()
    expect((await key('Home')).defaultPrevented).toBe(false)
    expect((await key('ArrowLeft')).defaultPrevented).toBe(false)
    await key('ArrowDown')
    expect(focused().textContent).toContain('甲')
    await key('ArrowDown')
    expect(focused().textContent).toContain('乙')
  })

  it('moves through the export choices of the briefing', async () => {
    const { BriefingExportMenu } = await import('@/components/briefing/BriefingExportMenu')
    await render(h(BriefingExportMenu, { children: h(Fragment, null, h('button', { type: 'button' }, 'Markdown'), h('button', { type: 'button' }, 'PDF')) }))
    const details = required('details', host)
    Object.defineProperty(details, 'open', { value: true, configurable: true, writable: true })
    await dispatch('toggle', details)
    required('summary', host).focus()
    await key('ArrowDown')
    expect(focused().textContent).toBe('Markdown')
    await key('ArrowUp')
    expect(focused()).toBe(buttonByText('PDF', host))
  })
})

describe('R31 W5 unavailable actions', () => {
  it('keeps a blocked action in the tab order with its reason and does not run it', async () => {
    const { EditorialButton } = await import('@/components/common/EditorialButton')
    const run = vi.fn()
    await render(h(EditorialButton, { onClick: run, blockedReason: '请先保存配置' }, '发送测试邮件'))
    const button = required('button', host)
    expect(button.hasAttribute('disabled')).toBe(false)
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(button.getAttribute('title')).toBe('请先保存配置')
    await dispatch('click', button)
    expect(run).not.toHaveBeenCalled()
    await render(h(EditorialButton, { onClick: run }, '发送测试邮件'))
    await dispatch('click', button)
    expect(run).toHaveBeenCalledOnce()
  })
})

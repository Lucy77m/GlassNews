import { act, createElement as h, Fragment, useState, type ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buttonByText, dispatch, installDom, makeCluster, mountDesktop, required, typeInto } from './support/desktop-shell'

vi.mock('@/components/liquid-glass/controls/glass/useGlassCanvas', () => ({
  useGlassCanvas: () => ({ canvasRef: null, invalidate: () => {}, stats: () => ({}) }),
}))

/** The palette arrives a moment after it is asked for, as it does on a busy machine. */
vi.mock('@/components/modals/CommandPaletteModal', async (load) => {
  const real = await load<Record<string, unknown>>()
  await new Promise((resolve) => setTimeout(resolve, 60))
  return real
})

let host: HTMLElement
let root: Root | undefined
let desktop: Awaited<ReturnType<typeof mountDesktop>> | undefined

const escape = (extra: Record<string, unknown> = {}, target: EventTarget = document.activeElement!) =>
  dispatch('keydown', target, { key: 'Escape', ...extra })
/** Loaded after the test document exists, so React listens for real input events. */
const createRoot = async (element: HTMLElement) => (await import('react-dom/client')).createRoot(element)
const render = async (node: ReactNode) => {
  root ??= await createRoot(host)
  await act(async () => root!.render(node))
}
const named = (label: string, parent: ParentNode = document) => required<HTMLButtonElement>(`button[aria-label="${label}"]`, parent)

beforeEach(() => {
  host = installDom().host
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => { run(); return 1 })
  Object.assign(window, { requestAnimationFrame: globalThis.requestAnimationFrame, cancelAnimationFrame: () => {} })
  Object.defineProperty(window.HTMLElement.prototype, 'offsetParent', { configurable: true, get: () => document.body })
})
afterEach(async () => {
  if (root) await act(async () => root!.unmount())
  root = undefined
  await desktop?.unmount()
  desktop = undefined
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function mountDialog(content: ReactNode, onClose: () => void) {
  const { SettingsDialog } = await import('@/components/settings/SettingsDialog')
  await render(h(SettingsDialog, { label: '表单', title: '表单', dirty: false, action: null, onClose, children: content }))
}

describe('R31 W5 one stack of layers', () => {
  it('closes a menu inside a dialog without closing the dialog', async () => {
    const { MoreActions } = await import('@/components/common/MoreActions')
    const onClose = vi.fn()
    await mountDialog(h(MoreActions, { label: '更多', children: h('button', { type: 'button' }, '导出') }), onClose)
    await dispatch('click', named('更多'))
    named('更多').focus()
    await escape()
    expect(document.querySelector('[role="menu"]')).toBeNull()
    expect(document.activeElement).toBe(named('更多'))
    expect(onClose).not.toHaveBeenCalled()
    await escape()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('closes an open menu even when focus has moved elsewhere on the page', async () => {
    const { MoreActions } = await import('@/components/common/MoreActions')
    await render(h(MoreActions, { label: '更多', children: h('button', { type: 'button' }, '导出') }))
    await dispatch('click', named('更多'))
    await escape({}, document.body)
    expect(document.querySelector('[role="menu"]')).toBeNull()
    expect(document.activeElement).toBe(named('更多'))
  })

  it('closes one layer only while the key is held down', async () => {
    const { SettingsDialog } = await import('@/components/settings/SettingsDialog')
    const dialog = (label: string, onClose: () => void) =>
      h(SettingsDialog, { key: label, label, title: label, dirty: false, action: null, onClose, children: null })
    function Two() {
      const [open, setOpen] = useState(['下层', '上层'])
      return h(Fragment, null, open.map((label) => dialog(label, () => setOpen((all) => all.filter((item) => item !== label)))))
    }
    await render(h(Two))
    await escape({}, document.body)
    await escape({ repeat: true }, document.body)
    await escape({ repeat: true }, document.body)
    expect(document.querySelectorAll('[aria-modal="true"]')).toHaveLength(1)
    await escape({}, document.body)
    expect(document.querySelectorAll('[aria-modal="true"]')).toHaveLength(0)
  })

  it('leaves an Escape that ends text composition alone', async () => {
    const onClose = vi.fn()
    await mountDialog(null, onClose)
    await escape({ isComposing: true }, document.body)
    await escape({ keyCode: 229 }, document.body)
    expect(onClose).not.toHaveBeenCalled()
  })
})

describe('R31 W5 layers on the real workspace', () => {
  const setVisible = vi.fn(async () => {})
  const mount = async () => {
    setVisible.mockClear()
    desktop = await mountDesktop(host, {
      clusters: () => [makeCluster('topic-model', '国产模型研究进展', 99)],
      desktop: { readerWeb: { setVisible, close: async () => {}, open: async () => ({ ok: true }), setBounds: async () => {} } },
      desktopBridges: {
        r23: {
          savedSearches: { list: async () => [], save: async () => ({ ok: true }), setPinned: async () => ({ ok: true }), remove: async () => ({ ok: true }) },
          search: { query: async () => ({ hits: [], mode: 'like', tookMs: 0 }) },
        },
      },
    })
    return desktop
  }

  it('hides the original page while the add-to-dossier menu is open', async () => {
    const shell = await mount()
    const { AddToDossierButton } = await import('@/components/dossier/AddToDossierButton')
    const outside = document.createElement('div')
    document.body.append(outside)
    root = await createRoot(outside)
    await act(async () => root!.render(h(AddToDossierButton, { itemKind: 'saved', entityId: 'https://example.org/a', title: '文章', url: 'https://example.org/a' })))
    await dispatch('click', required('button', outside))
    expect(shell.workspace().webViewSuppressed).toBe(true)
    expect(setVisible).toHaveBeenLastCalledWith(false)
    await escape({}, document.body)
    expect(shell.workspace().webViewSuppressed).toBe(false)
  })

  it('cancels naming a saved search and keeps the command palette open', async () => {
    const shell = await mount()
    await shell.run((workspace) => workspace.setCommandPaletteOpen(true))
    // React shows a late module only once an act has ended, so each look gets an act of its own.
    await vi.waitFor(async () => {
      await act(async () => {})
      required('[role="dialog"] input, dialog input')
    }, { timeout: 10_000 })
    const query = required<HTMLInputElement>('[role="dialog"] input, dialog input')
    await typeInto(query, '电池')
    await dispatch('click', buttonByText('保存当前检索'))
    const naming = () => document.querySelector('input[aria-label="检索名称"]')
    expect(naming()).not.toBeNull()
    await escape()
    expect(naming()).toBeNull()
    expect(shell.workspace().hasBlockingModal).toBe(true)
    await escape()
    expect(shell.workspace().hasBlockingModal).toBe(false)
  }, 20_000)

  it('leaves the settings page last, after what is open on it', async () => {
    const shell = await mount()
    const { ContextActions } = await import('@/components/common/ContextActions')
    await shell.run((workspace) => workspace.setSettingsOpen(true))
    const outside = document.createElement('div')
    const opener = document.createElement('button')
    document.body.append(opener, outside)
    root = await createRoot(outside)
    function Menu() {
      const [open, setOpen] = useState(true)
      return open ? h(ContextActions, { anchor: { x: 1, y: 1, opener }, actions: [{ label: '改名', run: () => {} }], onClose: () => setOpen(false) }) : null
    }
    await act(async () => root!.render(h(Menu)))
    await escape()
    expect(document.querySelector('.gn-more-actions')).toBeNull()
    expect(shell.workspace().settingsOpen).toBe(true)
    await escape({ repeat: true }, document.body)
    expect(shell.workspace().settingsOpen).toBe(true)
    await escape({}, document.body)
    expect(shell.workspace().settingsOpen).toBe(false)
  })
})

import { act, createElement as h, Fragment } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dispatch, installDom, makeCluster, mountDesktop, required } from './support/desktop-shell'

vi.mock('@/components/liquid-glass/controls/glass/useGlassCanvas', () => ({
  useGlassCanvas: () => ({ canvasRef: null, invalidate: () => {}, stats: () => ({}) }),
}))

const setVisible = vi.fn(async () => {})
const copilotBridge = {
  listSessions: async () => [], listMessages: async () => [], deleteSession: async () => ({ ok: true }),
  askLocal: vi.fn(), askGrounded: vi.fn(), abort: async () => ({ ok: true }),
  getTopicCoverage: async () => null,
}
let host: HTMLElement
let drawerHost: HTMLElement
let drawerRoot: Root
let trigger: HTMLButtonElement
let desktop: Awaited<ReturnType<typeof mountDesktop>>

const drawer = () => document.querySelector('[data-copilot-drawer]')
const escape = (target: EventTarget = document.activeElement!) => dispatch('keydown', target, { key: 'Escape' })
async function openDrawer() {
  const { openCopilotDrawer } = await import('@/components/drawers/copilot-open')
  trigger.focus()
  await act(async () => openCopilotDrawer({ query: '续航' }))
  expect(drawer()).not.toBeNull()
}

beforeEach(async () => {
  host = installDom().host
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => { run(); return 1 })
  Object.assign(window, { requestAnimationFrame: globalThis.requestAnimationFrame, cancelAnimationFrame: () => {} })
  vi.useFakeTimers()
  setVisible.mockClear()
  desktop = await mountDesktop(host, {
    clusters: () => [makeCluster('topic-model', '国产模型研究进展', 99)],
    desktop: { readerWeb: { setVisible, close: async () => {}, open: async () => ({ ok: true }), setBounds: async () => {} } },
    desktopBridges: { r20: { copilot: copilotBridge } },
  })
  trigger = document.createElement('button')
  drawerHost = document.createElement('div')
  document.body.append(trigger, drawerHost)
  const { CopilotDrawer } = await import('@/components/drawers/CopilotDrawer')
  const { createRoot } = await import('react-dom/client')
  drawerRoot = createRoot(drawerHost)
  await act(async () => drawerRoot.render(h(Fragment, null, h(CopilotDrawer))))
})
afterEach(async () => {
  await act(() => drawerRoot.unmount())
  await desktop.unmount()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('R31 W1 copilot drawer as a real layer', () => {
  it('hides the native web page while the drawer is open', async () => {
    await openDrawer()
    expect(desktop.workspace().webViewSuppressed).toBe(true)
    expect(setVisible).toHaveBeenLastCalledWith(false)
    await escape()
    expect(drawer()).toBeNull()
    expect(desktop.workspace().webViewSuppressed).toBe(false)
  })

  it('moves focus in when opened and returns it to the trigger when closed', async () => {
    await openDrawer()
    expect(drawer()!.contains(document.activeElement)).toBe(true)
    await escape()
    expect(document.activeElement).toBe(trigger)

    await openDrawer()
    await dispatch('click', required('header button', drawer()!))
    expect(drawer()).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('leaves an Escape that another layer already handled alone', async () => {
    await openDrawer()
    const event = new window.Event('keydown', { bubbles: true, cancelable: true })
    Object.assign(event, { key: 'Escape' })
    event.preventDefault()
    await act(async () => { window.dispatchEvent(event) })
    expect(drawer()).not.toBeNull()
  })

  it('closes a single layer per Escape when a settings page is open underneath', async () => {
    const { useGlobalShortcuts } = await import('@/app/hooks/useGlobalShortcuts')
    expect(useGlobalShortcuts).toBeTypeOf('function')
    await desktop.run((workspace) => workspace.setSettingsOpen(true))
    await openDrawer()
    const event = await escape()
    expect(event.defaultPrevented).toBe(true)
    expect(drawer()).toBeNull()
    expect(desktop.workspace().settingsOpen).toBe(true)
    await escape(document.body)
    expect(desktop.workspace().settingsOpen).toBe(false)
  })
})

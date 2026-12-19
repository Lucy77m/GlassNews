import { parseHTML } from 'linkedom'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { RuleEditorModal } from '@/components/settings/sections/RuleEditorModal'
import { emptyRuleActions, emptyRuleConditions } from '@/contracts/automation'

vi.mock('@/i18n/useI18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
afterEach(() => { vi.unstubAllGlobals() })

it('D-12 skips the backdrop, wraps in both directions, handles Escape and restores focus', async () => {
  const { window, document } = parseHTML('<html><body><button id="open"></button><div id="app"></div></body></html>')
  vi.stubGlobal('window', window)
  vi.stubGlobal('document', document)
  vi.stubGlobal('HTMLElement', window.HTMLElement)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const frames: FrameRequestCallback[] = []
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback))
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  vi.stubGlobal('getComputedStyle', () => ({ display: 'block', visibility: 'visible' }))
  const container = document.getElementById('app')!
  const opener = document.getElementById('open')!
  let focused = opener
  Object.defineProperty(document, 'activeElement', { get: () => focused })
  opener.focus = () => { focused = opener }
  const root = createRoot(container)
  const onClose = vi.fn()
  const key = (key: string, shiftKey = false) => {
    const event = Object.assign(new window.Event('keydown', { cancelable: true }), { key, shiftKey })
    window.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
  }
  try {
    await act(async () => root.render(createElement(RuleEditorModal, {
      isNew: true, channels: [], onClose, onSave: vi.fn(),
      rule: { id: 'rule', name: 'test', enabled: true, createdAt: '', updatedAt: '',
        conditions: emptyRuleConditions(), actions: emptyRuleActions() },
    })))
    const controls = [...container.querySelectorAll<HTMLElement>('button:not([disabled]),input,select,textarea')]
    for (const control of controls) {
      // linkedom returns -1 even for a focusable button with tabindex=0.
      Object.defineProperty(control, 'tabIndex', { value: Number(control.getAttribute('tabindex') ?? 0) })
      Object.defineProperty(control, 'getClientRects', { value: () => [{}] })
      control.focus = () => { focused = control }
    }
    expect(controls[0].tabIndex).toBe(-1)
    frames.shift()!(0)
    expect(focused).toBe(controls[1])
    key('Tab', true)
    expect(focused).toBe(controls.at(-1))
    key('Tab')
    expect(focused).toBe(controls[1])
    key('Escape')
    expect(onClose).toHaveBeenCalledOnce()
  } finally { await act(async () => root.unmount()) }
  frames.shift()!(0)
  expect(focused).toBe(opener)
})

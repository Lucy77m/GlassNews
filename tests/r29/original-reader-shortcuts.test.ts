import { EventEmitter } from 'node:events'
import type { BrowserWindow, Input, WebContents } from 'electron'
import { parseHTML } from 'linkedom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  READER_SHORTCUT_CONFIRM,
  readReaderShortcutMenuCommand,
  resolveReaderShortcut,
} from '@/core/reader-shortcuts-pure'
import { attachReaderShortcutKeys } from '../../electron/reader-shortcut-preload'
import { installReaderShortcutRouting } from '../../electron/reader-shortcut-routing'
import { buildReaderWebPreferences } from '../../electron/reader-webview'

vi.mock('electron', () => ({ ipcRenderer: { sendSync: vi.fn() } }))

function routeFixture() {
  const top = {}
  const child = {}
  const wc = Object.assign(new EventEmitter(), {
    mainFrame: top, focusedFrame: top, ipc: new EventEmitter(), isDestroyed: () => false,
  })
  const send = vi.fn()
  const host = { webContents: { send } } as unknown as BrowserWindow
  let active = true
  installReaderShortcutRouting(wc as unknown as WebContents, () => active ? host : null)
  const start = (input: Partial<Input> = {}) => {
    const preventDefault = vi.fn()
    wc.emit('before-input-event', { preventDefault }, {
      type: 'keyDown', key: 'k', code: 'KeyK', control: true, modifiers: ['control'], ...input,
    })
    expect(preventDefault).not.toHaveBeenCalled()
  }
  const confirm = (payload: unknown = 'search', frame = top, sender = wc) => {
    const event = { sender, senderFrame: frame, returnValue: undefined }
    wc.ipc.emit(READER_SHORTCUT_CONFIRM, event, payload)
    return event.returnValue
  }
  return { wc, send, start, confirm, child, active: (value: boolean) => { active = value } }
}

function guestFixture(confirm: (shortcut: string) => boolean) {
  const { document: doc } = parseHTML('<html><body><input><textarea></textarea><select></select><div id="edit" contenteditable="true"><button id="inner">Input area</button></div><div role="searchbox"></div><iframe></iframe><div id="shadow"></div><div id="composite" role="listbox"><button id="option"></button></div><a href="#">Link</a><button id="standalone">Action</button></body></html>')
  let active: Element = doc.body
  let focused = true
  let visibility = 'visible'
  let bodyHasFocusWithin = false
  const matches = doc.body.matches.bind(doc.body)
  Object.defineProperty(doc.body, 'matches', {
    value: (selector: string) => selector === ':focus-within' ? bodyHasFocusWithin : matches(selector),
  })
  Object.defineProperties(doc, {
    activeElement: { get: () => active }, visibilityState: { get: () => visibility },
    hasFocus: { value: () => focused }, designMode: { value: 'off', writable: true },
  })
  const handlers = new Map<string, (event: Event) => void>()
  const view = { document: doc, addEventListener: (key: string, fn: (event: Event) => void) => handlers.set(key, fn) }
  attachReaderShortcutKeys(view as unknown as Window, confirm)
  const press = (props: Partial<KeyboardEvent> = {}, type = 'keydown') => {
    const preventDefault = vi.fn()
    const stopImmediatePropagation = vi.fn()
    handlers.get(type)!({
      key: 'k', code: 'KeyK', isTrusted: true, ctrlKey: true,
      composedPath: () => [active, doc.body, doc],
      getModifierState: () => false, preventDefault, stopImmediatePropagation, ...props,
    } as unknown as KeyboardEvent)
    expect(stopImmediatePropagation.mock.calls.length).toBe(preventDefault.mock.calls.length)
    return preventDefault.mock.calls.length === 1
  }
  return { doc, press, select: (value: Element) => { active = value }, focus: (value: boolean) => { focused = value },
    compose: (start: boolean) => { handlers.get(start ? 'compositionstart' : 'compositionend')!({ isTrusted: true } as Event) },
    bodyFocusWithin: (value: boolean) => { bodyHasFocusWithin = value },
    visibility: (value: string) => { visibility = value }, blur: () => { handlers.get('blur')!(new Event('blur')) } }
}

afterEach(() => vi.restoreAllMocks())

describe('R29 W4: original-reader native key handoff', () => {
  it('keeps sandbox, partition and URL isolation while selecting only a fixed local preload', () => {
    const plain = buildReaderWebPreferences()
    expect(plain).not.toHaveProperty('preload')
    const { preload, ...prefs } = buildReaderWebPreferences(true)
    expect(prefs).toEqual(plain)
    expect(prefs).toMatchObject({ sandbox: true, contextIsolation: true, nodeIntegration: false,
      webSecurity: true, partition: 'persist:reader-web' })
    expect(preload).toMatch(/[\\/]preload[\\/]reader-shortcut\.cjs$/)
    expect(prefs).not.toHaveProperty('nodeIntegrationInSubFrames')
  })

  it('recognizes only the documented keys and their exact modifiers', () => {
    const key = (value: string, rest = {}, scope: 'host' | 'original-page' = 'host') => resolveReaderShortcut({
      key: value, code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false,
      isComposing: false, repeat: false, ...rest,
    }, scope)
    expect('12345'.split('').map(n => key(n))).toEqual(['realtime', 'channels', 'github', 'watchlist', 'ai_desk'])
    expect(key('k', { ctrlKey: true })).toBe('search')
    expect(key('K', { metaKey: true })).toBe('search')
    expect(key(',', { ctrlKey: true })).toBe('settings')
    expect(key('\\', { ctrlKey: true })).toBe('sidebar')
    expect(key('|', { ctrlKey: true, shiftKey: true })).toBe('right-rail')
    expect(key('?', { shiftKey: true })).toBe('help')
    expect(key(',', {}, 'original-page')).toBe('settings')
    expect(key('\\', {}, 'original-page')).toBe('sidebar')
    expect(key('|', { shiftKey: true }, 'original-page')).toBeUndefined()
    expect([key('k'), key(','), key('\\'), key('6'), key('5', { shiftKey: true }), key('2', { ctrlKey: true }),
      key('k', { metaKey: true, ctrlKey: true }), key('k', { ctrlKey: true, altKey: true }), key('?', { ctrlKey: true }),
      key('Process', { ctrlKey: true, code: 'Backslash' }), key('3', { isComposing: true }),
      key('4', { repeat: true })]).toEqual(Array<undefined>(12).fill(undefined))
    expect(readReaderShortcutMenuCommand('reader-shortcut:search')).toBe('search')
    expect(readReaderShortcutMenuCommand('reader-shortcut:arbitrary')).toBeUndefined()
    expect(readReaderShortcutMenuCommand('open-search')).toBeUndefined()
  })

  it('forwards to exactly one host action only after an authorized native and guest pair', () => {
    const f = routeFixture()
    expect(f.confirm()).toBe(false)
    f.start()
    expect(f.confirm('search', f.child)).toBe(false)
    expect(f.confirm('settings')).toBe(false)
    expect(f.confirm({ command: 'search' })).toBe(false)
    expect(f.send).not.toHaveBeenCalled()
    expect(f.confirm()).toBe(true)
    expect(f.confirm()).toBe(false)
    expect(f.send).toHaveBeenCalledExactlyOnceWith('app:menu-command', 'reader-shortcut:search')
  })

  it('drops stale, inactive, nested, IME, repeat, blur and navigation candidates', () => {
    const f = routeFixture()
    for (const props of [{ type: 'keyUp' }, { modifiers: ['AltGraph'] }, { isComposing: true }, { isAutoRepeat: true }]) {
      f.start(props)
      expect(f.confirm()).toBe(false)
    }
    f.wc.focusedFrame = f.child
    f.start()
    expect(f.confirm()).toBe(false)
    f.wc.focusedFrame = f.wc.mainFrame
    for (const event of ['blur', 'did-start-navigation', 'render-process-gone']) {
      f.start()
      f.wc.emit(event)
      expect(f.confirm()).toBe(false)
    }
    f.start()
    f.active(false)
    expect(f.confirm()).toBe(false)
    f.start()
    f.active(true)
    expect(f.confirm()).toBe(false)
    const now = vi.spyOn(performance, 'now').mockReturnValue(50)
    f.start()
    now.mockReturnValue(551)
    expect(f.confirm()).toBe(false)
    expect(f.send).not.toHaveBeenCalled()
  })

  it('does not ask the host or intercept editing, interactive widgets, shadow fields, keyboard composition or synthetic events', () => {
    const confirm = vi.fn(() => true)
    const f = guestFixture(confirm)
    for (const selector of ['input', 'textarea', 'select', '#inner', '[role="searchbox"]', 'iframe', '#option']) {
      f.select(f.doc.querySelector(selector)!)
      expect(f.press()).toBe(false)
    }
    const shadow = f.doc.getElementById('shadow')!
    const inner = f.doc.createElement('input')
    const openRoot = shadow.attachShadow({ mode: 'open' })
    openRoot.append(inner)
    Object.defineProperty(openRoot, 'activeElement', { value: inner })
    f.select(shadow)
    expect(f.press()).toBe(false)
    // Retargeted closed/unknown shadow customizations are not guessed.
    Object.defineProperty(shadow, 'shadowRoot', { value: null })
    expect(f.press()).toBe(false)
    f.select(f.doc.body)
    f.bodyFocusWithin(true)
    expect(f.press()).toBe(false)
    f.bodyFocusWithin(false)
    f.compose(true)
    expect(f.press()).toBe(false)
    f.compose(false)
    for (const props of [{ isComposing: true }, { keyCode: 229 }, { isTrusted: false }, { defaultPrevented: true },
      { getModifierState: () => true }]) expect(f.press(props)).toBe(false)
    f.doc.designMode = 'on'
    expect(f.press()).toBe(false)
    f.doc.designMode = 'off'
    f.focus(false)
    expect(f.press()).toBe(false)
    f.focus(true)
    f.visibility('hidden')
    expect(f.press()).toBe(false)
    expect(confirm).not.toHaveBeenCalled()
  })

  it('consumes original-page keydown, repeats and keyup only for an acknowledged stroke', () => {
    const f = routeFixture()
    const confirm = vi.fn((action: string) => f.confirm(action) === true)
    const guest = guestFixture(confirm)
    expect(guest.press()).toBe(false) // No native counterpart, leave the page action untouched.
    f.start()
    expect(guest.press()).toBe(true)
    expect(guest.press({ repeat: true })).toBe(true)
    expect(guest.press({}, 'keyup')).toBe(true)
    expect(guest.press({}, 'keyup')).toBe(false)
    expect(f.send).toHaveBeenCalledTimes(1)
    expect(confirm).toHaveBeenCalledTimes(2)
    f.start()
    guest.select(guest.doc.querySelector('input')!)
    expect(guest.press()).toBe(false)
    expect(f.send).toHaveBeenCalledTimes(1)
  })

  it('routes bare punctuation from the original page only when not editing', () => {
    const f = routeFixture()
    const guest = guestFixture(action => f.confirm(action) === true)
    const punctuation = (key: string, code: string, editing = false) => {
      guest.select(editing ? guest.doc.querySelector('input')! : guest.doc.body)
      f.start({ key, code, control: false, modifiers: [] })
      return guest.press({ key, code, ctrlKey: false })
    }
    expect(punctuation(',', 'Comma', true)).toBe(false)
    expect(punctuation('\\', 'Backslash', true)).toBe(false)
    expect(f.send).not.toHaveBeenCalled()
    expect(punctuation(',', 'Comma')).toBe(true)
    expect(punctuation('\\', 'Backslash')).toBe(true)
    expect(f.send.mock.calls).toEqual([
      ['app:menu-command', 'reader-shortcut:settings'],
      ['app:menu-command', 'reader-shortcut:sidebar'],
    ])
  })
})

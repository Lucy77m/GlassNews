import { ipcRenderer } from 'electron'
import {
  hasSafeReaderShortcutFocus,
  READER_SHORTCUT_CONFIRM,
  resolveReaderShortcut,
  type ReaderShortcut,
} from '../src/core/reader-shortcuts-pure'

export function attachReaderShortcutKeys(view: Window, confirm: (shortcut: ReaderShortcut) => boolean): void {
  const consumed = new Set<string>()
  let composing = false
  const keyId = (event: KeyboardEvent) => event.code || event.key
  const usable = (event: KeyboardEvent) =>
    event.isTrusted && !event.defaultPrevented && !composing && !event.isComposing && event.keyCode !== 229 &&
    !event.getModifierState('AltGraph') && hasSafeReaderShortcutFocus(view.document, event.composedPath())
  const stop = (event: KeyboardEvent) => {
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  view.addEventListener('keydown', (event) => {
    if (!usable(event)) return
    const id = keyId(event)
    if (event.repeat) {
      if (consumed.has(id)) stop(event)
      return
    }
    const shortcut = resolveReaderShortcut(event, 'original-page')
    if (!shortcut) return
    try {
      if (!confirm(shortcut)) return
    } catch {
      return
    }
    consumed.add(id)
    stop(event)
  }, true)
  view.addEventListener('keyup', (event) => {
    if (event.isTrusted && consumed.delete(keyId(event)) && usable(event)) stop(event)
  }, true)
  view.addEventListener('compositionstart', (event) => { if (event.isTrusted) composing = true }, true)
  view.addEventListener('compositionend', (event) => { if (event.isTrusted) composing = false }, true)
  view.addEventListener('blur', () => { composing = false; consumed.clear() })
}

// A fixed, sandboxed app preload. Never expose anything to the main world.
if (process.isMainFrame) attachReaderShortcutKeys(window, (shortcut) =>
  // This view-scoped listener only checks its matching native event and enqueues an
  // existing host message. A synchronous yes/no is needed before page key handlers.
  ipcRenderer.sendSync(READER_SHORTCUT_CONFIRM, shortcut) === true,
)

import type { BrowserWindow, Input, IpcMainEvent, WebContents, WebFrameMain } from 'electron'
import {
  READER_SHORTCUT_CONFIRM,
  readerShortcutMenuCommand,
  resolveReaderShortcut,
  type ReaderShortcut,
} from '../src/core/reader-shortcuts-pure'

const ACK_MS = 500

function fromInput(input: Input): ReaderShortcut | undefined {
  if (input.type !== 'keyDown' || input.modifiers?.some(modifier => /^altgr(?:aph)?$/i.test(modifier))) return
  return resolveReaderShortcut({
    key: input.key, code: input.code, ctrlKey: input.control, metaKey: input.meta,
    altKey: input.alt, shiftKey: input.shift, isComposing: input.isComposing, repeat: input.isAutoRepeat,
  }, 'original-page')
}

/** Pair the native key with a confirmation from this view's fixed top-frame preload. */
export function installReaderShortcutRouting(wc: WebContents, getActiveWindow: () => BrowserWindow | null): void {
  if (!wc.ipc) return
  let pending: { shortcut: ReaderShortcut; frame: WebFrameMain; at: number } | undefined
  const clear = () => { pending = undefined }
  wc.on('blur', clear)
  wc.on('did-start-navigation', clear)
  wc.on('render-process-gone', clear)
  wc.on('before-input-event', (_event, input) => {
    if (input.type !== 'keyDown') return
    clear()
    const shortcut = fromInput(input)
    if (shortcut && getActiveWindow() && wc.focusedFrame === wc.mainFrame) {
      pending = { shortcut, frame: wc.mainFrame, at: performance.now() }
    }
    // No preventDefault here: only the isolated preload can see the editable target.
  })
  wc.ipc.on(READER_SHORTCUT_CONFIRM, (event: IpcMainEvent, shortcut: unknown) => {
    const confirm = () => {
      const candidate = pending
      if (!candidate || event.sender !== wc || event.senderFrame !== candidate.frame || wc.isDestroyed() ||
          event.senderFrame !== wc.mainFrame || wc.focusedFrame !== candidate.frame || shortcut !== candidate.shortcut) return false
      clear()
      if (performance.now() - candidate.at > ACK_MS) return false
      const host = getActiveWindow()
      if (!host) return false
      try {
        host.webContents.send('app:menu-command', readerShortcutMenuCommand(candidate.shortcut))
        return true
      } catch {
        return false
      }
    }
    event.returnValue = confirm()
  })
}

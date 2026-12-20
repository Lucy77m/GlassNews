import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { BrowserWindow, IpcMain, IpcMainEvent, IpcMainInvokeEvent } from 'electron'
import type { MainIpcContext } from './types'

type Sender = Pick<IpcMainInvokeEvent, 'sender' | 'senderFrame'>
type Windows = Pick<MainIpcContext, 'mainWindow' | 'captureWindow'>

export function rendererEntry(devUrl?: string): string {
  return devUrl || pathToFileURL(join(__dirname, '../renderer/index.html')).href
}

export function isTrustedSender(event: Sender, win: BrowserWindow | null, entry: string): boolean {
  try {
    if (!win || win.isDestroyed() || event.sender !== win.webContents || event.sender.isDestroyed()) return false
    const frame = event.senderFrame
    if (!frame || frame !== event.sender.mainFrame) return false
    const actual = new URL(frame.url)
    const expected = new URL(entry)
    if (actual.username || actual.password) return false
    if (expected.protocol === 'file:') {
      actual.hash = ''
      return actual.href === expected.href
    }
    return ['http:', 'https:'].includes(expected.protocol) && actual.origin === expected.origin &&
      actual.protocol === expected.protocol
  } catch {
    // A frame can disappear during navigation or shutdown.
    return false
  }
}

// All domain registrations are synchronous. Only wrap listeners installed in
// this scope, leaving Electron internals and removeListener identities intact.
export function registerTrustedIpc(ipc: IpcMain, windows: Windows, entry: string, register: () => void): void {
  const { handle, on } = ipc
  const trusted = (event: Sender) =>
    isTrustedSender(event, windows.mainWindow, entry) || isTrustedSender(event, windows.captureWindow, entry)
  try {
    ipc.handle = (channel, listener) => handle.call(ipc, channel, (event, ...args) => {
      if (!trusted(event)) throw new Error('Untrusted IPC sender')
      return listener(event, ...args)
    })
    ipc.on = (channel: string, listener: (event: IpcMainEvent, ...args: unknown[]) => void) =>
      on.call(ipc, channel, (event: IpcMainEvent, ...args: unknown[]) => {
        if (!trusted(event)) {
          event.returnValue = null
          return
        }
        listener.call(ipc, event, ...args)
      })
    register()
  } finally {
    ipc.handle = handle
    ipc.on = on
  }
}

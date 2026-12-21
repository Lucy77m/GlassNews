import type { BrowserWindow, WebContents } from 'electron'
import { MAX_PENDING_WINDOWS_SHELL_COMMANDS, readWindowsJumpTask, type WindowsJumpTask, type WindowsShellCommand } from '../../src/core/windows-shell-pure'

interface SecondInstanceActions {
  isQuitting: () => boolean
  isReady: () => boolean
  markActivation: () => void
  handleDeepLink: (argv: readonly string[]) => { ok: boolean } | null
  handleWindowsJumpTask?: (argv: readonly string[]) => boolean
  focusMainWindow: () => void
}

export function handleSecondInstanceActivation(argv: readonly string[], actions: SecondInstanceActions): void {
  if (actions.isQuitting()) return
  actions.markActivation()
  if (actions.handleWindowsJumpTask?.(argv)) return
  // Parse even before readiness so the first renderer can consume any queued link.
  const link = actions.handleDeepLink(argv)
  // A valid deep link already focuses via the deep-link runtime.
  if (actions.isReady() && !link?.ok) actions.focusMainWindow()
}

/** Cold/warm launches use the same closed dispatch, after DB and IPC initialization. */
export function createWindowsJumpTaskQueue(handlers: Record<WindowsJumpTask, () => void>, platform: NodeJS.Platform = process.platform) {
  const pending = new Set<WindowsJumpTask>()
  let ready = false
  return {
    accept(argv: readonly string[]): boolean {
      if (platform !== 'win32') return false
      const task = readWindowsJumpTask(argv)
      if (!task) return false
      if (ready) handlers[task]()
      else pending.add(task)
      return true
    },
    activate() {
      if (ready) return
      ready = true
      for (const task of pending) handlers[task]()
      pending.clear()
    },
  }
}

const pendingWindowCommands = new WeakMap<WebContents, WindowsShellCommand[]>()

/** Send only to this app window, after its preload has installed the existing listener. */
export function postWindowsShellCommand(win: BrowserWindow | null, command: WindowsShellCommand): void {
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return
  const target = win.webContents
  if (target.getURL() && target.getURL() !== 'about:blank' && !target.isLoadingMainFrame()) {
    target.send('app:menu-command', command)
    return
  }
  const pending = pendingWindowCommands.get(target)
  if (pending) {
    if (pending.length < MAX_PENDING_WINDOWS_SHELL_COMMANDS) pending.push(command)
    return
  }
  pendingWindowCommands.set(target, [command])
  target.once('did-finish-load', () => {
    const commands = pendingWindowCommands.get(target) ?? []
    pendingWindowCommands.delete(target)
    if (!win.isDestroyed() && !target.isDestroyed()) {
      for (const item of commands) target.send('app:menu-command', item)
    }
  })
}

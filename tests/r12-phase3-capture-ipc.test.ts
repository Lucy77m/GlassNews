import { describe, expect, it, vi } from 'vitest'
import { app } from 'electron'
import * as release from '../electron/release-config'
import type { MainIpcContext } from '../electron/ipc/types'

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
}))

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getPath: () => '/tmp/glassnews-ipc-test',
    setLoginItemSettings: vi.fn(),
    relaunch: vi.fn(),
    quit: vi.fn(),
  },
  clipboard: {},
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => {
      mocks.handlers.set(channel, handler)
    },
  },
  Notification: class {
    static isSupported() {
      return false
    }
  },
  shell: { openExternal: vi.fn(), openPath: vi.fn(async () => '') },
  safeStorage: { isEncryptionAvailable: () => false },
}))

import { registerDesktopIpc } from '../electron/ipc/desktop-ipc'

function makeContext(options: { mainWindow?: unknown; captureWindow?: unknown }) {
  const ctx = {
    trayEnabled: false,
    mainWindow: options.mainWindow ?? null,
    captureWindow: options.captureWindow ?? null,
    windowStateTracker: null,
    updaterService: null,
    activeCaptureShortcut: 'CommandOrControl+Shift+G',
    logger: null,
    isQuitting: false,
    createCaptureWindow: vi.fn(),
    showAndFocusMainWindow: vi.fn(),
    registerCaptureShortcut: vi.fn(),
    currentTrayHintShown: false,
    readerWebController: null,
    syncDesktopBehaviorFlags: vi.fn(),
    configureBackgroundSyncScheduler: vi.fn(),
    runPostSyncAlertCheck: vi.fn(),
    backgroundSyncInFlight: false,
    backupRestoreInFlight: false,
  }
  return ctx as unknown as MainIpcContext
}

function clickSubmit() {
  const handler = mocks.handlers.get('capture:submit')
  expect(handler).toBeTypeOf('function')
  return handler!(null, { rawInput: '独立快捕样例', saved: { clusterId: 'topic-1' } })
}

describe('Phase 3: capture:submit main-window handshake', () => {
  it('returns false and keeps the capture window when the main window is missing', () => {
    const captureWindow = { hide: vi.fn() }
    registerDesktopIpc(makeContext({ captureWindow }))
    expect(clickSubmit()).toBe(false)
    expect(captureWindow.hide).not.toHaveBeenCalled()
  })

  it('returns false when the main window has been destroyed', () => {
    const mainWindow = { isDestroyed: () => true, show: vi.fn(), focus: vi.fn(), webContents: { send: vi.fn() } }
    const captureWindow = { hide: vi.fn() }
    registerDesktopIpc(makeContext({ mainWindow, captureWindow }))
    expect(clickSubmit()).toBe(false)
    expect(mainWindow.show).not.toHaveBeenCalled()
    expect(mainWindow.webContents.send).not.toHaveBeenCalled()
    expect(captureWindow.hide).not.toHaveBeenCalled()
  })

  it('delivers the payload, focuses the main window and hides the capture window when available', () => {
    const mainWindow = { isDestroyed: () => false, isMinimized: () => false, show: vi.fn(), focus: vi.fn(), webContents: { send: vi.fn() } }
    const captureWindow = { hide: vi.fn() }
    registerDesktopIpc(makeContext({ mainWindow, captureWindow }))
    const payload = { rawInput: '独立快捕样例', saved: { clusterId: 'topic-1' } }
    expect(clickSubmit()).toBe(true)
    expect(mainWindow.show).toHaveBeenCalledTimes(1)
    expect(mainWindow.focus).toHaveBeenCalledTimes(1)
    expect(mainWindow.webContents.send).toHaveBeenCalledWith('capture:submitted', payload)
    expect(captureWindow.hide).toHaveBeenCalledTimes(1)
  })
})

describe.runIf(process.platform === 'linux')('Linux: foreground operations', () => {
  it('restores a minimized reader before closing quick capture', () => {
    const mainWindow = {
      isDestroyed: () => false, isMinimized: () => true, restore: vi.fn(),
      show: vi.fn(), focus: vi.fn(), webContents: { send: vi.fn() },
    }
    const captureWindow = { hide: vi.fn() }
    registerDesktopIpc(makeContext({ mainWindow, captureWindow }))
    expect(clickSubmit()).toBe(true)
    expect(mainWindow.restore).toHaveBeenCalledBefore(mainWindow.focus)
    expect(mainWindow.focus).toHaveBeenCalledBefore(captureWindow.hide)
  })

  it.each([false, true])('keeps the right launcher and drops login-only --hidden (portable: %s)', portable => {
    vi.clearAllMocks()
    const args = process.argv
    const executable = vi.spyOn(release, 'appImageExecutable')
      .mockReturnValue(portable ? process.execPath : undefined)
    const ctx = makeContext({})
    registerDesktopIpc(ctx)
    const relaunch = mocks.handlers.get('desktop:relaunch')!
    const profile = '--user-data-dir=/tmp/隔离 profile'
    try {
      process.argv = ['/opt/GlassNews/glassnews', '--hidden', profile, '--ozone-platform=wayland']
      expect(relaunch()).toBe(true)
      expect(app.relaunch).toHaveBeenCalledWith({
        ...(portable ? { execPath: process.execPath } : {}),
        args: [profile, '--ozone-platform=wayland'],
      })
      expect(app.quit).toHaveBeenCalledOnce()
      expect(ctx.isQuitting).toBe(true)
      relaunch()
      expect(app.relaunch).toHaveBeenCalledOnce()
    } finally {
      executable.mockRestore()
      process.argv = args
    }
  })
})

it.runIf(process.platform === 'linux')('does not quit if a portable launcher disappeared', () => {
  vi.clearAllMocks()
  const ctx = makeContext({})
  const executable = vi.spyOn(release, 'appImageExecutable').mockReturnValue('/invalid/removed.AppImage')
  try {
    registerDesktopIpc(ctx)
    expect(mocks.handlers.get('desktop:relaunch')!()).toBe(false)
    expect(app.quit).not.toHaveBeenCalled()
    expect(app.relaunch).not.toHaveBeenCalled()
    expect(ctx.isQuitting).toBe(false)
  } finally {
    executable.mockRestore()
  }
})

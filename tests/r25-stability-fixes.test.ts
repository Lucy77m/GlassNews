import { DatabaseSync } from 'node:sqlite'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { app, dialog, ipcMain, powerMonitor, type BrowserWindow } from 'electron'

const mocked = vi.hoisted(() => ({
  profile: '',
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
}))

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  return {
    app: Object.assign(new EventEmitter(), {
      getPath: () => mocked.profile, isPackaged: false, relaunch: vi.fn(), quit: vi.fn(), exit: vi.fn(),
    }),
    powerMonitor: new EventEmitter(),
    net: { isOnline: () => true },
    session: { fromPartition: () => ({}) },
    dialog: { showMessageBoxSync: vi.fn(), showErrorBox: vi.fn() },
    ipcMain: Object.assign(new EventEmitter(), {
      handle: (name: string, callback: (...args: unknown[]) => unknown) => mocked.handlers.set(name, callback),
    }),
  }
})

import { closeDatabase, getDatabase, getDatabasePath, migrateDatabase } from '../electron/backend/database'
import { DeepLinkRuntime } from '../electron/deep-link-service'
import { registerStability } from '../electron/ipc/r24-stability-ipc'
import type { MainIpcContext } from '../electron/ipc/types'
import { relaunchContextOptions, relaunchGlassNews } from '../electron/relaunch'
import { clearActiveSentinel, installCrashGuard } from '../electron/stability/crash-guard'
import { monitorPower } from '../electron/stability/power-network'
import { runtime } from '../electron/stability/runtime'
import { handleSecondInstanceActivation } from '../electron/stability/second-instance'
import { assetWrite, probeStorageWritable, reportFault, storage } from '../electron/stability/storage-fault'

function makeWindow() {
  const webContents = {
    isDestroyed: vi.fn(() => false),
    mainFrame: {},
    send: vi.fn((channel: string, id?: string) => {
      if (channel === 'storage:flush') queueMicrotask(() => ipcMain.emit('storage:flushed', { sender: webContents }, id, true))
    }),
  }
  const window = { isDestroyed: vi.fn(() => false), webContents }
  return { window: window as unknown as BrowserWindow, webContents, isDestroyed: window.isDestroyed }
}

function makeContext(mainWindow: BrowserWindow | null = null) {
  return {
    mainWindow, isQuitting: false, backupRestoreInFlight: false, backgroundSyncInFlight: false,
    windowStateTracker: { flushSync: vi.fn() }, logger: { warn: vi.fn() },
  } as unknown as MainIpcContext
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('PORTABLE_EXECUTABLE_DIR', undefined)
  vi.stubEnv('APPIMAGE', undefined)
  mocked.profile = mkdtempSync(join(tmpdir(), 'gn-r25-stability-'))
  Object.assign(runtime, { safe: false, unclean: false, suspended: false, offline: false, lastSync: 0 })
  storage.fault = ''
  storage.notify = vi.fn()
})

afterEach(() => {
  app.emit('will-quit')
  app.emit('quit')
  app.removeAllListeners()
  powerMonitor.removeAllListeners()
  ipcMain.removeAllListeners()
  mocked.handlers.clear()
  closeDatabase()
  const root = resolve(mocked.profile)
  if (dirname(root) !== resolve(tmpdir()) || !basename(root).startsWith('gn-r25-stability-')) {
    throw new Error('Refusing to remove a directory outside the isolated fixture')
  }
  rmSync(root, { recursive: true, force: true })
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

describe('R25 relaunch and sentinel lifecycle', () => {
  it('uses the Windows portable launcher, preserving flags other than login-only --hidden', () => {
    const ctx = makeContext()
    const check = vi.fn(() => { expect(ctx.isQuitting).toBe(true) })
    vi.mocked(app.relaunch).mockImplementationOnce(check)
    installCrashGuard(() => null, () => ctx.isQuitting)
    const sentinel = join(mocked.profile, '.session-running')
    expect(existsSync(sentinel)).toBe(true)
    expect(relaunchGlassNews({
      ...relaunchContextOptions(ctx, clearActiveSentinel),
      platform: 'win32',
      isPortable: true,
      env: { PORTABLE_EXECUTABLE_FILE: process.execPath },
      argv: ['internal-electron', '--hidden', '--user-data-dir=isolated'],
    })).toBe(true)
    expect(ctx.windowStateTracker?.flushSync).toHaveBeenCalledBefore(vi.mocked(app.relaunch))
    expect(app.relaunch).toHaveBeenCalledWith({ execPath: process.execPath, args: ['--user-data-dir=isolated'] })
    expect(check).toHaveBeenCalledOnce()
    expect(app.quit).toHaveBeenCalledAfter(vi.mocked(app.relaunch))
    expect(existsSync(sentinel)).toBe(false)
  })

  it('uses the verified AppImage wrapper without replacing the profile options', () => {
    const appDir = join(mocked.profile, 'mount')
    expect(relaunchGlassNews({
      platform: 'linux', isPortable: true,
      env: { APPDIR: appDir, APPIMAGE: process.execPath },
      argv: [join(appDir, 'glassnews'), '--ozone-platform=wayland', '--hidden'],
      executable: join(appDir, 'glassnews'),
    })).toBe(true)
    expect(app.relaunch).toHaveBeenCalledWith({ execPath: process.execPath, args: ['--ozone-platform=wayland'] })
  })

  it('does not mutate state when portable launcher validation fails', () => {
    const ctx = makeContext()
    const clear = vi.fn()
    const beforeRelaunch = vi.fn()
    expect(relaunchGlassNews({
      ...relaunchContextOptions(ctx, clear), beforeRelaunch, platform: 'win32', isPortable: true,
      env: { PORTABLE_EXECUTABLE_FILE: join(mocked.profile, 'missing.exe') },
    })).toBe(false)
    expect(clear).not.toHaveBeenCalled()
    expect(beforeRelaunch).not.toHaveBeenCalled()
    expect(app.relaunch).not.toHaveBeenCalled()
    expect(ctx.isQuitting).toBe(false)
  })

  it('reinstates the active marker and resets the quitting flag when relaunch fails', () => {
    const ctx = makeContext()
    installCrashGuard(() => null, () => ctx.isQuitting)
    const sentinel = join(mocked.profile, '.session-running')
    vi.mocked(app.relaunch).mockImplementationOnce(() => {
      expect(existsSync(sentinel)).toBe(false)
      expect(ctx.isQuitting).toBe(true)
      throw Error('cannot schedule restart')
    })
    expect(relaunchGlassNews(relaunchContextOptions(ctx, clearActiveSentinel))).toBe(false)
    expect(ctx.isQuitting).toBe(false)
    expect(existsSync(sentinel)).toBe(true)
    expect(app.quit).not.toHaveBeenCalled()
    expect(ctx.logger?.warn).toHaveBeenCalled()
  })

  it('clears the active marker before the crash-dialog restart exits', () => {
    runtime.safe = true
    const { window, webContents } = makeWindow()
    const ctx = makeContext(window)
    installCrashGuard(() => window, () => ctx.isQuitting, relaunchContextOptions(ctx, clearActiveSentinel))
    const sentinel = join(mocked.profile, '.session-running')
    vi.mocked(dialog.showMessageBoxSync).mockReturnValueOnce(2)
    app.emit('render-process-gone', {}, webContents, { reason: 'crashed' })
    expect(app.relaunch).toHaveBeenCalledOnce()
    expect(app.exit).toHaveBeenCalledWith(0)
    expect(ctx.isQuitting).toBe(true)
    expect(existsSync(sentinel)).toBe(false)
  })

  it('flushes and preserves a database copy on snapshot restart, then leaves no session marker', async () => {
    getDatabase()
    closeDatabase()
    const file = getDatabasePath()
    const snapshots = join(mocked.profile, 'db-snapshots')
    mkdirSync(snapshots)
    const name = 'pre-v23-123-abcdef.db'
    copyFileSync(file, join(snapshots, name))
    const { window, webContents } = makeWindow()
    const ctx = makeContext(window)
    installCrashGuard(() => window, () => ctx.isQuitting)
    registerStability(ctx)
    vi.mocked(dialog.showMessageBoxSync).mockReturnValueOnce(1)
    expect(await mocked.handlers.get('stability:restore-snapshot')!({ sender: webContents }, name)).toBe(true)
    expect(webContents.send).toHaveBeenCalledWith('storage:flush', expect.any(String))
    expect(ctx.windowStateTracker?.flushSync).toHaveBeenCalledBefore(vi.mocked(app.relaunch))
    expect(ctx.isQuitting).toBe(true)
    expect(app.exit).toHaveBeenCalledWith(0)
    expect(existsSync(join(mocked.profile, '.session-running'))).toBe(false)
    const saved = readdirSync(snapshots).find(entry => entry.startsWith('before-restore-'))
    expect(saved).toBeDefined()
    expect(existsSync(join(snapshots, saved!, 'glassnews.db'))).toBe(true)
  })
})

describe('R25 power and storage recovery', () => {
  it('never sends suspend or resume notifications to destroyed windows/contents', () => {
    const { window, webContents, isDestroyed } = makeWindow()
    isDestroyed.mockReturnValue(true)
    monitorPower(() => window, async () => {})
    expect(() => powerMonitor.emit('suspend')).not.toThrow()
    expect(() => powerMonitor.emit('resume')).not.toThrow()
    isDestroyed.mockReturnValue(false)
    webContents.isDestroyed.mockReturnValue(true)
    expect(() => powerMonitor.emit('suspend')).not.toThrow()
    expect(() => powerMonitor.emit('resume')).not.toThrow()
    expect(webContents.send).not.toHaveBeenCalled()
    webContents.isDestroyed.mockReturnValue(false)
    powerMonitor.emit('suspend')
    powerMonitor.emit('resume')
    expect(webContents.send.mock.calls).toEqual([['stability:changed'], ['stability:changed']])
  })

  it('does not clear ENOSPC on failed writes, and broadcasts recovery after a real write', async () => {
    await expect(assetWrite(() => { throw Error('ENOSPC') })).rejects.toThrow('ENOSPC')
    expect(storage.fault).toBe('ENOSPC')
    expect(await assetWrite(() => ({ ok: false }))).toEqual({ ok: false })
    expect(storage.fault).toBe('ENOSPC')
    const db = getDatabase()
    await assetWrite(() => db.prepare('INSERT INTO schema_meta(key,value) VALUES (?,?)').run('test-recovered', 'yes'))
    expect(db.prepare("SELECT value FROM schema_meta WHERE key='test-recovered'").get()?.value).toBe('yes')
    expect(storage.fault).toBe('')
    expect(storage.notify).toHaveBeenCalled()
  })

  it('does not clear a newer fault from an older in-flight write', async () => {
    let complete!: () => void
    const pending = assetWrite(() => new Promise<void>(resolve => { complete = resolve }))
    reportFault(Error('ENOSPC'))
    complete()
    await pending
    expect(storage.fault).toBe('ENOSPC')
  })

  it('does not clear on a read-only SQL connection or failed file write, then rolls a successful probe back', () => {
    const file = join(mocked.profile, 'probe.db')
    const db = new DatabaseSync(file)
    try {
      migrateDatabase(db)
      const readOnly = new DatabaseSync(file, { readOnly: true })
      reportFault(Error('ENOSPC'))
      try {
        expect(probeStorageWritable(readOnly, file)).toBe(false)
        expect(storage.fault).not.toBe('')
      } finally {
        readOnly.close()
      }
      expect(probeStorageWritable(db, join(mocked.profile, 'nonexistent', 'probe.db'))).toBe(false)
      expect(storage.fault).not.toBe('')
      expect(probeStorageWritable(db, file)).toBe(true)
      expect(storage.fault).toBe('')
      expect(db.prepare("SELECT value FROM schema_meta WHERE key='version'").get()?.value).toBe('24')
      expect(db.prepare("SELECT count(*) n FROM schema_meta WHERE key LIKE 'r25-probe-%'").get()?.n).toBe(0)
      expect(readdirSync(mocked.profile).filter(path => path.startsWith('.glassnews-r25-probe-'))).toEqual([])
    } finally { db.close() }
  })

  it('allows only the live main frame to run the retry probe, which clears without quitting', () => {
    const { window, webContents } = makeWindow()
    const ctx = makeContext(window)
    registerStability(ctx)
    reportFault(Error('ENOSPC'))
    const retry = mocked.handlers.get('stability:probe-storage')!
    expect(retry({ sender: webContents, senderFrame: {} })).toBe(false)
    expect(storage.fault).toBe('ENOSPC')
    expect(retry({ sender: webContents, senderFrame: webContents.mainFrame })).toBe(true)
    expect(storage.fault).toBe('')
    expect(app.quit).not.toHaveBeenCalled()
  })
})

describe('R25 trayless second-instance activation', () => {
  it('focuses without a tray and delivers queued deep links when the new renderer is ready', () => {
    const focusMainWindow = vi.fn()
    const sendToRenderer = vi.fn()
    const markActivation = vi.fn()
    const deepLinks = new DeepLinkRuntime({ isAppReady: () => true, focusMainWindow, sendToRenderer })
    const callbacks = {
      isReady: () => true, isQuitting: () => false, markActivation, focusMainWindow,
      handleDeepLink: (argv: readonly string[]) => deepLinks.handleSecondInstance(argv),
    }
    handleSecondInstanceActivation(['GlassNews'], callbacks)
    expect(focusMainWindow).toHaveBeenCalledOnce()
    expect(markActivation).toHaveBeenCalledOnce()
    deepLinks.consumePending()
    deepLinks.markRendererUnavailable()
    handleSecondInstanceActivation(['GlassNews', 'glassnews://topic/example'], callbacks)
    expect(focusMainWindow).toHaveBeenCalledTimes(2)
    expect(sendToRenderer).not.toHaveBeenCalled()
    expect(deepLinks.consumePending()).toMatchObject([{ route: { kind: 'topic', id: 'example' } }])
    handleSecondInstanceActivation(['GlassNews'], { ...callbacks, isReady: () => false })
    handleSecondInstanceActivation(['GlassNews'], { ...callbacks, isQuitting: () => true })
    expect(focusMainWindow).toHaveBeenCalledTimes(2)
    expect(markActivation).toHaveBeenCalledTimes(3)
  })
})

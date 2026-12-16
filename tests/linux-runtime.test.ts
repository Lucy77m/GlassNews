import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCaptureWindowController } from '../electron/capture-window'
import { applyLoginItemFromSettings, cleanupPortableLoginItem } from '../electron/desktop-settings'
import { guardDesktopNavigation, openExternalWebUrl } from '../electron/external-links'
import { isInstalledLinuxApp, readLinuxLogin, setLinuxLogin } from '../electron/linux-login'
import { appImageExecutable } from '../electron/release-config'
import {
  deleteCredential, getCredentialsPath, getDiagnosticsMeta, hasSecureStorage,
  listCredentialSummaries, readDecryptedCredential, saveCredential,
} from '../electron/settings-service'
import { ipcMain } from 'electron'
import { closeAfterFlush } from '../electron/flush-window'
import { attachTrayCloseHandler, createTrayService, hasTrayHost, watchHiddenTrayHost } from '../electron/tray-service'

const mocks = vi.hoisted(() => ({
  root: '',
  backend: 'gnome_libsecret',
  encrypt: vi.fn((text: string) => Buffer.from(text)),
  decrypt: vi.fn((data: Buffer) => data.toString()),
  open: vi.fn(async (_url: string) => {}),
  register: vi.fn(() => false),
  login: vi.fn(),
  dbus: vi.fn(),
  icon: vi.fn(),
  tray: vi.fn(),
}))

vi.mock('node:child_process', () => ({ execFile: mocks.dbus }))
vi.mock('electron', () => ({
  app: {
    isPackaged: true,
    getPath: () => mocks.root,
    getVersion: () => '0.1.0',
    setLoginItemSettings: mocks.login,
  },
  safeStorage: {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => mocks.backend,
    encryptString: mocks.encrypt,
    decryptString: mocks.decrypt,
  },
  ipcMain: new EventEmitter(),
  shell: { openExternal: mocks.open },
  globalShortcut: { register: mocks.register, isRegistered: () => true, unregister: vi.fn() },
  nativeImage: { createFromPath: mocks.icon },
  Tray: class extends EventEmitter {
    constructor(icon: unknown) { super(); mocks.tray(icon) }
    setToolTip() {}
    setContextMenu() {}
    isDestroyed() { return false }
    destroy() {}
  },
  Menu: { buildFromTemplate: vi.fn() },
}))

beforeEach(() => {
  mocks.root = mkdtempSync(join(tmpdir(), 'glassnews-linux-临时 '))
  mocks.backend = 'gnome_libsecret'
  vi.clearAllMocks()
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(mocks.root, { recursive: true, force: true })
})

describe('Linux: login and portable launchers', () => {
  it('requires a real installed executable, not a development, portable or unpacked directory', () => {
    const path = '/opt/GlassNews/glassnews'
    expect(isInstalledLinuxApp(true, false, path)).toBe(true)
    expect(isInstalledLinuxApp(false, false, path)).toBe(false)
    expect(isInstalledLinuxApp(true, true, path)).toBe(false)
    expect(isInstalledLinuxApp(true, false, '/tmp/GlassNews/glassnews')).toBe(false)
  })

  it('sets and removes only the application-owned XDG entry, including hidden mode', () => {
    const file = join(mocks.root, 'autostart', 'com.glassnews.app.desktop')
    expect(readLinuxLogin(mocks.root)).toBe('off')
    expect(setLinuxLogin(mocks.root, 'off')).toBe(true)
    expect(existsSync(file)).toBe(false)
    expect(setLinuxLogin(mocks.root, 'visible')).toBe(true)
    expect(readLinuxLogin(mocks.root)).toBe('visible')
    expect(readFileSync(file, 'utf8')).toMatch(/^Exec=\/opt\/GlassNews\/glassnews$/m)
    if (process.platform === 'linux') expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(setLinuxLogin(mocks.root, 'hidden')).toBe(true)
    expect(readFileSync(file, 'utf8')).toContain('Exec=/opt/GlassNews/glassnews --hidden\n')
    expect(readLinuxLogin(mocks.root)).toBe('hidden')
    expect(setLinuxLogin(mocks.root, 'off')).toBe(true)
    expect(existsSync(file)).toBe(false)
  })

  it('preserves custom, redirected and unmanaged login items', () => {
    expect(readLinuxLogin('relative')).toBeNull()
    expect(setLinuxLogin(mocks.root, 'visible')).toBe(true)
    const file = join(mocks.root, 'autostart', 'com.glassnews.app.desktop')
    const custom = readFileSync(file, 'utf8') + 'Hidden=true\n'
    writeFileSync(file, custom)
    expect(readLinuxLogin(mocks.root)).toBeNull()
    expect(setLinuxLogin(mocks.root, 'off')).toBe(false)
    expect(setLinuxLogin(mocks.root, 'hidden')).toBe(false)
    expect(readFileSync(file, 'utf8')).toBe(custom)
    if (process.platform === 'linux') {
      const other = join(mocks.root, 'other.desktop')
      writeFileSync(other, custom)
      rmSync(file)
      symlinkSync(other, file)
      expect(setLinuxLogin(mocks.root, 'visible')).toBe(false)
      expect(readFileSync(other, 'utf8')).toBe(custom)
    }
  })

  it.runIf(process.platform === 'linux')('never applies imported settings through Windows/macOS login APIs', () => {
    expect(applyLoginItemFromSettings({ desktop: { launchAtLogin: true } }, null).applied).toBe(false)
    vi.stubEnv('PORTABLE_EXECUTABLE_DIR', 'unrelated-app')
    expect(cleanupPortableLoginItem(null)).toBe(false)
    expect(mocks.login).not.toHaveBeenCalled()
    expect(readLinuxLogin(mocks.root)).toBe('off')
  })

  it('only relaunches the outer AppImage when it owns this executable', () => {
    const dir = join(mocks.root, 'mount')
    const image = join(mocks.root, 'GlassNews v0.1.0.AppImage')
    const env = { APPDIR: dir, APPIMAGE: image }
    expect(appImageExecutable(env, join(dir, 'glassnews'))).toBe(image)
    expect(appImageExecutable(env, join(mocks.root, 'glassnews'))).toBeUndefined()
    expect(appImageExecutable({ ...env, APPIMAGE: 'relative' }, join(dir, 'glassnews'))).toBeUndefined()
    expect(appImageExecutable({ APPIMAGE: image }, join(dir, 'glassnews'))).toBeUndefined()
  })
})

describe('Linux: secure credential storage', () => {
  it.each(['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6'])('accepts %s', (backend) => {
    mocks.backend = backend
    expect(hasSecureStorage('linux')).toBe(true)
  })

  it.each(['basic_text', 'unknown', 'future_unverified'])('rejects %s without disabling native Windows storage', (backend) => {
    mocks.backend = backend
    expect(hasSecureStorage('linux')).toBe(false)
    expect(hasSecureStorage('win32')).toBe(true)
    expect(hasSecureStorage('darwin')).toBe(true)
  })

  it.runIf(process.platform === 'linux')('avoids decrypting, saving or destroying a keyring under basic_text', () => {
    expect(saveCredential('service', 'unit-test-value').ok).toBe(true)
    expect(statSync(getCredentialsPath()).mode & 0o777).toBe(0o600)
    expect(readDecryptedCredential('service')).toBe('unit-test-value')
    const original = readFileSync(getCredentialsPath())
    mocks.backend = 'basic_text'
    vi.clearAllMocks()
    expect(getDiagnosticsMeta().safeStorageAvailable).toBe(false)
    expect(listCredentialSummaries()).toEqual({})
    expect(readDecryptedCredential('service')).toBeNull()
    expect(saveCredential('other', 'dummy').ok).toBe(false)
    expect(deleteCredential('service').ok).toBe(false)
    expect(mocks.encrypt).not.toHaveBeenCalled()
    expect(mocks.decrypt).not.toHaveBeenCalled()
    expect(readFileSync(getCredentialsPath())).toEqual(original)
  })

  it('never replaces an existing locked or unreadable credentials file with a fresh vault', () => {
    writeFileSync(getCredentialsPath(), 'not-decryptable')
    expect(listCredentialSummaries()).toEqual({})
    expect(saveCredential('other', 'dummy').ok).toBe(false)
    expect(readFileSync(getCredentialsPath(), 'utf8')).toBe('not-decryptable')
  })
})

describe('Desktop: links, shortcuts and tray availability', () => {
  it('opens only ordinary web pages and catches a missing browser', async () => {
    for (const url of ['file:///tmp/report', 'javascript:test', 'https://', 'https://a:b@example.org', 'https://example.org/\n', null]) {
      expect(await openExternalWebUrl(url)).toBe(false)
    }
    expect(mocks.open).not.toHaveBeenCalled()
    expect(await openExternalWebUrl('https://example.org/a b')).toBe(true)
    expect(mocks.open).toHaveBeenCalledWith('https://example.org/a%20b')
    mocks.open.mockRejectedValueOnce(Error('no opener'))
    expect(await openExternalWebUrl('http://example.org')).toBe(false)
  })

  it('blocks new windows and cross-page navigation in desktop renderers', () => {
    const contents = Object.assign(new EventEmitter(), { setWindowOpenHandler: vi.fn() })
    guardDesktopNavigation(contents as unknown as Electron.WebContents)
    expect(contents.setWindowOpenHandler.mock.calls[0][0]({ url: 'file:///tmp/report' })).toEqual({ action: 'deny' })
    const event = { preventDefault: vi.fn() }
    contents.emit('will-navigate', event, 'custom://test')
    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(mocks.open).not.toHaveBeenCalled()
  })

  it('reports an inactive global shortcut when registration and fallback are unavailable', () => {
    const capture = createCaptureWindowController(false)
    capture.registerInitialShortcut()
    expect(capture.activeShortcut).toBe('')
    mocks.register.mockReturnValueOnce(true)
    const good = capture.registerCaptureShortcut('Ctrl+Shift+G')
    expect(good.ok).toBe(true)
    mocks.register.mockReturnValueOnce(false).mockReturnValueOnce(true)
    expect(capture.registerCaptureShortcut('Ctrl+Shift+V')).toMatchObject({ ok: false, activeAccelerator: 'Ctrl+Shift+G' })
    expect(capture.registerCaptureShortcut('Ctrl+Shift+V')).toMatchObject({ ok: false, activeAccelerator: '' })
    expect(capture.activeShortcut).toBe('')
  })

  it.runIf(process.platform === 'linux')('does not depend on a non-existent or failed notification host', async () => {
    vi.stubEnv('GLASSNEWS_DISABLE_TRAY', '1')
    expect(await hasTrayHost()).toBe(false)
    vi.stubEnv('GLASSNEWS_DISABLE_TRAY', undefined)
    vi.stubEnv('DBUS_SESSION_BUS_ADDRESS', undefined)
    expect(await hasTrayHost()).toBe(false)
    expect(mocks.dbus).not.toHaveBeenCalled()
    vi.stubEnv('DBUS_SESSION_BUS_ADDRESS', 'test')
    mocks.dbus.mockImplementationOnce((_exe, _args, _opts, cb) => cb(null, '(<false>,)'))
    expect(await hasTrayHost()).toBe(false)
    mocks.dbus.mockImplementationOnce((_exe, _args, _opts, cb) => cb(Error('no gdbus')))
    expect(await hasTrayHost()).toBe(false)
  })

  it.runIf(process.platform === 'linux')('builds an active Linux tray only for a working host and icon', async () => {
    vi.stubEnv('GLASSNEWS_DISABLE_TRAY', undefined)
    vi.stubEnv('DBUS_SESSION_BUS_ADDRESS', 'test')
    mocks.dbus.mockImplementation((_exe, _args, _opts, cb) => cb(null, '(<true>,)'))
    const options = {
      callbacks: { onShowMainWindow: vi.fn(), onRefreshNow: vi.fn(), onOpenQuickCapture: vi.fn(), onCheckForUpdates: vi.fn(), onQuit: vi.fn() },
      resolveIconPath: () => 'icon.png',
      onError: vi.fn(),
    }
    mocks.icon.mockReturnValueOnce({ isEmpty: () => false, resize: () => '32px' })
    const tray = await createTrayService(options)
    expect(tray.enabled).toBe(true)
    expect(mocks.icon).toHaveBeenCalledWith('icon.png')
    expect(mocks.tray).toHaveBeenCalledWith('32px')
    tray.destroy()
    mocks.icon.mockImplementationOnce(() => { throw Error('bad icon') })
    expect((await createTrayService(options)).enabled).toBe(false)
    expect(options.onError).toHaveBeenCalledOnce()
  })
})

describe('Desktop: close after a panel change', () => {
  function fixture(platform: NodeJS.Platform) {
    let closed = false
    const wantsTray = vi.fn(() => true)
    const hide = vi.fn()
    const webContents = {
      isDestroyed: () => closed, isLoadingMainFrame: () => false,
      send: vi.fn((_channel: string, id: string) => {
        queueMicrotask(() => ipcMain.emit('storage:flushed', { sender: webContents }, id, true))
      }),
    }
    const events = new EventEmitter()
    const win = Object.assign(events, {
      webContents, isDestroyed: () => closed,
      close() {
        const event = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true } }
        events.emit('close', event)
        if (!event.defaultPrevented) closed = true
      },
    })
    const desktop = win as unknown as Electron.BrowserWindow
    attachTrayCloseHandler(desktop, wantsTray, hide, platform)
    closeAfterFlush(desktop)
    return { win, hide, wantsTray }
  }

  it.runIf(process.platform === 'linux')('rechecks on close; if the panel is lost, flushes before quitting', async () => {
    vi.stubEnv('GLASSNEWS_DISABLE_TRAY', undefined)
    vi.stubEnv('DBUS_SESSION_BUS_ADDRESS', 'test')
    mocks.dbus.mockImplementationOnce((_exe, _args, _opts, cb) => cb(null, '(<true>,)'))
    const { win, hide } = fixture('linux')
    win.close()
    win.close()
    await vi.waitFor(() => expect(hide).toHaveBeenCalledOnce())
    expect(mocks.dbus).toHaveBeenCalledOnce()
    expect(win.isDestroyed()).toBe(false)
    expect(win.webContents.send).not.toHaveBeenCalled()
    mocks.dbus.mockImplementationOnce((_exe, _args, _opts, cb) => cb(Error('panel stopped')))
    win.close()
    await vi.waitFor(() => expect(win.isDestroyed()).toBe(true))
    expect(win.webContents.send).toHaveBeenCalledExactlyOnceWith('storage:flush', expect.any(String))
    expect(hide).toHaveBeenCalledOnce()
    expect(mocks.dbus).toHaveBeenCalledTimes(2)
  })

  it.runIf(process.platform === 'linux')('an explicit quit wins over a pending tray check', async () => {
    vi.stubEnv('GLASSNEWS_DISABLE_TRAY', undefined)
    vi.stubEnv('DBUS_SESSION_BUS_ADDRESS', 'test')
    mocks.dbus.mockImplementationOnce((_exe, _args, _opts, cb) => cb(null, '(<true>,)'))
    const { win, hide, wantsTray } = fixture('linux')
    win.close()
    wantsTray.mockReturnValue(false)
    win.close()
    await vi.waitFor(() => expect(win.isDestroyed()).toBe(true))
    expect(hide).not.toHaveBeenCalled()
    expect(win.webContents.send).toHaveBeenCalledOnce()
  })

  it('continues to hide immediately on Windows without checking a Linux panel', () => {
    const { win, hide } = fixture('win32')
    win.close()
    expect(hide).toHaveBeenCalledOnce()
    expect(mocks.dbus).not.toHaveBeenCalled()
    expect(win.webContents.send).not.toHaveBeenCalled()
    expect(win.isDestroyed()).toBe(false)
  })
})


describe('Linux: panel loss while the reader is already hidden', () => {
  afterEach(() => { vi.useRealTimers() })

  function fixture({ initiallyHidden = false, platform = 'linux' as NodeJS.Platform, allowInactive = true } = {}) {
    vi.useFakeTimers()
    let visible = !initiallyHidden
    const events = new EventEmitter()
    const show = vi.fn(() => { visible = true; events.emit('show') })
    const showInactive = vi.fn(() => { if (allowInactive) { visible = true; events.emit('show') } })
    const win = Object.assign(events, {
      isVisible: () => visible, isDestroyed: () => false, show, showInactive,
      hide: () => { visible = false; events.emit('hide') },
    })
    const canRecover = vi.fn(() => true)
    const probe = vi.fn<() => Promise<boolean>>().mockResolvedValue(true)
    watchHiddenTrayHost(win as unknown as Electron.BrowserWindow, initiallyHidden, canRecover, platform, probe)
    const next = () => vi.advanceTimersByTimeAsync(4_000)
    return { win, show, showInactive, canRecover, probe, next }
  }

  it('ignores one missed check but recovers when a hidden panel disappears', async () => {
    const { win, show, showInactive, probe, next } = fixture()
    await next()
    expect(probe).not.toHaveBeenCalled()
    win.hide()
    probe.mockRejectedValueOnce(Error('short D-Bus outage'))
    await next()
    expect(showInactive).not.toHaveBeenCalled()
    await next()
    probe.mockResolvedValue(false)
    await next()
    expect(showInactive).not.toHaveBeenCalled()
    await next()
    expect(showInactive).toHaveBeenCalledOnce()
    expect(show).not.toHaveBeenCalled()
    const checks = probe.mock.calls.length
    await next()
    expect(probe).toHaveBeenCalledTimes(checks)
  })

  it('recovers a hidden login if the compositor ignores showInactive', async () => {
    const { show, showInactive, probe, next } = fixture({ initiallyHidden: true, allowInactive: false })
    probe.mockResolvedValue(false)
    await next()
    await next()
    expect(showInactive).toHaveBeenCalledOnce()
    expect(show).toHaveBeenCalledOnce()
  })

  it('does not revive on quit or probe on Windows', async () => {
    const linux = fixture({ initiallyHidden: true })
    linux.canRecover.mockReturnValue(false)
    await linux.next()
    expect(linux.probe).not.toHaveBeenCalled()
    const windows = fixture({ initiallyHidden: true, platform: 'win32' })
    await windows.next()
    expect(windows.probe).not.toHaveBeenCalled()
  })
})

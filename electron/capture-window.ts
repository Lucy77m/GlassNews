import { app, BrowserWindow, globalShortcut } from 'electron'
import { join } from 'node:path'
import { isPortableBuild } from './release-config'
import { applyWindowsWindowAppDetails } from './windows-shell'
import { guardDesktopNavigation } from './external-links'

const DEFAULT_CAPTURE_SHORTCUT = 'CommandOrControl+Shift+G'

export function createCaptureWindowController(
  isDev: boolean,
  resolveIconPath?: () => string | undefined,
) {
  let captureWindow: BrowserWindow | null = null
  let activeCaptureShortcut = ''

  function createCaptureWindow() {
    if (captureWindow && !captureWindow.isDestroyed()) {
      captureWindow.show()
      captureWindow.focus()
      captureWindow.webContents.send('capture:focus')
      return
    }

    captureWindow = new BrowserWindow({
      width: 660,
      height: 460,
      minWidth: 540,
      minHeight: 380,
      frame: false,
      transparent: true,
      resizable: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      backgroundColor: '#00000000',
      ...(resolveIconPath && process.platform !== 'darwin'
        ? { icon: resolveIconPath() }
        : {}),
      webPreferences: {
        preload: join(__dirname, '../preload/index.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    })

    applyWindowsWindowAppDetails(captureWindow, {
      isPackaged: app.isPackaged,
      isPortable: isPortableBuild(),
      iconPath: resolveIconPath?.(),
    })

    guardDesktopNavigation(captureWindow.webContents)
    if (isDev && process.env.ELECTRON_RENDERER_URL) {
      void captureWindow.loadURL(`${process.env.ELECTRON_RENDERER_URL}#capture`)
    } else {
      void captureWindow.loadFile(join(__dirname, '../renderer/index.html'), { hash: 'capture' })
    }

    captureWindow.on('closed', () => {
      captureWindow = null
    })
  }

  function registerCaptureShortcut(
    nextAccelerator: string,
  ): { ok: boolean; activeAccelerator: string; error?: string } {
    const candidate = nextAccelerator.trim()
    if (!candidate) {
      return { ok: false, activeAccelerator: activeCaptureShortcut, error: '快捷键不能为空' }
    }
    if (candidate === activeCaptureShortcut && globalShortcut.isRegistered(candidate)) {
      return { ok: true, activeAccelerator: activeCaptureShortcut }
    }

    const prev = activeCaptureShortcut
    if (prev && globalShortcut.isRegistered(prev)) {
      globalShortcut.unregister(prev)
    }

    let registered = false
    try {
      registered = globalShortcut.register(candidate, createCaptureWindow)
    } catch {
      registered = false
    }

    if (registered) {
      activeCaptureShortcut = candidate
      return { ok: true, activeAccelerator: activeCaptureShortcut }
    }

    let restored = false
    try {
      restored = !!prev && globalShortcut.register(prev, createCaptureWindow)
    } catch { /* The desktop may not implement global shortcuts. */ }
    if (!restored) activeCaptureShortcut = ''
    return {
      ok: false,
      activeAccelerator: activeCaptureShortcut,
      error: restored
        ? '该快捷键已被系统或其他应用占用，已恢复原快捷键'
        : '系统未能注册全局快捷键，仍可在应用内使用快速导入。',
    }
  }

  function registerInitialShortcut(stored?: { shortcuts?: { globalCapture?: unknown } } | null) {
    const initialShortcut =
      typeof stored?.shortcuts?.globalCapture === 'string' && stored.shortcuts.globalCapture.trim()
        ? stored.shortcuts.globalCapture.trim()
        : DEFAULT_CAPTURE_SHORTCUT
    const initialReg = registerCaptureShortcut(initialShortcut)
    if (!initialReg.ok && initialShortcut !== DEFAULT_CAPTURE_SHORTCUT) {
      registerCaptureShortcut(DEFAULT_CAPTURE_SHORTCUT)
    }
  }

  return {
    createCaptureWindow,
    registerCaptureShortcut,
    registerInitialShortcut,
    get window() { return captureWindow },
    get activeShortcut() { return activeCaptureShortcut },
  }
}

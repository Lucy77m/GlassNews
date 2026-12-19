import { app, BrowserWindow, globalShortcut, nativeImage } from 'electron'
import { join } from 'node:path'
import { isPortableBuild } from './release-config'
import { applyWindowsWindowAppDetails } from './windows-shell'
import { guardDesktopNavigation } from './external-links'
import { mainT } from './i18n-main'
import { readStoredSettings } from './settings-service'
import {
  installSessionPermissionPolicy,
  type SessionDownloadBlockedInfo,
  type SessionPermissionLogger,
} from './session-permissions'

const DEFAULT_CAPTURE_SHORTCUT = 'CommandOrControl+Shift+G'

export function createCaptureWindowController(
  isDev: boolean,
  resolveIconPath?: () => string | undefined,
  policyOptions: {
    onDownloadBlocked?: (info: SessionDownloadBlockedInfo) => void
    logger?: SessionPermissionLogger
  } = {},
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

    const appIcon = process.platform !== 'darwin' ? resolveIconPath?.() : undefined
    const iconImg = process.platform === 'win32' && appIcon ? nativeImage.createFromPath(appIcon) : undefined
    const windowIcon = iconImg ? (iconImg.isEmpty() ? undefined : iconImg) : appIcon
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
      title: 'GlassNews',
      ...(windowIcon ? { icon: windowIcon } : {}),
      webPreferences: {
        preload: join(__dirname, '../preload/index.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    })

    if (iconImg && !iconImg.isEmpty()) captureWindow.setIcon(iconImg)
    installSessionPermissionPolicy(captureWindow.webContents.session, {
      sessionName: 'capture',
      ...(policyOptions.logger ? { logger: policyOptions.logger } : {}),
      ...(policyOptions.onDownloadBlocked ? { onDownloadBlocked: policyOptions.onDownloadBlocked } : {}),
    })
    applyWindowsWindowAppDetails(captureWindow, {
      isPackaged: app.isPackaged,
      isPortable: isPortableBuild(),
      iconPath: appIcon,
      appPath: app.getAppPath(),
    })

    guardDesktopNavigation(captureWindow.webContents)
    if (isDev && process.env.ELECTRON_RENDERER_URL) {
      void captureWindow.loadURL(`${process.env.ELECTRON_RENDERER_URL}#capture`).catch((error) => {
        policyOptions.logger?.warn('capture window load failed', error)
      })
    } else {
      void captureWindow.loadFile(join(__dirname, '../renderer/index.html'), { hash: 'capture' }).catch((error) => {
        policyOptions.logger?.warn('capture window load failed', error)
      })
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
      return { ok: false, activeAccelerator: activeCaptureShortcut, error: mainT('capture.shortcutEmpty', readStoredSettings()) }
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
        ? mainT('capture.shortcutOccupied', readStoredSettings())
        : mainT('capture.shortcutFailed', readStoredSettings()),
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

  function destroyCaptureWindow() {
    const win = captureWindow
    captureWindow = null
    if (win && !win.isDestroyed()) {
      try { win.destroy() } catch { /* 窗口可能已随退出销毁 */ }
    }
  }

  return {
    createCaptureWindow,
    registerCaptureShortcut,
    registerInitialShortcut,
    destroy: destroyCaptureWindow,
    get window() { return captureWindow },
    get activeShortcut() { return activeCaptureShortcut },
  }
}

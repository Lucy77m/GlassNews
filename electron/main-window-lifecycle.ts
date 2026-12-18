import { app, BrowserWindow, nativeImage } from 'electron'
import { join } from 'node:path'
import { resolveWindowThemeColors } from './settings-service'
import { guardDesktopNavigation } from './external-links'
import { loadWindowState, windowMinimum, type PersistedWindowState } from './window-state'
import { resolveAppIconPath } from './tray-service'
import { applyWindowsWindowAppDetails } from './windows-shell'
import { isPortableBuild } from './release-config'
import { installWindowUiScale } from './ui-scale'

/**
 * 主窗口装配与基础事件生命周期（由 electron/main.ts 抽离以控制行数上限）：
 * 仅负责 BrowserWindow 配置、Windows 外观、导航守卫与窗口状态事件转发。
 */
export function createMainBrowserWindow(options: {
  storedSettings?: unknown
  startHidden: boolean
}): { window: BrowserWindow; initialWindowState: PersistedWindowState } {
  const isMac = process.platform === 'darwin'
  const { canvas } = resolveWindowThemeColors(options.storedSettings)
  const appIcon = !isMac ? resolveAppIconPath() : undefined
  const iconImg = process.platform === 'win32' && appIcon ? nativeImage.createFromPath(appIcon) : undefined
  const windowIcon = iconImg ? (iconImg.isEmpty() ? undefined : iconImg) : appIcon
  const initialWindowState = loadWindowState()

  const window = new BrowserWindow({
    x: initialWindowState.x,
    y: initialWindowState.y,
    width: initialWindowState.width,
    height: initialWindowState.height,
    ...windowMinimum(initialWindowState),
    show: !options.startHidden,
    backgroundColor: canvas,
    title: 'GlassNews',
    ...(windowIcon ? { icon: windowIcon } : {}),
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    ...(isMac ? { trafficLightPosition: { x: 16, y: 14 } } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  if (iconImg && !iconImg.isEmpty()) window.setIcon(iconImg)
  applyWindowsWindowAppDetails(window, {
    isPackaged: app.isPackaged,
    isPortable: isPortableBuild(),
    iconPath: appIcon,
    appPath: app.getAppPath(),
  })
  guardDesktopNavigation(window.webContents)
  installWindowUiScale(window, options.storedSettings)
  return { window, initialWindowState }
}

export function attachMainWindowEvents(window: BrowserWindow, onShow?: () => void): void {
  const emitMaximizedState = () => {
    if (window.isDestroyed()) return
    window.webContents.send('window:maximized-change', window.isMaximized() || window.isFullScreen())
  }
  window.on('maximize', emitMaximizedState)
  window.on('unmaximize', emitMaximizedState)
  window.on('enter-full-screen', emitMaximizedState)
  window.on('leave-full-screen', emitMaximizedState)

  window.on('show', () => {
    onShow?.()
  })
  window.on('focus', () => {
    if (window.isDestroyed()) return
    window.webContents.send('window:focus-change', true)
  })
  window.on('blur', () => {
    if (window.isDestroyed()) return
    window.webContents.send('window:focus-change', false)
  })
}

export function configureMacDockIcon(isDev: boolean): void {
  if (!isDev || process.platform !== 'darwin' || !app.dock) return
  const iconPath = resolveAppIconPath('icon.png')
  if (!iconPath) return
  try { app.dock.setIcon(iconPath) } catch { /* A development dock icon must not block startup. */ }
}

export function attachMainAppActivation(createWindow: () => void, focusWindow: () => void): void {
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
    else focusWindow()
  })
}

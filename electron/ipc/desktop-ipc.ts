import { app, clipboard, ipcMain, nativeTheme, shell } from 'electron'
import { showDesktopNotice } from '../desktop-notice'
import { accessSync, constants, mkdirSync } from 'node:fs'
import { readStoredSettings, resolveWindowThemeColors } from '../settings-service'
import { getLogsDir } from '../logger'
import { openExternalWebUrl } from '../external-links'
import { appImageExecutable, isPortableBuild } from '../release-config'
import { isInstalledLinuxApp, readLinuxLogin, setLinuxLogin } from '../linux-login'
import { asRecord, readUpdateSettingsFields } from '../desktop-settings'
import { mainT } from '../i18n-main'
import type { MainIpcContext } from './types'

function getLoginCapabilities() {
  if (!app.isPackaged) return { canSetLoginItem: false, loginItemHint: '仅正式安装的桌面版支持开机自启' }
  if (isPortableBuild()) return { canSetLoginItem: false, loginItemHint: '便携版不支持开机自启，请使用正式安装的桌面版' }
  if (process.platform !== 'linux') return { canSetLoginItem: true }
  if (!isInstalledLinuxApp(app.isPackaged, isPortableBuild(), process.execPath)) {
    return { canSetLoginItem: false, loginItemHint: '请安装 Linux 的 .deb 包后设置登录自启。' }
  }
  const linuxLogin = readLinuxLogin(app.getPath('appData'))
  return linuxLogin === null
    ? { canSetLoginItem: false, loginItemHint: '自启文件不可读或已由系统管理，请在系统设置中调整。' }
    : { canSetLoginItem: true, linuxLogin }
}

export function registerDesktopIpc(ctx: MainIpcContext): void {
  ipcMain.handle('capture:open', () => {
    ctx.createCaptureWindow()
  })

  ipcMain.handle('capture:close', () => {
    ctx.captureWindow?.hide()
  })

  ipcMain.handle('capture:submit', (_event, payload: unknown) => {
    const mainWindow = ctx.mainWindow
    if (!mainWindow || mainWindow.isDestroyed()) return false
    if (process.platform === 'linux' && mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
    mainWindow.webContents.send('capture:submitted', payload)
    ctx.captureWindow?.hide()
    return true
  })

  ipcMain.handle('window:minimize', () => {
    ctx.mainWindow?.minimize()
  })

  ipcMain.handle('window:toggle-maximize', () => {
    if (!ctx.mainWindow || ctx.mainWindow.isDestroyed()) return false
    if (ctx.mainWindow.isFullScreen()) {
      ctx.mainWindow.setFullScreen(false)
      return false
    }
    if (ctx.mainWindow.isMaximized()) {
      ctx.mainWindow.unmaximize()
      return false
    }
    ctx.mainWindow.maximize()
    return true
  })

  ipcMain.handle('window:is-maximized', () => {
    return Boolean(
      ctx.mainWindow &&
        !ctx.mainWindow.isDestroyed() &&
        (ctx.mainWindow.isMaximized() || ctx.mainWindow.isFullScreen()),
    )
  })

  ipcMain.handle('window:close', () => {
    ctx.mainWindow?.close()
  })

  ipcMain.handle('shell:open-external', (_event, url: unknown) => openExternalWebUrl(url))

  ipcMain.handle('clipboard:read-image-data-url', async () => {
    try {
      const legacyClipboard = clipboard as unknown as {
        readImage?: () => Electron.NativeImage
      }
      if (typeof legacyClipboard.readImage === 'function') {
        const image = legacyClipboard.readImage()
        if (image && !image.isEmpty()) return image.toDataURL()
      }
      if (typeof clipboard.read === 'function') {
        const items = await clipboard.read()
        for (const item of items) {
          const imageMime = item.types.find((type) => type.startsWith('image/'))
          if (!imageMime) continue
          const blob = await item.getType(imageMime)
          if (blob && typeof (blob as Blob).arrayBuffer === 'function') {
            const buf = Buffer.from(await (blob as Blob).arrayBuffer())
            if (buf.length > 0) {
              return `data:${imageMime};base64,${buf.toString('base64')}`
            }
          }
        }
      }
    } catch (error) {
      ctx.logger?.warn('clipboard image read failed', error)
    }
    return null
  })

  ipcMain.handle('desktop:get-runtime-capabilities', () => ({
    isPackaged: app.isPackaged,
    isPortable: isPortableBuild(),
    trayEnabled: ctx.trayEnabled,
    ...getLoginCapabilities(),
    platform: process.platform,
    userDataDir: app.getPath('userData'),
    logsDir: getLogsDir(),
  }))

  ipcMain.handle('desktop:set-linux-login', (event, mode: unknown) => {
    if (process.platform !== 'linux' || !ctx.mainWindow || ctx.mainWindow.isDestroyed()) return false
    const contents = ctx.mainWindow.webContents
    if (event.sender !== contents || event.senderFrame !== contents.mainFrame) return false
    if (mode !== 'off' && mode !== 'visible' && mode !== 'hidden') return false
    if (mode === 'hidden' && !ctx.trayEnabled) return false
    if (!isInstalledLinuxApp(app.isPackaged, isPortableBuild(), process.execPath)) return false
    return setLinuxLogin(app.getPath('appData'), mode)
  })

  ipcMain.handle('desktop:open-user-data-dir', async () => {
    const dir = app.getPath('userData')
    mkdirSync(dir, { recursive: true })
    const err = await shell.openPath(dir)
    return !err
  })

  ipcMain.handle('desktop:open-logs-dir', async () => {
    const dir = getLogsDir()
    mkdirSync(dir, { recursive: true })
    const err = await shell.openPath(dir)
    return !err
  })

  ipcMain.handle('desktop:relaunch', () => {
    if (process.platform === 'linux' && ctx.isQuitting) return false
    const portableExe = process.platform === 'linux'
      ? appImageExecutable()
      : isPortableBuild() ? process.env.PORTABLE_EXECUTABLE_FILE?.trim() : undefined
    ctx.windowStateTracker?.flushSync()
    try {
      if (portableExe) accessSync(portableExe, constants.X_OK)
      const launcher = portableExe ? { execPath: portableExe } : undefined
      // XDG login may have started us in the tray. An explicit restart after
      // a restore must be visible, but keep the profile and display options.
      if (process.platform === 'linux') {
        app.relaunch({ ...launcher, args: process.argv.slice(1).filter(arg => arg !== '--hidden') })
      } else {
        app.relaunch(launcher)
      }
    } catch {
      return false
    }
    ctx.isQuitting = true
    app.quit()
    return true
  })

  ipcMain.handle('updater:get-state', () => ctx.updaterService?.getState() ?? null)

  ipcMain.handle('updater:check', (_event, options?: unknown) => {
    const rec = asRecord(options)
    const fallback = readUpdateSettingsFields(readStoredSettings())
    const includePrerelease =
      typeof rec.includePrerelease === 'boolean' ? rec.includePrerelease : fallback.includePrerelease
    return ctx.updaterService?.checkForUpdates({ includePrerelease }) ?? null
  })

  ipcMain.handle('updater:download', () => ctx.updaterService?.downloadUpdate() ?? null)

  ipcMain.handle('updater:install', () => ctx.updaterService?.installUpdate() ?? false)

  ipcMain.handle('updater:open-download-page', () => ctx.updaterService?.openDownloadPage() ?? false)

  ipcMain.handle('notification:show-due-review', (_event, payload: { title?: string; body?: string }) => {
    const settings = readStoredSettings()
    return showDesktopNotice({
      title: payload?.title || 'GlassNews',
      body: payload?.body || mainT('notify.dueReviewBody', settings),
      category: 'due-review',
      settings,
      onClick: () => {
        const win = ctx.mainWindow
        if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
          win.webContents.send('app:navigate-review-queue')
        }
      },
    }).shown
  })

  ipcMain.handle('desktop:sync-window-theme', (_event, appearance: unknown) => {
    const rec = asRecord(appearance)
    const followSystemDark = rec.followSystemDark === true
    try {
      nativeTheme.themeSource = followSystemDark ? 'system' : 'light'
    } catch {
      // 测试或旧运行时无 nativeTheme 时忽略
    }
    const colors = resolveWindowThemeColors({ appearance: rec })
    if (ctx.mainWindow && !ctx.mainWindow.isDestroyed()) {
      ctx.mainWindow.setBackgroundColor(colors.canvas)
    }
    return { ok: true, canvas: colors.canvas, ink: colors.ink, isDark: colors.canvas === '#131312' }
  })

  ipcMain.handle('shortcut:get', () => ctx.activeCaptureShortcut)

  ipcMain.handle('shortcut:update', (_event, accelerator: string) =>
    ctx.registerCaptureShortcut(accelerator),
  )
}

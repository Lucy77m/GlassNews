import { app, Menu, nativeImage, Tray } from 'electron'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

export interface TrayServiceCallbacks {
  onShowMainWindow: () => void
  onRefreshNow: () => void
  onOpenQuickCapture: () => void
  onCheckForUpdates: () => void
  onQuit: () => void
}

export interface TrayService {
  readonly enabled: boolean
  destroy(): void
}

export function resolveAppIconPath(filename = process.platform === 'win32' ? 'icon.ico' : 'icon.png'): string | undefined {
  return [
    join(app.getAppPath(), 'build', filename),
    join(__dirname, '../../build', filename),
    join(process.resourcesPath, 'build', filename),
  ].find((candidate) => existsSync(candidate))
}

// Electron can create a Tray even on desktops with no panel showing it. Do
// not let --hidden or close-to-tray strand the user in an invisible process.
export function hasTrayHost(): Promise<boolean> {
  if (process.env.GLASSNEWS_DISABLE_TRAY === '1') return Promise.resolve(false)
  if (process.platform !== 'linux') return Promise.resolve(true)
  if (!process.env.DBUS_SESSION_BUS_ADDRESS) return Promise.resolve(false)
  return new Promise((resolve) => {
    execFile('/usr/bin/gdbus', [
      'call', '--session', '--dest', 'org.kde.StatusNotifierWatcher',
      '--object-path', '/StatusNotifierWatcher', '--method', 'org.freedesktop.DBus.Properties.Get',
      'org.kde.StatusNotifierWatcher', 'IsStatusNotifierHostRegistered',
    ], { timeout: 800, maxBuffer: 1024 }, (error, result) => {
      resolve(!error && result.trim() === '(<true>,)')
    })
  })
}

export async function createTrayService(options: {
  resolveIconPath: (filename?: string) => string | undefined
  callbacks: TrayServiceCallbacks
  onError?: (error: unknown) => void
}): Promise<TrayService> {
  const disabled = { enabled: false, destroy() {} }
  let tray: Tray | undefined
  try {
    if (!(await hasTrayHost())) return disabled
    const iconPath = options.resolveIconPath() ?? options.resolveIconPath('icon.png')
    if (!iconPath) return disabled
    const icon = nativeImage.createFromPath(iconPath)
    if (icon.isEmpty()) return disabled
    tray = new Tray(process.platform === 'linux' ? icon.resize({ width: 32, height: 32 }) : icon)
    attachTrayMenu(tray, options.callbacks)
    return {
      enabled: true,
      destroy() {
        if (tray && !tray.isDestroyed()) tray.destroy()
      },
    }
  } catch (error) {
    if (tray && !tray.isDestroyed()) tray.destroy()
    options.onError?.(error)
    return disabled
  }
}

function attachTrayMenu(tray: Tray, callbacks: TrayServiceCallbacks): void {
  tray.setToolTip('GlassNews')

  const contextMenu = Menu.buildFromTemplate([
    {
      label: '显示 GlassNews',
      click: callbacks.onShowMainWindow,
    },
    { type: 'separator' },
    {
      label: '立即刷新热点',
      click: callbacks.onRefreshNow,
    },
    {
      label: '全局快速导入',
      click: callbacks.onOpenQuickCapture,
    },
    {
      label: '检查更新',
      click: callbacks.onCheckForUpdates,
    },
    { type: 'separator' },
    {
      label: '退出 GlassNews',
      click: callbacks.onQuit,
    },
  ])

  tray.setContextMenu(contextMenu)
  tray.on('click', callbacks.onShowMainWindow)
  tray.on('double-click', callbacks.onShowMainWindow)
}

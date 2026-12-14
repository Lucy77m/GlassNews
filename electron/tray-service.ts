import { Menu, nativeImage, Tray } from 'electron'
import { existsSync } from 'node:fs'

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

export function isTrayDisabled(): boolean {
  return process.env.GLASSNEWS_DISABLE_TRAY === '1'
}

export function createTrayService(options: {
  resolveIconPath: (filename?: string) => string | undefined
  callbacks: TrayServiceCallbacks
}): TrayService {
  if (isTrayDisabled()) {
    return {
      enabled: false,
      destroy() {},
    }
  }

  const icoPath = options.resolveIconPath('icon.ico')
  const pngPath = options.resolveIconPath('icon.png')
  const iconPath = (icoPath && existsSync(icoPath) ? icoPath : undefined) ??
    (pngPath && existsSync(pngPath) ? pngPath : undefined)

  const trayIcon = iconPath ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty()
  const tray = new Tray(trayIcon)
  tray.setToolTip('GlassNews')

  const contextMenu = Menu.buildFromTemplate([
    {
      label: '显示 GlassNews',
      click: () => options.callbacks.onShowMainWindow(),
    },
    { type: 'separator' },
    {
      label: '立即刷新热点',
      click: () => options.callbacks.onRefreshNow(),
    },
    {
      label: '全局快速导入',
      click: () => options.callbacks.onOpenQuickCapture(),
    },
    {
      label: '检查更新',
      click: () => options.callbacks.onCheckForUpdates(),
    },
    { type: 'separator' },
    {
      label: '退出 GlassNews',
      click: () => options.callbacks.onQuit(),
    },
  ])

  tray.setContextMenu(contextMenu)
  tray.on('click', () => options.callbacks.onShowMainWindow())
  tray.on('double-click', () => options.callbacks.onShowMainWindow())

  return {
    enabled: true,
    destroy() {
      if (!tray.isDestroyed()) {
        tray.destroy()
      }
    },
  }
}

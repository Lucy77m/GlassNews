import { app, Menu, nativeImage, Tray, type BrowserWindow } from 'electron'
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

/**
 * A desktop panel can disappear after startup. Recheck before hiding, never
 * block the main thread and let a normal close (including storage flush) run
 * if the host was lost. Register this before closeAfterFlush.
 */
export function attachTrayCloseHandler(
  win: BrowserWindow,
  wantsTray: () => boolean,
  hide: () => void,
  platform: NodeJS.Platform = process.platform,
) {
  let checking = false
  let hostLost = false
  win.on('close', event => {
    if (event.defaultPrevented || hostLost || !wantsTray()) return
    event.preventDefault()
    if (platform !== 'linux') return hide()
    if (checking) return
    checking = true
    void hasTrayHost().catch(() => false).then(available => {
      checking = false
      // An explicit Quit may have superseded the original close.
      if (win.isDestroyed() || !wantsTray()) return
      if (available) return hide()
      hostLost = true
      win.close()
    })
  })
}

/** Recover a tray-hidden Linux window when the panel disappears. */
export function watchHiddenTrayHost(
  win: BrowserWindow,
  startedHidden: boolean,
  canRecover: () => boolean,
  platform: NodeJS.Platform = process.platform,
  probe = hasTrayHost,
): void {
  if (platform !== 'linux') return
  let generation = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  function stop() {
    generation++
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }

  const eligible = () => !win.isDestroyed() && !win.isVisible() && canRecover()
  function start() {
    stop()
    const attempt = generation
    let misses = 0
    function schedule() {
      if (!eligible() || attempt !== generation) return
      timer = setTimeout(check, 4_000)
      timer.unref()
    }
    async function check() {
      timer = undefined
      if (!eligible() || attempt !== generation) return
      misses = await probe().catch(() => false) ? 0 : misses + 1
      if (!eligible() || attempt !== generation) return
      if (misses < 2) return schedule()
      // Wayland compositors may not handle a no-focus show.
      try { win.showInactive() } catch { /* Try ordinary show below. */ }
      if (!win.isVisible()) win.show()
    }
    schedule()
  }

  win.on('hide', start)
  win.on('show', stop)
  win.once('closed', stop)
  if (startedHidden) start()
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

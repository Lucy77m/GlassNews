import { app, type BrowserWindow } from 'electron'
import { mainLocaleFromSettings } from './i18n-main'
import type { MainLogger } from './logger'
import { isPortableBuild } from './release-config'
import { createWindowsJumpTaskQueue, postWindowsShellCommand } from './stability/second-instance'
import type { TrayService, TrayServiceCallbacks } from './tray-service'
import { isIsolatedTestUserData, resolveWindowsAppUserModelId, syncWindowsJumpList, syncWindowsShellIdentity } from './windows-shell'

export function initializeWindowsAppId(): void {
  if (process.platform === 'win32') {
    app.setAppUserModelId(resolveWindowsAppUserModelId({ isPackaged: app.isPackaged, isPortable: isPortableBuild() }))
  }
}

/** Compose the existing Windows identity, tray and warm/cold task lifecycle. */
export function createWindowsShellRuntime(deps: {
  getWindow: () => BrowserWindow | null
  showWindow: () => void
  refresh: () => Promise<void>
  capture: () => void
  getLogger: () => MainLogger | null
}) {
  let jumpListLocale: string | undefined
  const appDetails = () => ({ isPackaged: app.isPackaged, isPortable: isPortableBuild(), appPath: app.getAppPath(), logger: deps.getLogger() })
  const refresh = () => { void deps.refresh().catch(error => deps.getLogger()?.warn('native headlines refresh failed', error)) }
  const openBriefing = () => {
    deps.showWindow()
    postWindowsShellCommand(deps.getWindow(), 'windows-shell:briefing')
  }
  const queue = createWindowsJumpTaskQueue({
    refresh: () => { deps.showWindow(); refresh() },
    briefing: openBriefing,
    capture: deps.capture,
  })
  const trayCallbacks: Pick<TrayServiceCallbacks, 'onRefreshNow' | 'onOpenQuickCapture' | 'windows'> = {
    onRefreshNow: refresh,
    onOpenQuickCapture: deps.capture,
    windows: {
      openBriefing,
      setAutoSyncPaused: paused => postWindowsShellCommand(deps.getWindow(), paused ? 'windows-shell:pause-sync' : 'windows-shell:resume-sync'),
      togglePaper: () => postWindowsShellCommand(deps.getWindow(), 'windows-shell:paper'),
    },
  }
  return {
    accept: queue.accept,
    activate: queue.activate,
    trayCallbacks,
    initializeIdentity(iconPath: string | undefined): boolean {
      syncWindowsShellIdentity({ ...appDetails(), iconPath })
      return process.platform !== 'win32' || !isIsolatedTestUserData()
    },
    syncMenus(settings: unknown, tray: TrayService | null): void {
      if (process.platform !== 'win32' || isIsolatedTestUserData()) return
      try { tray?.refreshMenu?.(settings) } catch { deps.getLogger()?.warn('Windows tray menu refresh failed') }
      const locale = mainLocaleFromSettings(settings)
      if (locale === jumpListLocale) return
      jumpListLocale = locale
      syncWindowsJumpList({ ...appDetails(), settings })
    },
  }
}

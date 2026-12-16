import { app } from 'electron'
import type { MainLogger } from './logger'
import { isPortableBuild } from './release-config'

export function readUpdateSettingsFields(rawSettings: unknown): {
  autoCheckOnStartup: boolean
  includePrerelease: boolean
} {
  const root = asRecord(rawSettings)
  const updates = asRecord(root.updates)
  return {
    autoCheckOnStartup: typeof updates.autoCheckOnStartup === 'boolean' ? updates.autoCheckOnStartup : true,
    includePrerelease: Boolean(updates.includePrerelease),
  }
}

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

export function readDesktopSettingsFields(rawSettings: unknown): {
  closeBehavior: 'tray' | 'quit'
  trayHintShown: boolean
  launchAtLogin: boolean
  startHiddenInTray: boolean
} {
  const root = asRecord(rawSettings)
  const desktop = asRecord(root.desktop)
  return {
    closeBehavior: desktop.closeBehavior === 'quit' ? 'quit' : 'tray',
    trayHintShown: Boolean(desktop.trayHintShown),
    launchAtLogin: Boolean(desktop.launchAtLogin),
    startHiddenInTray: Boolean(desktop.startHiddenInTray),
  }
}

export function applyLoginItemFromSettings(rawSettings: unknown, logger: MainLogger | null): { applied: boolean; reason?: string } {
  const desktop = readDesktopSettingsFields(rawSettings)
  if (!app.isPackaged) {
    return {
      applied: false,
      reason: '开发模式下不写入系统开机自启，请在正式安装的桌面版中使用此选项',
    }
  }
  if (isPortableBuild()) {
    return { applied: false, reason: '便携版不支持开机自启，请使用正式安装的桌面版' }
  }
  if (process.platform === 'linux') {
    return { applied: false, reason: 'Linux 自启仅在本机启动设置中手动更改' }
  }
  try {
    app.setLoginItemSettings({
      openAtLogin: desktop.launchAtLogin,
      args: desktop.startHiddenInTray ? ['--hidden'] : [],
    })
    return { applied: true }
  } catch (error) {
    logger?.warn('setLoginItemSettings failed', error)
    return { applied: false, reason: '更新系统开机自启设置失败' }
  }
}

/**
 * 便携版启动时清理历史版本可能残留的系统开机自启项。
 * 安装版（及开发模式）不执行任何写入，避免影响正式安装版的自启配置。
 */
export function cleanupPortableLoginItem(logger: MainLogger | null, platform: NodeJS.Platform = process.platform): boolean {
  if (platform !== 'win32' || !app.isPackaged || !isPortableBuild()) return false
  try {
    app.setLoginItemSettings({ openAtLogin: false, args: [] })
    logger?.info('portable build cleared stale login item on startup')
    return true
  } catch (error) {
    logger?.warn('portable login item cleanup failed', error)
    return false
  }
}

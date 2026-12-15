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

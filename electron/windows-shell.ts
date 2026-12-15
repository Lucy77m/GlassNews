import { shell } from 'electron'
import { existsSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export interface WindowsShellLogger {
  info: (message: string, meta?: unknown) => void
  warn: (message: string, meta?: unknown) => void
}

export interface WindowsAppDetails {
  appId?: string
  appIconPath?: string
  appIconIndex?: number
  relaunchCommand?: string
  relaunchDisplayName?: string
}

export interface AppDetailsWindow {
  setAppDetails: (options: WindowsAppDetails) => void
}

export interface ApplyWindowAppDetailsOptions {
  isPackaged: boolean
  isPortable: boolean
  env?: NodeJS.ProcessEnv
  iconPath?: string
  platform?: NodeJS.Platform
  execPath?: string
}

export function resolveWindowsAppUserModelId(options: {
  isPackaged: boolean
  isPortable: boolean
}): string {
  if (!options.isPackaged) return 'com.glassnews.app.dev'
  return options.isPortable ? 'com.glassnews.app.portable' : 'com.glassnews.app'
}

export function applyWindowsWindowAppDetails(
  win: AppDetailsWindow,
  options: ApplyWindowAppDetailsOptions,
): boolean {
  const platform = options.platform ?? process.platform
  if (platform !== 'win32') return false
  const env = options.env ?? process.env
  const validIcon = options.iconPath && existsSync(options.iconPath) ? options.iconPath : undefined

  if (options.isPackaged && options.isPortable) {
    const portableExe = env.PORTABLE_EXECUTABLE_FILE?.trim()
    if (!portableExe || !existsSync(portableExe)) return false
    win.setAppDetails({
      appId: 'com.glassnews.app.portable',
      appIconPath: portableExe,
      appIconIndex: 0,
      relaunchCommand: `"${portableExe}"`,
      relaunchDisplayName: 'GlassNews',
    })
    return true
  }

  if (options.isPackaged) {
    const relaunchCommand = `"${options.execPath ?? process.execPath}"`
    win.setAppDetails({
      appId: 'com.glassnews.app',
      ...(validIcon ? { appIconPath: validIcon, appIconIndex: 0 } : {}),
      relaunchCommand,
      relaunchDisplayName: 'GlassNews',
    })
    return true
  }

  win.setAppDetails({
    appId: 'com.glassnews.app.dev',
    ...(validIcon ? { appIconPath: validIcon, appIconIndex: 0 } : {}),
    relaunchDisplayName: 'GlassNews',
  })
  return true
}

export function isTempShortcutTarget(
  target: string,
  tempRoots: string[] = [tmpdir()],
): boolean {
  const normalize = (value: string) => value.replace(/\\/g, '/').toLowerCase()
  const normTarget = normalize(target)
  if (!normTarget) return false
  if (tempRoots.some((root) => {
    const normRoot = normalize(root).replace(/\/+$/, '')
    return normRoot.length > 0 && (normTarget === normRoot || normTarget.startsWith(`${normRoot}/`))
  })) {
    return true
  }
  return normTarget.includes('/appdata/local/temp/')
}

export interface CleanupShortcutOptions {
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  shortcutPath?: string
  tempRoots?: string[]
  readShortcutLink?: (path: string) => { target?: string }
  exists?: (path: string) => boolean
  unlink?: (path: string) => void
  logger?: WindowsShellLogger | null
}

export interface CleanupShortcutResult {
  inspected: boolean
  removed: boolean
  reason?: string
}

export function cleanupStaleTempStartMenuShortcut(
  options: CleanupShortcutOptions = {},
): CleanupShortcutResult {
  const platform = options.platform ?? process.platform
  if (platform !== 'win32') return { inspected: false, removed: false, reason: 'not-win32' }
  const env = options.env ?? process.env
  const appData = env.APPDATA?.trim()
  const shortcutPath =
    options.shortcutPath ??
    (appData
      ? join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'GlassNews.lnk')
      : undefined)
  if (!shortcutPath) return { inspected: false, removed: false, reason: 'no-appdata' }

  const exists = options.exists ?? existsSync
  const unlink = options.unlink ?? ((path: string) => unlinkSync(path))
  const readShortcutLink =
    options.readShortcutLink ?? ((path: string) => shell.readShortcutLink(path))

  if (!exists(shortcutPath)) return { inspected: false, removed: false, reason: 'missing' }

  let target = ''
  try {
    target = readShortcutLink(shortcutPath)?.target ?? ''
  } catch (error) {
    options.logger?.warn('读取开始菜单快捷方式失败，已跳过清理', error)
    return { inspected: true, removed: false, reason: 'read-failed' }
  }

  if (!target) return { inspected: true, removed: false, reason: 'empty-target' }
  if (!isTempShortcutTarget(target, options.tempRoots)) {
    return { inspected: true, removed: false, reason: 'non-temp-target' }
  }
  if (exists(target)) return { inspected: true, removed: false, reason: 'target-exists' }

  try {
    unlink(shortcutPath)
    options.logger?.info('已清理指向失效临时目录的 GlassNews 开始菜单快捷方式', { shortcutPath, target })
    return { inspected: true, removed: true, reason: 'removed' }
  } catch (error) {
    options.logger?.warn('清理失效开始菜单快捷方式失败', error)
    return { inspected: true, removed: false, reason: 'unlink-failed' }
  }
}

import { app, shell } from 'electron'
import { existsSync, lstatSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, win32 } from 'node:path'
import { WINDOWS_JUMP_TASKS, windowsJumpTaskArgument } from '../src/core/windows-shell-pure'
import { mainT } from './i18n-main'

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
  appPath?: string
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

  const execPath = options.execPath ?? process.execPath
  const appPath = options.appPath?.trim()
  win.setAppDetails({
    appId: 'com.glassnews.app.dev',
    ...(validIcon ? { appIconPath: validIcon, appIconIndex: 0 } : {}),
    relaunchCommand: appPath ? `"${execPath}" "${appPath}"` : `"${execPath}"`,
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

const DEV_APP_ID = 'com.glassnews.app.dev'

function normalizeWindowsPath(value: string): string {
  const unquoted = value.trim().replace(/^"|"$/g, '')
  return unquoted ? win32.resolve(unquoted).replace(/[\\/]+$/, '').toLowerCase() : ''
}

export function isIsolatedTestUserData(
  argv: readonly string[] = process.argv,
  env: NodeJS.ProcessEnv = process.env,
  tempRoots: readonly string[] = [tmpdir(), env.TEMP ?? '', env.TMP ?? ''],
): boolean {
  if (env.VITEST !== undefined || env.PLAYWRIGHT_TEST !== undefined ||
      env.GLASSNEWS_DISABLE_SHELL_SHORTCUT === '1') return true

  const roots = tempRoots.map(normalizeWindowsPath).filter(Boolean)
  return argv.some((arg, index) => {
    const name = arg.toLowerCase()
    const prefix = '--user-data-dir='
    if (name !== '--user-data-dir' && !name.startsWith(prefix)) return false
    const value = name === '--user-data-dir' ? argv[index + 1] : arg.slice(prefix.length)
    if (!value || value.startsWith('--')) return true
    const path = normalizeWindowsPath(value)
    return !path || roots.some((root) => path === root || path.startsWith(root + '\\')) ||
      path.includes('\\appdata\\local\\temp\\')
  })
}

type ShortcutEntry = 'file' | 'missing' | 'unsafe'

export interface DevStartMenuOptions extends ApplyWindowAppDetailsOptions {
  argv?: readonly string[]
  tempRoots?: string[]
  exists?: (path: string) => boolean
  inspectShortcut?: (path: string) => ShortcutEntry
  readShortcutLink?: (path: string) => Partial<Electron.ShortcutDetails>
  writeShortcutLink?: (path: string, operation: 'create' | 'replace', detail: Electron.ShortcutDetails) => boolean
  unlink?: (path: string) => void
  logger?: WindowsShellLogger | null
}

function inspectShortcutFile(path: string): ShortcutEntry {
  try {
    // Don't write through reparse points or replace a directory with the same name.
    return lstatSync(path).isFile() ? 'file' : 'unsafe'
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'unsafe'
  }
}

function devShortcutDirectory(options: DevStartMenuOptions): string | undefined {
  const env = options.env ?? process.env
  if ((options.platform ?? process.platform) !== 'win32' || options.isPackaged ||
      isIsolatedTestUserData(options.argv, env, options.tempRoots)) return
  const appData = env.APPDATA?.trim()
  return appData && win32.isAbsolute(appData)
    ? win32.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs')
    : undefined
}

export function ensureDevStartMenuShortcut(options: DevStartMenuOptions): {
  ready: boolean
  changed: boolean
  reason: string
} {
  const directory = devShortcutDirectory(options)
  if (!directory) return { ready: false, changed: false, reason: 'disabled' }
  const target = options.execPath ?? process.execPath
  const cwd = options.appPath?.trim()
  const icon = options.iconPath
  const exists = options.exists ?? existsSync
  if (!cwd || !icon || ![target, cwd, icon].every((path) => win32.isAbsolute(path) && exists(path))) {
    return { ready: false, changed: false, reason: 'missing-dev-inputs' }
  }
  const shortcutPath = win32.join(directory, 'GlassNews (Dev).lnk')
  const entry = (options.inspectShortcut ?? inspectShortcutFile)(shortcutPath)
  if (entry === 'unsafe') return { ready: false, changed: false, reason: 'unsafe-shortcut' }
  const detail: Electron.ShortcutDetails = {
    target,
    args: '"' + cwd + '"',
    cwd,
    icon,
    iconIndex: 0,
    appUserModelId: DEV_APP_ID,
    description: 'GlassNews (Dev)',
  }
  const read = options.readShortcutLink ?? ((path: string) => shell.readShortcutLink(path))
  const write = options.writeShortcutLink ?? ((path, operation, value) => shell.writeShortcutLink(path, operation, value))
  const matches = (before: Partial<Electron.ShortcutDetails>) =>
    normalizeWindowsPath(before.target ?? '') === normalizeWindowsPath(target) &&
    normalizeWindowsPath(before.icon ?? '') === normalizeWindowsPath(icon) &&
    normalizeWindowsPath(before.cwd ?? '') === normalizeWindowsPath(cwd) &&
    before.args === detail.args && before.iconIndex === 0 && before.appUserModelId === DEV_APP_ID
  try {
    if (entry === 'file') {
      const before = read(shortcutPath)
      if (matches(before)) return { ready: true, changed: false, reason: 'up-to-date' }
      if (before.appUserModelId !== DEV_APP_ID &&
          normalizeWindowsPath(before.target ?? '') !== normalizeWindowsPath(target)) {
        return { ready: false, changed: false, reason: 'unrelated-shortcut' }
      }
    }
    // Electron's replace operation explicitly fails if the file is absent.
    if (!write(shortcutPath, entry === 'file' ? 'replace' : 'create', detail)) {
      options.logger?.warn('GlassNews (Dev) 开始菜单快捷方式写入失败')
      return { ready: false, changed: false, reason: 'write-failed' }
    }
    if (!matches(read(shortcutPath))) {
      options.logger?.warn('GlassNews (Dev) 开始菜单快捷方式回读不一致')
      return { ready: false, changed: true, reason: 'readback-mismatch' }
    }
    options.logger?.info('GlassNews (Dev) 开始菜单快捷方式已就绪')
    return { ready: true, changed: true, reason: 'written' }
  } catch {
    options.logger?.warn('无法维护 GlassNews (Dev) 开始菜单快捷方式，保留原 Electron 快捷方式')
    return { ready: false, changed: false, reason: 'shortcut-io-failed' }
  }
}

export function migrateStaleDevElectronShortcut(options: DevStartMenuOptions): CleanupShortcutResult {
  const directory = devShortcutDirectory(options)
  const appPath = options.appPath?.trim()
  if (!directory || !appPath || !win32.isAbsolute(appPath)) {
    return { inspected: false, removed: false, reason: 'disabled' }
  }
  const shortcutPath = win32.join(directory, 'Electron.lnk')
  const inspect = options.inspectShortcut ?? inspectShortcutFile
  const entry = inspect(shortcutPath)
  if (entry !== 'file') return { inspected: false, removed: false, reason: entry }
  const read = options.readShortcutLink ?? ((path: string) => shell.readShortcutLink(path))
  const expectedTarget = win32.join(appPath, 'node_modules', 'electron', 'dist', 'electron.exe')
  let old: Partial<Electron.ShortcutDetails>
  try {
    old = read(shortcutPath)
  } catch {
    options.logger?.warn('无法识别旧 Electron 快捷方式，保留原样')
    return { inspected: true, removed: false, reason: 'read-failed' }
  }
  if (old.appUserModelId !== DEV_APP_ID &&
      normalizeWindowsPath(old.target ?? '') !== normalizeWindowsPath(expectedTarget)) {
    return { inspected: true, removed: false, reason: 'unrelated-shortcut' }
  }
  if (inspect(shortcutPath) !== 'file') return { inspected: true, removed: false, reason: 'entry-changed' }
  try {
    const unlink = options.unlink ?? unlinkSync
    unlink(shortcutPath)
    options.logger?.info('已迁移本仓开发态的旧 Electron 开始菜单快捷方式')
    return { inspected: true, removed: true, reason: 'removed' }
  } catch {
    options.logger?.warn('旧 Electron 开始菜单快捷方式迁移失败')
    return { inspected: true, removed: false, reason: 'unlink-failed' }
  }
}

export function syncWindowsShellIdentity(options: DevStartMenuOptions): void {
  const platform = options.platform ?? process.platform
  if (platform !== 'win32' || isIsolatedTestUserData(options.argv, options.env, options.tempRoots)) return
  cleanupStaleTempStartMenuShortcut(options)
  // Never remove the old link before its replacement has been verified on disk.
  if (!options.isPackaged && ensureDevStartMenuShortcut(options).ready) {
    migrateStaleDevElectronShortcut(options)
  }
}

interface WindowsJumpListOptions extends ApplyWindowAppDetailsOptions {
  settings?: unknown
  argv?: readonly string[]
  tempRoots?: readonly string[]
  exists?: (path: string) => boolean
  setUserTasks?: (tasks: Electron.Task[]) => boolean
  logger?: WindowsShellLogger | null
}

export function syncWindowsJumpList(options: WindowsJumpListOptions): boolean {
  const env = options.env ?? process.env
  if ((options.platform ?? process.platform) !== 'win32' ||
      isIsolatedTestUserData(options.argv, env, options.tempRoots)) return false

  // NSIS portable actually executes in a temporary extraction directory. Never
  // pin that transient executable as the target of tasks that outlive this run.
  const program = (options.isPackaged && options.isPortable ? env.PORTABLE_EXECUTABLE_FILE : options.execPath ?? process.execPath)?.trim()
  const appPath = options.isPackaged ? undefined : options.appPath?.trim()
  const exists = options.exists ?? existsSync
  const safeLocalPath = (path: string | undefined): path is string =>
    !!path && /^[A-Za-z]:[\\/]/.test(path) && !/["\x00-\x1f]/.test(path) && exists(path)
  if (!safeLocalPath(program) || !/\.exe$/i.test(program) || (!options.isPackaged && !safeLocalPath(appPath))) return false
  if (options.isPortable && isTempShortcutTarget(program, [...(options.tempRoots ?? [tmpdir(), env.TEMP ?? '', env.TMP ?? ''])].filter(Boolean))) return false
  const labels = { refresh: 'jump.refresh', briefing: 'jump.briefing', capture: 'jump.capture' } as const
  const tasks: Electron.Task[] = WINDOWS_JUMP_TASKS.map(task => {
    const title = mainT(labels[task], options.settings)
    return {
      program, title, description: title, iconPath: program, iconIndex: 0,
      workingDirectory: appPath ?? win32.dirname(program),
      arguments: (appPath ? `"${appPath.replace(/\\+$/, '$&$&')}" ` : '') + windowsJumpTaskArgument(task),
    }
  })
  try {
    const applied = (options.setUserTasks ?? (entries => app.setUserTasks(entries)))(tasks)
    if (!applied) options.logger?.warn('Windows JumpList registration returned false')
    return applied
  } catch {
    options.logger?.warn('Windows JumpList registration failed')
    return false
  }
}

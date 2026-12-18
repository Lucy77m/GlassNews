import { app } from 'electron'
import { accessSync, constants, statSync } from 'node:fs'
import { appImageExecutable, isPortableBuild } from './release-config'
import type { MainIpcContext } from './ipc/types'

export interface RelaunchOptions {
  flushWindowState?: () => void
  clearSentinel?: () => void | (() => void)
  onBeforeQuit?: () => void | (() => void)
  beforeRelaunch?: () => void
  onFailure?: (error: unknown) => void
  isPortable?: boolean
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  argv?: string[]
  executable?: string
  useExitAfterRelaunch?: boolean
}

export function relaunchGlassNews(options: RelaunchOptions = {}): boolean {
  const { platform = process.platform, env = process.env, argv = process.argv } = options
  let undoSentinel: void | (() => void) = undefined
  let undoQuitting: void | (() => void) = undefined
  try {
    const isPortable = options.isPortable ?? isPortableBuild(env)
    const portableExe = platform === 'linux' ? appImageExecutable(env, options.executable) :
      platform === 'win32' && isPortable ? env.PORTABLE_EXECUTABLE_FILE?.trim() : undefined
    if (isPortable && (platform === 'win32' || platform === 'linux') && !portableExe) {
      throw new Error('Portable launcher is unavailable')
    }
    if (portableExe) {
      accessSync(portableExe, constants.X_OK)
      if (!statSync(portableExe).isFile()) throw new Error('Portable launcher is not a file')
    }
    const execPath = portableExe ? { execPath: portableExe } : undefined
    const args = argv.slice(1).filter(arg => arg !== '--hidden')
    const launcher = platform === 'linux' || args.length !== argv.length - 1
      ? { ...execPath, args } : execPath

    // The launcher is validated before closing the database or clearing the session marker.
    options.flushWindowState?.()
    options.beforeRelaunch?.()
    undoSentinel = options.clearSentinel?.()
    undoQuitting = options.onBeforeQuit?.()
    app.relaunch(launcher)
  } catch (error) {
    // If Electron does not schedule the restart, the old process remains an active session.
    undoQuitting?.()
    try { undoSentinel?.() } catch (restoreError) { options.onFailure?.(restoreError) }
    options.onFailure?.(error)
    return false
  }
  if (options.useExitAfterRelaunch) app.exit(0)
  else app.quit()
  return true
}

export function relaunchContextOptions(
  ctx: Pick<MainIpcContext, 'windowStateTracker' | 'isQuitting' | 'logger'>,
  clearSentinel: NonNullable<RelaunchOptions['clearSentinel']>,
): RelaunchOptions {
  return {
    flushWindowState: () => ctx.windowStateTracker?.flushSync(),
    clearSentinel,
    onBeforeQuit: () => {
      const wasQuitting = ctx.isQuitting
      ctx.isQuitting = true
      return () => { ctx.isQuitting = wasQuitting }
    },
    onFailure: error => ctx.logger?.warn('GlassNews relaunch failed', error),
  }
}

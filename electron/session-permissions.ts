import type { Session } from 'electron'

/**
 * R27 · S-01：Electron 会话权限与下载默认拒绝策略。
 * 仅放行 fullscreen 与 clipboard-sanitized-write；其余权限（相机、麦克风、定位、
 * 通知、MIDI/HID/USB/串口、剪贴板读取、外部协议等）与设备权限一律拒绝，
 * 所有下载默认取消并向调用方提供本地化提示入口。
 */
export const ALLOWED_SESSION_PERMISSIONS = ['fullscreen', 'clipboard-sanitized-write'] as const

const ALLOWED_PERMISSION_SET: ReadonlySet<string> = new Set(ALLOWED_SESSION_PERMISSIONS)
const installedSessions = new WeakSet<object>()

export interface SessionDownloadBlockedInfo {
  sessionName: string
  url: string
  filename: string
}

export interface SessionPermissionLogger {
  warn(message: string, meta?: unknown): void
}

export interface SessionPermissionPolicyOptions {
  sessionName: string
  logger?: SessionPermissionLogger
  onDownloadBlocked?: (info: SessionDownloadBlockedInfo) => void
}

export function isSessionPermissionAllowed(permission: unknown): boolean {
  return typeof permission === 'string' && ALLOWED_PERMISSION_SET.has(permission)
}

function safeRead<T>(reader: () => T, fallback: T): T {
  try {
    return reader()
  } catch {
    return fallback
  }
}

function originOf(rawUrl: string): string {
  try {
    return new URL(rawUrl).origin
  } catch {
    return 'unknown'
  }
}

/**
 * 在给定 Electron Session 上安装默认拒绝的权限处理器、设备权限处理器与下载取消监听。
 * 同一 Session 只安装一次，避免重复触发下载提示或覆盖既有处理器。
 */
export function installSessionPermissionPolicy(
  ses: Session,
  options: SessionPermissionPolicyOptions,
): void {
  if (!ses || typeof ses !== 'object') return
  if (installedSessions.has(ses as object)) return
  installedSessions.add(ses as object)

  const warnDenied = (permission: string, origin?: string): void => {
    options.logger?.warn('Session permission denied by policy', {
      sessionName: options.sessionName,
      permission,
      ...(origin ? { origin } : {}),
    })
  }

  if (typeof ses.setPermissionRequestHandler === 'function') {
    ses.setPermissionRequestHandler((_webContents, permission, callback, details) => {
      const allowed = isSessionPermissionAllowed(permission)
      if (!allowed) {
        const requestingUrl = (details as { requestingUrl?: unknown } | undefined)?.requestingUrl
        warnDenied(
          String(permission),
          typeof requestingUrl === 'string' && requestingUrl
            ? originOf(requestingUrl)
            : undefined,
        )
      }
      callback(allowed)
    })
  }

  if (typeof ses.setPermissionCheckHandler === 'function') {
    ses.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
      const allowed = isSessionPermissionAllowed(permission)
      if (!allowed) {
        warnDenied(String(permission), typeof requestingOrigin === 'string' && requestingOrigin ? requestingOrigin : undefined)
      }
      return allowed
    })
  }

  if (typeof ses.setDevicePermissionHandler === 'function') {
    ses.setDevicePermissionHandler(() => false)
  }

  if (typeof ses.on === 'function') {
    ses.on('will-download', (event, item) => {
      event.preventDefault()
      const url = safeRead(() => item.getURL(), '')
      const filename = safeRead(() => item.getFilename(), '')
      const info: SessionDownloadBlockedInfo = {
        sessionName: options.sessionName,
        url,
        filename,
      }
      options.logger?.warn('Download blocked by session policy', {
        sessionName: info.sessionName,
        origin: originOf(url),
        filename,
      })
      try {
        options.onDownloadBlocked?.(info)
      } catch {
        // 提示失败绝不能恢复下载。
      }
    })
  }
}

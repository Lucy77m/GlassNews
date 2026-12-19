import { session, type BrowserWindow } from 'electron'
import { mainT } from './i18n-main'
import { readStoredSettings } from './settings-service'
import { installSessionPermissionPolicy, type SessionDownloadBlockedInfo } from './session-permissions'
import type { MainLogger } from './logger'

export interface DesktopSessionPolicyBridge {
  logger: { warn(message: string, meta?: unknown): void }
  onDownloadBlocked: (info: SessionDownloadBlockedInfo) => void
  installDefault(): void
}

/**
 * R27 · S-01 主进程装配薄层：
 * - 为 defaultSession 安装默认拒绝的权限策略与下载取消监听；
 * - 把被拦截下载的本地化提示发送到主窗口渲染层（经 preload `session:download-blocked`）。
 */
export function createDesktopSessionPolicyBridge(options: {
  getMainWindow: () => BrowserWindow | null
  getLogger: () => Pick<MainLogger, 'warn'> | null
}): DesktopSessionPolicyBridge {
  const logger = {
    warn: (message: string, meta?: unknown) => options.getLogger()?.warn(message, meta),
  }
  const onDownloadBlocked = (): void => {
    const settings = readStoredSettings()
    const payload = {
      title: mainT('notify.downloadBlockedTitle', settings),
      body: mainT('notify.downloadBlockedBody', settings),
    }
    const win = options.getMainWindow()
    if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send('session:download-blocked', payload)
    }
  }
  return {
    logger,
    onDownloadBlocked,
    installDefault() {
      installSessionPermissionPolicy(session.defaultSession, {
        sessionName: 'default',
        logger,
        onDownloadBlocked,
      })
    },
  }
}

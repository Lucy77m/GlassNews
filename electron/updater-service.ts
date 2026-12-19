import { retryProxyOnce } from './backend/proxy-retry'
import { app } from 'electron'
import { openExternalWebUrl } from './external-links'
import updaterPkg from 'electron-updater'
import type { AppUpdater, ProgressInfo, UpdateInfo } from 'electron-updater'
import { isValidProxyUrl, type FetchLike } from './backend/net-client'
import { checkLinuxRelease } from './linux-release-discovery'
import { appImageExecutable, isPortableBuild, resolveReleaseConfig } from './release-config'
import type { MainLogger } from './logger'

export type UpdaterStatus =
  | 'idle'
  | 'unconfigured'
  | 'portable'
  | 'dev'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error'

export interface AppUpdaterState {
  status: UpdaterStatus
  currentVersion: string
  latestVersion?: string
  releaseDate?: string
  releaseNotes?: string
  downloadPercent?: number
  message?: string
  downloadUrl?: string
  portable: boolean
  configured: boolean
  manualOnly?: boolean
  checkedAt?: string
}

export interface UpdaterService {
  getState(): AppUpdaterState
  checkForUpdates(options?: { silent?: boolean; includePrerelease?: boolean }): Promise<AppUpdaterState>
  downloadUpdate(): Promise<AppUpdaterState>
  installUpdate(): Promise<boolean>
  openDownloadPage(): Promise<boolean>
  scheduleStartupCheck(options: { autoCheckOnStartup: boolean; includePrerelease: boolean }): void
  dispose(): void
}

type NetSessionLike = {
  setProxy?: (config: {
    mode?: 'direct' | 'auto_detect' | 'pac_script' | 'fixed_servers' | 'system'
    proxyRules?: string
    proxyBypassRules?: string
  }) => Promise<void>
  closeAllConnections?: () => Promise<void>
}

export type AutoUpdaterLike = Pick<
  AppUpdater,
  | 'autoDownload'
  | 'autoInstallOnAppQuit'
  | 'allowDowngrade'
  | 'allowPrerelease'
  | 'forceDevUpdateConfig'
  | 'setFeedURL'
  | 'checkForUpdates'
  | 'downloadUpdate'
  | 'quitAndInstall'
  | 'on'
  | 'removeAllListeners'
> & {
  netSession?: NetSessionLike
}

function getDefaultAutoUpdater(): AutoUpdaterLike {
  const mod = updaterPkg as unknown as {
    autoUpdater?: AutoUpdaterLike
    default?: { autoUpdater?: AutoUpdaterLike }
  }
  const instance = mod.autoUpdater ?? mod.default?.autoUpdater
  if (!instance) {
    throw new Error('electron-updater autoUpdater unavailable')
  }
  return instance
}

let lastAppliedUpdaterProxy: string | undefined

export async function applyUpdaterProxyConfig(
  customProxyUrl?: string,
  updaterOverride?: AutoUpdaterLike,
): Promise<void> {
  if (!updaterOverride && process.platform === 'linux' && !process.env.GLASSNEWS_UPDATE_FEED_URL) return
  const normalized =
    typeof customProxyUrl === 'string' && isValidProxyUrl(customProxyUrl)
      ? customProxyUrl.trim()
      : ''
  if (!updaterOverride && lastAppliedUpdaterProxy === normalized) return

  let target: AutoUpdaterLike
  try {
    target = updaterOverride ?? getDefaultAutoUpdater()
  } catch {
    return
  }

  const netSession = target.netSession
  if (!netSession || typeof netSession.setProxy !== 'function') return

  const configure = netSession.setProxy.bind(netSession)
  try {
    await retryProxyOnce(async () => {
      if (normalized) {
        await configure({
          mode: 'fixed_servers',
          proxyRules: normalized,
          proxyBypassRules: '<local>',
        })
      } else {
        await configure({ mode: 'system' })
      }
      // 仅在 setProxy 成功后才写入缓存，失败不提前占用同值早退。
      if (!updaterOverride) lastAppliedUpdaterProxy = normalized
      if (typeof netSession.closeAllConnections === 'function') {
        try {
          await netSession.closeAllConnections()
        } catch {
          // 连接清理失败不影响已生效的代理
        }
      }
    })
  } catch {
    // Keep the previous policy and retry on the next configuration change.
  }
}

function normalizeReleaseNotes(notes: UpdateInfo['releaseNotes']): string | undefined {
  if (!notes) return undefined
  if (typeof notes === 'string') return notes.trim().slice(0, 1200) || undefined
  if (Array.isArray(notes)) {
    const joined = notes
      .map((entry) => (typeof entry?.note === 'string' ? entry.note.trim() : ''))
      .filter(Boolean)
      .join('\n')
    return joined.slice(0, 1200) || undefined
  }
  return undefined
}

export function createUpdaterService(options: {
  emitState: (state: AppUpdaterState) => void
  prepareForInstall: () => void
  logger?: MainLogger | null
  autoUpdater?: AutoUpdaterLike
  env?: NodeJS.ProcessEnv
  isPackaged?: boolean
  platform?: NodeJS.Platform
  arch?: NodeJS.Architecture
  execPath?: string
  linuxReleaseFetch?: FetchLike
  currentVersion?: string
  startupDelayMs?: number
}): UpdaterService {
  const env = options.env ?? process.env
  const isPackaged = options.isPackaged ?? app.isPackaged
  const currentVersion = options.currentVersion ?? app.getVersion()
  const linux = (options.platform ?? process.platform) === 'linux'
  const linuxAppImage = linux ? appImageExecutable(env, options.execPath) : undefined
  const portable = Boolean(linuxAppImage) || isPortableBuild(env)
  const releaseConfig = resolveReleaseConfig(env, isPackaged)
  // Discover only the correct Linux format without involving electron-updater.
  const linuxDiscovery = linux && isPackaged && releaseConfig.provider === 'github'
  const unsupportedArch = linuxDiscovery && (options.arch ?? process.arch) !== 'x64'
  const linuxFormat = linuxAppImage ? 'AppImage' : 'deb'
  const configured = releaseConfig.configured && !unsupportedArch
  const startupDelayMs = options.startupDelayMs ?? 15_000

  let startupTimer: ReturnType<typeof setTimeout> | null = null
  let autoUpdater: AutoUpdaterLike | null = null
  let silentCheckActive = false
  let checkInFlight: Promise<AppUpdaterState> | null = null
  let downloadInFlight: Promise<AppUpdaterState> | null = null
  let linuxCheckController: AbortController | null = null
  let disposed = false

  const initialStatus: UpdaterStatus = !configured
    ? 'unconfigured'
    : !isPackaged && !releaseConfig.forceDevUpdateConfig
      ? 'dev'
      : portable
        ? 'portable'
        : 'idle'

  const updateChannelDisabled = env.GLASSNEWS_DISABLE_UPDATE_CHANNEL === '1'
  const unconfiguredMessage = unsupportedArch
    ? '当前架构没有可用的 Linux 更新通道（仅支持 x64）。'
    : updateChannelDisabled
      ? '更新通道已关闭（GLASSNEWS_DISABLE_UPDATE_CHANNEL=1），移除该环境变量并重启后即可恢复检查更新'
      : '当前为本地构建，尚未绑定发布通道'

  let state: AppUpdaterState = {
    status: initialStatus,
    currentVersion,
    portable,
    configured,
    manualOnly: linux && isPackaged,
    downloadUrl: linuxDiscovery ? undefined : releaseConfig.downloadPageUrl,
    message: !configured
      ? unconfiguredMessage
      : !isPackaged && !releaseConfig.forceDevUpdateConfig
        ? '当前为开发模式，打包安装后可启用应用内更新'
        : linuxDiscovery
          ? '可手动检查官方 Linux 版本。应用内不会自动下载或安装。'
          : portable
            ? '当前为便携版，仅支持检查新版本并手动下载替换'
            : undefined,
  }

  const updateState = (patch: Partial<AppUpdaterState>) => {
    state = { ...state, ...patch }
    options.emitState(state)
  }

  const ensureUpdaterBound = (): AutoUpdaterLike | null => {
    if (autoUpdater) return autoUpdater
    try {
      autoUpdater = options.autoUpdater ?? getDefaultAutoUpdater()
    } catch (error) {
      options.logger?.warn('autoUpdater unavailable', error)
      return null
    }

    autoUpdater.autoDownload = false
    autoUpdater.autoInstallOnAppQuit = false
    autoUpdater.allowDowngrade = false

    if (releaseConfig.configured && releaseConfig.provider === 'generic' && releaseConfig.feedUrl) {
      if (releaseConfig.forceDevUpdateConfig) {
        autoUpdater.forceDevUpdateConfig = true
      }
      autoUpdater.setFeedURL({
        provider: 'generic',
        url: releaseConfig.feedUrl,
      })
    } else if (
      releaseConfig.configured &&
      releaseConfig.provider === 'github' &&
      releaseConfig.owner &&
      releaseConfig.repo
    ) {
      autoUpdater.setFeedURL({
        provider: 'github',
        owner: releaseConfig.owner,
        repo: releaseConfig.repo,
        releaseType: 'release',
      })
    }

    autoUpdater.on('checking-for-update', () => {
      updateState({
        status: 'checking',
        message: '正在检查新版本…',
      })
    })

    autoUpdater.on('update-available', (info: UpdateInfo) => {
      updateState({
        status: 'available',
        latestVersion: info.version,
        releaseDate: info.releaseDate,
        releaseNotes: normalizeReleaseNotes(info.releaseNotes),
        checkedAt: new Date().toISOString(),
        message: portable
          ? `发现新版本 v${info.version}（便携版请前往下载页手动替换）`
          : `发现新版本 v${info.version}`,
      })
    })

    autoUpdater.on('update-not-available', (info: UpdateInfo) => {
      updateState({
        status: 'not-available',
        latestVersion: info?.version ?? currentVersion,
        checkedAt: new Date().toISOString(),
        message: '当前已是最新版本',
      })
    })

    autoUpdater.on('download-progress', (progress: ProgressInfo) => {
      updateState({
        status: 'downloading',
        downloadPercent: Math.max(0, Math.min(100, Math.round(progress.percent))),
        message: `正在下载更新（${Math.round(progress.percent)}%）`,
      })
    })

    autoUpdater.on('update-downloaded', (info: UpdateInfo) => {
      updateState({
        status: 'downloaded',
        latestVersion: info.version,
        downloadPercent: 100,
        message: `新版本 v${info.version} 已下载就绪，重启即可完成安装`,
      })
    })

    autoUpdater.on('error', (error: Error) => {
      options.logger?.warn('updater error', error)
      if (silentCheckActive) {
        return
      }
      updateState({
        status: 'error',
        checkedAt: new Date().toISOString(),
        message: error?.message ? `检查或下载更新失败：${error.message}` : '检查或下载更新失败，请稍后重试',
      })
    })

    return autoUpdater
  }

  async function runLinuxCheck(includePrerelease: boolean): Promise<AppUpdaterState> {
    const controller = new AbortController()
    linuxCheckController = controller
    updateState({
      status: 'checking', latestVersion: undefined, downloadUrl: undefined,
      releaseDate: undefined, message: '正在检查官方 Linux 版本…',
    })
    try {
      const release = await checkLinuxRelease({
        currentVersion, format: linuxFormat, includePrerelease,
        signal: controller.signal, fetchImpl: options.linuxReleaseFetch,
      })
      if (!controller.signal.aborted) updateState({
        status: release?.newer ? 'available' : 'not-available',
        latestVersion: release?.version,
        releaseDate: release?.releaseDate,
        downloadUrl: release?.releasePage,
        checkedAt: new Date().toISOString(),
        message: !release
          ? `近期官方发布中没有适用于当前安装方式的 Linux x64 安装包（${linuxFormat === 'deb' ? '.deb' : 'AppImage'}）。`
          : release.newer
            ? `发现 Linux v${release.version}。请前往对应发布页核对校验值后手动安装。`
            : `目前没有更新的 Linux 版本（最新匹配版本 v${release.version}）。`,
      })
    } catch (error) {
      if (!controller.signal.aborted) {
        options.logger?.warn('Linux release metadata check failed', error)
        updateState({
          status: 'error',
          checkedAt: new Date().toISOString(),
          message: '未能确认官方 Linux 版本。请检查网络或代理设置，再试一次。',
        })
      }
    } finally {
      linuxCheckController = null
      checkInFlight = null
    }
    return state
  }

  return {
    getState() {
      return state
    },

    async checkForUpdates(checkOptions = {}) {
      if (disposed) return state
      if (checkInFlight) {
        return checkInFlight
      }
      if (!configured) {
        updateState({
          status: 'unconfigured',
          checkedAt: new Date().toISOString(),
          message: unconfiguredMessage,
        })
        return state
      }
      if (!isPackaged && !releaseConfig.forceDevUpdateConfig) {
        updateState({
          status: 'dev',
          checkedAt: new Date().toISOString(),
          message: '当前为开发模式，打包安装后可启用应用内更新',
        })
        return state
      }

      if (linuxDiscovery) {
        checkInFlight = runLinuxCheck(Boolean(checkOptions.includePrerelease))
        return checkInFlight
      }
      const updater = ensureUpdaterBound()
      if (!updater) {
        updateState({
          status: 'error',
          checkedAt: new Date().toISOString(),
          message: '更新服务暂不可用',
        })
        return state
      }

      const runCheck = async (): Promise<AppUpdaterState> => {
        silentCheckActive = Boolean(checkOptions.silent)
        updater.allowPrerelease = Boolean(checkOptions.includePrerelease)
        updateState({
          status: 'checking',
          message: '正在检查新版本…',
        })

        try {
          await updater.checkForUpdates()
        } catch (error) {
          options.logger?.warn('checkForUpdates failed', error)
          if (!checkOptions.silent) {
            updateState({
              status: 'error',
              checkedAt: new Date().toISOString(),
              message:
                error instanceof Error && error.message
                  ? `检查更新失败：${error.message}`
                  : '检查更新失败，请检查网络或代理设置',
            })
          } else {
            updateState({
              status: portable ? 'portable' : 'idle',
              message: undefined,
            })
          }
        } finally {
          silentCheckActive = false
          checkInFlight = null
        }

        return state
      }

      checkInFlight = runCheck()
      return checkInFlight
    },

    async downloadUpdate() {
      if (downloadInFlight) {
        return downloadInFlight
      }
      if (linux) return state
      if (portable) {
        updateState({
          status: 'portable',
          message: '便携版不支持覆盖安装，请前往下载页获取新版本',
        })
        return state
      }
      if (!releaseConfig.configured) {
        updateState({
          status: 'unconfigured',
          message: unconfiguredMessage,
        })
        return state
      }
      const updater = ensureUpdaterBound()
      if (!updater) return state

      const runDownload = async (): Promise<AppUpdaterState> => {
        updateState({
          status: 'downloading',
          downloadPercent: 0,
          message: '正在准备下载更新…',
        })
        try {
          await updater.downloadUpdate()
        } catch (error) {
          options.logger?.warn('downloadUpdate failed', error)
          updateState({
            status: 'error',
            message:
              error instanceof Error && error.message
                ? `下载更新失败：${error.message}`
                : '下载更新失败，可改用下载页手动获取',
          })
        } finally {
          downloadInFlight = null
        }
        return state
      }

      downloadInFlight = runDownload()
      return downloadInFlight
    },

    async installUpdate() {
      if (linux || portable || state.status !== 'downloaded') return false
      const updater = ensureUpdaterBound()
      if (!updater) return false
      options.prepareForInstall()
      updater.quitAndInstall(false, true)
      return true
    },

    async openDownloadPage() {
      const targetUrl = linuxDiscovery ? state.downloadUrl : (state.downloadUrl ?? releaseConfig.downloadPageUrl)
      return openExternalWebUrl(targetUrl)
    },

    scheduleStartupCheck({ autoCheckOnStartup, includePrerelease }) {
      if (startupTimer) {
        clearTimeout(startupTimer)
        startupTimer = null
      }
      if (!autoCheckOnStartup || !configured || linuxDiscovery || disposed) return
      if (!isPackaged && !releaseConfig.forceDevUpdateConfig) return

      startupTimer = setTimeout(() => {
        startupTimer = null
        void this.checkForUpdates({ silent: true, includePrerelease })
      }, startupDelayMs)
    },

    dispose() {
      disposed = true
      linuxCheckController?.abort()
      if (startupTimer) {
        clearTimeout(startupTimer)
        startupTimer = null
      }
      autoUpdater?.removeAllListeners()
    },
  }
}

import { app, BrowserWindow, clipboard, globalShortcut, ipcMain, Notification, session, shell } from 'electron'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  clearAllCredentialsVault,
  deleteCredential,
  getDiagnosticsMeta,
  listCredentialSummaries,
  probeLocalOllama,
  probeProviderModels,
  readStoredSettings,
  resolveWindowThemeColors,
  saveCredential,
  writeStoredSettings,
} from './settings-service'
import { readStoredWorkspace, resetStoredWorkspace, writeStoredWorkspace } from './workspace-service'
import {
  captureBackendSource,
  closeBackend,
  getBackendDebateRun,
  initializeBackend,
  listBackendAdapterStatuses,
  listBackendChannelItems,
  listBackendChannelPreviews,
  listBackendClusters,
  listBackendChanges,
  listBackendDebateRuns,
  listBackendFeeds,
  listBackendSnapshots,
  listBackendSyncStatus,
  getBackendTopicDetail,
  readBackendArticle,
  refreshBackendTopic,
  runBackendDebate,
  proxyBackendImage,
  readBackendWorkspace,
  searchBackendLocal,
  syncBackendAdapter,
  syncBackendAll,
  syncBackendFeeds,
  writeBackendWorkspace,
} from './backend-service'
import { applyBackendProxyConfig } from './backend/net-client'
import { listReadItemKeys, markReadItems, markUnreadItems } from './backend/read-state'
import {
  createHighlight,
  deleteHighlight,
  listHighlights,
  updateHighlight,
} from './backend/highlights'
import {
  getReadingProgress,
  listReadingProgress,
  saveReadingProgress,
} from './backend/reading-progress'
import {
  cacheArticleOffline,
  cacheArticlesOfflineBatch,
  clearOfflineMedia,
  DEFAULT_OFFLINE_MEDIA_LIMIT_MB,
  getOfflineMediaStats,
  unpinArticleOffline,
} from './backend/offline-media'
import type {
  CreateHighlightInput,
  HighlightColor,
  SaveReadingProgressInput,
  UpdateHighlightInput,
  VaultExportRequest,
} from '../src/contracts/r8'
import {
  exportMarkdownToVault,
  pickVaultDirectoryWithDialog,
  saveMarkdownWithDialog,
  type VaultExportConfig,
} from './vault-export-service'
import {
  generateDailyBriefing,
  getDailyBriefing,
  listDailyBriefings,
} from './backend/briefing'
import {
  clearAllAlerts,
  dismissAlertItem,
  evaluatePostSyncAlerts,
  listRecentAlerts,
  type AlertEvaluationSettings,
} from './backend/alerts'
import {
  deleteSearchDoc,
  getSearchIndexStats,
  querySearchIndex,
  rebuildSearchIndex,
  syncSavedArticlesInSearchIndex,
  upsertSearchDoc,
} from './backend/search-index'
import { exportBackupWithDialog, importBackupWithDialog } from './backup-service'
import { handleGitHubRequest } from './backend/github-explorer'
import type { GitHubRequest } from '../src/contracts/github'
import type { BackendFeedSource, BackendSyncAllOptions, ReaderWebBounds } from '../src/contracts/backend'
import type { NetworkMode, Platform, TopicCategory } from '../src/contracts/glassnews'
import { createReaderWebController } from './reader-webview'
import {
  clearStoredTranslationCache,
  executeTranslationBatch,
  readStoredTranslationCache,
  writeStoredTranslationCache,
} from './translation-service'
import { getLogsDir, initMainLogger, type MainLogger } from './logger'
import {
  attachWindowStateTracker,
  loadWindowState,
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  type WindowStateTracker,
} from './window-state'
import { createTrayService, isTrayDisabled, type TrayService } from './tray-service'
import { isPortableBuild } from './release-config'
import {
  applyUpdaterProxyConfig,
  createUpdaterService,
  type UpdaterService,
} from './updater-service'
import { getStorageStats, pruneExpiredData } from './backend/storage-maintenance'

if (process.platform === 'win32') {
  app.setAppUserModelId('com.glassnews.app')
}

const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) {
  app.quit()
}

let mainWindow: BrowserWindow | null = null
let captureWindow: BrowserWindow | null = null
let windowStateTracker: WindowStateTracker | null = null
let trayService: TrayService | null = null
let updaterService: UpdaterService | null = null
let logger: MainLogger | null = null
let activeCaptureShortcut = 'CommandOrControl+Shift+G'
let isQuitting = false
let backgroundSyncTimer: ReturnType<typeof setInterval> | null = null
let startupPruneTimer: ReturnType<typeof setTimeout> | null = null
let backgroundSyncInFlight = false
let backupRestoreInFlight = false
let currentCloseBehavior: 'tray' | 'quit' = 'tray'
let currentTrayHintShown = false
const readerWebController = createReaderWebController(() => mainWindow)

const isDev = !app.isPackaged

function readUpdateSettingsFields(rawSettings: unknown): {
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

function readStorageSettingsFields(rawSettings: unknown): {
  retentionDays: 0 | 7 | 14 | 30 | 90
} {
  const root = asRecord(rawSettings)
  const storage = asRecord(root.storage)
  const rawDays = storage.retentionDays
  const retentionDays: 0 | 7 | 14 | 30 | 90 =
    rawDays === 0 || rawDays === 7 || rawDays === 14 || rawDays === 30 || rawDays === 90
      ? rawDays
      : 30
  return { retentionDays }
}

function runLightweightRetentionPrune(reason: string): void {
  try {
    const { retentionDays } = readStorageSettingsFields(readStoredSettings())
    if (retentionDays <= 0) return
    const result = pruneExpiredData(retentionDays, { compact: false })
    if (
      result.deletedSources > 0 ||
      result.deletedTopics > 0 ||
      result.deletedArticleCache > 0 ||
      result.deletedGithubCache > 0 ||
      result.deletedReadItems > 0
    ) {
      logger?.info(`storage prune (${reason})`, result)
    }
  } catch (error) {
    logger?.warn(`storage prune (${reason}) failed`, error)
  }
}

function resolveAppIconPath(filename = process.platform === 'win32' ? 'icon.ico' : 'icon.png'): string | undefined {
  const candidates = [
    join(app.getAppPath(), 'build', filename),
    join(__dirname, '../../build', filename),
    join(process.resourcesPath, 'build', filename),
  ]
  return candidates.find((candidate) => existsSync(candidate))
}

function showAndFocusMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow(readStoredSettings())
    return
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore()
  }
  if (!mainWindow.isVisible()) {
    mainWindow.show()
  }
  readerWebController.resumeAfterShow()
  mainWindow.focus()
}

function installRendererCsp(): void {
  const devRendererUrl = isDev ? process.env.ELECTRON_RENDERER_URL : undefined
  let devOrigin: string | null = null
  if (devRendererUrl) {
    try {
      devOrigin = new URL(devRendererUrl).origin
    } catch {
      devOrigin = null
    }
  }

  const cspDirectives = isDev
    ? [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:",
        "worker-src 'self' blob:",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' data:",
        "connect-src 'self' data: blob: http://127.0.0.1:* http://localhost:* ws://127.0.0.1:* ws://localhost:*",
        "media-src 'self' data: blob:",
        "object-src 'none'",
        "base-uri 'self'",
      ].join('; ')
    : [
        "default-src 'self'",
        "script-src 'self' blob:",
        "worker-src 'self' blob:",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' data:",
        "connect-src 'self' data: blob:",
        "media-src 'self' data: blob:",
        "object-src 'none'",
        "base-uri 'self'",
      ].join('; ')

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const isLocalRenderer =
      details.url.startsWith('file://') ||
      (devOrigin !== null && details.url.startsWith(devOrigin))
    if (!isLocalRenderer) {
      callback({ responseHeaders: details.responseHeaders })
      return
    }
    const headers: Record<string, string[]> = { ...(details.responseHeaders ?? {}) }
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === 'content-security-policy') {
        delete headers[key]
      }
    }
    headers['Content-Security-Policy'] = [cspDirectives]
    callback({ responseHeaders: headers })
  })
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function readDesktopSettingsFields(rawSettings: unknown): {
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

function readRefreshIntervalMin(rawSettings: unknown): 0 | 30 | 60 {
  const root = asRecord(rawSettings)
  const sources = asRecord(root.sources)
  if (sources.refreshIntervalMin === 0 || sources.refreshIntervalMin === 60) {
    return sources.refreshIntervalMin
  }
  return 30
}

function applyLoginItemFromSettings(rawSettings: unknown): { applied: boolean; reason?: string } {
  const desktop = readDesktopSettingsFields(rawSettings)
  if (!app.isPackaged) {
    return {
      applied: false,
      reason: '开发模式下不写入系统开机自启，请在正式安装的桌面版中使用此选项',
    }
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

function extractEnabledRssPresets(raw: unknown): Array<{
  url: string
  label?: string
  category?: Exclude<TopicCategory, 'all'>
}> {
  if (!Array.isArray(raw)) return []
  const result: Array<{ url: string; label?: string; category?: Exclude<TopicCategory, 'all'> }> = []
  for (const item of raw) {
    const rec = asRecord(item)
    if (rec.enabled !== true || typeof rec.url !== 'string' || !rec.url.trim()) continue
    result.push({
      url: rec.url.trim(),
      ...(typeof rec.label === 'string' && rec.label.trim() ? { label: rec.label.trim() } : {}),
      ...(typeof rec.category === 'string' && rec.category !== 'all'
        ? { category: rec.category as Exclude<TopicCategory, 'all'> }
        : {}),
    })
  }
  return result
}

function buildSyncAllOptionsFromSettings(rawSettings: unknown): BackendSyncAllOptions {
  const root = asRecord(rawSettings)
  const sources = asRecord(root.sources)
  const networkMode: NetworkMode = sources.networkMode === 'global' ? 'global' : 'cn-direct'
  const enabledAdaptersObj = asRecord(sources.enabledAdapters)
  const enabledAdapterIds = Object.entries(enabledAdaptersObj)
    .filter(([, enabled]) => Boolean(enabled))
    .map(([id]) => id as Platform)
  const cnRssFeeds = extractEnabledRssPresets(sources.cnRssPresets)
  const globalRssFeeds = extractEnabledRssPresets(sources.globalRssPresets)
  const customRssUrls = Array.isArray(sources.customRssUrls)
    ? sources.customRssUrls.filter((u): u is string => typeof u === 'string' && Boolean(u.trim()))
    : []
  return {
    networkMode,
    ...(enabledAdapterIds.length > 0 ? { enabledAdapterIds } : {}),
    ...(cnRssFeeds.length > 0 ? { cnRssFeeds } : {}),
    ...(globalRssFeeds.length > 0 ? { globalRssFeeds } : {}),
    customRssUrls,
  }
}

function extractAlertEvaluationSettings(rawSettings: unknown): AlertEvaluationSettings {
  const rec = rawSettings && typeof rawSettings === 'object' ? (rawSettings as Record<string, unknown>) : {}
  const sources = rec.sources && typeof rec.sources === 'object' ? (rec.sources as Record<string, unknown>) : {}
  const rem = rec.reminders && typeof rec.reminders === 'object' ? (rec.reminders as Record<string, unknown>) : {}
  const brief = rec.briefing && typeof rec.briefing === 'object' ? (rec.briefing as Record<string, unknown>) : {}

  const boostKeywords = Array.isArray(sources.boostKeywords)
    ? sources.boostKeywords.filter((kw): kw is string => typeof kw === 'string' && kw.trim().length > 0)
    : []

  return {
    boostKeywords,
    reminders: {
      desktopNotifications: rem.desktopNotifications === true,
      mutedUntil: typeof rem.mutedUntil === 'string' ? rem.mutedUntil : '',
      boostKeywordAlerts: rem.boostKeywordAlerts !== false,
      watchedTopicAlerts: rem.watchedTopicAlerts !== false,
      githubReleaseAlerts: rem.githubReleaseAlerts !== false,
      dailyBriefingAlerts: rem.dailyBriefingAlerts !== false,
      quietHoursEnabled: rem.quietHoursEnabled !== false,
      quietHoursStart: typeof rem.quietHoursStart === 'string' ? rem.quietHoursStart : '22:00',
      quietHoursEnd: typeof rem.quietHoursEnd === 'string' ? rem.quietHoursEnd : '08:00',
    },
    briefing: {
      enabled: brief.enabled !== false,
      scheduleTime: typeof brief.scheduleTime === 'string' ? brief.scheduleTime : '08:00',
      maxTopics: typeof brief.maxTopics === 'number' ? brief.maxTopics : 8,
      autoOfflineOnGenerate: brief.autoOfflineOnGenerate !== false,
    },
  }
}

function runPostSyncAlertCheck(rawSettings: unknown): void {
  try {
    const evalSettings = extractAlertEvaluationSettings(rawSettings)
    const outcome = evaluatePostSyncAlerts(evalSettings)
    if (outcome.generatedBriefingDateKey && evalSettings.briefing.autoOfflineOnGenerate) {
      const generated = getDailyBriefing(outcome.generatedBriefingDateKey)
      const leadInputs = (generated?.topTopics ?? [])
        .filter((t) => /^https?:\/\//i.test(t.leadUrl))
        .slice(0, 6)
        .map((t) => ({ url: t.leadUrl, title: t.headline }))
      if (leadInputs.length > 0) {
        const rec = rawSettings && typeof rawSettings === 'object' ? (rawSettings as Record<string, unknown>) : {}
        const storage = rec.storage && typeof rec.storage === 'object' ? (rec.storage as Record<string, unknown>) : {}
        const limitMb =
          typeof storage.offlineMediaLimitMb === 'number' && Number.isFinite(storage.offlineMediaLimitMb)
            ? storage.offlineMediaLimitMb
            : DEFAULT_OFFLINE_MEDIA_LIMIT_MB
        void cacheArticlesOfflineBatch(leadInputs, { limitMb }).catch(() => {})
      }
    }
    if (outcome.batch) {
      if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
        mainWindow.webContents.send('alerts:batch', outcome.batch)
      }
      if (outcome.shouldNotifyDesktop && Notification.isSupported()) {
        const notice = new Notification({
          title: outcome.batch.summaryTitle,
          body: outcome.batch.summaryBody,
        })
        notice.on('click', () => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            if (mainWindow.isMinimized()) mainWindow.restore()
            mainWindow.show()
            mainWindow.focus()
          }
        })
        notice.show()
      }
    }
  } catch (error) {
    logger?.warn('post-sync alert evaluation failed', error)
  }
}

async function triggerBackgroundSync(trigger: 'interval' | 'tray'): Promise<void> {
  if (backgroundSyncInFlight || backupRestoreInFlight) return
  backgroundSyncInFlight = true
  try {
    const rawSettings = readStoredSettings()
    const options = buildSyncAllOptionsFromSettings(rawSettings)
    const result = await syncBackendAll(options)
    logger?.info('background sync completed', {
      trigger,
      totalImported: result.totalImported,
      clusters: result.clusters,
    })
    runLightweightRetentionPrune('post-sync')
    try {
      rebuildSearchIndex()
    } catch (error) {
      logger?.warn('post-sync search index rebuild failed', error)
    }
    runPostSyncAlertCheck(rawSettings)
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
      mainWindow.webContents.send('backend:background-synced', {
        syncedAt: result.syncedAt,
        totalImported: result.totalImported,
        clusters: result.clusters,
        trigger,
      })
    }
  } catch (error) {
    logger?.warn('background sync failed', error)
  } finally {
    backgroundSyncInFlight = false
  }
}

function configureBackgroundSyncScheduler(rawSettings: unknown): void {
  if (backgroundSyncTimer) {
    clearInterval(backgroundSyncTimer)
    backgroundSyncTimer = null
  }
  const intervalMinutes = readRefreshIntervalMin(rawSettings)
  if (intervalMinutes <= 0) return
  backgroundSyncTimer = setInterval(() => {
    void triggerBackgroundSync('interval')
  }, intervalMinutes * 60_000)
}

function syncDesktopBehaviorFlags(rawSettings: unknown): void {
  const desktop = readDesktopSettingsFields(rawSettings)
  currentCloseBehavior = desktop.closeBehavior
  currentTrayHintShown = desktop.trayHintShown
}

function createMainWindow(storedSettings?: unknown) {
  const isMac = process.platform === 'darwin'
  const { canvas } = resolveWindowThemeColors(storedSettings)
  const appIcon = !isMac ? resolveAppIconPath() : undefined
  const initialWindowState = loadWindowState()
  const startHidden = process.argv.includes('--hidden') && !isTrayDisabled()

  mainWindow = new BrowserWindow({
    x: initialWindowState.x,
    y: initialWindowState.y,
    width: initialWindowState.width,
    height: initialWindowState.height,
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
    show: !startHidden,
    backgroundColor: canvas,
    title: 'GlassNews',
    ...(appIcon ? { icon: appIcon } : {}),
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    ...(isMac ? { trafficLightPosition: { x: 16, y: 14 } } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  if (initialWindowState.isMaximized && !startHidden) {
    mainWindow.maximize()
  }

  windowStateTracker?.dispose()
  windowStateTracker = attachWindowStateTracker(mainWindow, initialWindowState)

  if (isDev && process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  const emitMaximizedState = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    mainWindow.webContents.send(
      'window:maximized-change',
      mainWindow.isMaximized() || mainWindow.isFullScreen(),
    )
  }

  mainWindow.on('maximize', emitMaximizedState)
  mainWindow.on('unmaximize', emitMaximizedState)
  mainWindow.on('enter-full-screen', emitMaximizedState)
  mainWindow.on('leave-full-screen', emitMaximizedState)

  mainWindow.on('show', () => {
    readerWebController.resumeAfterShow()
  })

  mainWindow.on('focus', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    mainWindow.webContents.send('window:focus-change', true)
  })

  mainWindow.on('blur', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    mainWindow.webContents.send('window:focus-change', false)
  })

  mainWindow.on('close', (event) => {
    if (!isQuitting && !isTrayDisabled() && currentCloseBehavior === 'tray') {
      event.preventDefault()
      windowStateTracker?.flushSync()
      readerWebController.suspendForHide()
      mainWindow?.hide()
      if (!currentTrayHintShown) {
        currentTrayHintShown = true
        const current = asRecord(readStoredSettings())
        const desktop = asRecord(current.desktop)
        const updated = {
          ...current,
          desktop: {
            ...desktop,
            closeBehavior: currentCloseBehavior,
            trayHintShown: true,
          },
        }
        void writeStoredSettings(updated).catch(() => {})
        if (Notification.isSupported()) {
          const hint = new Notification({
            title: 'GlassNews 已最小化到托盘',
            body: '后台定时同步仍会继续运行，点击托盘图标可随时恢复窗口。',
          })
          hint.on('click', () => showAndFocusMainWindow())
          hint.show()
        }
      }
      return
    }
    windowStateTracker?.flushSync()
  })

  mainWindow.on('closed', () => {
    windowStateTracker?.dispose()
    windowStateTracker = null
    readerWebController.destroy()
    mainWindow = null
  })
}

function createCaptureWindow() {
  if (captureWindow && !captureWindow.isDestroyed()) {
    captureWindow.show()
    captureWindow.focus()
    captureWindow.webContents.send('capture:focus')
    return
  }

  captureWindow = new BrowserWindow({
    width: 660,
    height: 460,
    minWidth: 540,
    minHeight: 380,
    frame: false,
    transparent: true,
    resizable: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  if (isDev && process.env.ELECTRON_RENDERER_URL) {
    void captureWindow.loadURL(`${process.env.ELECTRON_RENDERER_URL}#capture`)
  } else {
    void captureWindow.loadFile(join(__dirname, '../renderer/index.html'), { hash: 'capture' })
  }

  captureWindow.on('closed', () => {
    captureWindow = null
  })
}

function registerCaptureShortcut(
  nextAccelerator: string,
): { ok: boolean; activeAccelerator: string; error?: string } {
  const candidate = nextAccelerator.trim()
  if (!candidate) {
    return { ok: false, activeAccelerator: activeCaptureShortcut, error: '快捷键不能为空' }
  }
  if (candidate === activeCaptureShortcut && globalShortcut.isRegistered(candidate)) {
    return { ok: true, activeAccelerator: activeCaptureShortcut }
  }

  const prev = activeCaptureShortcut
  if (globalShortcut.isRegistered(prev)) {
    globalShortcut.unregister(prev)
  }

  let registered = false
  try {
    registered = globalShortcut.register(candidate, createCaptureWindow)
  } catch {
    registered = false
  }

  if (registered) {
    activeCaptureShortcut = candidate
    return { ok: true, activeAccelerator: activeCaptureShortcut }
  }

  try {
    globalShortcut.register(prev, createCaptureWindow)
  } catch {
    // Ignore fallback failure
  }
  return {
    ok: false,
    activeAccelerator: activeCaptureShortcut,
    error: '该快捷键已被系统或其他应用占用，已恢复原快捷键',
  }
}

if (gotSingleInstanceLock) {
  app.on('second-instance', () => {
    showAndFocusMainWindow()
  })

  app.on('before-quit', () => {
    isQuitting = true
    windowStateTracker?.flushSync()
  })

  app.whenReady().then(() => {
    logger = initMainLogger()
    logger.info('GlassNews starting', {
      version: app.getVersion(),
      isPackaged: app.isPackaged,
      platform: process.platform,
    })
    installRendererCsp()

    if (process.platform === 'darwin' && isDev && app.dock) {
      const macIconPath = resolveAppIconPath('icon.png')
      if (macIconPath) {
        try {
          app.dock.setIcon(macIconPath)
        } catch {
          // Ignore dev dock icon failure
        }
      }
    }

    const stored = readStoredSettings() as {
      shortcuts?: { globalCapture?: unknown }
      sources?: { customProxyUrl?: unknown }
    } | null
    syncDesktopBehaviorFlags(stored)

    const initialProxyUrl =
      typeof stored?.sources?.customProxyUrl === 'string' ? stored.sources.customProxyUrl : undefined
    void applyBackendProxyConfig(initialProxyUrl)
    void readerWebController.applyProxy(initialProxyUrl)
    void applyUpdaterProxyConfig(initialProxyUrl)

    updaterService = createUpdaterService({
      emitState: (state) => {
        if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
          mainWindow.webContents.send('updater:state', state)
        }
      },
      prepareForInstall: () => {
        isQuitting = true
        windowStateTracker?.flushSync()
        readerWebController.destroy()
        closeBackend()
      },
      logger,
    })
    const initialUpdates = readUpdateSettingsFields(stored)
    updaterService.scheduleStartupCheck(initialUpdates)

    try {
      initializeBackend(readBackendWorkspace() ?? readStoredWorkspace())
    } catch (error) {
      logger.error('工作台存档读取失败，保留原文件等待恢复', error)
      initializeBackend()
    }

    createMainWindow(stored)
    configureBackgroundSyncScheduler(stored)

    const initialStorage = readStorageSettingsFields(stored)
    if (initialStorage.retentionDays > 0) {
      startupPruneTimer = setTimeout(() => {
        startupPruneTimer = null
        runLightweightRetentionPrune('startup')
      }, 45_000)
    }

    trayService = createTrayService({
      resolveIconPath: resolveAppIconPath,
      callbacks: {
        onShowMainWindow: () => showAndFocusMainWindow(),
        onRefreshNow: () => {
          void triggerBackgroundSync('tray')
        },
        onOpenQuickCapture: () => createCaptureWindow(),
        onCheckForUpdates: () => {
          showAndFocusMainWindow()
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('app:open-update-check')
          }
          const updateCfg = readUpdateSettingsFields(readStoredSettings())
          void updaterService?.checkForUpdates({ includePrerelease: updateCfg.includePrerelease })
        },
        onQuit: () => {
          isQuitting = true
          app.quit()
        },
      },
    })

    const initialShortcut =
      typeof stored?.shortcuts?.globalCapture === 'string' && stored.shortcuts.globalCapture.trim()
        ? stored.shortcuts.globalCapture.trim()
        : activeCaptureShortcut
    const initialReg = registerCaptureShortcut(initialShortcut)
    if (!initialReg.ok && initialShortcut !== 'CommandOrControl+Shift+G') {
      registerCaptureShortcut('CommandOrControl+Shift+G')
    }

    ipcMain.handle('capture:open', () => {
      createCaptureWindow()
    })

    ipcMain.handle('capture:close', () => {
      captureWindow?.hide()
    })

    ipcMain.handle('capture:submit', (_event, payload: unknown) => {
      captureWindow?.hide()
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.show()
        mainWindow.focus()
        mainWindow.webContents.send('capture:submitted', payload)
      }
      return true
    })

    ipcMain.handle('window:minimize', () => {
      mainWindow?.minimize()
    })

    ipcMain.handle('window:toggle-maximize', () => {
      if (!mainWindow || mainWindow.isDestroyed()) return false
      if (mainWindow.isFullScreen()) {
        mainWindow.setFullScreen(false)
        return false
      }
      if (mainWindow.isMaximized()) {
        mainWindow.unmaximize()
        return false
      }
      mainWindow.maximize()
      return true
    })

    ipcMain.handle('window:is-maximized', () => {
      return Boolean(
        mainWindow &&
          !mainWindow.isDestroyed() &&
          (mainWindow.isMaximized() || mainWindow.isFullScreen()),
      )
    })

    ipcMain.handle('window:close', () => {
      mainWindow?.close()
    })

    ipcMain.handle('shell:open-external', (_event, url: string) => {
      if (!/^https?:\/\//i.test(url)) return false
      void shell.openExternal(url)
      return true
    })

    ipcMain.handle('clipboard:read-image-data-url', async () => {
      try {
        const legacyClipboard = clipboard as unknown as {
          readImage?: () => Electron.NativeImage
        }
        if (typeof legacyClipboard.readImage === 'function') {
          const image = legacyClipboard.readImage()
          if (image && !image.isEmpty()) return image.toDataURL()
        }
        if (typeof clipboard.read === 'function') {
          const items = await clipboard.read()
          for (const item of items) {
            const imageMime = item.types.find((type) => type.startsWith('image/'))
            if (!imageMime) continue
            const blob = await item.getType(imageMime)
            if (blob && typeof (blob as Blob).arrayBuffer === 'function') {
              const buf = Buffer.from(await (blob as Blob).arrayBuffer())
              if (buf.length > 0) {
                return `data:${imageMime};base64,${buf.toString('base64')}`
              }
            }
          }
        }
      } catch (error) {
        logger?.warn('clipboard image read failed', error)
      }
      return null
    })

    ipcMain.handle('desktop:get-runtime-capabilities', () => ({
      isPackaged: app.isPackaged,
      isPortable: isPortableBuild(),
      trayEnabled: Boolean(trayService?.enabled),
      canSetLoginItem: app.isPackaged,
      loginItemHint: app.isPackaged ? undefined : '仅正式安装的桌面版支持开机自启',
      platform: process.platform,
      userDataDir: app.getPath('userData'),
      logsDir: getLogsDir(),
    }))

    ipcMain.handle('desktop:open-user-data-dir', async () => {
      const dir = app.getPath('userData')
      mkdirSync(dir, { recursive: true })
      const err = await shell.openPath(dir)
      return !err
    })

    ipcMain.handle('desktop:open-logs-dir', async () => {
      const dir = getLogsDir()
      mkdirSync(dir, { recursive: true })
      const err = await shell.openPath(dir)
      return !err
    })

    ipcMain.handle('desktop:relaunch', () => {
      isQuitting = true
      windowStateTracker?.flushSync()
      const portableExe = isPortableBuild() ? process.env.PORTABLE_EXECUTABLE_FILE?.trim() : undefined
      app.relaunch(portableExe ? { execPath: portableExe } : undefined)
      app.quit()
      return true
    })

    ipcMain.handle('updater:get-state', () => updaterService?.getState() ?? null)
    ipcMain.handle('updater:check', (_event, options?: unknown) => {
      const rec = asRecord(options)
      const fallback = readUpdateSettingsFields(readStoredSettings())
      const includePrerelease =
        typeof rec.includePrerelease === 'boolean' ? rec.includePrerelease : fallback.includePrerelease
      return updaterService?.checkForUpdates({ includePrerelease }) ?? null
    })
    ipcMain.handle('updater:download', () => updaterService?.downloadUpdate() ?? null)
    ipcMain.handle('updater:install', () => updaterService?.installUpdate() ?? false)
    ipcMain.handle('updater:open-download-page', () => updaterService?.openDownloadPage() ?? false)

    ipcMain.handle('storage:stats', () => getStorageStats())
    ipcMain.handle('storage:prune-now', (_event, retentionDaysOverride?: unknown) => {
      const configured = readStorageSettingsFields(readStoredSettings()).retentionDays
      const retentionDays =
        typeof retentionDaysOverride === 'number' && Number.isFinite(retentionDaysOverride)
          ? retentionDaysOverride
          : configured
      const prune = pruneExpiredData(retentionDays, { compact: true })
      const stats = getStorageStats()
      return { prune, stats }
    })

    ipcMain.handle('read-state:list', () => listReadItemKeys())
    ipcMain.handle('read-state:mark-read', (_event, keys: unknown) =>
      markReadItems(Array.isArray(keys) ? (keys as string[]) : []),
    )
    ipcMain.handle('read-state:mark-unread', (_event, keys: unknown) =>
      markUnreadItems(Array.isArray(keys) ? (keys as string[]) : []),
    )

    ipcMain.handle(
      'highlights:list',
      (_event, filter?: { articleUrl?: string; color?: HighlightColor; query?: string; limit?: number }) =>
        listHighlights(filter),
    )
    ipcMain.handle('highlights:create', (_event, input: CreateHighlightInput) => {
      const created = createHighlight(input)
      try {
        upsertSearchDoc({
          docId: `highlight:${created.id}`,
          kind: 'highlight',
          entityId: created.id,
          title: created.articleTitle || created.quoteText.slice(0, 60),
          body: [created.quoteText, created.note].filter(Boolean).join('\n'),
          tags: created.color,
          platform: created.platform,
          sourceLabel: created.sourceLabel || created.articleTitle || '高亮摘录',
          url: created.articleUrl,
          publishedAt: created.createdAt,
          updatedAt: created.updatedAt,
        })
      } catch {
        // ignore incremental search index errors
      }
      return created
    })
    ipcMain.handle('highlights:update', (_event, input: UpdateHighlightInput) => {
      const updated = updateHighlight(input)
      if (updated) {
        try {
          upsertSearchDoc({
            docId: `highlight:${updated.id}`,
            kind: 'highlight',
            entityId: updated.id,
            title: updated.articleTitle || updated.quoteText.slice(0, 60),
            body: [updated.quoteText, updated.note].filter(Boolean).join('\n'),
            tags: updated.color,
            platform: updated.platform,
            sourceLabel: updated.sourceLabel || updated.articleTitle || '高亮摘录',
            url: updated.articleUrl,
            publishedAt: updated.createdAt,
            updatedAt: updated.updatedAt,
          })
        } catch {
          // ignore incremental search index errors
        }
      }
      return updated
    })
    ipcMain.handle('highlights:delete', (_event, id: unknown) => {
      const targetId = typeof id === 'string' ? id : ''
      const deleted = deleteHighlight(targetId)
      if (deleted && targetId) {
        try {
          deleteSearchDoc(`highlight:${targetId}`)
        } catch {
          // ignore incremental search index errors
        }
      }
      return deleted
    })

    ipcMain.handle('reading-progress:get', (_event, articleUrl: unknown) =>
      getReadingProgress(typeof articleUrl === 'string' ? articleUrl : ''),
    )
    ipcMain.handle('reading-progress:save', (_event, input: SaveReadingProgressInput) =>
      saveReadingProgress(input),
    )
    ipcMain.handle('reading-progress:list', (_event, limit?: unknown) =>
      listReadingProgress(typeof limit === 'number' ? limit : 100),
    )

    const resolveOfflineMediaLimitMb = (): number => {
      const settingsObj = asRecord(readStoredSettings())
      const storageObj = asRecord(settingsObj.storage)
      const val = Number(storageObj.offlineMediaLimitMb)
      return Number.isFinite(val) && val > 0 ? val : DEFAULT_OFFLINE_MEDIA_LIMIT_MB
    }
    ipcMain.handle('offline:cache-article', (_event, input: unknown) =>
      cacheArticleOffline(
        input && typeof input === 'object'
          ? (input as Parameters<typeof cacheArticleOffline>[0])
          : { url: '' },
        { limitMb: resolveOfflineMediaLimitMb() },
      ),
    )
    ipcMain.handle('offline:cache-batch', (_event, inputs: unknown) =>
      cacheArticlesOfflineBatch(
        Array.isArray(inputs)
          ? (inputs.filter((item) => item && typeof item === 'object') as Parameters<
              typeof cacheArticlesOfflineBatch
            >[0])
          : [],
        { limitMb: resolveOfflineMediaLimitMb() },
      ),
    )
    ipcMain.handle('offline:unpin-article', (_event, articleUrl: unknown) =>
      unpinArticleOffline(typeof articleUrl === 'string' ? articleUrl : ''),
    )
    ipcMain.handle('offline:media-stats', () =>
      getOfflineMediaStats(resolveOfflineMediaLimitMb()),
    )
    ipcMain.handle('offline:clear-media', () => {
      const cleared = clearOfflineMedia()
      const stats = getOfflineMediaStats(resolveOfflineMediaLimitMb())
      return { ...cleared, stats }
    })

    ipcMain.handle('vault:pick-directory', () =>
      pickVaultDirectoryWithDialog(mainWindow ?? undefined),
    )
    ipcMain.handle('vault:export-markdown', (_event, request: unknown) => {
      const stored = readStoredSettings() as { vault?: Partial<VaultExportConfig> } | null
      const storedVault = stored && typeof stored === 'object' ? stored.vault : undefined
      const vaultConfig: VaultExportConfig = {
        directory: '',
        layout: 'subfolders',
        articlesDir: 'Articles',
        briefingsDir: 'Briefings',
        topicsDir: 'Topics',
        conflictPolicy: 'update-owned',
        includeBodyInExport: false,
        includeTranslationInExport: false,
        ...(storedVault ?? {}),
      }
      if (!request || typeof request !== 'object') {
        return { ok: false, error: '导出参数无效' }
      }
      return exportMarkdownToVault(request as VaultExportRequest, vaultConfig)
    })
    ipcMain.handle('vault:save-as-markdown', (_event, request: unknown) => {
      if (!request || typeof request !== 'object') {
        return { ok: false, error: '导出参数无效' }
      }
      const payload = request as { title?: string; markdown?: string; suggestedFilename?: string }
      return saveMarkdownWithDialog(
        {
          title: typeof payload.title === 'string' ? payload.title : 'glassnews-note',
          markdown: typeof payload.markdown === 'string' ? payload.markdown : '',
          suggestedFilename:
            typeof payload.suggestedFilename === 'string' ? payload.suggestedFilename : undefined,
        },
        mainWindow ?? undefined,
      )
    })

    ipcMain.handle('briefing:get', (_event, dateKey: unknown) =>
      getDailyBriefing(typeof dateKey === 'string' ? dateKey : undefined),
    )
    ipcMain.handle('briefing:list', (_event, limit: unknown) =>
      listDailyBriefings(typeof limit === 'number' ? limit : 14),
    )
    ipcMain.handle('briefing:generate', (_event, options: unknown) => {
      const evalSettings = extractAlertEvaluationSettings(readStoredSettings())
      const payload = options && typeof options === 'object' ? (options as { dateKey?: string; sinceAt?: string }) : {}
      const generated = generateDailyBriefing({
        dateKey: typeof payload.dateKey === 'string' ? payload.dateKey : undefined,
        sinceAt: typeof payload.sinceAt === 'string' ? payload.sinceAt : undefined,
        maxTopics: evalSettings.briefing.maxTopics,
        boostKeywords: evalSettings.boostKeywords,
      })
      if (evalSettings.briefing.autoOfflineOnGenerate) {
        const leadInputs = generated.topTopics
          .filter((t) => /^https?:\/\//i.test(t.leadUrl))
          .slice(0, 6)
          .map((t) => ({ url: t.leadUrl, title: t.headline }))
        if (leadInputs.length > 0) {
          void cacheArticlesOfflineBatch(leadInputs, { limitMb: resolveOfflineMediaLimitMb() }).catch(() => {})
        }
      }
      return generated
    })
    ipcMain.handle('alerts:list', () => listRecentAlerts())
    ipcMain.handle('alerts:dismiss', (_event, id: unknown) =>
      dismissAlertItem(typeof id === 'string' ? id : ''),
    )
    ipcMain.handle('alerts:clear', () => {
      clearAllAlerts()
      return true
    })

    ipcMain.handle('search:query', (_event, input: unknown) => {
      const payload = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
      return querySearchIndex({
        query: typeof payload.query === 'string' ? payload.query : '',
        scope: typeof payload.scope === 'string' ? (payload.scope as Parameters<typeof querySearchIndex>[0]['scope']) : undefined,
        timeRange: typeof payload.timeRange === 'string' ? (payload.timeRange as Parameters<typeof querySearchIndex>[0]['timeRange']) : undefined,
        limit: typeof payload.limit === 'number' ? payload.limit : undefined,
      })
    })
    ipcMain.handle('search:stats', () => getSearchIndexStats())
    ipcMain.handle('search:rebuild', () => rebuildSearchIndex())

    ipcMain.handle('backup:export-file', () => exportBackupWithDialog(mainWindow ?? undefined))
    ipcMain.handle('backup:import-file', async () => {
      if (backgroundSyncInFlight) {
        return {
          ok: false,
          error: '后台正在同步热点数据，请稍候片刻再恢复备份',
        }
      }
      backupRestoreInFlight = true
      try {
        const result = await importBackupWithDialog(mainWindow ?? undefined)
        if (result.ok) {
          const nextSettings = readStoredSettings()
          syncDesktopBehaviorFlags(nextSettings)
          applyLoginItemFromSettings(nextSettings)
          configureBackgroundSyncScheduler(nextSettings)

          const nextRoot = asRecord(nextSettings)
          const nextSources = asRecord(nextRoot.sources)
          const nextProxy =
            typeof nextSources.customProxyUrl === 'string' ? nextSources.customProxyUrl : ''
          await applyBackendProxyConfig(nextProxy)
          await readerWebController.applyProxy(nextProxy)
          await applyUpdaterProxyConfig(nextProxy)

          const nextShortcuts = asRecord(nextRoot.shortcuts)
          if (typeof nextShortcuts.globalCapture === 'string' && nextShortcuts.globalCapture.trim()) {
            registerCaptureShortcut(nextShortcuts.globalCapture.trim())
          }

          if (mainWindow && !mainWindow.isDestroyed()) {
            const { canvas } = resolveWindowThemeColors(nextSettings)
            mainWindow.setBackgroundColor(canvas)
          }
        }
        return result
      } finally {
        backupRestoreInFlight = false
      }
    })

    ipcMain.handle('settings:get', () => readStoredSettings())

    ipcMain.handle('workspace:get', () => readBackendWorkspace() ?? readStoredWorkspace())
    ipcMain.handle('workspace:set', (_event, payload: unknown) => {
      writeBackendWorkspace(payload)
      writeStoredWorkspace(payload)
      if (payload && typeof payload === 'object' && Array.isArray((payload as { savedArticles?: unknown }).savedArticles)) {
        try {
          syncSavedArticlesInSearchIndex((payload as { savedArticles: unknown[] }).savedArticles)
        } catch {
          // ignore incremental search index errors
        }
      }
      return true
    })
    ipcMain.handle('workspace:reset', () => {
      resetStoredWorkspace()
      return true
    })

    ipcMain.handle('backend:clusters', () => listBackendClusters())
    ipcMain.handle('backend:feeds', () => listBackendFeeds())
    ipcMain.handle('backend:sync-feeds', (_event, urls: unknown, source?: BackendFeedSource) =>
      syncBackendFeeds(
        Array.isArray(urls) ? urls.filter((url): url is string => typeof url === 'string') : [],
        source,
      ),
    )
    ipcMain.handle('backend:capture', (_event, input: unknown) =>
      captureBackendSource(input as Parameters<typeof captureBackendSource>[0]),
    )
    ipcMain.handle('backend:snapshots', (_event, topicId?: string) =>
      listBackendSnapshots(typeof topicId === 'string' ? topicId : undefined),
    )
    ipcMain.handle('backend:changes', (_event, topicId?: string) =>
      listBackendChanges(typeof topicId === 'string' ? topicId : undefined),
    )
    ipcMain.handle('backend:proxy-image', (_event, url: unknown) =>
      proxyBackendImage(typeof url === 'string' ? url : ''),
    )
    ipcMain.handle('backend:github', (_event, request: GitHubRequest) => handleGitHubRequest(request))
    ipcMain.handle('backend:topic-detail', (_event, topicId: unknown) =>
      getBackendTopicDetail(typeof topicId === 'string' ? topicId : ''),
    )
    ipcMain.handle('backend:topic-refresh', (_event, payload: unknown) => {
      const record =
        payload && typeof payload === 'object' ? (payload as { topicId?: unknown; urls?: unknown }) : {}
      return refreshBackendTopic(
        typeof record.topicId === 'string' ? record.topicId : '',
        Array.isArray(record.urls)
          ? record.urls.filter((url): url is string => typeof url === 'string')
          : [],
      )
    })
    ipcMain.handle('backend:debate', (_event, input: unknown) =>
      runBackendDebate(input as Parameters<typeof runBackendDebate>[0]),
    )
    ipcMain.handle('backend:sync-status', () => listBackendSyncStatus())
    ipcMain.handle('backend:debate-runs', (_event, topicId?: unknown) =>
      listBackendDebateRuns(typeof topicId === 'string' ? topicId : undefined),
    )
    ipcMain.handle('backend:debate-run', (_event, runId: unknown) =>
      getBackendDebateRun(typeof runId === 'string' ? runId : ''),
    )
    ipcMain.handle('backend:sync-all', async (_event, options?: unknown) => {
      const result = await syncBackendAll(
        options && typeof options === 'object'
          ? (options as Parameters<typeof syncBackendAll>[0])
          : {},
      )
      try {
        rebuildSearchIndex()
      } catch (error) {
        logger?.warn('manual sync search index rebuild failed', error)
      }
      runPostSyncAlertCheck(readStoredSettings())
      return result
    })
    ipcMain.handle('backend:sync-adapter', async (_event, adapterId: unknown) => {
      const result = await syncBackendAdapter((typeof adapterId === 'string' ? adapterId : 'cls') as Platform)
      try {
        rebuildSearchIndex()
      } catch (error) {
        logger?.warn('adapter sync search index rebuild failed', error)
      }
      return result
    })
    ipcMain.handle('backend:adapter-statuses', (_event, networkMode?: unknown) =>
      listBackendAdapterStatuses(
        networkMode === 'cn-direct' || networkMode === 'global'
          ? (networkMode as NetworkMode)
          : undefined,
      ),
    )
    ipcMain.handle('backend:channel-items', (_event, query?: unknown) =>
      listBackendChannelItems(
        query && typeof query === 'object'
          ? (query as Parameters<typeof listBackendChannelItems>[0])
          : {},
      ),
    )
    ipcMain.handle('backend:channel-previews', (_event, query?: unknown) =>
      listBackendChannelPreviews(
        query && typeof query === 'object'
          ? (query as Parameters<typeof listBackendChannelPreviews>[0])
          : { channels: [] },
      ),
    )
    ipcMain.handle('backend:read-article', async (_event, input: unknown) => {
      const doc = await readBackendArticle(
        input && typeof input === 'object'
          ? (input as Parameters<typeof readBackendArticle>[0])
          : { url: '' },
      )
      if (doc && doc.status === 'ok' && doc.urlHash) {
        try {
          upsertSearchDoc({
            docId: `article:${doc.urlHash}`,
            kind: 'article',
            entityId: doc.urlHash,
            title: doc.title || doc.url,
            body: doc.plainText || doc.fallbackExcerpt || '',
            tags: doc.siteName || '',
            sourceLabel: doc.siteName || undefined,
            url: doc.url,
            publishedAt: doc.publishedAt || doc.fetchedAt,
            updatedAt: doc.fetchedAt,
          })
        } catch {
          // ignore incremental search index errors
        }
      }
      return doc
    })
    ipcMain.handle('backend:search-local', (_event, query: unknown) =>
      searchBackendLocal(
        query && typeof query === 'object'
          ? (query as Parameters<typeof searchBackendLocal>[0])
          : { query: typeof query === 'string' ? query : '' },
      ),
    )

    ipcMain.handle('translation:cache-get', () => readStoredTranslationCache())
    ipcMain.handle('translation:cache-save', async (_event, payload: unknown) => {
      await writeStoredTranslationCache(payload)
      return true
    })
    ipcMain.handle('translation:cache-clear', async () => {
      await clearStoredTranslationCache()
      return true
    })
    ipcMain.handle('translation:translate-batch', (_event, payload: unknown) =>
      executeTranslationBatch(payload),
    )

    ipcMain.handle('reader-web:open', (_event, payload: { url?: unknown; bounds?: unknown }) => {
      const url = typeof payload?.url === 'string' ? payload.url : ''
      const bounds =
        payload?.bounds && typeof payload.bounds === 'object'
          ? (payload.bounds as ReaderWebBounds)
          : { x: 0, y: 0, width: 0, height: 0 }
      return readerWebController.open(url, bounds)
    })
    ipcMain.handle('reader-web:set-bounds', (_event, bounds: unknown) =>
      bounds && typeof bounds === 'object'
        ? readerWebController.setBounds(bounds as ReaderWebBounds)
        : false,
    )
    ipcMain.handle('reader-web:set-visible', (_event, visible: unknown) =>
      readerWebController.setVisible(Boolean(visible)),
    )
    ipcMain.handle('reader-web:close', () => {
      readerWebController.close()
      return true
    })
    ipcMain.handle('reader-web:reload', () => readerWebController.reload())
    ipcMain.handle('reader-web:go-back', () => readerWebController.goBack())
    ipcMain.handle('reader-web:go-forward', () => readerWebController.goForward())
    ipcMain.handle('reader-web:clear-session', () => readerWebController.clearSession())

    ipcMain.handle('notification:show-due-review', (_event, payload: { title?: string; body?: string }) => {
      if (!Notification.isSupported()) return false
      const notification = new Notification({
        title: payload?.title || 'GlassNews',
        body: payload?.body || '有到期预测需要复盘',
      })
      notification.on('click', () => {
        showAndFocusMainWindow()
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('app:navigate-review-queue')
        }
      })
      notification.show()
      return true
    })

    ipcMain.handle('settings:set', async (_event, payload: unknown) => {
      const normalizedPayload =
        currentTrayHintShown && payload && typeof payload === 'object' && !Array.isArray(payload)
          ? {
              ...(payload as Record<string, unknown>),
              desktop: {
                ...asRecord((payload as Record<string, unknown>).desktop),
                trayHintShown: true,
              },
            }
          : payload
      await writeStoredSettings(normalizedPayload)
      syncDesktopBehaviorFlags(normalizedPayload)
      applyLoginItemFromSettings(normalizedPayload)
      configureBackgroundSyncScheduler(normalizedPayload)

      const nextProxy =
        payload &&
        typeof payload === 'object' &&
        'sources' in payload &&
        payload.sources &&
        typeof payload.sources === 'object' &&
        'customProxyUrl' in payload.sources &&
        typeof payload.sources.customProxyUrl === 'string'
          ? payload.sources.customProxyUrl
          : ''
      await applyBackendProxyConfig(nextProxy)
      await readerWebController.applyProxy(nextProxy)
      await applyUpdaterProxyConfig(nextProxy)
      if (mainWindow && !mainWindow.isDestroyed()) {
        const { canvas } = resolveWindowThemeColors(payload)
        mainWindow.setBackgroundColor(canvas)
      }
      return true
    })

    ipcMain.handle('credentials:list', () => listCredentialSummaries())

    ipcMain.handle('credentials:set', (_event, providerId: string, apiKey: string) =>
      saveCredential(providerId, apiKey),
    )

    ipcMain.handle('credentials:delete', (_event, providerId: string) =>
      deleteCredential(providerId),
    )

    ipcMain.handle('credentials:clear', () => clearAllCredentialsVault())

    ipcMain.handle('shortcut:get', () => activeCaptureShortcut)

    ipcMain.handle('shortcut:update', (_event, accelerator: string) =>
      registerCaptureShortcut(accelerator),
    )

    ipcMain.handle('ollama:probe', (_event, baseUrl: string) => probeLocalOllama(baseUrl))

    ipcMain.handle('provider:probe-models', (_event, payload: unknown) =>
      probeProviderModels(payload as Parameters<typeof probeProviderModels>[0]),
    )

    ipcMain.handle('app:diagnostics-meta', () => getDiagnosticsMeta())

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow(readStoredSettings())
      } else {
        showAndFocusMainWindow()
      }
    })
  })

  app.on('will-quit', () => {
    isQuitting = true
    if (backgroundSyncTimer) {
      clearInterval(backgroundSyncTimer)
      backgroundSyncTimer = null
    }
    if (startupPruneTimer) {
      clearTimeout(startupPruneTimer)
      startupPruneTimer = null
    }
    windowStateTracker?.flushSync()
    windowStateTracker?.dispose()
    updaterService?.dispose()
    updaterService = null
    trayService?.destroy()
    trayService = null
    globalShortcut.unregisterAll()
    readerWebController.destroy()
    closeBackend()
    logger?.info('GlassNews exiting cleanly')
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}

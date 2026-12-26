import { app, globalShortcut, type BrowserWindow } from 'electron'
import { installCrashGuard, observeWindow } from './stability/crash-guard'
import { prepareDatabase } from './stability/recovery'
import { monitorPower } from './stability/power-network'
import { handleSecondInstanceActivation } from './stability/second-instance'
import { closeAfterFlush } from './flush-window'
import { recoverPendingRestore } from './backup-service'
import { join } from 'node:path'
import { readStoredSettings, writeStoredSettings } from './settings-service'
import { readStoredWorkspace } from './workspace-service'
import { listBackendClusters, closeBackend, initializeBackend, readBackendWorkspace } from './backend-service'
import { applyBackendProxyConfig } from './backend/net-client'
import { createReaderWebController } from './reader-webview'
import { initMainLogger, type MainLogger } from './logger'
import { attachWindowStateTracker, type WindowStateTracker } from './window-state'
import { attachTrayCloseHandler, createTrayService, resolveAppIconPath, watchHiddenTrayHost, type TrayService } from './tray-service'
import { applyUpdaterProxyConfig, createUpdaterService, type UpdaterService } from './updater-service'
import { createCaptureWindowController } from './capture-window'
import { createDesktopSessionPolicyBridge } from './session-policy-runtime'
import { createBackgroundSync } from './background-sync'
import { asRecord, cleanupPortableLoginItem, readDesktopSettingsFields, readUpdateSettingsFields } from './desktop-settings'
import { registerAllIpcHandlers } from './ipc'
import { installRendererCsp } from './renderer-csp'
import { isPortableBuild } from './release-config'
import { createWindowsShellRuntime, initializeWindowsAppId } from './windows-shell-runtime'
import { installMacApplicationMenu } from './app-menu'
import { mainT } from './i18n-main'
import { attachMainAppActivation, attachMainWindowEvents, configureMacDockIcon, createMainBrowserWindow } from './main-window-lifecycle'
import { initializeDeepLinkRuntime } from './deep-link-service'
import { configureDesktopNotice, disposeDesktopNotices, showDesktopNotice } from './desktop-notice'
import { installGracefulQuit } from './graceful-quit'
import { registerShutdownTask } from './shutdown'
import { destroyActiveExportWindows } from './backend/export-window-registry'
initializeWindowsAppId()
const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) {
  app.quit()
}
let mainWindow: BrowserWindow | null = null
let windowStateTracker: WindowStateTracker | null = null
let trayService: TrayService | null = null
let updaterService: UpdaterService | null = null
let logger: MainLogger | null = null
let isQuitting = false
let activationRequested = false
let backupRestoreInFlight = false
let currentCloseBehavior: 'tray' | 'quit' = 'tray'
let currentTrayHintShown = false
const readerWebController = createReaderWebController(() => mainWindow, () => asRecord(asRecord(readStoredSettings()).desktop).lowLoadMode === true)
const isDev = !app.isPackaged
const sessionPolicy = createDesktopSessionPolicyBridge({ getMainWindow: () => mainWindow, getLogger: () => logger })
const capture = createCaptureWindowController(isDev, resolveAppIconPath, sessionPolicy)
registerShutdownTask(() => { capture.destroy(); destroyActiveExportWindows() })
const backgroundSync = createBackgroundSync({
  get mainWindow() { return mainWindow },
  get logger() { return logger },
  get backupRestoreInFlight() { return backupRestoreInFlight },
  get isQuitting() { return isQuitting },
})
const { configureBackgroundSyncScheduler, runPostSyncAlertCheck, triggerBackgroundSync } = backgroundSync
const windows = createWindowsShellRuntime({ getWindow: () => mainWindow, showWindow: showAndFocusMainWindow,
  refresh: () => triggerBackgroundSync('tray'), capture: capture.createCaptureWindow, getLogger: () => logger })
const deepLinks = initializeDeepLinkRuntime({
  appLike: app,
  getSettings: () => readStoredSettings(),
  isAppReady: () => app.isReady() && !isQuitting,
  focusMainWindow: () => showAndFocusMainWindow(),
  sendToRenderer: (payload) => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
      mainWindow.webContents.send('r23:deep-link', payload)
    }
  },
  logger: (message, error) => logger?.warn(message, error),
})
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
function syncDesktopBehaviorFlags(rawSettings: unknown): void {
  const desktop = readDesktopSettingsFields(rawSettings)
  currentCloseBehavior = desktop.closeBehavior
  currentTrayHintShown = desktop.trayHintShown
  windows.syncMenus(rawSettings, trayService)
}
function createMainWindow(storedSettings?: unknown) {
  const startHidden = !activationRequested && process.argv.includes('--hidden') && Boolean(trayService?.enabled)
  const created = createMainBrowserWindow({ storedSettings, startHidden })
  mainWindow = created.window
  observeWindow(mainWindow)
  const initialWindowState = created.initialWindowState

  if (startHidden && process.platform === 'linux') {
    readerWebController.suspendForHide()
    if (initialWindowState.isMaximized) mainWindow.once('show', () => mainWindow?.maximize())
  } else if (initialWindowState.isMaximized && !startHidden) {
    mainWindow.maximize()
  }

  windowStateTracker?.dispose()
  windowStateTracker = attachWindowStateTracker(mainWindow, initialWindowState)

  if (isDev && process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL).catch((error) => logger?.warn('renderer load failed', error))
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html')).catch((error) => logger?.warn('renderer load failed', error))
  }

  attachMainWindowEvents(mainWindow, () => readerWebController.resumeAfterShow())

  attachTrayCloseHandler(
    mainWindow,
    () => !isQuitting && Boolean(trayService?.enabled) && currentCloseBehavior === 'tray',
    () => {
      windowStateTracker?.flushSync()
      readerWebController.suspendForHide()
      mainWindow?.hide()
      if (!currentTrayHintShown) {
        const current = asRecord(readStoredSettings())
        const notice = showDesktopNotice({
          title: mainT('notify.trayHintTitle', current),
          body: mainT('notify.trayHintBody', current),
          category: 'tray-hint',
          settings: current,
        })
        if (!notice.shown) return
        currentTrayHintShown = true
        const desktop = asRecord(current.desktop)
        const updated = {
          ...current,
          desktop: {
            ...desktop,
            closeBehavior: currentCloseBehavior,
            trayHintShown: true,
          },
        }
        void writeStoredSettings(updated).catch((error) => logger?.warn('tray hint settings save failed', error))
      }
    },
  )

  watchHiddenTrayHost(mainWindow, Boolean(startHidden), () => !isQuitting && Boolean(trayService?.enabled))
  closeAfterFlush(mainWindow)
  mainWindow.on('closed', () => {
    windowStateTracker?.dispose()
    windowStateTracker = null
    readerWebController.destroy()
    deepLinks.markRendererUnavailable()
    mainWindow = null
    // The hidden quick-capture window must not keep a trayless session alive.
    if (process.platform !== 'darwin' && !isQuitting) capture.window?.close()
  })
}
if (gotSingleInstanceLock) {
  activationRequested = windows.accept(process.argv)
  app.on('second-instance', (_event, argv) => handleSecondInstanceActivation(argv, {
    markActivation: () => { activationRequested = true },
    handleWindowsJumpTask: windows.accept,
    handleDeepLink: args => deepLinks.handleSecondInstance(args),
    isReady: () => app.isReady(),
    isQuitting: () => isQuitting,
    focusMainWindow: showAndFocusMainWindow,
  }))

  installGracefulQuit(() => { isQuitting = true; windowStateTracker?.flushSync() })

  app.whenReady().then(async () => {
    logger = initMainLogger()
    sessionPolicy.installDefault()
    logger.info('GlassNews starting', {
      version: app.getVersion(),
      isPackaged: app.isPackaged,
      platform: process.platform,
    })
    installRendererCsp(isDev)
    if (process.platform === 'darwin') installMacApplicationMenu()
    const allowWindowsShellWrites = windows.initializeIdentity(resolveAppIconPath())
    if (allowWindowsShellWrites) cleanupPortableLoginItem(logger)
    // A native Windows toast can create a Start Menu shortcut even when the app does not write one.
    configureDesktopNotice({ onFocusMainWindow: showAndFocusMainWindow, getSettings: readStoredSettings,
      localeT: mainT, enabled: allowWindowsShellWrites })

    configureMacDockIcon(isDev)

    recoverPendingRestore()
    if (!prepareDatabase()) { app.quit(); return }
    installCrashGuard(() => mainWindow, () => isQuitting, {
      flushWindowState: () => windowStateTracker?.flushSync(),
      onBeforeQuit: () => { isQuitting = true; return () => { isQuitting = false } },
      onFailure: error => logger?.warn('After-crash relaunch failed', error),
    })
    monitorPower(()=>mainWindow,()=>triggerBackgroundSync('interval'))
    const stored = readStoredSettings() as {
      shortcuts?: { globalCapture?: unknown }
      sources?: { customProxyUrl?: unknown }
    } | null
    syncDesktopBehaviorFlags(stored)
    if (allowWindowsShellWrites) deepLinks.configureRegistration(stored)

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

    trayService = await createTrayService({
      resolveIconPath: resolveAppIconPath,
      onError: (error) => logger?.warn('Tray unavailable; closing the window will quit', error),
      callbacks: {
        onShowMainWindow: () => showAndFocusMainWindow(),
        ...windows.trayCallbacks,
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
    if (isQuitting) return
    if (!mainWindow || mainWindow.isDestroyed()) createMainWindow(stored)
    configureBackgroundSyncScheduler(stored)
    backgroundSync.scheduleStartupPrune(stored)
    setImmediate(() => {
      if (!isQuitting && listBackendClusters({ offset: 0, limit: 1 }).length) runPostSyncAlertCheck(stored ?? {})
    })
    capture.registerInitialShortcut(stored)

    registerAllIpcHandlers({
      get trayEnabled() { return Boolean(trayService?.enabled) },
      get mainWindow() { return mainWindow },
      get captureWindow() { return capture.window },
      get windowStateTracker() { return windowStateTracker },
      get updaterService() { return updaterService },
      get activeCaptureShortcut() { return capture.activeShortcut },
      get logger() { return logger },
      get isQuitting() { return isQuitting },
      set isQuitting(value) { isQuitting = value },
      createCaptureWindow: capture.createCaptureWindow,
      showAndFocusMainWindow,
      registerCaptureShortcut: capture.registerCaptureShortcut,
      get currentTrayHintShown() { return currentTrayHintShown },
      readerWebController,
      syncDesktopBehaviorFlags,
      configureBackgroundSyncScheduler,
      runPostSyncAlertCheck,
      get backgroundSyncInFlight() { return backgroundSync.inFlight },
      get backupRestoreInFlight() { return backupRestoreInFlight },
      set backupRestoreInFlight(value) { backupRestoreInFlight = value },
    })

    windows.activate()
    attachMainAppActivation(() => createMainWindow(readStoredSettings()), showAndFocusMainWindow)
  }).catch((error) => { logger?.error('GlassNews startup failed', error); app.quit() })

  app.on('will-quit', () => {
    isQuitting = true
    backgroundSync.dispose()
    disposeDesktopNotices()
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

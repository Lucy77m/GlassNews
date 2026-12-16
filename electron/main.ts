import { app, BrowserWindow, globalShortcut, Notification } from 'electron'
import { closeAfterFlush } from './flush-window'
import { recoverPendingRestore } from './backup-service'
import { guardDesktopNavigation } from './external-links'
import { join } from 'node:path'
import { readStoredSettings, resolveWindowThemeColors, writeStoredSettings } from './settings-service'
import { readStoredWorkspace } from './workspace-service'
import { listBackendClusters, closeBackend, initializeBackend, readBackendWorkspace } from './backend-service'
import { applyBackendProxyConfig } from './backend/net-client'
import { createReaderWebController } from './reader-webview'
import { initMainLogger, type MainLogger } from './logger'
import { attachWindowStateTracker, loadWindowState, windowMinimum, type WindowStateTracker } from './window-state'
import { attachTrayCloseHandler, createTrayService, resolveAppIconPath, watchHiddenTrayHost, type TrayService } from './tray-service'
import { applyUpdaterProxyConfig, createUpdaterService, type UpdaterService } from './updater-service'
import { createCaptureWindowController } from './capture-window'
import { createBackgroundSync } from './background-sync'
import { asRecord, cleanupPortableLoginItem, readDesktopSettingsFields, readUpdateSettingsFields } from './desktop-settings'
import { registerAllIpcHandlers } from './ipc'
import { installRendererCsp } from './renderer-csp'
import { isPortableBuild } from './release-config'
import { applyWindowsWindowAppDetails, cleanupStaleTempStartMenuShortcut, resolveWindowsAppUserModelId } from './windows-shell'
import { installMacApplicationMenu } from './app-menu'
import { mainT } from './i18n-main'

if (process.platform === 'win32') {
  app.setAppUserModelId(resolveWindowsAppUserModelId({ isPackaged: app.isPackaged, isPortable: isPortableBuild() }))
}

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
const readerWebController = createReaderWebController(() => mainWindow)

const isDev = !app.isPackaged
const capture = createCaptureWindowController(isDev, resolveAppIconPath)
const backgroundSync = createBackgroundSync({
  get mainWindow() { return mainWindow },
  get logger() { return logger },
  get backupRestoreInFlight() { return backupRestoreInFlight },
  get isQuitting() { return isQuitting },
})
const { configureBackgroundSyncScheduler, runPostSyncAlertCheck, triggerBackgroundSync } = backgroundSync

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
}

function createMainWindow(storedSettings?: unknown) {
  const isMac = process.platform === 'darwin'
  const { canvas } = resolveWindowThemeColors(storedSettings)
  const appIcon = !isMac ? resolveAppIconPath() : undefined
  const initialWindowState = loadWindowState()
  const startHidden = !activationRequested && process.argv.includes('--hidden') && trayService?.enabled

  mainWindow = new BrowserWindow({
    x: initialWindowState.x,
    y: initialWindowState.y,
    width: initialWindowState.width,
    height: initialWindowState.height,
    ...windowMinimum(initialWindowState),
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

  applyWindowsWindowAppDetails(mainWindow, { isPackaged: app.isPackaged, isPortable: isPortableBuild(), iconPath: appIcon })
  guardDesktopNavigation(mainWindow.webContents)

  if (startHidden && process.platform === 'linux') {
    readerWebController.suspendForHide()
    if (initialWindowState.isMaximized) mainWindow.once('show', () => mainWindow?.maximize())
  } else if (initialWindowState.isMaximized && !startHidden) {
    mainWindow.maximize()
  }

  windowStateTracker?.dispose()
  windowStateTracker = attachWindowStateTracker(mainWindow, initialWindowState)

  if (isDev && process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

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

  attachTrayCloseHandler(
    mainWindow,
    () => !isQuitting && Boolean(trayService?.enabled) && currentCloseBehavior === 'tray',
    () => {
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
            title: mainT('notify.trayHintTitle', current),
            body: mainT('notify.trayHintBody', current),
          })
          hint.on('click', () => showAndFocusMainWindow())
          hint.show()
        }
      }
    },
  )

  watchHiddenTrayHost(mainWindow, Boolean(startHidden), () => !isQuitting && Boolean(trayService?.enabled))
  closeAfterFlush(mainWindow)
  mainWindow.on('closed', () => {
    windowStateTracker?.dispose()
    windowStateTracker = null
    readerWebController.destroy()
    mainWindow = null
    // The hidden quick-capture window must not keep a trayless session alive.
    if (process.platform !== 'darwin' && !isQuitting) capture.window?.close()
  })
}

if (gotSingleInstanceLock) {
  app.on('second-instance', () => {
    activationRequested = true
    if (!trayService) return
    showAndFocusMainWindow()
  })

  app.on('before-quit', () => {
    isQuitting = true
    windowStateTracker?.flushSync()
  })

  app.whenReady().then(async () => {
    logger = initMainLogger()
    logger.info('GlassNews starting', {
      version: app.getVersion(),
      isPackaged: app.isPackaged,
      platform: process.platform,
    })
    installRendererCsp(isDev)
    if (process.platform === 'darwin') installMacApplicationMenu()
    cleanupStaleTempStartMenuShortcut({ logger })
    cleanupPortableLoginItem(logger)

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

    recoverPendingRestore()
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

    trayService = await createTrayService({
      resolveIconPath: resolveAppIconPath,
      onError: (error) => logger?.warn('Tray unavailable; closing the window will quit', error),
      callbacks: {
        onShowMainWindow: () => showAndFocusMainWindow(),
        onRefreshNow: () => {
          void triggerBackgroundSync('tray')
        },
        onOpenQuickCapture: capture.createCaptureWindow,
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
    createMainWindow(stored)
    configureBackgroundSyncScheduler(stored)
    backgroundSync.scheduleStartupPrune(stored)
    if (listBackendClusters({ offset: 0, limit: 1 }).length) runPostSyncAlertCheck(stored ?? {})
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
    backgroundSync.dispose()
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

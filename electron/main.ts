import { app, BrowserWindow, globalShortcut, ipcMain, nativeImage, Notification, shell } from 'electron'
import { existsSync } from 'node:fs'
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
import { handleGitHubRequest } from './backend/github-explorer'
import type { GitHubRequest } from '../src/contracts/github'
import type { BackendFeedSource, ReaderWebBounds } from '../src/contracts/backend'
import type { NetworkMode, Platform } from '../src/contracts/glassnews'
import { createReaderWebController } from './reader-webview'
import {
  clearStoredTranslationCache,
  executeTranslationBatch,
  readStoredTranslationCache,
  writeStoredTranslationCache,
} from './translation-service'

let mainWindow: BrowserWindow | null = null
let captureWindow: BrowserWindow | null = null
let activeCaptureShortcut = 'CommandOrControl+Shift+G'
const readerWebController = createReaderWebController(() => mainWindow)

const isDev = !app.isPackaged

function resolveAppIconPath(filename = process.platform === 'win32' ? 'icon.ico' : 'icon.png'): string | undefined {
  const candidates = [
    join(app.getAppPath(), 'build', filename),
    join(__dirname, '../../build', filename),
    join(process.resourcesPath, 'build', filename),
  ]
  return candidates.find((candidate) => existsSync(candidate))
}

function createMainWindow(storedSettings?: unknown) {
  const isMac = process.platform === 'darwin'
  const { canvas } = resolveWindowThemeColors(storedSettings)
  const appIcon = !isMac ? resolveAppIconPath() : undefined
  mainWindow = new BrowserWindow({
    width: 1520,
    height: 980,
    minWidth: 1180,
    minHeight: 760,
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

  mainWindow.on('focus', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    mainWindow.webContents.send('window:focus-change', true)
  })

  mainWindow.on('blur', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    mainWindow.webContents.send('window:focus-change', false)
  })

  mainWindow.on('closed', () => {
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

app.whenReady().then(() => {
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
  const initialProxyUrl =
    typeof stored?.sources?.customProxyUrl === 'string' ? stored.sources.customProxyUrl : undefined
  void applyBackendProxyConfig(initialProxyUrl)
  void readerWebController.applyProxy(initialProxyUrl)
  try {
    initializeBackend(readBackendWorkspace() ?? readStoredWorkspace())
  } catch (error) {
    console.error('工作台存档读取失败，保留原文件等待恢复', error)
    initializeBackend()
  }
  createMainWindow(stored)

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

  ipcMain.handle('clipboard:read-image-data-url', () => {
    const image = nativeImage.createFromBuffer(Buffer.alloc(0))
    return image.isEmpty() ? null : image.toDataURL()
  })

  ipcMain.handle('settings:get', () => readStoredSettings())

  ipcMain.handle('workspace:get', () => readBackendWorkspace() ?? readStoredWorkspace())
  ipcMain.handle('workspace:set', (_event, payload: unknown) => { writeBackendWorkspace(payload); writeStoredWorkspace(payload); return true })
  ipcMain.handle('workspace:reset', () => { resetStoredWorkspace(); return true })

  ipcMain.handle('backend:clusters', () => listBackendClusters())
  ipcMain.handle('backend:feeds', () => listBackendFeeds())
  ipcMain.handle('backend:sync-feeds', (_event, urls: unknown, source?: BackendFeedSource) =>
    syncBackendFeeds(Array.isArray(urls) ? urls.filter((url): url is string => typeof url === 'string') : [], source))
  ipcMain.handle('backend:capture', (_event, input: unknown) => captureBackendSource(input as Parameters<typeof captureBackendSource>[0]))
  ipcMain.handle('backend:snapshots', (_event, topicId?: string) => listBackendSnapshots(typeof topicId === 'string' ? topicId : undefined))
  ipcMain.handle('backend:changes', (_event, topicId?: string) => listBackendChanges(typeof topicId === 'string' ? topicId : undefined))
  ipcMain.handle('backend:proxy-image', (_event, url: unknown) => proxyBackendImage(typeof url === 'string' ? url : ''))
  ipcMain.handle('backend:github', (_event, request: GitHubRequest) => handleGitHubRequest(request))
  ipcMain.handle('backend:topic-detail', (_event, topicId: unknown) => getBackendTopicDetail(typeof topicId === 'string' ? topicId : ''))
  ipcMain.handle('backend:topic-refresh', (_event, payload: unknown) => {
    const record = payload && typeof payload === 'object' ? payload as { topicId?: unknown; urls?: unknown } : {}
    return refreshBackendTopic(typeof record.topicId === 'string' ? record.topicId : '', Array.isArray(record.urls) ? record.urls.filter((url): url is string => typeof url === 'string') : [])
  })
  ipcMain.handle('backend:debate', (_event, input: unknown) => runBackendDebate(input as Parameters<typeof runBackendDebate>[0]))
  ipcMain.handle('backend:sync-status', () => listBackendSyncStatus())
  ipcMain.handle('backend:debate-runs', (_event, topicId?: unknown) => listBackendDebateRuns(typeof topicId === 'string' ? topicId : undefined))
  ipcMain.handle('backend:debate-run', (_event, runId: unknown) => getBackendDebateRun(typeof runId === 'string' ? runId : ''))
  ipcMain.handle('backend:sync-all', (_event, options?: unknown) =>
    syncBackendAll(
      options && typeof options === 'object'
        ? (options as Parameters<typeof syncBackendAll>[0])
        : {},
    ),
  )
  ipcMain.handle('backend:sync-adapter', (_event, adapterId: unknown) =>
    syncBackendAdapter((typeof adapterId === 'string' ? adapterId : 'cls') as Platform),
  )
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
  ipcMain.handle('backend:read-article', (_event, input: unknown) =>
    readBackendArticle(
      input && typeof input === 'object'
        ? (input as Parameters<typeof readBackendArticle>[0])
        : { url: '' },
    ),
  )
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
    const notification = new Notification({ title: payload?.title || 'GlassNews', body: payload?.body || '有到期预测需要复盘' })
    notification.on('click', () => {
      mainWindow?.show()
      mainWindow?.focus()
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('app:navigate-review-queue')
    })
    notification.show()
    return true
  })

  ipcMain.handle('settings:set', async (_event, payload: unknown) => {
    await writeStoredSettings(payload)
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
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow(readStoredSettings())
  })
})

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
  readerWebController.destroy()
  closeBackend()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

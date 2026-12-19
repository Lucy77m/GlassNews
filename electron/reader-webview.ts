import * as electron from 'electron'
import type { BrowserWindow, WebContentsView } from 'electron'
import type { ReaderWebBilingualEngine, ReaderWebBilingualState, ReaderWebBounds, ReaderWebState } from '../src/contracts/backend'
import type { ReaderWebFindOptions } from '../src/contracts/r20'
import { safeImageUrl } from './backend/image-proxy'
import { isValidProxyUrl } from './backend/net-client'
import { ReaderBilingualScheduler } from './reader-bilingual'
import { GLASSNEWS_BILINGUAL_WORLD_ID, buildReaderWebScrollToTopScript } from './reader-bilingual-runtime'
import { readStoredSettings } from './settings-service'
import { mainT } from './i18n-main'
import { installSessionPermissionPolicy } from './session-permissions'

export const READER_WEB_PARTITION = 'persist:reader-web'

export function buildReaderWebPreferences(): Electron.WebPreferences {
  return {
    partition: READER_WEB_PARTITION,
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    webSecurity: true,
  }
}

export function validateReaderWebUrl(rawUrl: string): string {
  const parsed = safeImageUrl(rawUrl.trim())
  return parsed.toString()
}

function clampBounds(bounds: ReaderWebBounds): ReaderWebBounds {
  return {
    x: Math.max(0, Math.round(bounds.x)),
    y: Math.max(0, Math.round(bounds.y)),
    width: Math.max(0, Math.round(bounds.width)),
    height: Math.max(0, Math.round(bounds.height)),
  }
}

export interface ReaderWebController {
  open(rawUrl: string, bounds: ReaderWebBounds): Promise<ReaderWebState>
  setBounds(bounds: ReaderWebBounds): boolean
  setVisible(visible: boolean): boolean
  suspendForHide(): void
  resumeAfterShow(): void
  close(): void
  reload(): boolean
  goBack(): boolean
  goForward(): boolean
  applyProxy(customProxyUrl?: string): Promise<void>
  clearSession(): Promise<boolean>
  toggleMute(): boolean
  bilingualToggle(): Promise<ReaderWebState>
  switchBilingualEngine(engine: unknown): Promise<ReaderWebState>
  restoreBilingual(): Promise<ReaderWebState>
  findInPage(query: string, options?: ReaderWebFindOptions): number
  stopFindInPage(action?: 'clearSelection' | 'keepSelection' | 'activateSelection'): boolean
  scrollToTop(smooth?: boolean): Promise<boolean>
  destroy(): void
}

export function createReaderWebController(
  getMainWindow: () => BrowserWindow | null,
): ReaderWebController {
  let view: WebContentsView | null = null
  let requestedVisible = false
  let hasArea = false
  let revision = 0
  let suspendedByHide = false
  let currentUrl = ''
  let currentTitle = ''
  let loading = false
  let lastError: string | undefined
  let lastAppliedProxy: string | undefined
  let audible = false
  let userMuted = false
  let bilingualState: ReaderWebBilingualState = {
    active: false, status: 'idle', engine: 'free-direct', targetLang: 'zh-CN', translated: 0, pending: 0, total: 0,
  }

  // A renderer resize/overlay message must never undo the desktop's tray
  // suspension. A failed native page would also cover the React retry UI.
  const isVisible = () => requestedVisible && hasArea && !suspendedByHide && !lastError && !!currentUrl
  const syncVisibility = () => {
    if (!view || view.webContents.isDestroyed()) return
    const show = isVisible()
    view.setVisible(show)
    view.webContents.setAudioMuted(!show || userMuted)
  }

  const getState = (): ReaderWebState => {
    const wc = view && !view.webContents.isDestroyed() ? view.webContents : null
    return {
      visible: Boolean(wc && isVisible()),
      url: currentUrl,
      title: currentTitle,
      loading,
      canGoBack: Boolean(wc && wc.navigationHistory.canGoBack()),
      canGoForward: Boolean(wc && wc.navigationHistory.canGoForward()),
      audible,
      muted: userMuted,
      bilingual: { ...bilingualState },
      ...(lastError ? { error: lastError } : {}),
    }
  }

  const emitState = () => {
    const win = getMainWindow()
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return
    win.webContents.send('reader-web:state', getState())
  }

  const scheduler = new ReaderBilingualScheduler({
    getWebContents: () => (view && !view.webContents.isDestroyed() ? view.webContents : null),
    getSettings: () => readStoredSettings(),
    onStateChange: (state) => {
      bilingualState = state
      emitState()
    },
  })

  const clearPage = (error?: string) => {
    revision++
    if (view && !view.webContents.isDestroyed()) {
      try {
        view.webContents.stopFindInPage('clearSelection')
      } catch {
        // ignore find clear failures
      }
    }
    scheduler.handleNavigation()
    requestedVisible = false
    hasArea = false
    loading = false
    audible = false
    userMuted = false
    currentUrl = ''
    currentTitle = ''
    lastError = error
    if (view && !view.webContents.isDestroyed()) {
      syncVisibility()
      view.setBounds({ x: 0, y: 0, width: 0, height: 0 })
      void view.webContents.loadURL('about:blank').catch(() => {})
    }
    emitState()
  }

  const ensureView = (): WebContentsView | null => {
    const win = getMainWindow()
    if (!win || win.isDestroyed()) return null
    if (view && !view.webContents.isDestroyed()) return view

    try {
      const sessionMod = electron.session
      if (sessionMod && typeof sessionMod.fromPartition === 'function') {
        const readerSession = sessionMod.fromPartition(READER_WEB_PARTITION)
        installSessionPermissionPolicy(readerSession, {
          sessionName: READER_WEB_PARTITION,
          logger: { warn: (message, meta) => console.warn(message, meta) },
          onDownloadBlocked: () => {
            const target = getMainWindow()
            if (!target || target.isDestroyed() || target.webContents.isDestroyed()) return
            const settings = readStoredSettings()
            target.webContents.send('session:download-blocked', {
              title: mainT('notify.downloadBlockedTitle', settings),
              body: mainT('notify.downloadBlockedBody', settings),
            })
          },
        })
      }
    } catch {
      // 测试夹具可能未提供 fromPartition；真实环境失败时由后续加载流程如实报错。
    }

    view = new electron.WebContentsView({
      webPreferences: buildReaderWebPreferences(),
    })
    view.setVisible(false)
    view.setBounds({ x: 0, y: 0, width: 0, height: 0 })
    win.contentView.addChildView(view)

    const wc = view.webContents
    const active = () => view?.webContents === wc && !wc.isDestroyed() && !!currentUrl
    wc.setWindowOpenHandler(({ url }) => {
      try {
        const nextSafeUrl = validateReaderWebUrl(url)
        // did-fail-load reports any navigation failure, including offline tabs.
        if (active()) void wc.loadURL(nextSafeUrl).catch(() => {})
      } catch {
        // Ignore unsafe / non-http(s) window.open targets
      }
      return { action: 'deny' }
    })

    wc.on('will-navigate', (event, url) => {
      if (url === 'about:blank') return
      try {
        validateReaderWebUrl(url)
      } catch {
        event.preventDefault()
      }
    })

    wc.on('media-started-playing', () => {
      if (!active()) return
      audible = true
      emitState()
    })

    wc.on('media-paused', () => {
      if (!audible) return
      audible = false
      emitState()
    })

    wc.on('did-start-loading', () => {
      if (!active() || lastError || wc.getURL() === 'about:blank') return
      scheduler.handleNavigation()
      audible = false
      loading = true
      emitState()
    })

    wc.on('did-stop-loading', () => {
      if (!active()) return
      loading = false
      const liveUrl = wc.getURL()
      if (!lastError && liveUrl && liveUrl !== 'about:blank') {
        currentUrl = liveUrl
        currentTitle = wc.getTitle() || currentTitle
      }
      emitState()
    })

    wc.on('found-in-page', (_event, result) => {
      const win = getMainWindow()
      if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return
      win.webContents.send('reader-web:find-result', {
        requestId: Number(result?.requestId ?? 0),
        activeMatchOrdinal: Number(result?.activeMatchOrdinal ?? 0),
        matches: Number(result?.matches ?? 0),
        finalUpdate: Boolean(result?.finalUpdate),
      })
    })

    wc.on('did-navigate', (_event, url) => {
      if (!active() || url === 'about:blank') return
      try {
        wc.stopFindInPage('clearSelection')
      } catch {
        // ignore find clear failures
      }
      scheduler.handleNavigation()
      audible = false
      userMuted = false
      if (lastError) {
        lastError = undefined
        syncVisibility()
      }
      currentUrl = url
      currentTitle = wc.getTitle() || currentTitle
      emitState()
    })

    wc.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (!active() || !isMainFrame || url === 'about:blank') return
      currentUrl = url
      currentTitle = wc.getTitle() || currentTitle
      emitState()
    })

    wc.on('page-title-updated', (_event, title) => {
      if (!active() || wc.getURL() === 'about:blank') return
      currentTitle = title
      emitState()
    })

    wc.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!active() || !isMainFrame || errorCode === -3 || validatedURL === 'about:blank') return
      loading = false
      lastError = errorDescription || `页面加载失败 (${errorCode})`
      syncVisibility()
      emitState()
    })

    return view
  }

  return {
    async open(rawUrl, bounds) {
      let safeUrl: string
      try {
        safeUrl = validateReaderWebUrl(rawUrl)
      } catch (err) {
        clearPage(err instanceof Error ? err.message : '链接协议受限')
        return getState()
      }

      const instance = ensureView()
      if (!instance) return getState()

      const clamped = clampBounds(bounds)
      instance.setBounds(clamped)
      hasArea = clamped.width > 0 && clamped.height > 0
      requestedVisible = true

      if (currentUrl !== safeUrl || lastError) {
        const request = ++revision
        scheduler.handleNavigation()
        audible = false
        userMuted = false
        currentUrl = safeUrl
        currentTitle = ''
        lastError = undefined
        loading = true
        syncVisibility()
        emitState()
        try {
          await instance.webContents.loadURL(safeUrl)
        } catch (err) {
          if (request !== revision || !currentUrl) return getState()
          const msg = err instanceof Error ? err.message : '页面加载失败'
          if (!/ERR_ABORTED/i.test(msg)) {
            lastError ??= msg.match(/ERR_[A-Z_]+/)?.[0] ?? '页面加载失败'
          }
          loading = false
          syncVisibility()
          emitState()
        }
      } else {
        syncVisibility()
        emitState()
      }

      return getState()
    },

    setBounds(bounds) {
      if (!view || view.webContents.isDestroyed()) return false
      const clamped = clampBounds(bounds)
      view.setBounds(clamped)
      hasArea = clamped.width > 0 && clamped.height > 0
      syncVisibility()
      return true
    },

    setVisible(nextVisible) {
      if (!view || view.webContents.isDestroyed() || !currentUrl) return false
      requestedVisible = nextVisible
      if (!nextVisible) {
        try {
          view.webContents.stopFindInPage('clearSelection')
        } catch {
          // ignore find clear failures
        }
      }
      syncVisibility()
      emitState()
      return true
    },

    suspendForHide() {
      suspendedByHide = true
      if (view && !view.webContents.isDestroyed()) {
        try {
          view.webContents.stopFindInPage('clearSelection')
        } catch {
          // ignore find clear failures
        }
      }
      syncVisibility()
    },

    resumeAfterShow() {
      if (!suspendedByHide) return
      suspendedByHide = false
      syncVisibility()
    },

    close() {
      clearPage()
    },

    reload() {
      if (!view || view.webContents.isDestroyed() || !currentUrl) return false
      revision++
      lastError = undefined
      syncVisibility()
      view.webContents.reload()
      return true
    },

    goBack() {
      if (!view || view.webContents.isDestroyed()) return false
      if (!view.webContents.navigationHistory.canGoBack()) return false
      view.webContents.navigationHistory.goBack()
      return true
    },

    goForward() {
      if (!view || view.webContents.isDestroyed()) return false
      if (!view.webContents.navigationHistory.canGoForward()) return false
      view.webContents.navigationHistory.goForward()
      return true
    },

    async applyProxy(customProxyUrl) {
      const normalized =
        typeof customProxyUrl === 'string' && isValidProxyUrl(customProxyUrl)
          ? customProxyUrl.trim()
          : ''
      if (lastAppliedProxy === normalized) return
      lastAppliedProxy = normalized
      const sessionMod = electron.session
      if (!sessionMod || typeof sessionMod.fromPartition !== 'function') return
      try {
        const ses = sessionMod.fromPartition(READER_WEB_PARTITION)
        if (normalized) {
          await ses.setProxy({
            mode: 'fixed_servers',
            proxyRules: normalized,
            proxyBypassRules: '<local>',
          })
        } else {
          await ses.setProxy({ mode: 'system' })
        }
        await ses.closeAllConnections()
      } catch {
        // Ignore proxy apply errors on isolated reader session
      }
    },

    toggleMute() {
      if (!view || view.webContents.isDestroyed()) return userMuted
      userMuted = !userMuted
      syncVisibility()
      emitState()
      return userMuted
    },

    async bilingualToggle() {
      if (bilingualState.active) await scheduler.restore()
      else await scheduler.start()
      return getState()
    },

    async switchBilingualEngine(engine: ReaderWebBilingualEngine | unknown) {
      await scheduler.switchEngine(engine)
      return getState()
    },

    async restoreBilingual() {
      await scheduler.restore()
      return getState()
    },

    findInPage(query, options) {
      if (!view || view.webContents.isDestroyed() || !currentUrl) return 0
      const text = typeof query === 'string' ? query.trim().slice(0, 200) : ''
      if (!text) return 0
      try {
        return view.webContents.findInPage(text, {
          forward: options?.forward !== false,
          findNext: Boolean(options?.findNext),
        })
      } catch {
        return 0
      }
    },

    stopFindInPage(action) {
      if (!view || view.webContents.isDestroyed()) return false
      try {
        view.webContents.stopFindInPage(action ?? 'clearSelection')
        return true
      } catch {
        return false
      }
    },

    async scrollToTop(smooth) {
      const wc = view && !view.webContents.isDestroyed() ? view.webContents : null
      if (!wc || !isVisible()) return false
      try {
        const result = await wc.executeJavaScriptInIsolatedWorld(GLASSNEWS_BILINGUAL_WORLD_ID, [
          { code: buildReaderWebScrollToTopScript(smooth !== false) },
        ])
        return result === true
      } catch {
        return false
      }
    },

    async clearSession() {
      this.close()
      const sessionMod = electron.session
      if (!sessionMod || typeof sessionMod.fromPartition !== 'function') return false
      try {
        const ses = sessionMod.fromPartition(READER_WEB_PARTITION)
        await ses.clearStorageData()
        await ses.clearCache()
        return true
      } catch {
        return false
      }
    },

    destroy() {
      scheduler.dispose()
      const win = getMainWindow()
      if (view) {
        if (win && !win.isDestroyed()) {
          try {
            win.contentView.removeChildView(view)
          } catch {
            // Ignore already removed view
          }
        }
        if (!view.webContents.isDestroyed()) {
          view.webContents.close()
        }
        view = null
      }
      revision++
      requestedVisible = false
      hasArea = false
      suspendedByHide = false
      lastError = undefined
      loading = false
      audible = false
      userMuted = false
      currentUrl = ''
      currentTitle = ''
    },
  }
}

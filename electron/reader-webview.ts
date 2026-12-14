import * as electron from 'electron'
import type { BrowserWindow, WebContentsView } from 'electron'
import type { ReaderWebBounds, ReaderWebState } from '../src/contracts/backend'
import { safeImageUrl } from './backend/image-proxy'
import { isValidProxyUrl } from './backend/net-client'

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
  destroy(): void
}

export function createReaderWebController(
  getMainWindow: () => BrowserWindow | null,
): ReaderWebController {
  let view: WebContentsView | null = null
  let visible = false
  let suspendedByHide = false
  let currentUrl = ''
  let currentTitle = ''
  let loading = false
  let lastError: string | undefined
  let lastAppliedProxy: string | undefined

  const getState = (): ReaderWebState => {
    const wc = view && !view.webContents.isDestroyed() ? view.webContents : null
    return {
      visible,
      url: currentUrl,
      title: currentTitle,
      loading,
      canGoBack: Boolean(wc && wc.navigationHistory.canGoBack()),
      canGoForward: Boolean(wc && wc.navigationHistory.canGoForward()),
      ...(lastError ? { error: lastError } : {}),
    }
  }

  const emitState = () => {
    const win = getMainWindow()
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return
    win.webContents.send('reader-web:state', getState())
  }

  const ensureView = (): WebContentsView | null => {
    const win = getMainWindow()
    if (!win || win.isDestroyed()) return null
    if (view && !view.webContents.isDestroyed()) return view

    view = new electron.WebContentsView({
      webPreferences: buildReaderWebPreferences(),
    })
    view.setVisible(false)
    view.setBounds({ x: 0, y: 0, width: 0, height: 0 })
    win.contentView.addChildView(view)

    const wc = view.webContents
    wc.setWindowOpenHandler(({ url }) => {
      try {
        const nextSafeUrl = validateReaderWebUrl(url)
        void wc.loadURL(nextSafeUrl)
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

    wc.on('did-start-loading', () => {
      if (wc.getURL() === 'about:blank') return
      loading = true
      lastError = undefined
      emitState()
    })

    wc.on('did-stop-loading', () => {
      loading = false
      const liveUrl = wc.getURL()
      if (liveUrl && liveUrl !== 'about:blank') {
        currentUrl = liveUrl
        currentTitle = wc.getTitle() || currentTitle
      }
      emitState()
    })

    wc.on('did-navigate', (_event, url) => {
      if (url === 'about:blank') return
      currentUrl = url
      currentTitle = wc.getTitle() || currentTitle
      emitState()
    })

    wc.on('did-navigate-in-page', (_event, url) => {
      if (url === 'about:blank') return
      currentUrl = url
      currentTitle = wc.getTitle() || currentTitle
      emitState()
    })

    wc.on('page-title-updated', (_event, title) => {
      if (wc.getURL() === 'about:blank') return
      currentTitle = title
      emitState()
    })

    wc.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
      if (errorCode === -3 || validatedURL === 'about:blank') return
      loading = false
      lastError = errorDescription || `页面加载失败 (${errorCode})`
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
        lastError = err instanceof Error ? err.message : '链接协议受限'
        visible = false
        emitState()
        return getState()
      }

      const instance = ensureView()
      if (!instance) return getState()

      const clamped = clampBounds(bounds)
      instance.setBounds(clamped)
      instance.setVisible(clamped.width > 0 && clamped.height > 0)
      instance.webContents.setAudioMuted(false)
      visible = clamped.width > 0 && clamped.height > 0

      if (currentUrl !== safeUrl) {
        currentUrl = safeUrl
        currentTitle = ''
        lastError = undefined
        loading = true
        emitState()
        try {
          await instance.webContents.loadURL(safeUrl)
        } catch (err) {
          const msg = err instanceof Error ? err.message : '页面加载失败'
          if (!/ERR_ABORTED/i.test(msg)) {
            lastError = msg
          }
          loading = false
          emitState()
        }
      } else {
        emitState()
      }

      return getState()
    },

    setBounds(bounds) {
      if (!view || view.webContents.isDestroyed()) return false
      const clamped = clampBounds(bounds)
      view.setBounds(clamped)
      if (visible) {
        view.setVisible(clamped.width > 0 && clamped.height > 0)
      }
      return true
    },

    setVisible(nextVisible) {
      visible = nextVisible
      suspendedByHide = false
      if (!view || view.webContents.isDestroyed()) return false
      view.setVisible(nextVisible)
      view.webContents.setAudioMuted(!nextVisible)
      emitState()
      return true
    },

    suspendForHide() {
      if (!view || view.webContents.isDestroyed()) return
      if (visible) {
        suspendedByHide = true
        view.setVisible(false)
      }
      view.webContents.setAudioMuted(true)
    },

    resumeAfterShow() {
      if (!view || view.webContents.isDestroyed()) return
      if (suspendedByHide && visible) {
        suspendedByHide = false
        view.setVisible(true)
        view.webContents.setAudioMuted(false)
      }
    },

    close() {
      visible = false
      loading = false
      currentUrl = ''
      currentTitle = ''
      lastError = undefined
      if (view && !view.webContents.isDestroyed()) {
        view.setVisible(false)
        view.setBounds({ x: 0, y: 0, width: 0, height: 0 })
        view.webContents.setAudioMuted(true)
        void view.webContents.loadURL('about:blank').catch(() => {})
      }
      emitState()
    },

    reload() {
      if (!view || view.webContents.isDestroyed() || !currentUrl) return false
      lastError = undefined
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
      visible = false
      loading = false
      currentUrl = ''
      currentTitle = ''
    },
  }
}

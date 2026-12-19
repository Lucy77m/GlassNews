import { Capacitor } from '@capacitor/core'
import { GlassNewsAppShortcuts } from './app-shortcut-bridge'
import { App } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics'
import { Network, type ConnectionStatus } from '@capacitor/network'
import { Share } from '@capacitor/share'
import { SplashScreen } from '@capacitor/splash-screen'
import { StatusBar, Style } from '@capacitor/status-bar'
import { getPaperTheme, type PaperThemeId } from '@/styles/palette'
import { safePublicHttpUrl } from '@/core/url-safety'

/**
 * Open an original external article URL safely:
 * - Android native: Chrome Custom Tabs via @capacitor/browser (sandboxed cookies, never read by scraper).
 * - Web fallback: window.open with noopener,noreferrer.
 */
export async function openOriginalUrl(rawUrl: string, toolbarColor?: string): Promise<boolean> {
  let safeUrl: URL
  try {
    safeUrl = safePublicHttpUrl(rawUrl)
  } catch {
    return false
  }
  if (Capacitor.isNativePlatform()) {
    await Browser.open({
      url: safeUrl.toString(),
      toolbarColor: toolbarColor ?? getPaperTheme('studio-white').palette.canvas,
      presentationStyle: 'popover',
    })
    return true
  }
  if (typeof window !== 'undefined') {
    window.open(safeUrl.toString(), '_blank', 'noopener,noreferrer')
    return true
  }
  return false
}

/**
 * Sync Android native StatusBar & WebView <meta name="theme-color"> with the active broadsheet paper theme.
 */
export async function syncMobileStatusBar(themeId: PaperThemeId): Promise<void> {
  const theme = getPaperTheme(themeId)
  const bg = theme.palette.canvas

  if (typeof document !== 'undefined') {
    const root = document.documentElement
    root.style.colorScheme = theme.isDark ? 'dark' : 'light'
    root.dataset.systemBarTone = theme.isDark ? 'light-content' : 'dark-content'
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (!meta) {
      meta = document.createElement('meta')
      meta.name = 'theme-color'
      document.head.appendChild(meta)
    }
    meta.content = bg
    let schemeMeta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')
    if (!schemeMeta) {
      schemeMeta = document.createElement('meta')
      schemeMeta.name = 'color-scheme'
      document.head.appendChild(schemeMeta)
    }
    schemeMeta.content = theme.isDark ? 'dark' : 'light'
  }

  if (Capacitor.isNativePlatform()) {
    if (Capacitor.getPlatform() === 'android') {
      try {
        const result = await GlassNewsAppShortcuts.setPaperStatusBar?.({ color: bg })
        if (result?.applied === true) return
      } catch {
        // An older native host can lack the edge-to-edge paper method.
      }
    }
    try {
      await StatusBar.setStyle({
        style: theme.isDark ? Style.Dark : Style.Light,
      })
      await StatusBar.setBackgroundColor({ color: bg })
    } catch {
      // Ignore status bar sync failures on unsupported environments
    }
  }
}

/**
 * Hide Android native splash screen cleanly once initial broadsheet shell mounts.
 */
export async function hideMobileSplashScreen(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return
  try {
    await SplashScreen.hide()
  } catch {
    // Ignore when splash screen plugin is not available
  }
}

export type MobileHapticKind = 'light' | 'medium' | 'selection' | 'success'

/**
 * Trigger subtle native haptic feedback when enabled in user preferences.
 */
export async function triggerMobileHaptic(
  kind: MobileHapticKind = 'light',
  enabled = true,
): Promise<void> {
  if (!enabled || !Capacitor.isNativePlatform()) return
  try {
    if (Capacitor.getPlatform() === 'android') {
      await GlassNewsAppShortcuts.feedback?.({ kind })
      return
    }
    if (kind === 'selection') {
      await Haptics.selectionChanged()
    } else if (kind === 'success') {
      await Haptics.notification({ type: NotificationType.Success })
    } else if (kind === 'medium') {
      await Haptics.impact({ style: ImpactStyle.Medium })
    } else {
      await Haptics.impact({ style: ImpactStyle.Light })
    }
  } catch {
    // Ignore haptic failures on devices without vibrator
  }
}

export interface MobileNetworkInfo {
  connected: boolean
  connectionType: 'wifi' | 'cellular' | 'none' | 'unknown'
  isWifi: boolean
  isCellular: boolean
}

/** Browser connectivity alone does not tell us which network carried it. */
export function getUnverifiedMobileNetworkStatus(
  connected = typeof navigator === 'undefined' || navigator.onLine !== false,
): MobileNetworkInfo {
  return {
    connected,
    connectionType: connected ? 'unknown' : 'none',
    isWifi: false,
    isCellular: false,
  }
}

function mapConnectionStatus(status: ConnectionStatus): MobileNetworkInfo {
  const type = status.connectionType === 'wifi' || status.connectionType === 'cellular' || status.connectionType === 'none'
    ? status.connectionType
    : 'unknown'
  return {
    connected: Boolean(status.connected),
    connectionType: type,
    isWifi: status.connected && type === 'wifi',
    isCellular: status.connected && type === 'cellular',
  }
}

export async function getMobileNetworkStatus(): Promise<MobileNetworkInfo> {
  if (Capacitor.isNativePlatform()) {
    try {
      const status = await Network.getStatus()
      return mapConnectionStatus(status)
    } catch {
      // Fall through to browser detection
    }
  }
  return getUnverifiedMobileNetworkStatus()
}

export function subscribeMobileNetwork(onChange: (info: MobileNetworkInfo) => void): () => void {
  if (Capacitor.isNativePlatform()) {
    let disposed = false
    let removeFn: (() => Promise<void>) | null = null
    void Network.addListener('networkStatusChange', (status) => {
      if (!disposed) onChange(mapConnectionStatus(status))
    }).then((handle) => {
      if (disposed) {
        void handle.remove()
      } else {
        removeFn = () => handle.remove()
      }
    }).catch(() => {
      if (disposed) return
      onChange(getUnverifiedMobileNetworkStatus())
      const unsubscribe = subscribeUnverifiedMobileNetwork(onChange)
      removeFn = async () => unsubscribe()
    })
    return () => {
      disposed = true
      if (removeFn) void removeFn()
    }
  }

  return subscribeUnverifiedMobileNetwork(onChange)
}

function subscribeUnverifiedMobileNetwork(onChange: (info: MobileNetworkInfo) => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const handleOnline = () => onChange(getUnverifiedMobileNetworkStatus(true))
  const handleOffline = () => onChange(getUnverifiedMobileNetworkStatus(false))
  window.addEventListener('online', handleOnline)
  window.addEventListener('offline', handleOffline)
  return () => {
    window.removeEventListener('online', handleOnline)
    window.removeEventListener('offline', handleOffline)
  }
}

/**
 * Register Android hardware back button handler.
 * If `onBack()` returns true, the back press was consumed (e.g., closed modal/reader/subview).
 * Otherwise, double-back within 2s exits the app.
 */
export function registerMobileBackButton(
  onBack: () => boolean,
  onExitHint?: () => void,
): () => void {
  if (!Capacitor.isNativePlatform()) {
    return () => {}
  }
  let lastBackAt = 0
  let lastHandledAt = 0
  let disposed = false
  let removeHandle: (() => Promise<void>) | null = null

  const handleNativeBack = () => {
    const now = Date.now()
    // MainActivity forwards back via the `backbutton` document event; guard against any
    // duplicate Capacitor App listener delivery on the same gesture.
    if (now - lastHandledAt < 120) return
    lastHandledAt = now
    if (onBack()) return
    if (now - lastBackAt < 2_000) {
      void App.exitApp()
      return
    }
    lastBackAt = now
    onExitHint?.()
  }

  void App.addListener('backButton', handleNativeBack).then((handle) => {
    if (disposed) {
      void handle.remove()
    } else {
      removeHandle = () => handle.remove()
    }
  })

  const onDocumentBack = () => handleNativeBack()
  if (typeof document !== 'undefined') {
    document.addEventListener('backbutton', onDocumentBack)
  }

  return () => {
    disposed = true
    if (removeHandle) {
      void removeHandle()
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('backbutton', onDocumentBack)
    }
  }
}

/** Stage A4 W1 — subscribe to foreground/background transitions on native (no-op on web). */
export function subscribeMobileAppStateChange(listener: (isActive: boolean) => void): () => void {
  if (!Capacitor.isNativePlatform()) {
    return () => {}
  }
  let disposed = false
  let removeHandle: (() => Promise<void>) | null = null
  void App.addListener('appStateChange', (state) => {
    listener(Boolean(state.isActive))
  }).then((handle) => {
    if (disposed) void handle.remove()
    else removeHandle = () => handle.remove()
  })
  return () => {
    disposed = true
    if (removeHandle) void removeHandle()
  }
}

export interface MobileSharePayload {
  title: string
  text?: string
  url?: string
}

/**
 * Share an article via Android native share sheet, Web Share API, or clipboard fallback.
 */
export async function shareMobileArticle(
  payload: MobileSharePayload,
): Promise<'shared' | 'copied' | 'failed'> {
  if (Capacitor.isNativePlatform()) {
    try {
      await Share.share({
        title: payload.title,
        text: payload.text ?? payload.title,
        url: payload.url,
      })
      return 'shared'
    } catch {
      return 'failed'
    }
  }

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: payload.title,
        text: payload.text,
        url: payload.url,
      })
      return 'shared'
    } catch {
      // Fall through to clipboard
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      const textToCopy = payload.url ? `${payload.title}\n${payload.url}` : payload.title
      await navigator.clipboard.writeText(textToCopy)
      return 'copied'
    } catch {
      return 'failed'
    }
  }

  return 'failed'
}

export interface MobileExportFilePayload {
  filename: string
  content: string
  mime: string
  title?: string
}

export type MobileExportOutcome = 'shared' | 'downloaded' | 'copied' | 'failed'

export interface ExportMobileTextFileOptions {
  /** Override native detection (for unit tests). */
  isNative?: boolean
  /** Override Capacitor Filesystem (for unit tests). */
  filesystem?: Pick<typeof Filesystem, 'writeFile' | 'getUri' | 'deleteFile'> &
    Partial<Pick<typeof Filesystem, 'readdir'>>
  /** Override Capacitor Share (for unit tests). */
  share?: Pick<typeof Share, 'share'>
  /** Override clock (for unit tests). */
  nowMs?: number
  /** Stale export cache TTL in ms (default 15 minutes). */
  cleanupTtlMs?: number
}

const MAX_NATIVE_SHARE_TEXT_BYTES = 512 * 1024
const DEFAULT_EXPORT_CLEANUP_TTL_MS = 15 * 60 * 1000

async function cleanupStaleExportFiles(
  fsApi: Pick<typeof Filesystem, 'deleteFile'> & Partial<Pick<typeof Filesystem, 'readdir'>>,
  nowMs: number,
  ttlMs: number,
): Promise<void> {
  if (typeof fsApi.readdir !== 'function') return
  try {
    const dir = await fsApi.readdir({ path: 'exports', directory: Directory.Cache })
    const stalePaths: string[] = []
    for (const entry of dir.files ?? []) {
      const name = typeof entry === 'string' ? entry : entry.name
      if (!name) continue
      const match = /^(\d{10,16})-/.exec(name)
      const ts = match ? Number(match[1]) : NaN
      if (Number.isFinite(ts) && nowMs - ts >= ttlMs) {
        stalePaths.push(`exports/${name}`)
      }
    }
    if (stalePaths.length > 0) {
      await Promise.all(
        stalePaths.map((p) => fsApi.deleteFile({ path: p, directory: Directory.Cache }).catch(() => {})),
      )
    }
  } catch {
    // exports/ directory may not exist yet
  }
}

function sanitizeExportFilename(raw: string): string {
  const base = raw.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '')
  return base || `glassnews-export-${Date.now()}.txt`
}

/**
 * Export a text file (OPML / Backup v4 JSON) safely across Android WebView & desktop browsers:
 * - Native Capacitor (Stage A2 D8): writes a temp file into Cache via @capacitor/filesystem,
 *   obtains its FileProvider URI via getUri, shares it cleanly via @capacitor/share (bypassing
 *   the 512 KB Binder IPC limit), and always deletes the temporary cache file in `finally`.
 * - Fallback on native if Filesystem fails: Web Share Level 2 file attachment, <= 512 KB text share, clipboard.
 * - Web browser: standard Blob `<a download>` with clipboard fallback.
 */
export async function exportMobileTextFile(
  payload: MobileExportFilePayload,
  options: ExportMobileTextFileOptions = {},
): Promise<MobileExportOutcome> {
  const shareTitle = payload.title ?? payload.filename
  const native = options.isNative ?? Capacitor.isNativePlatform()
  const fsApi = options.filesystem ?? Filesystem
  const shareApi = options.share ?? Share

  if (native) {
    // 1. Native Cache temp file + FileProvider URI via @capacitor/filesystem + @capacitor/share
    const nowMs = options.nowMs ?? Date.now()
    const cleanupTtlMs = options.cleanupTtlMs ?? DEFAULT_EXPORT_CLEANUP_TTL_MS
    await cleanupStaleExportFiles(fsApi, nowMs, cleanupTtlMs)
    const safeName = sanitizeExportFilename(payload.filename)
    const tempPath = `exports/${nowMs}-${safeName}`
    let written = false
    let sharedOk = false
    try {
      await fsApi.writeFile({
        path: tempPath,
        data: payload.content,
        directory: Directory.Cache,
        encoding: Encoding.UTF8,
        recursive: true,
      })
      written = true
      const { uri } = await fsApi.getUri({
        path: tempPath,
        directory: Directory.Cache,
      })
      if (uri) {
        await shareApi.share({
          title: shareTitle,
          files: [uri],
          dialogTitle: shareTitle,
        })
        sharedOk = true
        return 'shared'
      }
    } catch {
      // Fall through to Web Share Level 2 / text share / clipboard
    } finally {
      // Only delete immediately when share did NOT succeed; on Android, target apps read the
      // FileProvider content:// URI asynchronously after Share.share() resolves. Stale files
      // are lazily cleaned before subsequent exports once TTL expires.
      if (written && !sharedOk) {
        await fsApi.deleteFile({ path: tempPath, directory: Directory.Cache }).catch(() => {})
      }
    }

    // 2. Web Share Level 2 file share (supported on modern Android System WebView)
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof File !== 'undefined'
    ) {
      try {
        const file = new File([payload.content], payload.filename, { type: payload.mime })
        const canShareFiles =
          typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : false
        if (canShareFiles) {
          await navigator.share({
            title: shareTitle,
            files: [file],
          })
          return 'shared'
        }
      } catch {
        // Fall through to Capacitor Share text or clipboard
      }
    }

    // 3. Native Android Share Sheet text (guarded against Binder IPC 1 MB limit)
    const byteLength =
      typeof TextEncoder !== 'undefined'
        ? new TextEncoder().encode(payload.content).byteLength
        : payload.content.length * 2
    if (byteLength <= MAX_NATIVE_SHARE_TEXT_BYTES) {
      try {
        await shareApi.share({
          title: shareTitle,
          text: payload.content,
          dialogTitle: shareTitle,
        })
        return 'shared'
      } catch {
        // Fall through to clipboard
      }
    }

    // 4. Clipboard fallback
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(payload.content)
        return 'copied'
      } catch {
        return 'failed'
      }
    }
    return 'failed'
  }

  // Browser / Playwright path: Blob download
  if (typeof document !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    try {
      const blob = new Blob([payload.content], { type: payload.mime })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = payload.filename
      a.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      return 'downloaded'
    } catch {
      // Fall through to clipboard
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(payload.content)
      return 'copied'
    } catch {
      return 'failed'
    }
  }

  return 'failed'
}

/**
 * Legacy A1 volatile memory storage abstraction.
 * Stage A2 WebDAV & sync passphrase storage uses `createMobileVault()` in `vault-bridge.ts`
 * (Android Keystore AES-256-GCM with key allowlist, zero localStorage).
 */
export interface MobileSecureStorage {
  getSecret(key: string): Promise<string | null>
  setSecret(key: string, value: string): Promise<void>
  deleteSecret(key: string): Promise<void>
  hasSecret(key: string): Promise<boolean>
}

export function createMobileSecureStorage(): MobileSecureStorage {
  const volatileVault = new Map<string, string>()
  return {
    async getSecret(key: string): Promise<string | null> {
      return volatileVault.get(key) ?? null
    },
    async setSecret(key: string, value: string): Promise<void> {
      volatileVault.set(key, value)
    },
    async deleteSecret(key: string): Promise<void> {
      volatileVault.delete(key)
    },
    async hasSecret(key: string): Promise<boolean> {
      return volatileVault.has(key)
    },
  }
}

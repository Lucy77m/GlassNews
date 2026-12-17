import { Capacitor } from '@capacitor/core'
import { App } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { Share } from '@capacitor/share'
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
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (!meta) {
      meta = document.createElement('meta')
      meta.name = 'theme-color'
      document.head.appendChild(meta)
    }
    meta.content = bg
  }

  if (Capacitor.isNativePlatform()) {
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
  let disposed = false
  let removeHandle: (() => Promise<void>) | null = null

  void App.addListener('backButton', () => {
    if (onBack()) return
    const now = Date.now()
    if (now - lastBackAt < 2_000) {
      void App.exitApp()
      return
    }
    lastBackAt = now
    onExitHint?.()
  }).then((handle) => {
    if (disposed) {
      void handle.remove()
    } else {
      removeHandle = () => handle.remove()
    }
  })

  return () => {
    disposed = true
    if (removeHandle) {
      void removeHandle()
    }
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

const MAX_NATIVE_SHARE_TEXT_BYTES = 512 * 1024

/**
 * Export a text file (OPML / Backup v4 JSON) safely across Android WebView & desktop browsers:
 * - Native Capacitor: prefers Web Share Level 2 file attachment when supported,
 *   then Android Share Sheet text (<= 512 KB to avoid Binder TransactionTooLargeException),
 *   then clipboard fallback. Never relies on `<a download>` which silently fails in Android WebView.
 * - Web browser: standard Blob `<a download>` with clipboard fallback.
 */
export async function exportMobileTextFile(
  payload: MobileExportFilePayload,
): Promise<MobileExportOutcome> {
  const shareTitle = payload.title ?? payload.filename

  if (Capacitor.isNativePlatform()) {
    // 1. Web Share Level 2 file share (supported on modern Android System WebView)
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
        // Fall through to Capacitor Share or clipboard
      }
    }

    // 2. Native Android Share Sheet text (guarded against Binder IPC 1 MB limit)
    const byteLength =
      typeof TextEncoder !== 'undefined'
        ? new TextEncoder().encode(payload.content).byteLength
        : payload.content.length * 2
    if (byteLength <= MAX_NATIVE_SHARE_TEXT_BYTES) {
      try {
        await Share.share({
          title: shareTitle,
          text: payload.content,
          dialogTitle: shareTitle,
        })
        return 'shared'
      } catch {
        // Fall through to clipboard
      }
    }

    // 3. Clipboard fallback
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
 * Secure storage abstraction reserved for Stage A2+ (WebDAV / BYOK credentials).
 * Stage A1 strictly forbids writing any credentials to localStorage or plaintext SQLite:
 * this implementation keeps secrets strictly in volatile process memory only.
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

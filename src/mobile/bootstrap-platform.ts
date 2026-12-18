import { Capacitor } from '@capacitor/core'
import { createBrowserPlatformAdapter, setPlatformAdapter } from '@/platform'
import { getPaperPalette, getPaperTheme, type PaperThemeId } from '@/styles/palette'
import { htmlLangForLocale } from '@/i18n'
import { syncMobileStatusBar } from '@/mobile/native/device-bridge'
import type { MobileSettings } from '@/mobile/storage'

export type MobileRuntimeKind = 'capacitor-android' | 'mobile-web'

export function getMobileRuntimeKind(): MobileRuntimeKind {
  return Capacitor.isNativePlatform() ? 'capacitor-android' : 'mobile-web'
}

// Initialize the isolated mobile platform adapter before any store module evaluates.
setPlatformAdapter(
  createBrowserPlatformAdapter({
    runtime: 'mobile-web',
    storagePrefix: 'glassnews.mobile',
  }),
)

/**
 * Apply mobile paper theme, font scale, locale html[lang], and dark class (charcoal-ink only)
 * to documentElement and sync Android native StatusBar.
 */
export function resolveEffectiveMobilePaperTheme(settings: MobileSettings): PaperThemeId {
  if (
    settings.followSystemDark &&
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  ) {
    return 'charcoal-ink'
  }
  return settings.paperTheme
}

export function applyMobileAppearanceToDocument(settings: MobileSettings): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const effectiveThemeId = resolveEffectiveMobilePaperTheme(settings)
  const theme = getPaperTheme(effectiveThemeId)
  const palette = getPaperPalette(effectiveThemeId)

  root.dataset.paper = theme.id
  root.lang = htmlLangForLocale(settings.locale)
  root.classList.toggle('dark', theme.isDark)
  root.style.setProperty('--font-scale', String(settings.fontScale))
  root.style.setProperty('--canvas', palette.canvas)
  root.style.setProperty('--sheet', palette.sheet)
  root.style.setProperty('--ink', palette.ink)
  root.style.setProperty('--muted', palette.inkMuted)
  root.style.setProperty('--rule', palette.rule)
  root.style.setProperty('--rule-strong', palette.ruleStrong)

  void syncMobileStatusBar(theme.id)
}

/**
 * Subscribe to OS prefers-color-scheme changes when followSystemDark is enabled,
 * re-applying paper theme and native status bar live without restarting the app.
 */
export function subscribeMobileSystemDark(settings: MobileSettings): () => void {
  if (
    !settings.followSystemDark ||
    typeof window === 'undefined' ||
    typeof window.matchMedia !== 'function'
  ) {
    return () => {}
  }
  const mql = window.matchMedia('(prefers-color-scheme: dark)')
  const handleChange = () => {
    applyMobileAppearanceToDocument(settings)
  }
  if (typeof mql.addEventListener === 'function') {
    mql.addEventListener('change', handleChange)
    return () => mql.removeEventListener('change', handleChange)
  }
  // Legacy Safari/WebView fallback
  if (typeof mql.addListener === 'function') {
    mql.addListener(handleChange)
    return () => mql.removeListener(handleChange)
  }
  return () => {}
}

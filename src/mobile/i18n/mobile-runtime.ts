import type { Messages } from '@/i18n/locales/zh-CN'
import { formatRelativeTimeWith } from '@/i18n/relative-time-pure'
import type { UiLocale } from '@/i18n/types'
import { translateMobile, type MobileTranslateVars } from './mobile-i18n-loader'

/**
 * Mobile runtime locale slot. Mirrors the desktop `src/i18n/runtime.ts` API while resolving
 * through the mobile lazy locale loader so the first-screen bundle never pulls other locales.
 */
let runtimeLocale: UiLocale = 'zh-CN'

export function setRuntimeLocale(locale: UiLocale): void {
  runtimeLocale = locale
}

export function getRuntimeLocale(): UiLocale {
  return runtimeLocale
}

export function tr(key: keyof Messages, vars?: MobileTranslateVars): string {
  return translateMobile(runtimeLocale, key, vars)
}

export function formatRelativeTime(
  isoDate: string,
  locale: UiLocale = runtimeLocale,
  nowMs: number = Date.now(),
): string {
  return formatRelativeTimeWith(translateMobile, isoDate, locale, nowMs)
}

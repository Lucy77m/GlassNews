import type { Messages } from './locales/zh-CN'
import { zhCN } from './locales/zh-CN'
import { enUS } from './locales/en-US'
import { jaJP } from './locales/ja-JP'
import { koKR } from './locales/ko-KR'
import {
  isLanguagePreference,
  isUiLocale,
  LOCALE_HTML_LANG,
  resolveUiLocale,
  type LanguagePreference,
  type UiLocale,
} from './types'

export * from './types'
export type { I18nKey, Messages } from './locales/zh-CN'

export const MESSAGE_BUNDLES: Record<UiLocale, Messages> = {
  'zh-CN': zhCN,
  'en-US': enUS,
  'ja-JP': jaJP,
  'ko-KR': koKR,
}

export function getMessages(locale: UiLocale): Messages {
  return MESSAGE_BUNDLES[locale] ?? zhCN
}

export type TranslateVars = Record<string, string | number | undefined>

export function translate(locale: UiLocale, key: keyof Messages, vars?: TranslateVars): string {
  const bundle = getMessages(locale)
  const template = bundle[key] ?? zhCN[key] ?? key
  if (!vars) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = vars[name]
    return value === undefined ? match : String(value)
  })
}

export function detectSystemLocale(): string {
  try {
    // 使用 globalThis 弱类型访问，避免主进程/node 工程缺少 DOM 类型时报错。
    const nav = (globalThis as { navigator?: { language?: unknown } }).navigator
    if (nav && typeof nav.language === 'string' && nav.language) {
      return nav.language
    }
  } catch {
    // ignore
  }
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DateTimeFormat === 'function') {
      return Intl.DateTimeFormat().resolvedOptions().locale || ''
    }
  } catch {
    // ignore
  }
  return ''
}

export function resolveLocaleFromSettings(
  settings: { appearance?: { language?: unknown } } | null | undefined,
  systemLocale: string = detectSystemLocale(),
): UiLocale {
  const pref = settings?.appearance?.language
  return resolveUiLocale(isLanguagePreference(pref) ? pref : 'system', systemLocale)
}

export function htmlLangForLocale(locale: UiLocale): string {
  return LOCALE_HTML_LANG[locale]
}

export function formatRelativeTime(isoDate: string, locale: UiLocale, nowMs: number = Date.now()): string {
  const diffMs = nowMs - Date.parse(isoDate)
  if (!Number.isFinite(diffMs)) return translate(locale, 'common.retry')
  const minutes = Math.max(1, Math.round(diffMs / 60_000))
  if (minutes < 60) return translate(locale, 'time.minutesAgo', { n: minutes })
  const hours = Math.round(minutes / 60)
  if (hours < 24) return translate(locale, 'time.hoursAgo', { n: hours })
  const days = Math.round(hours / 24)
  if (days < 30) return translate(locale, 'time.daysAgo', { n: days })
  if (days < 365) return translate(locale, 'time.monthsAgo', { n: Math.round(days / 30) })
  return translate(locale, 'time.yearsAgo', { n: Math.round(days / 365) })
}

export const VIEW_I18N_KEYS = {
  realtime: 'nav.realtime',
  channels: 'nav.channels',
  github: 'nav.github',
  watchlist: 'nav.watchlist',
  ai_desk: 'nav.aiDesk',
} as const satisfies Record<string, keyof Messages>

export const SETTINGS_SECTION_I18N_KEYS = {
  appearance: 'section.appearance',
  reading: 'section.reading',
  byok: 'section.byok',
  sources: 'section.sources',
  automation: 'section.automation',
  agent: 'section.agent',
  shortcuts: 'section.shortcuts',
  diagnostics: 'section.diagnostics',
} as const satisfies Record<string, keyof Messages>

export { isUiLocale, isLanguagePreference, resolveUiLocale, LOCALE_HTML_LANG }
export type { LanguagePreference, UiLocale }

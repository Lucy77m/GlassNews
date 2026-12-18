import type { Messages } from '@/i18n/locales/zh-CN'
import { zhCN } from '@/i18n/locales/zh-CN'
import type { UiLocale } from '@/i18n/types'

export type MobileTranslateVars = Record<string, string | number | undefined>

type DynamicLocale = Exclude<UiLocale, 'zh-CN'>

const mobileMessageCache = new Map<UiLocale, Messages>([['zh-CN', zhCN]])
const pendingLoads = new Map<UiLocale, Promise<void>>()

const DYNAMIC_LOCALE_LOADERS: Record<DynamicLocale, () => Promise<Messages>> = {
  'en-US': () => import('@/i18n/locales/en-US').then((mod) => mod.enUS),
  'ja-JP': () => import('@/i18n/locales/ja-JP').then((mod) => mod.jaJP),
  'ko-KR': () => import('@/i18n/locales/ko-KR').then((mod) => mod.koKR),
}

/**
 * Stage A4 W6 — mobile cold-start i18n loader.
 * Only `zh-CN` is statically bundled with the first screen; the other three locales are
 * loaded on demand via dynamic `import()` and cached for the rest of the session.
 */
export function isMobileLocaleLoaded(locale: UiLocale): boolean {
  return mobileMessageCache.has(locale)
}

export async function ensureMobileLocale(locale: UiLocale): Promise<void> {
  if (mobileMessageCache.has(locale) || locale === 'zh-CN') return
  const existing = pendingLoads.get(locale)
  if (existing) return existing
  const load = DYNAMIC_LOCALE_LOADERS[locale]()
    .then((bundle) => {
      mobileMessageCache.set(locale, bundle)
    })
    .finally(() => {
      pendingLoads.delete(locale)
    })
  pendingLoads.set(locale, load)
  return load
}

export function getMobileMessages(locale: UiLocale): Messages {
  return mobileMessageCache.get(locale) ?? zhCN
}

export function translateMobile(
  locale: UiLocale,
  key: keyof Messages,
  vars?: MobileTranslateVars,
): string {
  const bundle = getMobileMessages(locale)
  const template = bundle[key] ?? zhCN[key] ?? key
  if (!vars) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = vars[name]
    return value === undefined ? match : String(value)
  })
}

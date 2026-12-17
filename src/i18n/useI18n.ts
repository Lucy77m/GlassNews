import { useCallback, useEffect } from 'react'
import { useSettings } from '@/settings/store'
import { setRuntimeLocale } from './runtime'
import {
  detectSystemLocale,
  formatRelativeTime as formatRelativeTimeForLocale,
  htmlLangForLocale,
  resolveUiLocale,
  translate,
  type I18nKey,
  type TranslateVars,
  type UiLocale,
} from './index'

export interface UseI18nResult {
  locale: UiLocale
  preference: ReturnType<typeof resolvePreference>
  t: (key: I18nKey, vars?: TranslateVars) => string
  formatRelativeTime: (isoDate: string, nowMs?: number) => string
  setDocumentLang: () => void
}

function resolvePreference(settings: { appearance?: { language?: unknown } } | null | undefined) {
  const raw = settings?.appearance?.language
  return raw === 'zh-CN' || raw === 'en-US' || raw === 'ja-JP' || raw === 'ko-KR' || raw === 'system'
    ? raw
    : 'system'
}

/**
 * 全局 i18n hook：从设置读取语言偏好，结合系统语言解析出实际 UiLocale；
 * 语言热切换时同步更新 <html lang>，并返回四语翻译函数与本地化相对时间格式器。
 * 返回的 t / formatRelativeTime / setDocumentLang 均为随 locale 稳定的引用。
 */
export function useI18n(): UseI18nResult {
  const { settings } = useSettings()
  const preference = resolvePreference(settings)
  const locale = resolveUiLocale(preference, detectSystemLocale())
  setRuntimeLocale(locale)
  useEffect(() => {
    if (typeof document !== 'undefined' && document.documentElement) {
      const lang = htmlLangForLocale(locale)
      if (document.documentElement.lang !== lang) document.documentElement.lang = lang
      if (document.documentElement.dataset.locale !== locale) document.documentElement.dataset.locale = locale
    }
  }, [locale])
  const t = useCallback((key: I18nKey, vars?: TranslateVars) => translate(locale, key, vars), [locale])
  const formatRelativeTime = useCallback(
    (isoDate: string, nowMs?: number) => formatRelativeTimeForLocale(isoDate, locale, nowMs),
    [locale],
  )
  const setDocumentLang = useCallback(() => {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = htmlLangForLocale(locale)
      document.documentElement.dataset.locale = locale
    }
  }, [locale])
  return { locale, preference, t, formatRelativeTime, setDocumentLang }
}

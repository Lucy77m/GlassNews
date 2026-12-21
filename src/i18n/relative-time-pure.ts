import type { I18nKey } from './locales/zh-CN'
import type { UiLocale } from './types'

export type RelativeTimeTranslate = (
  locale: UiLocale,
  key: I18nKey,
  vars?: Record<string, string | number | undefined>,
) => string

/** Pure relative-time formatter shared by desktop `translate` and mobile lazy i18n. */
export function formatRelativeTimeWith(
  translateFn: RelativeTimeTranslate,
  isoDate: string,
  locale: UiLocale,
  nowMs: number = Date.now(),
): string {
  const diffMs = nowMs - Date.parse(isoDate)
  if (!Number.isFinite(diffMs)) return translateFn(locale, 'common.retry')
  if (diffMs < 60_000) return translateFn(locale, 'time.justNow')
  const minutes = Math.max(1, Math.round(diffMs / 60_000))
  if (minutes < 60) return translateFn(locale, 'time.minutesAgo', { n: minutes })
  const hours = Math.round(minutes / 60)
  if (hours < 24) return translateFn(locale, 'time.hoursAgo', { n: hours })
  const days = Math.round(hours / 24)
  if (days < 30) return translateFn(locale, 'time.daysAgo', { n: days })
  if (days < 365) return translateFn(locale, 'time.monthsAgo', { n: Math.round(days / 30) })
  return translateFn(locale, 'time.yearsAgo', { n: Math.round(days / 365) })
}

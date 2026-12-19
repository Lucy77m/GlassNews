import type { I18nKey, TranslateVars } from '@/i18n'
import type { MobileSourceRow } from '@/mobile/storage'

export type MobileTranslateFn = (key: I18nKey, vars?: TranslateVars) => string

export function formatShortClock(iso: string | null | undefined): string {
  if (!iso) return ''
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return ''
  const d = new Date(ts)
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const min = String(d.getMinutes()).padStart(2, '0')
  return `${mm}-${dd} ${hh}:${min}`
}

/**
 * R17 Time Honesty formatter:
 * - published => "Published {time}"
 * - source_updated => "Updated {time}"
 * - unknown => NEVER prints "Published" / "报道于"; prints observed/fetched time or "Time unknown".
 */
export function formatHonestMobileTime(
  source: Pick<MobileSourceRow, 'time_basis' | 'published_at' | 'source_updated_at' | 'captured_at'>,
  t: MobileTranslateFn,
): string {
  if (source.time_basis === 'published' && source.published_at) {
    const formatted = formatShortClock(source.published_at)
    if (formatted) return t('mobile.hot.publishedAt', { time: formatted })
  }
  if (source.time_basis === 'source_updated' && source.source_updated_at) {
    const formatted = formatShortClock(source.source_updated_at)
    if (formatted) return t('mobile.hot.updatedAt', { time: formatted })
  }
  const observed = formatShortClock(source.captured_at)
  if (observed) return t('mobile.hot.observedAt', { time: observed })
  return t('mobile.hot.timeUnknown')
}

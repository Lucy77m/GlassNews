import type { FrontPageQuery } from '@/contracts/front-page'
import type { UseI18nResult } from '@/i18n/useI18n'
import { getBuiltInSubtags } from '@/lib/category-subtags'

export function frontPageFilterLabels(t: UseI18nResult['t'], { category, lifecycleFilter = 'all', regionFilter = 'all', unreadOnly, subfilter, includeBroadAi }: FrontPageQuery): string[] {
  const subfilterLabel = () => {
    if (!subfilter || subfilter === 'all') return subfilter
    if (!category || category === 'all') return subfilter
    try {
      return getBuiltInSubtags(category).find((item) => item.id === subfilter)?.label ?? subfilter
    } catch {
      return subfilter
    }
  }
  const activeFilterLabels: string[] = []
  if (lifecycleFilter !== 'all') {
    const label = lifecycleFilter === 'new'
      ? t('settings.newToTheList')
      : lifecycleFilter === 'surging'
        ? t('settings.soar')
        : t('pulse.crossPlatform')
    activeFilterLabels.push(`${t('pulse.hotspotStatusFilter')}：${label}`)
  }
  if (regionFilter !== 'all') {
    activeFilterLabels.push(`${t('pulse.regionFilter')}：${regionFilter === 'cn' ? t('channels.domestic') : t('channels.overseas')}`)
  }
  if (unreadOnly) activeFilterLabels.push(t('channels.viewOnlyUnread'))
  if (subfilter && subfilter !== 'all') activeFilterLabels.push(`${t('pulse.r17.filterSubfilter')}：${subfilterLabel()}`)
  if (includeBroadAi && category === 'ai') activeFilterLabels.push(t('pulse.r17.filterBroadAi'))
  return activeFilterLabels
}

/** Keep a normalized query so default filters are omitted from the IPC payload. */
export function frontPageRequest({ category, track, customScope, lifecycleFilter, regionFilter, unreadOnly, subfilter, includeBroadAi }: FrontPageQuery, readIdsKey: string): FrontPageQuery {
  const ids = readIdsKey ? readIdsKey.split('\n').filter(Boolean) : undefined
  return {
    category,
    track,
    ...(customScope ? { customScope } : {}),
    ...(lifecycleFilter !== 'all' ? { lifecycleFilter } : {}),
    ...(regionFilter !== 'all' ? { regionFilter } : {}),
    ...(unreadOnly ? { unreadOnly: true } : {}),
    ...(subfilter !== 'all' ? { subfilter } : {}),
    ...(includeBroadAi ? { includeBroadAi: true } : {}),
    ...(ids && ids.length ? { readTopicIds: ids } : {}),
  }
}

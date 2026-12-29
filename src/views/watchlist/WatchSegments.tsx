import { SegmentedControl } from '@/components/settings/controls/SegmentedControl'
import { useI18n } from '@/i18n/useI18n'
import { getProgressBridge } from '@/platform/progress-bridge'
import { watchGroupOf } from './watch-groups'
import type { WatchTab } from './WatchlistView'

/** 个人追踪轨不是独立的目标值，它是「关注与追踪」里的第二段。 */
export type WatchSegment = WatchTab | 'tracks'

export function WatchSegments({ value, onChange }: { value: WatchSegment; onChange?: (value: WatchSegment) => void }) {
  const { t } = useI18n()
  if (!onChange) return null
  const group = value === 'tracks' ? 'topics' : watchGroupOf(value)
  const options: Array<{ value: WatchSegment; label: string }> = group === 'topics'
    ? [{ value: 'topics', label: t('common.focusOnIssues') }, ...(getProgressBridge() ? [{ value: 'tracks' as const, label: t('r41.watch.tracks') }] : [])]
    : group === 'saved'
      ? [{ value: 'saved', label: t('common.collectArticles') }, { value: 'history', label: t('r23.history.subTabHistory') }]
      : group === 'highlights'
        ? [{ value: 'highlights', label: t('common.highlightExcerpt') }, { value: 'dossiers', label: t('dossier.tabLabel') }]
        : []
  if (options.length < 2) return null
  return <div data-watch-segments=""><SegmentedControl<WatchSegment> compact ariaLabel={t('r41.watch.switch')} value={value} options={options} onChange={onChange} /></div>
}

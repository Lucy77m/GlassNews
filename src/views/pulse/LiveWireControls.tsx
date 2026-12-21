import { CheckCheck, Filter } from 'lucide-react'
import type { TopicCluster } from '@/contracts/glassnews'
import { useI18n } from '@/i18n/useI18n'
import { cn } from '@/lib/utils'
import type { PulseLifecycleFilter } from './LiveWireRail'

export function LiveWireLifecycleControls({ lifecycleFilter, onLifecycleFilterChange, surgingAvailable }: {
  lifecycleFilter: PulseLifecycleFilter
  onLifecycleFilterChange: (value: PulseLifecycleFilter) => void
  surgingAvailable: boolean
}) {
  const { t } = useI18n()
  return (
      <>
      <div role="group" aria-label={t('pulse.hotspotStatusFilter')} className="mb-2 flex flex-wrap gap-1.5">
        {([
          ['all', t('common.all')],
          ['new', t('settings.newToTheList')],
          ['surging', t('settings.soar')],
          ['cross', t('pulse.crossPlatform')],
        ] as const).map(([value, label]) => {
          const locked = value === 'surging' && !surgingAvailable
          return (
          <button
            key={value}
            type="button"
            aria-pressed={lifecycleFilter === value}
            aria-disabled={locked || undefined}
            disabled={locked}
            title={locked ? t('pulse.surgingLockedHint') : undefined}
            onClick={() => { if (!locked) onLifecycleFilterChange(value) }}
            className={cn(
              'gn-meta cursor-pointer rounded-[var(--r-sm)] px-2 py-0.5 transition-colors',
              locked && 'cursor-not-allowed opacity-45',
              lifecycleFilter === value
                ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]',
            )}
          >
            {label}
          </button>
          )
        })}
      </div>
      {!surgingAvailable && (
        <p className="gn-meta mb-2 text-[var(--ink-subtle)]">{t('pulse.surgingLockedHint')}</p>
      )}
      </>
  )
}

export function LiveWireReadControls({
  hideUnverified, isClusterRead, onMarkAllRead, onToggleUnreadOnly, toggleHideUnverified, unreadOnly,
  unreadClusterCount, visibleClusters,
}: {
  hideUnverified: boolean
  isClusterRead?: (cluster: TopicCluster) => boolean
  onMarkAllRead?: (list: TopicCluster[]) => void
  onToggleUnreadOnly?: () => void
  toggleHideUnverified: () => void
  unreadOnly: boolean
  unreadClusterCount: number
  visibleClusters: TopicCluster[]
}) {
  const { t } = useI18n()
  if (!onToggleUnreadOnly && !onMarkAllRead) return null
  return (
      <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {onToggleUnreadOnly && (
            <button
              type="button"
              aria-pressed={unreadOnly}
              onClick={onToggleUnreadOnly}
              className={cn(
                'gn-meta cursor-pointer rounded-[var(--r-sm)] border px-2.5 py-1 transition-colors',
                unreadOnly
                  ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                  : 'border-[var(--rule)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
              )}
            >{t('channels.viewOnlyUnread')}{unreadClusterCount > 0 ? ` (${unreadClusterCount})` : ''}
            </button>
          )}
          <button
            type="button"
            aria-pressed={hideUnverified}
            onClick={toggleHideUnverified}
            className={cn(
              'gn-meta cursor-pointer rounded-[var(--r-sm)] border px-2 py-1 transition-colors',
              hideUnverified
                ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                : 'border-[var(--rule)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
            )}
          >{t('r18.rumor.hideUnverified')}</button>
        </div>
        {onMarkAllRead && (
          <button
            type="button"
            disabled={!visibleClusters.some(cluster => !isClusterRead?.(cluster))}
            onClick={() => onMarkAllRead(visibleClusters)}
            className="gn-meta inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-sm)] px-2 py-1 text-[var(--ink-muted)] hover:bg-[var(--surface-tint)] hover:text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <CheckCheck size={13} aria-hidden />{t('channels.allMarkedAsRead')}</button>
        )}
      </div>
  )
}

export function LiveWireRegionControls({ regionFilter, onRegionChange }: {
  regionFilter: 'all' | 'cn' | 'en'
  onRegionChange: (region: 'all' | 'cn' | 'en') => void
}) {
  const { t } = useI18n()
  return (
    <div role="group" aria-label={t('pulse.regionFilter')} className="mb-2 flex gap-2">
      {(['all', 'cn', 'en'] as const).map((region, i) => (
        <button key={region} type="button" aria-pressed={regionFilter === region}
          className={cn('gn-meta cursor-pointer rounded-[var(--r-sm)] px-3 py-1',
            regionFilter === region ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'text-[var(--ink-muted)]')}
          onClick={() => onRegionChange(region)}>{[t('common.all'), t('channels.domestic'), t('channels.overseas')][i]}</button>
      ))}
    </div>
  )
}

export function LiveWireRuleNotice({ mutedKeywords, boostKeywords, mutedCount, onOpenSourcesSettings }: {
  mutedKeywords: string[]
  boostKeywords: string[]
  mutedCount: number
  onOpenSourcesSettings: () => void
}) {
  const { t } = useI18n()
  if (!mutedKeywords.length && !boostKeywords.length && !mutedCount) return null
  return (
    <button type="button" onClick={onOpenSourcesSettings}
      className="gn-meta mb-2 flex items-center gap-2 px-2 text-[var(--ink-muted)] hover:text-[var(--accent)]">
      <Filter size={13} aria-hidden />
      {mutedCount ? t('pulse.blocked') + mutedCount + t('pulse.strip') : t('pulse.blockWords') + mutedKeywords.length}
      {boostKeywords.length > 0 && t('pulse.wordsOfConcern') + boostKeywords.length}
    </button>
  )
}

export function LiveWireEmptyNotice({ syncing, unreadOnly }: { syncing?: boolean; unreadOnly: boolean }) {
  const { t } = useI18n()
  return (
    <p className="gn-caption p-4 text-center text-[var(--ink-muted)]">
      {syncing ? t('pulse.obtainingRealTimeHotSpots') : unreadOnly ? t('pulse.allHaveBeenReadUnder') : t('pulse.thereAreCurrentlyNoHot')}
    </p>
  )
}

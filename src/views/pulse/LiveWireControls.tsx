import { CheckCheck, Filter } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { FilterChip } from '@/components/common/FilterChip'
import type { TopicCluster } from '@/contracts/glassnews'
import { useI18n } from '@/i18n/useI18n'

export function LiveWireUnreadChip({ unreadOnly, unreadCount, onToggle }: {
  unreadOnly: boolean
  unreadCount: number
  onToggle: () => void
}) {
  const { t } = useI18n()
  return <FilterChip pressed={unreadOnly} onClick={onToggle}>{t('r31.pulse.unreadOnly')}{unreadCount > 0 ? ` (${unreadCount})` : ''}</FilterChip>
}

export function LiveWireMarkAllRead({ visibleClusters, isClusterRead, onMarkAllRead }: {
  visibleClusters: TopicCluster[]
  isClusterRead?: (cluster: TopicCluster) => boolean
  onMarkAllRead: (list: TopicCluster[]) => void
}) {
  const { t } = useI18n()
  return (
    <EditorialButton variant="ghost" className="ml-auto" icon={<CheckCheck size={14} />}
      disabled={!visibleClusters.some((cluster) => !isClusterRead?.(cluster))}
      onClick={() => onMarkAllRead(visibleClusters)}>{t('r31.pulse.markAllRead')}</EditorialButton>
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
    <EditorialButton type="button" onClick={onOpenSourcesSettings}
      variant="plain" className="gn-meta flex min-h-6 min-w-0 items-center gap-2 text-left text-[var(--ink-muted)] hover:text-[var(--ink)]">
      <Filter size={14} className="shrink-0" aria-hidden />
      <span className="min-w-0">
        {mutedCount ? t('pulse.blocked') + mutedCount + t('pulse.strip') : t('pulse.blockWords') + mutedKeywords.length}
        {boostKeywords.length > 0 && t('pulse.wordsOfConcern') + boostKeywords.length}
      </span>
    </EditorialButton>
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

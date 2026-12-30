import { EditorialButton } from '@/components/common/EditorialButton'
import type { TopicCluster } from '@/contracts/glassnews'
import type { TopicProgress } from '@/contracts/progress'
import { useI18n } from '@/i18n/useI18n'
import { getClusterCategoryTheme } from '@/lib/cluster-metrics'
import { displaySourceName } from '@/lib/format'

/** One topic of a day. Stories no longer loaded have no category here, so the row shows none instead of guessing. */
export function ProgressTopicRow({ topic, cluster, pressed, disabled, time, hourOnly, onSelect }: {
  topic: TopicProgress
  cluster?: TopicCluster
  pressed: boolean
  disabled: boolean
  time: string
  /** The day is already the heading above. */
  hourOnly: boolean
  onSelect: () => void
}) {
  const { t, locale } = useI18n()
  const category = cluster && getClusterCategoryTheme(cluster)
  const at = new Date(topic.latestAt)
  const hour = hourOnly && Number.isFinite(at.getTime())
    ? new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(at) : time
  return (
    <EditorialButton variant="plain" className="gn-progress-row rounded-none" data-cat={category?.id}
      aria-pressed={pressed} disabled={disabled} onClick={onSelect}>
      <span className="gn-ui font-medium text-[var(--ink)]">{topic.headline}</span>
      <time dateTime={topic.latestAt} title={time} className="gn-meta whitespace-nowrap tabular-nums text-[var(--ink-subtle)]">{hour}</time>
      {cluster && category && <span className="gn-facts gn-meta">
        <strong className="font-semibold text-[var(--gn-k)]">{category.label}</strong>
        {cluster.sources[0] && <span>{displaySourceName(cluster.sources[0])}</span>}
        <span>{t('pulse.reportCount', { count: cluster.sources.length })}</span>
      </span>}
    </EditorialButton>
  )
}

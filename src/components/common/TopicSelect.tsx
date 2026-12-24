import type { ReactNode } from 'react'
import type { TopicCluster } from '@/contracts/glassnews'
import { useI18n } from '@/i18n/useI18n'

export function TopicSelect({ clusters, cluster, onSelect, action }: {
  clusters: TopicCluster[]
  cluster: TopicCluster
  onSelect: (id: string) => void
  /** Shown at the end of the same row. */
  action?: ReactNode
}) {
  const { t } = useI18n()
  const topics = clusters.some((topic) => topic.id === cluster.id) ? clusters : [cluster, ...clusters]
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <label className="gn-meta flex min-w-0 flex-1 items-center gap-2 text-[var(--ink-muted)]">
        <span className="shrink-0">{t('common.currentResearchAndJudgmentIssues')}</span>
        <select value={cluster.id} onChange={(event) => onSelect(event.target.value)}
          className="h-8 min-w-0 max-w-[24rem] flex-1 truncate rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--sheet)] px-2 text-[var(--ink)]">
          {topics.map((topic) => <option key={topic.id} value={topic.id}>{topic.headline}</option>)}
        </select>
      </label>
      {action}
    </div>
  )
}

import { ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'
import type { TopicCluster } from '@/contracts/glassnews'
import { useI18n } from '@/i18n/useI18n'

export function TopicSelect({ clusters, cluster, onSelect, action, headline }: {
  clusters: TopicCluster[]
  cluster: TopicCluster
  onSelect: (id: string) => void
  /** Shown at the end of the same row. */
  action?: ReactNode
  headline?: boolean
}) {
  const { t } = useI18n()
  const topics = clusters.some((topic) => topic.id === cluster.id) ? clusters : [cluster, ...clusters]
  if (headline) return (
    <label className="gn-focus-frame relative flex min-w-0 items-center gap-2 rounded-[var(--r-sm)] border-b border-[var(--rule)] py-2">
      <strong className="gn-lead min-w-0 flex-1 text-[var(--ink)]">{cluster.headline}</strong>
      <ChevronDown size={16} aria-hidden />
      <select aria-label={t('common.currentResearchAndJudgmentIssues')} value={cluster.id}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
        onChange={(event) => onSelect(event.target.value)}>
        {topics.map((topic) => <option key={topic.id} value={topic.id}>{topic.headline}</option>)}
      </select>
    </label>
  )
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

import type { TopicCluster } from '@/contracts/glassnews'

export function TopicSelect({ clusters, cluster, onSelect }: {
  clusters: TopicCluster[]
  cluster: TopicCluster
  onSelect: (id: string) => void
}) {
  const topics = clusters.some((topic) => topic.id === cluster.id) ? clusters : [cluster, ...clusters]
  return (
    <label className="gn-meta mb-3 flex min-w-0 items-center gap-2 text-[var(--ink-muted)]">
      <span className="shrink-0">当前研判议题</span>
      <select value={cluster.id} onChange={(event) => onSelect(event.target.value)}
        className="h-8 min-w-0 max-w-[24rem] flex-1 truncate rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--sheet)] px-2 text-[var(--ink)]">
        {topics.map((topic) => <option key={topic.id} value={topic.id}>{topic.headline}</option>)}
      </select>
    </label>
  )
}

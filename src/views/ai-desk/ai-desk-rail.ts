import type { DebateSession, TopicCluster } from '@/contracts/glassnews'
import type { BackendSwarmRun } from '@/contracts/swarm'
import type { AiDeskTab } from '@/lib/workspace-filters'

/** The side column of the AI desk exists only when there is a result or a record to put beside it. */
export function aiDeskHasRail({ tab, clusters, cluster, debate, swarmRun, recordCount }: {
  tab: AiDeskTab
  clusters: readonly TopicCluster[]
  cluster: TopicCluster | null
  debate?: Pick<DebateSession, 'clusterId'>
  swarmRun: Pick<BackendSwarmRun, 'doc'> | null
  recordCount: number
}) {
  if (tab === 'ledger') return recordCount > 0
  if (!cluster) return false
  if (tab === 'swarm') return Boolean(swarmRun?.doc?.timeline.length)
  return clusters.length > 0 && debate?.clusterId === cluster.id
}

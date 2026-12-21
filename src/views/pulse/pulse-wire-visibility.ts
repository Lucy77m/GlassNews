import type { TopicCluster } from '@/contracts/glassnews'
import { isUnverifiedRumorText } from '@/core/rumor-pure'

export function isWireUnverifiedRumor(cluster: TopicCluster): boolean {
  return isUnverifiedRumorText(cluster.headline, cluster.neutralSummary ?? '')
}

export function filterPulseWireTopics(clusters: TopicCluster[], hiddenIds: readonly string[] | undefined, hideUnverified: boolean): TopicCluster[] {
  if (!hiddenIds?.length && !hideUnverified) return clusters
  const hidden = new Set(hiddenIds)
  return clusters.filter((cluster) => !hidden.has(cluster.id) && (!hideUnverified || !isWireUnverifiedRumor(cluster)))
}

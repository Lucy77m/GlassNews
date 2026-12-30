import { resolveBuiltInCategoryOrder } from '@/lib/category-preferences'
import { getClusterCategoryTheme } from '@/lib/cluster-metrics'
import type { TopicCategory, TopicCluster } from '@/contracts/glassnews'
import type { DesktopSettingsV1 } from '@/settings/schema'

export type DigestInput = {
  clusters: TopicCluster[]
  exclude: string[]
  navigation: DesktopSettingsV1['navigation']
}

export function digestGroups({ clusters, exclude, navigation }: DigestInput) {
  const seen = new Set(exclude)
  const groups = new Map<TopicCategory, TopicCluster[]>()
  for (const topic of clusters) {
    const id = getClusterCategoryTheme(topic).id
    if (id === 'hot' || seen.has(topic.id)) continue
    seen.add(topic.id)
    const items = groups.get(id) ?? []
    items.push(topic)
    items.sort((a, b) => b.heatIndex - a.heatIndex)
    if (items.length > 2) items.pop()
    groups.set(id, items)
  }
  return resolveBuiltInCategoryOrder(navigation).flatMap(id => {
    const items = groups.get(id)
    return items ? [{ id, items }] : []
  })
}

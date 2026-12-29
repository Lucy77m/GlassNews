import type { SourceItem } from '@/contracts/glassnews'
import type { TopicSpreadHop } from '@/contracts/lifecycle'
import { platformKeyOf } from '@/core/report-diff-pure'
import { displaySourceName } from '@/lib/format'

type SpreadNode = Pick<TopicSpreadHop, 'platformKey' | 'platform' | 'label' | 'title' | 'url' | 'sourceId' | 'bestRank'> & {
  sourceLabel?: string
  offsetMinutes?: number
}

/** Preserve backend chronology. Sources without an observation have no inferred time. */
export function spreadNodes(sources: readonly SourceItem[], hops: readonly TopicSpreadHop[]) {
  const byId = new Map(sources.map(source => [source.id, source]))
  const nodes = new Map<string, SpreadNode>()
  for (const hop of hops) {
    const source = byId.get(hop.sourceId)
    nodes.set(hop.platformKey, {
      ...hop, label: source ? displaySourceName(source) : hop.label,
      sourceLabel: source?.sourceLabel ?? (hop.platform === 'rss' ? hop.label : undefined),
    })
  }
  for (const source of sources) {
    const platformKey = platformKeyOf(source.platform, source.sourceLabel)
    if (nodes.has(platformKey)) continue
    nodes.set(platformKey, {
      platformKey, platform: source.platform, sourceId: source.id, title: source.title,
      url: source.url, sourceLabel: source.sourceLabel, label: displaySourceName(source),
      bestRank: source.bestRank ?? source.sourceRank,
    })
  }
  return [...nodes.values()]
}

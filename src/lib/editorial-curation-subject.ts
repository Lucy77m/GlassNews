import { extractCurationKeywords, getCurationSourceKeys } from '@/core/personal-curation-pure'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import { interestChoices } from './interests'

export type EditorialSourceChoice = { key: string; label?: string }
export type EditorialCurationTarget = {
  exclude?: { category: string; topicId: string }
  sources: EditorialSourceChoice[]
  keywords: string[]
  /** 只有实时热点提供「想多看 / 少看」。 */
  interests?: { entities: string[]; keywords: string[]; origin: string }
}

export type EditorialCurationContext = {
  names: ReadonlyMap<string, string>
  category?: string
  visibleTopics?: ReadonlySet<string>
  channelSource?: string
}

export function buildEditorialCurationTarget(
  context: EditorialCurationContext | undefined,
  title: string,
  sources: readonly SourceItem[],
  topicId?: string,
): EditorialCurationTarget | undefined {
  if (!context) return undefined
  const choices = new Map<string, EditorialSourceChoice>()
  for (const source of sources) {
    const keys = getCurationSourceKeys(source)
    for (const key of keys) {
      const label = context.names.get(key) ?? (keys.length === 1 ? source.sourceLabel : undefined)
      if (!choices.has(key)) choices.set(key, { key, label })
    }
  }
  const exclude = topicId && context.category && context.category !== 'all' &&
    context.visibleTopics?.has(topicId) ? { category: context.category, topicId } : undefined
  const keywords = extractCurationKeywords(title)
  const sourceChoices = [...choices.values()].filter(({ key }) => !context.channelSource || context.channelSource === key)
  return exclude || keywords.length || sourceChoices.length ? { exclude, sources: sourceChoices, keywords } : undefined
}

/** 偏好只影响实时热点的顺序，所以入口也只放在那里。 */
export function withInterestChoices(target: EditorialCurationTarget | undefined, topic: TopicCluster): EditorialCurationTarget | undefined {
  const { entities, keywords } = interestChoices(topic)
  if (!entities.length && !keywords.length && !target?.sources.length) return target
  return { ...(target ?? { sources: [], keywords: [] }), interests: { entities, keywords, origin: topic.headline } }
}

export function exactEditorialSourceMatches(source: SourceItem, clusters: readonly TopicCluster[]): SourceItem[] {
  if (!source.url || getCurationSourceKeys(source).length) return [source]
  // A local saved reader may lack provenance. Only recover it from an exact
  // stored source identity, never from a cleaned URL, its domain or a label.
  const exact = clusters.flatMap((cluster) => cluster.sources.filter((other) =>
    other.platform === source.platform && other.url === source.url && getCurationSourceKeys(other).length > 0))
  return exact.length ? exact : [source]
}

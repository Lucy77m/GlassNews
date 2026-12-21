import type {
  AiCircleTier,
  AiEntityTag,
  CapsuleStatus,
  PredictionCapsule,
  TopicCategory,
  TopicCluster,
  TopicDomainTheme,
} from '@/contracts/glassnews'
import { classifyAiCircle, normalizeAiCircleTier, resolveTopicAiCircle } from './ai-circle'
import { getDomainTheme } from './cluster-metrics'
import { tr } from '@/i18n/runtime'

export type ViewId = 'realtime' | 'channels' | 'github' | 'watchlist' | 'ai_desk'
export type AiDeskTab = 'debate' | 'ledger' | 'swarm'
export type CategoryFilter = TopicCategory
export type CustomCategoryKey = `custom:${string}`
export type ActiveCategoryKey = CategoryFilter | CustomCategoryKey

export function isCustomCategoryKey(category: ActiveCategoryKey): category is CustomCategoryKey {
  return category.startsWith('custom:')
}
export type DomainFilter = 'all' | TopicDomainTheme

export const CATEGORY_ORDER: CategoryFilter[] = [
  'all',
  'ai',
  'hot',
  'tech',
  'finance',
  'society',
  'culture',
  'sports',
]

export const CATEGORY_LABELS: Record<CategoryFilter, string> = {
  get all() { return tr('common.all') },
  get ai() { return tr('settings.aiCircle') },
  get hot() { return tr('settings.comprehensiveHotList') },
  get tech() { return tr('settings.technologyAndDigital') },
  get finance() { return tr('settings.financialNews') },
  get society() { return tr('settings.societyAndPeopleSLivelihood') },
  get culture() { return tr('settings.entertainmentAndCommunity') },
  get sports() { return tr('settings.physicalEducation') },
}

export const DOMAIN_LABELS: Record<DomainFilter, string> = {
  get all() { return tr('common.allAreas') },
  get ai() { return tr('common.aiModel') },
  get finance() { return tr('common.industrialChainFinance') },
  get governance() { return tr('common.productsAndGovernance') },
  get creator() { return tr('common.creatorEcosystem') },
}

export function normalizeViewId(raw: unknown): ViewId {
  if (raw === 'realtime' || raw === 'channels' || raw === 'github' || raw === 'watchlist' || raw === 'ai_desk') {
    return raw
  }
  if (raw === 'pulse') return 'realtime'
  if (raw === 'debate' || raw === 'swarm' || raw === 'ledger') return 'ai_desk'
  return 'realtime'
}

export function resolveLegacyAiDeskTab(raw: unknown): AiDeskTab {
  if (raw === 'ledger') return 'ledger'
  if (raw === 'swarm') return 'swarm'
  return 'debate'
}

export function normalizeCategoryFilter(raw: unknown): CategoryFilter {
  if (
    raw === 'all' ||
    raw === 'ai' ||
    raw === 'hot' ||
    raw === 'tech' ||
    raw === 'finance' ||
    raw === 'society' ||
    raw === 'sports' ||
    raw === 'culture'
  ) {
    return raw
  }
  if (raw === 'governance') return 'society'
  if (raw === 'creator') return 'culture'
  return 'all'
}

export function resolveClusterCategory(cluster: TopicCluster): Exclude<TopicCategory, 'all'> {
  if (
    cluster.category === 'ai' ||
    cluster.category === 'hot' ||
    cluster.category === 'tech' ||
    cluster.category === 'finance' ||
    cluster.category === 'society' ||
    cluster.category === 'sports' ||
    cluster.category === 'culture'
  ) {
    return cluster.category
  }
  const domain = cluster.domainTheme ?? getDomainTheme(cluster).id
  if (domain === 'ai') return 'tech'
  if (domain === 'finance') return 'finance'
  if (domain === 'governance') return 'society'
  if (domain === 'creator') return 'culture'
  return 'hot'
}

export function resolveClusterAiTags(cluster: TopicCluster): AiEntityTag[] {
  const tags = new Set<AiEntityTag>(cluster.aiTags ?? [])
  for (const src of cluster.sources) {
    for (const tag of src.aiTags ?? []) {
      tags.add(tag)
    }
  }
  if (tags.size === 0) {
    const text = `${cluster.headline} ${cluster.neutralSummary} ${cluster.sources.map((s) => s.title).join(' ')}`
    const detected = classifyAiCircle({ title: text, category: cluster.category })
    for (const tag of detected.aiTags) {
      tags.add(tag)
    }
  }
  return Array.from(tags)
}

/** R29：专题 AI 圈三层分级（优先使用落库分级，旧对象按同一分类器回退）。 */
export function resolveClusterAiCircleTier(cluster: TopicCluster): AiCircleTier {
  const stored = normalizeAiCircleTier(cluster.aiCircleTier)
  if (stored) return stored === 'none' && cluster.category === 'ai' ? 'core' : stored
  if (cluster.category === 'ai') return 'core'
  const resolved = resolveTopicAiCircle({
    headline: cluster.headline,
    summary: cluster.neutralSummary,
    category: cluster.category,
    sources: cluster.sources,
  })
  if (resolved.tier !== 'none') return resolved.tier
  return cluster.isAiRelated ? 'core' : 'none'
}

export function isClusterAiCircle(
  cluster: TopicCluster,
  options: { includeBroad?: boolean } = {},
): boolean {
  const tier = resolveClusterAiCircleTier(cluster)
  return tier === 'core' || (tier === 'broad' && options.includeBroad === true)
}

export function filterClustersByCategory(
  clusters: TopicCluster[],
  categoryFilter: CategoryFilter,
  options: { includeBroad?: boolean } = {},
): TopicCluster[] {
  if (categoryFilter === 'all') return clusters
  if (categoryFilter === 'ai') {
    return clusters.filter((cluster) => isClusterAiCircle(cluster, options))
  }
  return clusters.filter((c) => resolveClusterCategory(c) === categoryFilter)
}

export function countBroadAiClusters(clusters: TopicCluster[]): number {
  return clusters.reduce(
    (count, cluster) => count + (resolveClusterAiCircleTier(cluster) === 'broad' ? 1 : 0),
    0,
  )
}

export function filterAiClustersBySubtag(
  clusters: TopicCluster[],
  subtag: 'all' | AiEntityTag,
): TopicCluster[] {
  if (subtag === 'all') return clusters
  return clusters.filter((c) => new Set(resolveClusterAiTags(c)).has(subtag))
}

export function filterCapsulesByCategory(
  capsules: PredictionCapsule[],
  clusters: TopicCluster[],
  categoryFilter: CategoryFilter,
  options: { includeBroad?: boolean } = {},
): PredictionCapsule[] {
  if (categoryFilter === 'all') return capsules
  const matchingClusterIds = new Set(
    filterClustersByCategory(clusters, categoryFilter, options).map((c) => c.id),
  )
  return capsules.filter((cap) => matchingClusterIds.has(cap.clusterId))
}

export function applyKeywordFilterToClustersClient(
  clusters: TopicCluster[],
  mutedKeywords: string[],
  boostKeywords: string[],
): { visible: TopicCluster[]; mutedCount: number } {
  const muted = mutedKeywords.map((k) => k.trim().toLowerCase()).filter(Boolean)
  const boost = boostKeywords.map((k) => k.trim().toLowerCase()).filter(Boolean)

  if (muted.length === 0 && boost.length === 0) {
    return { visible: clusters, mutedCount: 0 }
  }

  let mutedCount = 0
  const boostedList: TopicCluster[] = []
  const normalList: TopicCluster[] = []

  for (const cluster of clusters) {
    const haystack = [
      cluster.headline,
      cluster.neutralSummary,
      ...cluster.tags,
      ...cluster.sources.map((s) => `${s.title} ${s.excerpt}`),
    ]
      .join(' ')
      .toLowerCase()

    if (muted.length > 0 && muted.some((kw) => haystack.includes(kw))) {
      mutedCount += 1
      continue
    }

    const isBoosted = boost.length > 0 && boost.some((kw) => haystack.includes(kw))
    if (isBoosted) {
      boostedList.push({ ...cluster, boosted: true })
    } else if (cluster.boosted) {
      normalList.push({ ...cluster, boosted: false })
    } else {
      normalList.push(cluster)
    }
  }

  return { visible: [...boostedList, ...normalList], mutedCount }
}

export type VerificationPayload = {
  status: Exclude<CapsuleStatus, 'pending'>
  verificationNote: string
  evidenceUrls: string[]
  missedVariables?: string[]
}

export function filterClustersByDomain(
  clusters: TopicCluster[],
  domainFilter: DomainFilter,
): TopicCluster[] {
  if (domainFilter === 'all') return clusters
  return clusters.filter((c) => getDomainTheme(c).id === domainFilter)
}

export function filterCapsulesByDomain(
  capsules: PredictionCapsule[],
  clusters: TopicCluster[],
  domainFilter: DomainFilter,
): PredictionCapsule[] {
  if (domainFilter === 'all') return capsules
  const matchingClusterIds = new Set(
    filterClustersByDomain(clusters, domainFilter).map((c) => c.id),
  )
  return capsules.filter((cap) => matchingClusterIds.has(cap.clusterId))
}

export function applyCapsuleVerification(
  capsules: PredictionCapsule[],
  id: string,
  payload: VerificationPayload,
): PredictionCapsule[] {
  return capsules.map((item) => {
    if (item.id !== id) return item
    return {
      ...item,
      status: payload.status,
      verifiedAt: new Date().toISOString(),
      snoozedUntil: undefined,
      verificationNote: payload.verificationNote,
      evidenceUrls: payload.evidenceUrls.length > 0 ? payload.evidenceUrls : undefined,
      missedVariables:
        payload.missedVariables && payload.missedVariables.length > 0
          ? payload.missedVariables
          : undefined,
    }
  })
}

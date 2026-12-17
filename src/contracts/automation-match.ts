import type { AutomationRuleConditions } from './automation'
import type { TopicCluster } from './glassnews'

function clusterText(cluster: TopicCluster): string {
  return [
    cluster.headline,
    cluster.neutralSummary,
    ...cluster.tags,
    ...cluster.sources.map((source) => `${source.title} ${source.excerpt} ${source.sourceLabel ?? ''}`),
  ]
    .join(' ')
    .toLowerCase()
}

function clusterPlatformKeys(cluster: TopicCluster): string[] {
  const keys = new Set<string>()
  for (const source of cluster.sources) {
    keys.add(source.platform)
    if (source.platform === 'rss' && source.sourceLabel) keys.add(`rss:${source.sourceLabel}`)
  }
  return [...keys]
}

function conditionChecks(conditions: AutomationRuleConditions, cluster: TopicCluster, text: string): boolean[] {
  const checks: boolean[] = []
  const keywords = conditions.keywords.map((word) => word.trim().toLowerCase()).filter(Boolean)
  if (keywords.length > 0) checks.push(keywords.some((word) => text.includes(word)))
  const platforms = conditions.platforms.map((item) => item.trim().toLowerCase()).filter(Boolean)
  if (platforms.length > 0) {
    const clusterPlatforms = clusterPlatformKeys(cluster).map((item) => item.toLowerCase())
    checks.push(platforms.some((platform) =>
      clusterPlatforms.some((key) => key === platform || key.startsWith(`${platform}:`) || key.includes(platform))))
  }
  if (conditions.categories.length > 0) {
    const tags = new Set(cluster.tags.map((tag) => tag.toLowerCase()))
    const matched = conditions.categories.some((category) => {
      if (cluster.category === category) return true
      if (category === 'ai') return Boolean(cluster.isAiRelated || cluster.category === 'ai' || tags.has('ai'))
      return tags.has(category)
    })
    checks.push(matched)
  }
  if (typeof conditions.minHeatIndex === 'number' && Number.isFinite(conditions.minHeatIndex)) {
    checks.push(cluster.heatIndex >= conditions.minHeatIndex)
  }
  if (typeof conditions.minPlatformCount === 'number' && Number.isFinite(conditions.minPlatformCount)) {
    const platformCount = cluster.platformCount ?? clusterPlatformKeys(cluster).length
    checks.push(platformCount >= conditions.minPlatformCount)
  }
  if (typeof conditions.minTempGap === 'number' && Number.isFinite(conditions.minTempGap)) {
    checks.push(cluster.temperatureGapScore >= conditions.minTempGap)
  }
  if (conditions.lifecycleStates.length > 0) {
    const badges = new Set(cluster.lifecycleBadges ?? [])
    checks.push(conditions.lifecycleStates.some((state) => badges.has(state)))
  }
  return checks
}

export function matchRuleConditions(conditions: AutomationRuleConditions, cluster: TopicCluster): boolean {
  const text = clusterText(cluster)
  const exclude = conditions.excludeKeywords.map((word) => word.trim().toLowerCase()).filter(Boolean)
  if (exclude.some((word) => text.includes(word))) return false
  const checks = conditionChecks(conditions, cluster, text)
  if (checks.length === 0) return false
  return conditions.matchMode === 'any' ? checks.some(Boolean) : checks.every(Boolean)
}


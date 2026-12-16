import type { DatabaseSync } from 'node:sqlite'
import type {
  AutomationRule,
  AutomationRuleActions,
  AutomationRuleConditions,
  WebhookDigestItem,
} from '../../src/contracts/automation'
import { emptyRuleActions, emptyRuleConditions } from '../../src/contracts/automation'
import type { SourceItem, TopicCluster } from '../../src/contracts/glassnews'
import type { SavedArticleItem } from '../../src/contracts/workspace'
import { getDatabase, type DbRow } from './database'

export { BUILTIN_RULE_TEMPLATES, createRuleFromTemplate } from '../../src/contracts/automation-templates'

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
    const badges = cluster.lifecycleBadges ?? []
    checks.push(conditions.lifecycleStates.some((state) => badges.includes(state)))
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

export interface RuleEvaluationOptions {
  db?: DatabaseSync
  nowMs?: number
  maxOfflineArticles?: number
}

export interface RuleWebhookHit {
  ruleId: string
  ruleName: string
  channelIds: string[]
  topicId: string
  title: string
  summary: string
  items: WebhookDigestItem[]
  dedupeBase: string
}

export interface RuleEvaluationResult {
  newMatchCount: number
  matchedRuleIds: string[]
  matchedTopicIds: string[]
  promotedToSidebarRuleIds: string[]
  pinBoostTopicIds: string[]
  mutedTopicIds: string[]
  autoBookmarkTopicIds: string[]
  autoOfflineUrls: string[]
  desktopNotifications: Array<{ ruleId: string; topicId: string; title: string; body: string }>
  webhookHits: RuleWebhookHit[]
}

function toDigestItems(cluster: TopicCluster): WebhookDigestItem[] {
  return cluster.sources.slice(0, 6).map((source) => ({
    title: source.title,
    url: source.url,
    sourceLabel: source.sourceLabel ?? source.platform,
    summary: source.excerpt?.slice(0, 200),
    heatIndex: source.engagementScore,
  }))
}

function appendAutoBookmarks(db: DatabaseSync, clusters: TopicCluster[], nowIso: string): void {
  if (clusters.length === 0) return
  try {
    const row = db.prepare('SELECT payload FROM workspace_state WHERE id = 1').get() as DbRow | undefined
    const payload = row && typeof row.payload === 'string'
      ? JSON.parse(row.payload) as Record<string, unknown>
      : {}
    const saved: SavedArticleItem[] = Array.isArray(payload.savedArticles)
      ? [...(payload.savedArticles as SavedArticleItem[])]
      : []
    const knownUrls = new Set(saved.map((item) => item.url))
    let changed = false
    for (const cluster of clusters) {
      const source: SourceItem | undefined = cluster.sources[0]
      if (!source || knownUrls.has(source.url)) continue
      saved.unshift({
        id: source.id,
        url: source.url,
        title: source.title,
        excerpt: source.excerpt,
        platform: source.platform,
        sourceLabel: source.sourceLabel,
        publishedAt: source.publishedAt,
        savedAt: nowIso,
        clusterId: cluster.id,
      })
      knownUrls.add(source.url)
      changed = true
    }
    if (!changed) return
    payload.savedArticles = saved
    db.prepare('INSERT OR REPLACE INTO workspace_state(id, payload, updated_at) VALUES (1, ?, ?)')
      .run(JSON.stringify(payload), nowIso)
  } catch {
    // 工作台载荷异常时不影响规则主流程
  }
}

export function evaluateAutomationRules(
  clusters: TopicCluster[],
  rules: AutomationRule[],
  options: RuleEvaluationOptions = {},
): RuleEvaluationResult {
  const db = options.db ?? getDatabase()
  const nowMs = options.nowMs ?? Date.now()
  const nowIso = new Date(nowMs).toISOString()
  const maxOffline = Math.max(0, Math.min(3, options.maxOfflineArticles ?? 3))
  const result: RuleEvaluationResult = {
    newMatchCount: 0,
    matchedRuleIds: [],
    matchedTopicIds: [],
    promotedToSidebarRuleIds: [],
    pinBoostTopicIds: [],
    mutedTopicIds: [],
    autoBookmarkTopicIds: [],
    autoOfflineUrls: [],
    desktopNotifications: [],
    webhookHits: [],
  }
  const clusterById = new Map(clusters.map((cluster) => [cluster.id, cluster]))
  const offlineCandidates: string[] = []
  const bookmarkClusters: TopicCluster[] = []
  const insertMatch = db.prepare(
    'INSERT OR IGNORE INTO rule_matches (rule_id, entity_kind, entity_id, matched_at, actions_json) VALUES (?, ?, ?, ?, ?)',
  )
  const findMatch = db.prepare(
    "SELECT 1 FROM rule_matches WHERE rule_id = ? AND entity_kind = 'topic' AND entity_id = ? LIMIT 1",
  )

  for (const rule of rules) {
    if (!rule?.enabled) continue
    const actions = rule.actions ?? emptyRuleActions()
    const matchedForRule: TopicCluster[] = []
    for (const cluster of clusters) {
      if (!matchRuleConditions(rule.conditions ?? emptyRuleConditions(), cluster)) continue
      matchedForRule.push(cluster)
      if (!result.matchedTopicIds.includes(cluster.id)) result.matchedTopicIds.push(cluster.id)
      const existing = findMatch.get(rule.id, cluster.id)
      if (existing) continue
      const actionLabels = (Object.entries(actions) as Array<[keyof AutomationRuleActions, unknown]>)
        .filter(([, value]) => (Array.isArray(value) ? value.length > 0 : value === true))
        .map(([key]) => key)
      insertMatch.run(rule.id, 'topic', cluster.id, nowIso, JSON.stringify(actionLabels))
      result.newMatchCount += 1

      if (actions.pinBoost) result.pinBoostTopicIds.push(cluster.id)
      if (actions.mute) result.mutedTopicIds.push(cluster.id)
      if (actions.autoBookmark) {
        result.autoBookmarkTopicIds.push(cluster.id)
        bookmarkClusters.push(cluster)
      }
      if (actions.autoOfflineCache) {
        const leadUrl = cluster.sources[0]?.url
        if (leadUrl && /^https?:\/\//i.test(leadUrl) && !offlineCandidates.includes(leadUrl)) {
          offlineCandidates.push(leadUrl)
        }
      }
      if (actions.desktopNotify) {
        result.desktopNotifications.push({
          ruleId: rule.id,
          topicId: cluster.id,
          title: `规则命中 · ${rule.name}`,
          body: cluster.headline,
        })
      }
      if (actions.webhookChannelIds.length > 0) {
        result.webhookHits.push({
          ruleId: rule.id,
          ruleName: rule.name,
          channelIds: [...actions.webhookChannelIds],
          topicId: cluster.id,
          title: cluster.headline,
          summary: cluster.neutralSummary,
          items: toDigestItems(cluster),
          dedupeBase: `rule:${rule.id}:${cluster.id}`,
        })
      }
    }
    if (matchedForRule.length > 0) {
      result.matchedRuleIds.push(rule.id)
      if (actions.routeToChannel || actions.promotedToSidebar) result.promotedToSidebarRuleIds.push(rule.id)
    }
  }

  result.pinBoostTopicIds = Array.from(new Set(result.pinBoostTopicIds))
  result.mutedTopicIds = Array.from(new Set(result.mutedTopicIds))
  result.autoBookmarkTopicIds = Array.from(new Set(result.autoBookmarkTopicIds))
  result.autoOfflineUrls = offlineCandidates.slice(0, maxOffline)
  if (bookmarkClusters.length > 0) {
    appendAutoBookmarks(db, bookmarkClusters.filter((cluster) => clusterById.has(cluster.id)), nowIso)
  }
  return result
}

export function queryRuleChannelTopics(
  ruleId: string,
  options: { rules: AutomationRule[]; clusters: TopicCluster[] },
): TopicCluster[] {
  const rule = options.rules.find((item) => item.id === ruleId && item.enabled)
  if (!rule) return []
  const muted = new Set(
    options.rules
      .filter((item) => item.enabled && item.actions?.mute)
      .flatMap((item) => options.clusters.filter((cluster) => matchRuleConditions(item.conditions, cluster)).map((cluster) => cluster.id)),
  )
  return options.clusters
    .filter((cluster) => matchRuleConditions(rule.conditions, cluster))
    .map((cluster) => (muted.has(cluster.id) ? { ...cluster, muted: true } : cluster))
}

export interface RuleMatchSummary {
  ruleId: string
  count: number
  lastMatchedAt?: string
}

export function listRuleMatches(db: DatabaseSync = getDatabase(), limit = 100): Array<{
  ruleId: string
  entityKind: string
  entityId: string
  matchedAt: string
  actions: string[]
}> {
  const rows = db.prepare(
    `SELECT rule_id, entity_kind, entity_id, matched_at, actions_json FROM rule_matches
     ORDER BY matched_at DESC LIMIT ?`,
  ).all(Math.max(1, Math.min(500, Math.round(limit)))) as DbRow[]
  return rows.map((row) => {
    let actions: string[] = []
    try {
      const parsed = JSON.parse(String(row.actions_json ?? '[]')) as unknown
      if (Array.isArray(parsed)) actions = parsed.filter((item): item is string => typeof item === 'string')
    } catch {
      actions = []
    }
    return {
      ruleId: String(row.rule_id),
      entityKind: String(row.entity_kind),
      entityId: String(row.entity_id),
      matchedAt: String(row.matched_at),
      actions,
    }
  })
}

export function summarizeRuleMatches(db: DatabaseSync = getDatabase()): RuleMatchSummary[] {
  const rows = db.prepare(
    `SELECT rule_id, COUNT(*) AS cnt, MAX(matched_at) AS last_at FROM rule_matches GROUP BY rule_id`,
  ).all() as DbRow[]
  return rows.map((row) => ({
    ruleId: String(row.rule_id),
    count: Number(row.cnt ?? 0),
    ...(row.last_at ? { lastMatchedAt: String(row.last_at) } : {}),
  }))
}

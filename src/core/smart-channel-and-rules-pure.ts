/**
 * Pure TS shared core (Mobile Stage A4):
 * - Smart channel matcher (include/exclude keywords, categories, platforms, min heat, rumor filter)
 * - Local If-Then rule evaluator reusing the desktop AutomationRule conditions shape
 *   (quiet hours across midnight, cooldown, daily limit, dedupe key `(rule_id, entity_key)`)
 *
 * Zero Node / Electron / DOM / linkedom / Buffer dependencies.
 */
import type { AutomationRuleActions, AutomationRuleConditions } from '../contracts/automation'
import { matchRuleConditions } from '../contracts/automation-match'
import type { LifecycleBadge } from '../contracts/lifecycle'
import type { SourceItem, TopicCategory, TopicCluster } from '../contracts/glassnews'

/* ------------------------------------------------------------------ */
/* Smart channels                                                      */
/* ------------------------------------------------------------------ */

export type SmartChannelRumorFilter = 'any' | 'exclude_unverified' | 'only_unverified'

export interface SmartChannelRuleInput {
  includeKeywords?: readonly string[]
  excludeKeywords?: readonly string[]
  categories?: readonly string[]
  platforms?: readonly string[]
  minHeatIndex?: number
  rumorFilter?: SmartChannelRumorFilter
}

export interface SmartChannelCandidateSource {
  platform?: string
  sourceLabel?: string
  title?: string
  excerpt?: string
}

export interface SmartChannelCandidate {
  id?: string
  headline: string
  neutralSummary?: string
  tags?: readonly string[]
  category?: string
  isAiRelated?: boolean
  heatIndex?: number
  platforms?: readonly string[]
  sources?: readonly SmartChannelCandidateSource[]
  /** R18 topic rumor effective state (`none` | `unverified` | `confirmed` | `debunked` | `disputed` | `market_signal`). */
  rumorState?: string | null
}

function normalizeTokens(values: unknown): string[] {
  if (!Array.isArray(values)) return []
  const seen = new Set<string>()
  for (const raw of values) {
    if (typeof raw !== 'string') continue
    const token = raw.trim().toLowerCase()
    if (token) seen.add(token)
  }
  return Array.from(seen)
}

export function normalizeSmartChannelRumorFilter(value: unknown): SmartChannelRumorFilter {
  return value === 'exclude_unverified' || value === 'only_unverified' ? value : 'any'
}

export function isUnverifiedRumorState(state: unknown): boolean {
  return typeof state === 'string' && state.trim().toLowerCase() === 'unverified'
}

function smartChannelCandidateText(candidate: SmartChannelCandidate): string {
  const parts: string[] = [candidate.headline ?? '', candidate.neutralSummary ?? '', ...(candidate.tags ?? [])]
  for (const source of candidate.sources ?? []) {
    parts.push(source.title ?? '', source.excerpt ?? '', source.sourceLabel ?? '')
  }
  return parts.join(' ').toLowerCase()
}

function smartChannelPlatformKeys(candidate: SmartChannelCandidate): string[] {
  const keys = new Set<string>()
  for (const raw of candidate.platforms ?? []) {
    const key = raw.trim().toLowerCase()
    if (key) keys.add(key)
  }
  for (const source of candidate.sources ?? []) {
    const platform = (source.platform ?? '').trim().toLowerCase()
    const label = (source.sourceLabel ?? '').trim().toLowerCase()
    if (platform) keys.add(platform)
    if (platform === 'rss' && label) keys.add(`rss:${label}`)
    if (label) keys.add(label)
  }
  return Array.from(keys)
}

function smartChannelMatchesCategory(candidate: SmartChannelCandidate, token: string): boolean {
  const category = (candidate.category ?? '').trim().toLowerCase()
  if (category && category === token) return true
  if (token === 'ai' && (candidate.isAiRelated === true || category === 'ai')) return true
  const tags = (candidate.tags ?? []).map((tag) => String(tag).trim().toLowerCase())
  return tags.includes(token)
}

/**
 * Evaluates a smart channel rule against a candidate topic.
 * Constraints are ANDed across groups and ORed inside each group; empty groups are unconstrained.
 */
export function matchSmartChannel(rule: SmartChannelRuleInput, candidate: SmartChannelCandidate): boolean {
  const text = smartChannelCandidateText(candidate)
  const exclude = normalizeTokens(rule.excludeKeywords)
  if (exclude.some((word) => text.includes(word))) return false

  const include = normalizeTokens(rule.includeKeywords)
  if (include.length > 0 && !include.some((word) => text.includes(word))) return false

  const categories = normalizeTokens(rule.categories)
  if (categories.length > 0 && !categories.some((token) => smartChannelMatchesCategory(candidate, token))) {
    return false
  }

  const platforms = normalizeTokens(rule.platforms)
  if (platforms.length > 0) {
    const keys = smartChannelPlatformKeys(candidate)
    const platformMatched = platforms.some((token) =>
      keys.some((key) => key === token || key.startsWith(`${token}:`) || key.includes(token)),
    )
    if (!platformMatched) return false
  }

  const minHeat = Number(rule.minHeatIndex ?? 0)
  if (Number.isFinite(minHeat) && minHeat > 0) {
    const heat = Number(candidate.heatIndex ?? 0)
    if (!Number.isFinite(heat) || heat < minHeat) return false
  }

  const rumorFilter = normalizeSmartChannelRumorFilter(rule.rumorFilter)
  if (rumorFilter === 'exclude_unverified' && isUnverifiedRumorState(candidate.rumorState)) return false
  if (rumorFilter === 'only_unverified' && !isUnverifiedRumorState(candidate.rumorState)) return false

  return true
}

export function filterSmartChannelCandidates<T extends SmartChannelCandidate>(
  rule: SmartChannelRuleInput,
  candidates: readonly T[],
): T[] {
  return candidates.filter((candidate) => matchSmartChannel(rule, candidate))
}

/* ------------------------------------------------------------------ */
/* Local If-Then rules                                                 */
/* ------------------------------------------------------------------ */

export interface LocalAutomationRule {
  id: string
  name: string
  enabled: boolean
  templateId?: string | null
  conditions: AutomationRuleConditions
  actions: AutomationRuleActions
  quietHoursStart?: string | null
  quietHoursEnd?: string | null
  cooldownMinutes?: number
  dailyLimit?: number
  createdAt?: string
  updatedAt?: string
}

export interface RuleClusterSource {
  platform?: string
  sourceLabel?: string
  title?: string
  excerpt?: string
}

export interface RuleClusterInput {
  id?: string
  headline: string
  neutralSummary?: string
  tags?: readonly string[]
  category?: string
  isAiRelated?: boolean
  heatIndex?: number
  platformCount?: number
  temperatureGapScore?: number
  lifecycleBadges?: readonly string[]
  sources?: readonly RuleClusterSource[]
}

export interface RuleMatchHistoryEntry {
  rule_id: string
  entity_key: string
  matched_at: string
}

export type RuleEvaluationBlockReason =
  | 'disabled'
  | 'conditions'
  | 'quiet_hours'
  | 'duplicate'
  | 'cooldown'
  | 'daily_limit'

export interface RuleEvaluationResult {
  ruleId: string
  matched: boolean
  blockedBy?: RuleEvaluationBlockReason
  entityKey: string
  dedupeKey: string
  matchedAt: string
  actionNames: string[]
  webhookChannelIds: string[]
}

export interface EvaluateAutomationRuleOptions {
  now?: Date | string | number
  entityKey?: string
  history?: readonly RuleMatchHistoryEntry[]
  quietHoursStart?: string | null
  quietHoursEnd?: string | null
}

const ACTION_FLAG_NAMES = [
  'routeToChannel',
  'promotedToSidebar',
  'pinBoost',
  'mute',
  'autoBookmark',
  'autoOfflineCache',
  'desktopNotify',
] as const satisfies ReadonlyArray<keyof AutomationRuleActions>

export function collectRuleActionNames(actions: AutomationRuleActions | null | undefined): string[] {
  if (!actions) return []
  const names: string[] = []
  for (const flag of ACTION_FLAG_NAMES) {
    if (actions[flag] === true) names.push(flag)
  }
  return names
}

export function collectRuleWebhookChannelIds(actions: AutomationRuleActions | null | undefined): string[] {
  if (!actions || !Array.isArray(actions.webhookChannelIds)) return []
  const ids = new Set<string>()
  for (const raw of actions.webhookChannelIds) {
    if (typeof raw !== 'string') continue
    const id = raw.trim()
    if (id) ids.add(id)
  }
  return Array.from(ids)
}

/** Parses `HH:MM` into minutes since local midnight, or null when invalid. */
export function parseClockMinutes(value: unknown): number | null {
  if (typeof value !== 'string') return null
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(value.trim())
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2])
}

/** Pure minute-of-day quiet-window check supporting ranges that cross midnight. */
export function isWithinQuietHoursRange(nowMinutes: number, startMinutes: number, endMinutes: number): boolean {
  if (!Number.isFinite(nowMinutes) || !Number.isFinite(startMinutes) || !Number.isFinite(endMinutes)) return false
  const now = ((Math.floor(nowMinutes) % 1440) + 1440) % 1440
  const start = ((Math.floor(startMinutes) % 1440) + 1440) % 1440
  const end = ((Math.floor(endMinutes) % 1440) + 1440) % 1440
  if (start === end) return false
  if (start < end) return now >= start && now < end
  // Cross-midnight window (e.g. 23:00 -> 07:00)
  return now >= start || now < end
}

function toValidDate(value: Date | string | number | null | undefined): Date | null {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? new Date(value.getTime()) : null
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null
    const date = new Date(value)
    return Number.isFinite(date.getTime()) ? date : null
  }
  if (typeof value === 'string' && value.trim()) {
    const date = new Date(value)
    return Number.isFinite(date.getTime()) ? date : null
  }
  return null
}

/** Local calendar-day key `YYYY-MM-DD` used by the daily limit counter. */
export function localDayKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function isQuietHoursActive(
  start: unknown,
  end: unknown,
  now: Date | string | number = new Date(),
): boolean {
  const startMinutes = parseClockMinutes(start)
  const endMinutes = parseClockMinutes(end)
  if (startMinutes === null || endMinutes === null) return false
  const date = toValidDate(now)
  if (!date) return false
  return isWithinQuietHoursRange(date.getHours() * 60 + date.getMinutes(), startMinutes, endMinutes)
}

/** Stable per-entity dedupe key; defaults to cluster id, falling back to normalized headline. */
export function deriveRuleEntityKey(cluster: RuleClusterInput): string {
  const id = typeof cluster.id === 'string' ? cluster.id.trim() : ''
  if (id) return id.slice(0, 160)
  const headline = typeof cluster.headline === 'string' ? cluster.headline.trim().toLowerCase().replace(/\s+/g, ' ') : ''
  return headline ? `headline:${headline.slice(0, 150)}` : 'unknown'
}

function adaptRuleCluster(cluster: RuleClusterInput): TopicCluster {
  const headSources: SourceItem[] = (cluster.sources ?? []).map((source, index) => ({
    id: `${cluster.id ?? 'cluster'}-s${index}`,
    platform: (source.platform ?? 'manual') as SourceItem['platform'],
    region: 'cn',
    title: source.title ?? '',
    excerpt: source.excerpt ?? '',
    url: '',
    publishedAt: '',
    engagementScore: 0,
    sentiment: 'neutral',
    ...(source.sourceLabel ? { sourceLabel: source.sourceLabel } : {}),
  }))
  return {
    id: cluster.id ?? 'cluster',
    headline: cluster.headline ?? '',
    neutralSummary: cluster.neutralSummary ?? '',
    tags: Array.isArray(cluster.tags) ? [...cluster.tags] : [],
    heatIndex: Number.isFinite(cluster.heatIndex) ? Number(cluster.heatIndex) : 0,
    temperatureGapScore: Number.isFinite(cluster.temperatureGapScore) ? Number(cluster.temperatureGapScore) : 0,
    temperatureGapLabel: '',
    sparkline24h: [],
    cnStances: [],
    enStances: [],
    sources: headSources,
    hasDebate: false,
    hasSwarm: false,
    updatedAt: '',
    ...(cluster.category ? { category: cluster.category as Exclude<TopicCategory, 'all'> } : {}),
    ...(cluster.isAiRelated !== undefined ? { isAiRelated: cluster.isAiRelated } : {}),
    ...(cluster.platformCount !== undefined ? { platformCount: cluster.platformCount } : {}),
    ...(cluster.lifecycleBadges
      ? { lifecycleBadges: cluster.lifecycleBadges as LifecycleBadge[] }
      : {}),
  }
}

/** Reuses the desktop-compatible AutomationRule conditions matcher unchanged. */
export function matchLocalAutomationRuleConditions(
  conditions: AutomationRuleConditions,
  cluster: RuleClusterInput,
): boolean {
  return matchRuleConditions(conditions, adaptRuleCluster(cluster))
}

/**
 * Evaluates one local If-Then rule deterministically.
 * Order: enabled -> conditions -> dedupe `(rule_id, entity_key)` -> quiet hours -> cooldown -> daily limit.
 */
export function evaluateAutomationRule(
  rule: LocalAutomationRule,
  cluster: RuleClusterInput,
  options: EvaluateAutomationRuleOptions = {},
): RuleEvaluationResult {
  const now = toValidDate(options.now ?? Date.now()) ?? new Date()
  const matchedAt = now.toISOString()
  const entityKey =
    typeof options.entityKey === 'string' && options.entityKey.trim()
      ? options.entityKey.trim().slice(0, 200)
      : deriveRuleEntityKey(cluster)
  const dedupeKey = `${rule.id}:${entityKey}`
  const base = { ruleId: rule.id, entityKey, dedupeKey, matchedAt }

  if (!rule.enabled) {
    return { ...base, matched: false, blockedBy: 'disabled', actionNames: [], webhookChannelIds: [] }
  }

  if (!matchLocalAutomationRuleConditions(rule.conditions, cluster)) {
    return { ...base, matched: false, blockedBy: 'conditions', actionNames: [], webhookChannelIds: [] }
  }

  const history = (options.history ?? []).filter(
    (entry) => entry && entry.rule_id === rule.id && typeof entry.matched_at === 'string',
  )

  if (history.some((entry) => entry.entity_key === entityKey)) {
    return { ...base, matched: false, blockedBy: 'duplicate', actionNames: [], webhookChannelIds: [] }
  }

  const quietStart =
    (typeof rule.quietHoursStart === 'string' && rule.quietHoursStart.trim()) ||
    (typeof options.quietHoursStart === 'string' && options.quietHoursStart.trim()) ||
    ''
  const quietEnd =
    (typeof rule.quietHoursEnd === 'string' && rule.quietHoursEnd.trim()) ||
    (typeof options.quietHoursEnd === 'string' && options.quietHoursEnd.trim()) ||
    ''
  if (isQuietHoursActive(quietStart, quietEnd, now)) {
    return { ...base, matched: false, blockedBy: 'quiet_hours', actionNames: [], webhookChannelIds: [] }
  }

  const nowMs = now.getTime()
  const cooldownMinutes = Number(rule.cooldownMinutes ?? 0)
  if (Number.isFinite(cooldownMinutes) && cooldownMinutes > 0) {
    const cooldownMs = cooldownMinutes * 60_000
    const coolingDown = history.some((entry) => {
      const matchedMs = Date.parse(entry.matched_at)
      return Number.isFinite(matchedMs) && matchedMs <= nowMs && nowMs - matchedMs < cooldownMs
    })
    if (coolingDown) {
      return { ...base, matched: false, blockedBy: 'cooldown', actionNames: [], webhookChannelIds: [] }
    }
  }

  const dailyLimitRaw = Number(rule.dailyLimit ?? 0)
  const dailyLimit = Number.isFinite(dailyLimitRaw) ? Math.floor(dailyLimitRaw) : 0
  if (dailyLimit > 0) {
    const todayKey = localDayKey(now)
    let todayCount = 0
    for (const entry of history) {
      const matched = toValidDate(entry.matched_at)
      if (matched && localDayKey(matched) === todayKey) todayCount += 1
    }
    if (todayCount >= dailyLimit) {
      return { ...base, matched: false, blockedBy: 'daily_limit', actionNames: [], webhookChannelIds: [] }
    }
  }

  return {
    ...base,
    matched: true,
    actionNames: collectRuleActionNames(rule.actions),
    webhookChannelIds: collectRuleWebhookChannelIds(rule.actions),
  }
}

export interface EvaluateAutomationRulesOptions {
  now?: Date | string | number
  history?: readonly RuleMatchHistoryEntry[]
  quietHoursStart?: string | null
  quietHoursEnd?: string | null
}

export function evaluateAutomationRules(
  rules: readonly LocalAutomationRule[],
  cluster: RuleClusterInput,
  options: EvaluateAutomationRulesOptions = {},
): RuleEvaluationResult[] {
  return rules.map((rule) =>
    evaluateAutomationRule(rule, cluster, {
      now: options.now,
      history: options.history,
      quietHoursStart: options.quietHoursStart,
      quietHoursEnd: options.quietHoursEnd,
    }),
  )
}

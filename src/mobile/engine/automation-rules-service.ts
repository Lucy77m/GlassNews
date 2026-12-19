/**
 * Stage A4 — Local If-Then automation rules for GlassNews Mobile.
 * Zero-AI & local-first: rule evaluation reuses the shared pure evaluator, executes deterministic
 * local actions (bookmark/star, dossier capture, offline caching) and exports only non-secret
 * background probe configuration for the native API 26+ JobScheduler probe.
 */
import {
  assertSafePublicUrl,
  evaluateAutomationRule as evaluateSingleRule,
  normalizeArticleUrl,
  sha256Hex,
  type EvaluateAutomationRuleOptions,
  type FetchLike,
  type LocalAutomationRule,
  type RuleClusterInput,
  type RuleMatchHistoryEntry,
} from '@/core'
import type { AutomationRuleActions, AutomationRuleConditions, AutomationRuleTemplate } from '@/contracts/automation'
import { createRuleFromTemplate, BUILTIN_RULE_TEMPLATES } from '@/contracts/automation-templates'
import type { LifecycleBadge } from '@/contracts/lifecycle'
import type { TopicCategory } from '@/contracts/glassnews'
import { createMobileBgSyncBridge, type MobileBgSyncBridge } from '@/mobile/native/bg-sync-bridge'
import type {
  MobileBookmarkRow,
  MobileLocalAutomationRuleRow,
  MobileRepository,
  MobileSourceRow,
  MobileTopicRow,
  MobileTopicSourceRow,
} from '@/mobile/storage'
import { runMobileOfflinePack } from './offline-pack-service'

const VALID_CATEGORIES: ReadonlySet<string> = new Set(['ai', 'hot', 'tech', 'finance', 'society', 'culture', 'sports'])
const VALID_BADGES: ReadonlySet<string> = new Set(['new', 'surging', 'evergreen'])

export interface MobileAutomationRuleActions extends AutomationRuleActions {
  /** Mobile-only action: automatically append matched topics into a local dossier. */
  autoAddToDossier?: boolean
}

export interface MobileAutomationRule {
  id: string
  name: string
  enabled: boolean
  templateId: string | null
  conditions: AutomationRuleConditions
  actions: MobileAutomationRuleActions
  quietHoursStart: string
  quietHoursEnd: string
  cooldownMinutes: number
  dailyLimit: number
  createdAt: string
  updatedAt: string
}

export interface MobileAutomationRuleInput {
  id?: string
  name: string
  enabled?: boolean
  templateId?: string | null
  conditions?: Partial<AutomationRuleConditions>
  actions?: Partial<MobileAutomationRuleActions>
  quietHoursStart?: string
  quietHoursEnd?: string
  cooldownMinutes?: number
  dailyLimit?: number
}

export interface MobileAutomationRuleMatchLogView {
  id: number
  ruleId: string
  entityKey: string
  entityId: string
  matchedAt: string
  actions: string[]
}

export interface MobileRuleEvaluationSummary {
  evaluatedRules: number
  evaluatedTopics: number
  matched: number
  logged: number
  bookmarksCreated: number
  dossiersTouched: number
  offlineCached: number
  offlineSkipped: number
}

export interface MobileBackgroundSyncConfigRule {
  id: string
  name: string
  matchMode: 'all' | 'any'
  keywords: string[]
  excludeKeywords: string[]
  categories: string[]
  platforms: string[]
  minHeatIndex: number
  notify: boolean
}

export interface MobileBackgroundSyncConfig {
  version: 1
  generatedAt: string
  enabled: boolean
  intervalMinutes: number
  wifiOnly: boolean
  batteryNotLow: boolean
  notificationsEnabled: boolean
  quietHoursStart: string
  quietHoursEnd: string
  dailyNotificationCap: number
  rules: MobileBackgroundSyncConfigRule[]
  feeds: Array<{ url: string; title: string }>
}

export interface MobileBackgroundInboxItem {
  id?: string
  ruleId?: string
  title: string
  summary?: string
  url: string
  source?: string
  publishedAt?: string
  matchedAt?: string
}

export interface MobileBackgroundInboxConsumeResult {
  consumed: number
  insertedSources: number
  duplicateSources: number
  loggedMatches: number
  skipped: number
}

function newRuleId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function cleanStringArray(value: unknown, maxItems = 30, maxLen = 80): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of value) {
    if (typeof raw !== 'string') continue
    const clean = raw.trim().slice(0, maxLen)
    if (!clean) continue
    const key = clean.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(clean)
    if (out.length >= maxItems) break
  }
  return out
}

function cleanClock(value: unknown, fallback: string): string {
  if (typeof value === 'string') {
    const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(value.trim())
    if (match) return `${match[1]!.padStart(2, '0')}:${match[2]}`
  }
  return fallback
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, Math.round(n)))
}

function sanitizeConditions(raw: unknown): AutomationRuleConditions {
  const rec = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const categories = Array.isArray(rec.categories)
    ? Array.from(
        new Set(
          rec.categories
            .filter((c): c is string => typeof c === 'string')
            .map((c) => c.trim().toLowerCase())
            .filter((c) => VALID_CATEGORIES.has(c)),
        ),
      ).slice(0, 8) as Array<Exclude<TopicCategory, 'all'>>
    : []
  const lifecycleStates = Array.isArray(rec.lifecycleStates)
    ? Array.from(
        new Set(
          rec.lifecycleStates
            .filter((c): c is string => typeof c === 'string')
            .map((c) => c.trim().toLowerCase())
            .filter((c) => VALID_BADGES.has(c)),
        ),
      ).slice(0, 4) as LifecycleBadge[]
    : []
  const conditions: AutomationRuleConditions = {
    matchMode: rec.matchMode === 'any' ? 'any' : 'all',
    keywords: cleanStringArray(rec.keywords),
    excludeKeywords: cleanStringArray(rec.excludeKeywords),
    platforms: cleanStringArray(rec.platforms, 20, 40),
    categories,
    lifecycleStates,
  }
  if (Number.isFinite(Number(rec.minHeatIndex)) && Number(rec.minHeatIndex) > 0) {
    conditions.minHeatIndex = clampInt(rec.minHeatIndex, 0, 0, 100)
  }
  if (Number.isFinite(Number(rec.minPlatformCount)) && Number(rec.minPlatformCount) > 0) {
    conditions.minPlatformCount = clampInt(rec.minPlatformCount, 1, 1, 20)
  }
  if (Number.isFinite(Number(rec.minTempGap)) && Number(rec.minTempGap) > 0) {
    conditions.minTempGap = clampInt(rec.minTempGap, 1, 1, 100)
  }
  return conditions
}

function sanitizeActions(raw: unknown): MobileAutomationRuleActions {
  const rec = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  return {
    routeToChannel: rec.routeToChannel === true,
    promotedToSidebar: rec.promotedToSidebar === true,
    pinBoost: rec.pinBoost === true,
    mute: rec.mute === true,
    autoBookmark: rec.autoBookmark === true,
    autoOfflineCache: rec.autoOfflineCache === true,
    desktopNotify: rec.desktopNotify === true,
    webhookChannelIds: cleanStringArray(rec.webhookChannelIds, 10, 120),
    autoAddToDossier: rec.autoAddToDossier === true,
  }
}

function parseJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function parseJsonStringArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []
  } catch {
    return []
  }
}

function rowToRule(row: MobileLocalAutomationRuleRow): MobileAutomationRule {
  return {
    id: row.id,
    name: row.name,
    enabled: row.enabled === 1,
    templateId: row.template_id,
    conditions: sanitizeConditions(parseJsonObject(row.conditions_json)),
    actions: sanitizeActions(parseJsonObject(row.actions_json)),
    quietHoursStart: cleanClock(row.quiet_hours_start, ''),
    quietHoursEnd: cleanClock(row.quiet_hours_end, ''),
    cooldownMinutes: Number.isFinite(Number(row.cooldown_minutes)) ? Number(row.cooldown_minutes) : 0,
    dailyLimit: Number.isFinite(Number(row.daily_limit)) ? Number(row.daily_limit) : 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function mobileAutomationRuleToCoreRule(rule: MobileAutomationRule): LocalAutomationRule {
  return {
    id: rule.id,
    name: rule.name,
    enabled: rule.enabled,
    templateId: rule.templateId,
    conditions: rule.conditions,
    actions: rule.actions,
    quietHoursStart: rule.quietHoursStart || null,
    quietHoursEnd: rule.quietHoursEnd || null,
    cooldownMinutes: rule.cooldownMinutes,
    dailyLimit: rule.dailyLimit,
    createdAt: rule.createdAt,
    updatedAt: rule.updatedAt,
  }
}

export async function listMobileAutomationRules(repo: MobileRepository): Promise<MobileAutomationRule[]> {
  const rows = await repo.listLocalAutomationRules()
  return rows.map(rowToRule)
}

export async function getMobileAutomationRule(
  repo: MobileRepository,
  id: string,
): Promise<MobileAutomationRule | null> {
  const row = await repo.getLocalAutomationRule(id)
  return row ? rowToRule(row) : null
}

export async function saveMobileAutomationRule(
  repo: MobileRepository,
  input: MobileAutomationRuleInput,
  nowIso: string = new Date().toISOString(),
): Promise<{ ok: boolean; rule?: MobileAutomationRule; error?: string }> {
  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 100) : ''
  if (!name) return { ok: false, error: 'Automation rule name is required' }
  const id = typeof input.id === 'string' && input.id.trim() ? input.id.trim().slice(0, 120) : newRuleId('rule')
  const prior = input.id ? await repo.getLocalAutomationRule(id) : null
  const settings = await repo.getSettings()
  const row: MobileLocalAutomationRuleRow = {
    id,
    name,
    enabled: input.enabled === undefined ? (prior ? prior.enabled : 1) : input.enabled ? 1 : 0,
    template_id:
      input.templateId === undefined
        ? prior?.template_id ?? null
        : typeof input.templateId === 'string' && input.templateId.trim()
          ? input.templateId.trim().slice(0, 80)
          : null,
    conditions_json: JSON.stringify(sanitizeConditions(input.conditions ?? (prior ? parseJsonObject(prior.conditions_json) : {}))),
    actions_json: JSON.stringify(sanitizeActions(input.actions ?? (prior ? parseJsonObject(prior.actions_json) : {}))),
    quiet_hours_start: cleanClock(
      input.quietHoursStart ?? prior?.quiet_hours_start ?? settings.quietHoursStart,
      settings.quietHoursStart || '23:00',
    ),
    quiet_hours_end: cleanClock(
      input.quietHoursEnd ?? prior?.quiet_hours_end ?? settings.quietHoursEnd,
      settings.quietHoursEnd || '07:00',
    ),
    cooldown_minutes: clampInt(input.cooldownMinutes ?? prior?.cooldown_minutes ?? 0, 0, 0, 1440),
    daily_limit: clampInt(input.dailyLimit ?? prior?.daily_limit ?? settings.dailyNotificationCap ?? 0, 0, 0, 100),
    created_at: prior?.created_at ?? nowIso,
    updated_at: nowIso,
  }
  await repo.upsertLocalAutomationRule(row)
  await repo.clearTombstone('automation_rule', id)
  return { ok: true, rule: rowToRule(row) }
}

export function listMobileAutomationRuleTemplates(): AutomationRuleTemplate[] {
  return BUILTIN_RULE_TEMPLATES.map((template) => ({
    id: template.id,
    name: template.name,
    description: template.description,
    conditions: template.conditions,
    actions: template.actions,
  }))
}

export async function createMobileAutomationRuleFromTemplate(
  repo: MobileRepository,
  templateId: string,
  nowIso: string = new Date().toISOString(),
): Promise<{ ok: boolean; rule?: MobileAutomationRule; existed?: boolean; error?: string }> {
  const cleanTemplate = typeof templateId === 'string' ? templateId.trim() : ''
  const template = BUILTIN_RULE_TEMPLATES.find((t) => t.id === cleanTemplate)
  if (!template) return { ok: false, error: 'Unknown rule template' }
  const existingRows = await repo.listLocalAutomationRules()
  const existing = existingRows.find((r) => r.template_id === cleanTemplate)
  if (existing) return { ok: true, rule: rowToRule(existing), existed: true }
  const created = createRuleFromTemplate(cleanTemplate, nowIso)
  if (!created) return { ok: false, error: 'Unknown rule template' }
  let id = created.id
  if (existingRows.some((r) => r.id === id)) id = newRuleId(`rule-${cleanTemplate}`)
  const settings = await repo.getSettings()
  const saved = await saveMobileAutomationRule(
    repo,
    {
      id,
      name: created.name,
      enabled: true,
      templateId: cleanTemplate,
      conditions: created.conditions,
      actions: created.actions,
      quietHoursStart: settings.quietHoursStart,
      quietHoursEnd: settings.quietHoursEnd,
      cooldownMinutes: 0,
      dailyLimit: settings.dailyNotificationCap,
    },
    nowIso,
  )
  return { ...saved, existed: false }
}

export async function deleteMobileAutomationRule(
  repo: MobileRepository,
  id: string,
  nowIso: string = new Date().toISOString(),
): Promise<{ ok: boolean }> {
  const cleanId = typeof id === 'string' ? id.trim() : ''
  if (!cleanId) return { ok: false }
  const existing = await repo.getLocalAutomationRule(cleanId)
  if (!existing) return { ok: true }
  await repo.deleteLocalAutomationRule(cleanId)
  await repo.deleteRuleMatchLogsByRule(cleanId)
  const deviceId = await repo.getOrCreateDeviceId()
  await repo.recordTombstone({
    entity_kind: 'automation_rule',
    entity_id: cleanId,
    deleted_at: nowIso,
    device_id: deviceId,
  })
  return { ok: true }
}

export async function listMobileRuleMatchLogs(
  repo: MobileRepository,
  ruleId?: string,
  limit = 100,
): Promise<MobileAutomationRuleMatchLogView[]> {
  const rows = await repo.listRuleMatchLogs(ruleId)
  return rows.slice(0, Math.max(1, Math.min(500, Math.floor(limit || 100)))).map((row) => ({
    id: row.id,
    ruleId: row.rule_id,
    entityKey: row.entity_key,
    entityId: row.entity_id,
    matchedAt: row.matched_at,
    actions: parseJsonStringArray(row.actions_json),
  }))
}

async function ensureBookmarkForTopicSource(
  repo: MobileRepository,
  source: MobileSourceRow,
  topic: MobileTopicRow,
): Promise<boolean> {
  const existing = await repo.listBookmarks()
  if (existing.some((b) => b.normalized_url === source.normalized_url)) return false
  const row: MobileBookmarkRow = {
    item_key: source.normalized_url,
    url: source.url,
    normalized_url: source.normalized_url,
    title: source.title || topic.headline,
    platform: source.platform,
    topic_id: topic.id,
    excerpt: source.excerpt.slice(0, 400),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }
  await repo.upsertBookmark(row)
  await repo.clearTombstone('bookmark', row.item_key)
  return true
}

async function ensureTopicInAutoDossier(
  repo: MobileRepository,
  topic: MobileTopicRow,
  source: MobileSourceRow | null,
  nowIso: string,
): Promise<boolean> {
  const dossiers = await repo.listTopicDossiers()
  let dossier = dossiers.find((d) => d.id === 'dossier-auto-collect') ?? null
  if (!dossier) {
    dossier = {
      id: 'dossier-auto-collect',
      title: 'Auto collected',
      angle: '',
      status: 'inbox',
      target_platform: 'research',
      created_at: nowIso,
      updated_at: nowIso,
    }
    await repo.upsertTopicDossier(dossier)
    await repo.clearTombstone('dossier', dossier.id)
  }
  const items = await repo.listDossierItems(dossier.id)
  if (items.some((it) => it.entity_id === topic.id)) return false
  await repo.upsertDossierItem({
    id: newRuleId('di'),
    dossier_id: dossier.id,
    item_kind: 'topic',
    entity_id: topic.id,
    url: source?.url ?? null,
    title: topic.headline,
    excerpt: source?.excerpt ?? topic.neutral_summary,
    user_note: '',
    sort_order: items.length,
    added_at: nowIso,
  })
  return true
}

/**
 * Evaluate all enabled local rules against current topics (deterministic order, dedupe via logs)
 * and execute local actions. Called automatically at the end of sync, or manually from the UI.
 */
export async function evaluateMobileAutomationRulesAfterSync(
  repo: MobileRepository,
  options: {
    now?: Date
    fetchImpl?: FetchLike
    maxOfflinePerRun?: number
    maxTopics?: number
  } = {},
): Promise<MobileRuleEvaluationSummary> {
  const summary: MobileRuleEvaluationSummary = {
    evaluatedRules: 0,
    evaluatedTopics: 0,
    matched: 0,
    logged: 0,
    bookmarksCreated: 0,
    dossiersTouched: 0,
    offlineCached: 0,
    offlineSkipped: 0,
  }
  const now = options.now ?? new Date()
  const nowIso = now.toISOString()
  const rules = (await listMobileAutomationRules(repo)).filter((r) => r.enabled)
  summary.evaluatedRules = rules.length
  if (rules.length === 0) return summary

  const [settings, topics, links, sources, rumorStates, logs] = await Promise.all([
    repo.getSettings(),
    repo.listTopics(),
    repo.listTopicSources(),
    repo.listSources(),
    repo.listTopicRumorStates(),
    repo.listRuleMatchLogs(),
  ])
  const linksByTopic = new Map<string, MobileTopicSourceRow[]>()
  for (const link of links) {
    const list = linksByTopic.get(link.topic_id)
    if (list) list.push(link)
    else linksByTopic.set(link.topic_id, [link])
  }
  const sourcesById = new Map(sources.map((s) => [s.id, s]))
  const rumorByTopic = new Map(rumorStates.map((r) => [r.topic_id, r.effective_state]))
  const history: RuleMatchHistoryEntry[] = logs.map((log) => ({
    rule_id: log.rule_id,
    entity_key: log.entity_key,
    matched_at: log.matched_at,
  }))
  const coreRules = rules.map(mobileAutomationRuleToCoreRule)
  const maxTopics = Math.max(1, Math.min(500, Math.floor(options.maxTopics ?? 300)))
  const maxOffline = Math.max(0, Math.min(10, Math.floor(options.maxOfflinePerRun ?? 3)))
  let offlineAttempted = 0

  for (const topic of topics.slice(0, maxTopics)) {
    summary.evaluatedTopics += 1
    const topicLinks = linksByTopic.get(topic.id) ?? []
    const topicSources = topicLinks
      .map((l) => sourcesById.get(l.source_id))
      .filter((s): s is MobileSourceRow => Boolean(s))
    const cluster: RuleClusterInput = {
      id: topic.id,
      headline: topic.headline,
      neutralSummary: topic.neutral_summary,
      tags: parseJsonStringArray(topic.tags_json),
      category: topic.category,
      isAiRelated: topic.is_ai_related === 1,
      heatIndex: Number(topic.heat_index) || 0,
      platformCount: new Set(topicSources.map((s) => s.source_label || s.platform)).size,
      temperatureGapScore: Number(topic.temperature_gap_score) || 0,
      lifecycleBadges: [],
      sources: topicSources.map((s) => ({
        platform: s.platform,
        sourceLabel: s.source_label,
        title: s.title,
        excerpt: s.excerpt,
      })),
    }
    const evalOptions: EvaluateAutomationRuleOptions = {
      now,
      entityKey: topic.id,
      history,
      quietHoursStart: settings.quietHoursStart,
      quietHoursEnd: settings.quietHoursEnd,
    }

    for (let i = 0; i < coreRules.length; i += 1) {
      const coreRule = coreRules[i]!
      const rule = rules[i]!
      const result = evaluateSingleRule(coreRule, cluster, evalOptions)
      if (!result.matched) continue
      const actionsForLog = [...result.actionNames]
      if (rule.actions.autoAddToDossier) actionsForLog.push('autoAddToDossier')
      const inserted = await repo.insertRuleMatchLog({
        rule_id: rule.id,
        entity_key: result.entityKey,
        entity_id: topic.id,
        matched_at: result.matchedAt,
        actions_json: JSON.stringify(actionsForLog),
      })
      if (!inserted) continue
      summary.logged += 1
      summary.matched += 1
      history.push({ rule_id: rule.id, entity_key: result.entityKey, matched_at: result.matchedAt })

      const firstSource = topicSources[0] ?? null
      if (rule.actions.autoBookmark && firstSource) {
        if (await ensureBookmarkForTopicSource(repo, firstSource, topic)) summary.bookmarksCreated += 1
      }
      if ((rule.actions.autoAddToDossier || rule.actions.promotedToSidebar || rule.actions.pinBoost) && firstSource) {
        if (rule.actions.autoAddToDossier) {
          if (await ensureTopicInAutoDossier(repo, topic, firstSource, nowIso)) summary.dossiersTouched += 1
        }
      }
      if (rule.actions.autoOfflineCache && firstSource && offlineAttempted < maxOffline) {
        offlineAttempted += 1
        try {
          const packed = await runMobileOfflinePack(
            repo,
            [{ url: firstSource.url, title: topic.headline }],
            { fetchImpl: options.fetchImpl, concurrency: 1 },
          )
          summary.offlineCached += packed.cached
          summary.offlineSkipped += packed.skippedCached
        } catch {
          // Isolate single offline cache failures from rule evaluation
        }
      }
    }
  }
  return summary
}

// Local import avoided above: evaluation is routed through the shared pure core evaluator.
export async function buildMobileBackgroundSyncConfig(
  repo: MobileRepository,
  options: { now?: Date } = {},
): Promise<MobileBackgroundSyncConfig> {
  const now = options.now ?? new Date()
  const [settings, rules, feeds] = await Promise.all([
    repo.getSettings(),
    listMobileAutomationRules(repo),
    repo.listFeeds(),
  ])
  const configRules: MobileBackgroundSyncConfigRule[] = rules
    .filter((r) => r.enabled)
    .slice(0, 20)
    .map((rule) => ({
      id: rule.id,
      name: rule.name,
      matchMode: rule.conditions.matchMode,
      keywords: [...rule.conditions.keywords].slice(0, 20),
      excludeKeywords: [...rule.conditions.excludeKeywords].slice(0, 20),
      categories: [...rule.conditions.categories].slice(0, 8),
      platforms: [...rule.conditions.platforms].slice(0, 12),
      minHeatIndex: Number(rule.conditions.minHeatIndex ?? 0) || 0,
      notify: rule.actions.desktopNotify || rule.actions.routeToChannel,
    }))
  const configFeeds: Array<{ url: string; title: string }> = []
  for (const feed of feeds) {
    if (feed.enabled !== 1) continue
    if (configFeeds.length >= 12) break
    try {
      const safe = assertSafePublicUrl(feed.url)
      if (safe.protocol !== 'https:') continue
      configFeeds.push({ url: safe.toString(), title: feed.title || safe.hostname })
    } catch {
      // Skip unsafe feed URLs in native probe config
    }
  }
  return {
    version: 1,
    generatedAt: now.toISOString(),
    enabled: settings.backgroundSyncEnabled,
    intervalMinutes: clampInt(settings.backgroundSyncIntervalMinutes, 60, 15, 720),
    wifiOnly: settings.backgroundSyncWifiOnly,
    batteryNotLow: true,
    notificationsEnabled: settings.notificationsEnabled,
    quietHoursStart: cleanClock(settings.quietHoursStart, '23:00'),
    quietHoursEnd: cleanClock(settings.quietHoursEnd, '07:00'),
    dailyNotificationCap: clampInt(settings.dailyNotificationCap, 3, 1, 20),
    rules: configRules,
    feeds: configFeeds,
  }
}

export async function saveMobileBackgroundSyncConfig(
  repo: MobileRepository,
  options: { now?: Date; bridge?: MobileBgSyncBridge } = {},
): Promise<{ ok: boolean; config: MobileBackgroundSyncConfig; uploaded: boolean }> {
  const config = await buildMobileBackgroundSyncConfig(repo, { now: options.now })
  const bridge = options.bridge ?? createMobileBgSyncBridge()
  const uploaded = await bridge.saveConfig(JSON.stringify(config))
  return { ok: uploaded || bridge.backend === 'unavailable', config, uploaded }
}

function parsePublishedAt(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null
  const ms = Date.parse(raw)
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null
}

function parseInboxItems(rawJson: string): unknown[] {
  if (!rawJson || typeof rawJson !== 'string') return []
  try {
    const parsed = JSON.parse(rawJson)
    if (Array.isArray(parsed)) return parsed
    if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)) {
      return (parsed as { items: unknown[] }).items
    }
  } catch {
    // Ignore corrupt inbox
  }
  return []
}

/**
 * Consume background probe inbox items validated strictly on the JS side, inserting safe https
 * source rows and deduped rule match logs. Never trusts native-provided HTML or credentials.
 */
export async function consumeMobileBackgroundSyncInbox(
  repo: MobileRepository,
  options: { bridge?: MobileBgSyncBridge; rawItemsJson?: string; now?: Date } = {},
): Promise<MobileBackgroundInboxConsumeResult> {
  const result: MobileBackgroundInboxConsumeResult = {
    consumed: 0,
    insertedSources: 0,
    duplicateSources: 0,
    loggedMatches: 0,
    skipped: 0,
  }
  const bridge = options.rawItemsJson === undefined ? options.bridge ?? createMobileBgSyncBridge() : null
  const rawJson = options.rawItemsJson ?? await bridge?.consumeInbox() ?? ''
  // Native retention is capped at 100 rows. Acknowledge the same snapshot only after storage writes.
  const items = parseInboxItems(rawJson).slice(0, 100)
  if (items.length === 0) return result
  const now = options.now ?? new Date()
  const nowIso = now.toISOString()
  const existingSources = await repo.listSources()
  const existingByUrl = new Set(existingSources.map((s) => s.normalized_url))
  const rules = await repo.listLocalAutomationRules()
  const knownRuleIds = new Set(rules.map((r) => r.id))
  const acknowledgedIds = new Set<string>()

  for (const raw of items) {
    result.consumed += 1
    if (!raw || typeof raw !== 'object') {
      result.skipped += 1
      continue
    }
    const rec = raw as Record<string, unknown>
    const title = typeof rec.title === 'string' ? rec.title.trim().slice(0, 300) : ''
    const rawUrl = typeof rec.url === 'string' ? rec.url.trim() : ''
    if (!title || !rawUrl) {
      result.skipped += 1
      continue
    }
    let normalized: string
    let url: string
    try {
      const safe = assertSafePublicUrl(rawUrl)
      if (safe.protocol !== 'https:') throw new Error('https required')
      url = safe.toString()
      normalized = normalizeArticleUrl(url)
    } catch {
      result.skipped += 1
      continue
    }
    const summaryText = typeof rec.summary === 'string' ? rec.summary.slice(0, 1200) : ''
    const sourceLabel =
      typeof rec.source === 'string' && rec.source.trim() ? rec.source.trim().slice(0, 60) : 'Background Probe'
    const publishedAt = parsePublishedAt(rec.publishedAt)
    const ruleId = typeof rec.ruleId === 'string' && knownRuleIds.has(rec.ruleId.trim()) ? rec.ruleId.trim() : null
    const itemId = typeof rec.id === 'string' ? rec.id.trim().slice(0, 160) : ''
    const sourceId = sha256Hex(`bgprobe:${normalized}`).slice(0, 24)

    if (!existingByUrl.has(normalized)) {
      const row: MobileSourceRow = {
        id: sourceId,
        url,
        normalized_url: normalized,
        platform: 'rss',
        region: 'cn',
        detected_lang: /[\u4e00-\u9fff]/.test(`${title}${summaryText}`) ? 'zh-CN' : 'en',
        title,
        excerpt: summaryText,
        author_handle: sourceLabel,
        published_at: publishedAt,
        source_updated_at: null,
        captured_at: nowIso,
        time_basis: publishedAt ? 'published' : 'unknown',
        category: 'general',
        source_rank: null,
        heat_raw: '',
        network_tier: 'global',
        engagement_score: 0,
        is_ai_related: 0,
        ai_tags_json: '[]',
        culture_tags_json: '[]',
        source_label: sourceLabel,
        content_hash: sha256Hex(`${title}\n${summaryText}`).slice(0, 24),
        raw_payload: JSON.stringify({ backgroundProbe: true, ...(ruleId ? { ruleId } : {}) }),
        external_item_id: itemId || null,
        comment_rss_url: null,
        audio_url: null,
        audio_mime: null,
        audio_duration_sec: null,
      }
      await repo.upsertSources([row])
      existingByUrl.add(normalized)
      result.insertedSources += 1
    } else {
      result.duplicateSources += 1
    }

    if (ruleId) {
      const inserted = await repo.insertRuleMatchLog({
        rule_id: ruleId,
        entity_key: normalized,
        entity_id: sourceId,
        matched_at: typeof rec.matchedAt === 'string' && Number.isFinite(Date.parse(rec.matchedAt))
          ? new Date(rec.matchedAt).toISOString()
          : nowIso,
        actions_json: JSON.stringify(['backgroundProbeNotify']),
      })
      if (inserted) result.loggedMatches += 1
    }
    // Only acknowledge a stable, validated item after both source and match writes have resolved.
    if (typeof rec.id === 'string' && rec.id === itemId && rec.id.length > 0) acknowledgedIds.add(itemId)
  }
  // A browser/preview memory fallback is not a durable import.
  if (repo.driverName !== 'memory' && bridge?.ackInbox && acknowledgedIds.size > 0) {
    await bridge.ackInbox([...acknowledgedIds])
  }
  return result
}

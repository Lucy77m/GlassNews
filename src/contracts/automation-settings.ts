import type {
  AutomationRule,
  AutomationRuleActions,
  AutomationRuleConditions,
  AutomationSettings,
  WebhookChannelMeta,
  WebhookChannelType,
} from './automation'
import type { TopicCategory } from './glassnews'

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

const WEBHOOK_TYPES: WebhookChannelType[] = ['feishu', 'dingtalk', 'wecom', 'telegram', 'bark', 'ntfy', 'discord', 'slack', 'generic']
const RULE_CATEGORIES = ['ai', 'hot', 'tech', 'finance', 'society', 'culture', 'sports'] as const
const LIFECYCLE_BADGES = ['new', 'surging', 'evergreen'] as const

function sanitizeStringList(raw: unknown, limit = 40): string[] {
  if (!Array.isArray(raw)) return []
  return Array.from(new Set(raw.map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean))).slice(0, limit)
}

function sanitizeAutomationRule(raw: unknown, index: number): AutomationRule | null {
  const rec = asRecord(raw)
  const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 80) : ''
  if (!name) return null
  const id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim().slice(0, 80) : `rule-${index + 1}`
  const cond = asRecord(rec.conditions)
  const act = asRecord(rec.actions)
  const conditions: AutomationRuleConditions = {
    matchMode: cond.matchMode === 'any' ? 'any' : 'all',
    keywords: sanitizeStringList(cond.keywords),
    excludeKeywords: sanitizeStringList(cond.excludeKeywords),
    platforms: sanitizeStringList(cond.platforms),
    categories: sanitizeStringList(cond.categories).filter((item): item is (typeof RULE_CATEGORIES)[number] =>
      RULE_CATEGORIES.includes(item as (typeof RULE_CATEGORIES)[number])),
    lifecycleStates: sanitizeStringList(cond.lifecycleStates).filter((item): item is (typeof LIFECYCLE_BADGES)[number] =>
      LIFECYCLE_BADGES.includes(item as (typeof LIFECYCLE_BADGES)[number])),
  }
  for (const key of ['minHeatIndex', 'minPlatformCount', 'minTempGap'] as const) {
    const value = Number(cond[key])
    if (cond[key] != null && Number.isFinite(value)) conditions[key] = Math.max(0, value)
  }
  const actions: AutomationRuleActions = {
    routeToChannel: act.routeToChannel === true,
    promotedToSidebar: act.promotedToSidebar === true,
    pinBoost: act.pinBoost === true,
    mute: act.mute === true,
    autoBookmark: act.autoBookmark === true,
    autoOfflineCache: act.autoOfflineCache === true,
    desktopNotify: act.desktopNotify === true,
    webhookChannelIds: sanitizeStringList(act.webhookChannelIds, 20),
  }
  const now = new Date().toISOString()
  return {
    id,
    name,
    enabled: rec.enabled !== false,
    ...(typeof rec.templateId === 'string' && rec.templateId.trim() ? { templateId: rec.templateId.trim().slice(0, 60) } : {}),
    conditions,
    actions,
    createdAt: typeof rec.createdAt === 'string' && rec.createdAt ? rec.createdAt : now,
    updatedAt: typeof rec.updatedAt === 'string' && rec.updatedAt ? rec.updatedAt : now,
  }
}

function sanitizeWebhookChannelMeta(raw: unknown, index: number): WebhookChannelMeta | null {
  const rec = asRecord(raw)
  const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 60) : ''
  const id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim().slice(0, 80) : ''
  if (!name || !id) return null
  const type = WEBHOOK_TYPES.includes(rec.type as WebhookChannelType) ? (rec.type as WebhookChannelType) : 'generic'
  const triggers = asRecord(rec.triggers)
  const options = asRecord(rec.options)
  const now = new Date().toISOString()
  const cleanOptions: NonNullable<WebhookChannelMeta['options']> = {}
  if (typeof options.telegramChatId === 'string' && options.telegramChatId.trim()) cleanOptions.telegramChatId = options.telegramChatId.trim().slice(0, 80)
  if (typeof options.barkGroup === 'string' && options.barkGroup.trim()) cleanOptions.barkGroup = options.barkGroup.trim().slice(0, 60)
  if (options.barkLevel === 'active' || options.barkLevel === 'timeSensitive' || options.barkLevel === 'passive') cleanOptions.barkLevel = options.barkLevel
  if (typeof options.ntfyTopic === 'string' && options.ntfyTopic.trim()) cleanOptions.ntfyTopic = options.ntfyTopic.trim().slice(0, 80)
  if (typeof options.ntfyPriority === 'number' && options.ntfyPriority >= 1 && options.ntfyPriority <= 5) cleanOptions.ntfyPriority = Math.round(options.ntfyPriority) as 1 | 2 | 3 | 4 | 5
  if (typeof options.useProxy === 'boolean') cleanOptions.useProxy = options.useProxy
  return {
    id,
    name,
    type,
    enabled: rec.enabled === true,
    triggers: {
      dailyBriefing: triggers.dailyBriefing === true,
      ruleMatches: triggers.ruleMatches === true,
      watchedTopics: triggers.watchedTopics === true,
      githubReleases: triggers.githubReleases === true,
    },
    quietHoursMode: rec.quietHoursMode === 'custom' || rec.quietHoursMode === 'off' ? rec.quietHoursMode : 'global',
    ...(typeof rec.customQuietStart === 'string' ? { customQuietStart: rec.customQuietStart } : {}),
    ...(typeof rec.customQuietEnd === 'string' ? { customQuietEnd: rec.customQuietEnd } : {}),
    ...(Object.keys(cleanOptions).length > 0 ? { options: cleanOptions } : {}),
    hasSecretConfigured: rec.hasSecretConfigured === true,
    ...(typeof rec.maskedEndpoint === 'string' && rec.maskedEndpoint.trim() ? { maskedEndpoint: rec.maskedEndpoint.trim().slice(0, 160) } : {}),
    createdAt: typeof rec.createdAt === 'string' && rec.createdAt ? rec.createdAt : now,
    updatedAt: typeof rec.updatedAt === 'string' && rec.updatedAt ? rec.updatedAt : now,
  }
}

export function sanitizeAutomationSettings(raw: unknown): AutomationSettings {
  const rec = asRecord(raw)
  const rules = Array.isArray(rec.rules)
    ? rec.rules.map(sanitizeAutomationRule).filter((item): item is AutomationRule => item != null).slice(0, 50)
    : []
  const webhooks = Array.isArray(rec.webhooks)
    ? rec.webhooks.map(sanitizeWebhookChannelMeta).filter((item): item is WebhookChannelMeta => item != null).slice(0, 30)
    : []
  return { rules, webhooks }
}


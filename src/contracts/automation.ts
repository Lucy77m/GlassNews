import type { LifecycleBadge } from './lifecycle'
import type { TopicCategory } from './glassnews'

export type WebhookChannelType =
  | 'feishu'
  | 'dingtalk'
  | 'wecom'
  | 'telegram'
  | 'bark'
  | 'ntfy'
  | 'discord'
  | 'slack'
  | 'generic'

export const WEBHOOK_CHANNEL_TYPES: WebhookChannelType[] = [
  'feishu',
  'dingtalk',
  'wecom',
  'telegram',
  'bark',
  'ntfy',
  'discord',
  'slack',
  'generic',
]

export interface AutomationRuleConditions {
  matchMode: 'all' | 'any'
  keywords: string[]
  excludeKeywords: string[]
  platforms: string[]
  categories: Array<Exclude<TopicCategory, 'all'>>
  minHeatIndex?: number
  minPlatformCount?: number
  minTempGap?: number
  lifecycleStates: LifecycleBadge[]
}

export interface AutomationRuleActions {
  routeToChannel: boolean
  promotedToSidebar: boolean
  pinBoost: boolean
  mute: boolean
  autoBookmark: boolean
  autoOfflineCache: boolean
  desktopNotify: boolean
  webhookChannelIds: string[]
}

export interface AutomationRule {
  id: string
  name: string
  enabled: boolean
  templateId?: string
  conditions: AutomationRuleConditions
  actions: AutomationRuleActions
  createdAt: string
  updatedAt: string
}

export type WebhookEventKind =
  | 'daily_briefing'
  | 'rule_match'
  | 'watched_topic'
  | 'github_release'
  | 'test'
  | 'manual'

/** 仅存非敏元数据；URL / Token / Secret 严格存 safeStorage `webhook-secret:<id>` */
export interface WebhookChannelMeta {
  id: string
  name: string
  type: WebhookChannelType
  enabled: boolean
  triggers: {
    dailyBriefing: boolean
    ruleMatches: boolean
    watchedTopics: boolean
    githubReleases: boolean
  }
  quietHoursMode: 'global' | 'custom' | 'off'
  customQuietStart?: string
  customQuietEnd?: string
  /** 非敏辅助字段（如 TG chatId、Bark 分组、ntfy topic） */
  options?: {
    telegramChatId?: string
    barkGroup?: string
    barkLevel?: 'active' | 'timeSensitive' | 'passive'
    ntfyTopic?: string
    ntfyPriority?: 1 | 2 | 3 | 4 | 5
    useProxy?: boolean
  }
  hasSecretConfigured?: boolean
  maskedEndpoint?: string
  createdAt: string
  updatedAt: string
}

export interface AutomationSettings {
  rules: AutomationRule[]
  webhooks: WebhookChannelMeta[]
}

/** 仅存于 safeStorage `credentials.enc`（键 `webhook-secret:<channelId>`）的敏感载荷。 */
export interface WebhookSecretPayload {
  url: string
  signingSecret?: string
  authHeader?: string
}

export interface WebhookDigestItem {
  title: string
  url?: string
  sourceLabel?: string
  summary?: string
  heatIndex?: number
}

export interface WebhookDigest {
  eventKind: WebhookEventKind
  title: string
  summary?: string
  markdownBody?: string
  items: WebhookDigestItem[]
  generatedAt: string
  dedupeKey?: string
  topicId?: string
}

export interface WebhookDeliveryRecord {
  id: string
  dedupeKey: string
  channelId: string
  channelType: WebhookChannelType
  eventKind: WebhookEventKind
  title: string
  status: 'sent' | 'failed' | 'skipped' | 'blocked'
  httpStatus?: number
  errorMessage?: string
  deliveredAt: string
}

export interface AutomationRuleMatchRecord {
  ruleId: string
  entityKind: string
  entityId: string
  matchedAt: string
  actions: string[]
}

export interface AutomationRuleTemplate {
  id: string
  name: string
  description: string
  conditions: AutomationRuleConditions
  actions: AutomationRuleActions
}

export function emptyRuleConditions(): AutomationRuleConditions {
  return {
    matchMode: 'all',
    keywords: [],
    excludeKeywords: [],
    platforms: [],
    categories: [],
    lifecycleStates: [],
  }
}

export function emptyRuleActions(): AutomationRuleActions {
  return {
    routeToChannel: false,
    promotedToSidebar: false,
    pinBoost: false,
    mute: false,
    autoBookmark: false,
    autoOfflineCache: false,
    desktopNotify: false,
    webhookChannelIds: [],
  }
}

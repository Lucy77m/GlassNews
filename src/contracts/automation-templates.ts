import type { AutomationRule, AutomationRuleTemplate } from './automation'
import { emptyRuleActions, emptyRuleConditions } from './automation'
import { tr } from '../i18n/runtime'

export const BUILTIN_RULE_TEMPLATES: AutomationRuleTemplate[] = [
  {
    id: 'ai-cross-platform',
    get name() { return tr('common.aiCrossPlatformEvents') },
    get description() { return tr('common.aiCircleTopicsWillBe') },
    conditions: {
      matchMode: 'all',
      keywords: [],
      excludeKeywords: [],
      platforms: [],
      categories: ['ai'],
      minPlatformCount: 2,
      lifecycleStates: [],
    },
    actions: {
      ...emptyRuleActions(),
      routeToChannel: true,
      promotedToSidebar: true,
      pinBoost: true,
      desktopNotify: true,
    },
  },
  {
    id: 'cross-region-divergence',
    get name() { return tr('common.highlyDivergentDisputesBetweenChina') },
    get description() { return tr('common.automaticallyCollectAndPushReminders') },
    conditions: {
      matchMode: 'all',
      keywords: [],
      excludeKeywords: [],
      platforms: [],
      categories: [],
      minTempGap: 25,
      lifecycleStates: [],
    },
    actions: {
      ...emptyRuleActions(),
      routeToChannel: true,
      promotedToSidebar: true,
      autoBookmark: true,
      desktopNotify: true,
    },
  },
  {
    id: 'macro-policy',
    get name() { return tr('common.macroAndPolicyExpress') },
    get description() { return tr('common.whenKeywordsOfFinancialPolicies') },
    conditions: {
      matchMode: 'any',
      keywords: ['央行', '美联储', '利率', '关税', '监管', '政策', 'SEC', 'ECB'], // i18n-exempt: matching keywords stay Chinese
      excludeKeywords: [],
      platforms: [],
      categories: ['finance', 'society'],
      lifecycleStates: [],
    },
    actions: {
      ...emptyRuleActions(),
      routeToChannel: true,
      promotedToSidebar: true,
      autoBookmark: true,
      webhookChannelIds: [],
    },
  },
  {
    id: 'entertainment-mute',
    get name() { return tr('common.entertainmentLowQualityHotSearch') },
    get description() { return tr('common.whenKeywordsRelatedToEntertainment') },
    conditions: {
      matchMode: 'all',
      keywords: ['明星', '恋情', '八卦', '绯闻', '综艺'], // i18n-exempt: matching keywords stay Chinese
      excludeKeywords: [],
      platforms: [],
      categories: ['culture'],
      lifecycleStates: [],
    },
    actions: {
      ...emptyRuleActions(),
      mute: true,
    },
  },
]

export function createRuleFromTemplate(templateId: string, nowIso = new Date().toISOString()): AutomationRule | null {
  const template = BUILTIN_RULE_TEMPLATES.find((item) => item.id === templateId)
  if (!template) return null
  return {
    id: `rule-${template.id}`,
    name: template.name,
    enabled: true,
    templateId: template.id,
    conditions: {
      ...template.conditions,
      keywords: [...template.conditions.keywords],
      excludeKeywords: [...template.conditions.excludeKeywords],
      platforms: [...template.conditions.platforms],
      categories: [...template.conditions.categories],
      lifecycleStates: [...template.conditions.lifecycleStates],
    },
    actions: {
      ...template.actions,
      webhookChannelIds: [...template.actions.webhookChannelIds],
    },
    createdAt: nowIso,
    updatedAt: nowIso,
  }
}


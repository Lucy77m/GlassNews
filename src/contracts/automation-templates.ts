import type { AutomationRule, AutomationRuleTemplate } from './automation'
import { emptyRuleActions, emptyRuleConditions } from './automation'

export const BUILTIN_RULE_TEMPLATES: AutomationRuleTemplate[] = [
  {
    id: 'ai-cross-platform',
    name: 'AI 跨平台大事件',
    description: 'AI 圈专题在多个平台同时出现时置顶并提醒。',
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
    name: '中外高分歧争议',
    description: '中外温差显著（≥ 25 分）时自动收藏并推送提醒。',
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
    name: '宏观与政策速递',
    description: '央行、利率、监管等财经政策关键词命中时收藏并生成晨报推送。',
    conditions: {
      matchMode: 'any',
      keywords: ['央行', '美联储', '利率', '关税', '监管', '政策', 'SEC', 'ECB'],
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
    name: '娱乐低质热搜静默',
    description: '娱乐八卦类关键词命中时静默屏蔽，保持版面清爽。',
    conditions: {
      matchMode: 'all',
      keywords: ['明星', '恋情', '八卦', '绯闻', '综艺'],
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


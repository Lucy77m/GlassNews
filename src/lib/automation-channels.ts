import type { AutomationRuleConditions, AutomationSettings } from '@/contracts/automation'
import type { TopicCluster } from '@/contracts/glassnews'
import type { CustomTopicRule } from '@/settings/schema'

/** 将启用且要求钉侧栏的规则映射为既有自定义主题槽位（守住左侧 4+1 导航）。 */
export function ruleSidebarTopics(automation?: AutomationSettings): CustomTopicRule[] {
  const rules = automation?.rules ?? []
  return rules
    .filter((rule) => rule.enabled && rule.actions.routeToChannel && rule.actions.promotedToSidebar)
    .map((rule) => ({
      id: `rule-${rule.id}`,
      label: rule.name,
      keywords: rule.conditions.keywords.length > 0 ? rule.conditions.keywords : [],
      excludeKeywords: rule.conditions.excludeKeywords,
      scope: 'all' as const,
      promotedToSidebar: true,
      createdAt: rule.createdAt,
    }))
}

export { matchRuleConditions as matchRuleConditionsClient } from '@/contracts/automation-match'

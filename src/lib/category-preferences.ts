import { getBuiltInSubtags } from './category-subtags'
import type { BuiltInCategoryId, CustomTopicRule, NavigationSettings } from '@/settings/schema'
import { CATEGORY_LABELS, CATEGORY_ORDER, isCustomCategoryKey, type ActiveCategoryKey, type CustomCategoryKey } from './workspace-filters'

const builtIns = CATEGORY_ORDER.filter((id): id is BuiltInCategoryId => id !== 'all')
type MovableCategory = Exclude<ActiveCategoryKey, 'all'>

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function strings(value: unknown) {
  if (!Array.isArray(value)) return []
  return [...new Set(value.flatMap((item: unknown) => typeof item === 'string' && item.trim() ? [item.trim()] : []))]
}

export function customCategoryKey(id: string): CustomCategoryKey {
  return `custom:${id}`
}

export function sanitizeNavigationSettings(raw: unknown): NavigationSettings {
  const input = record(raw)
  const customTopics: CustomTopicRule[] = []
  const ids = new Set<string>()
  const builtInSet = new Set<string>(builtIns)
  for (const value of Array.isArray(input.customTopics) ? input.customTopics : []) {
    const rule = record(value)
    const id = typeof rule.id === 'string' ? rule.id.trim() : ''
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id) || ids.has(id)) continue
    const label = typeof rule.label === 'string' ? Array.from(rule.label.trim()).slice(0, 16).join('') : ''
    const keywords = strings(rule.keywords).slice(0, 20)
    if (!label || !keywords.length) continue
    const created = typeof rule.createdAt === 'string' ? Date.parse(rule.createdAt) : NaN
    ids.add(id)
    customTopics.push({
      id, label, keywords, excludeKeywords: strings(rule.excludeKeywords).slice(0, 10),
      scope: builtInSet.has(rule.scope as string) ? rule.scope as BuiltInCategoryId : 'all',
      createdAt: new Date(Number.isFinite(created) ? created : 0).toISOString(),
      promotedToSidebar: rule.promotedToSidebar === true,
    })
    if (customTopics.length === 30) break
  }

  const valid = [...builtIns, ...customTopics.filter((rule) => rule.promotedToSidebar).map((rule) => customCategoryKey(rule.id))]
  const allowed = new Set<string>(valid)
  const order = strings(input.categoryOrder).filter((id) => allowed.has(id))
  const hidden = record(input.hiddenBuiltInSubtags)
  return {
    categoryOrder: [...new Set([...order, ...valid])],
    pinnedCategories: strings(input.pinnedCategories).filter((id) => allowed.has(id)),
    customTopics,
    personalTracks: (Array.isArray(input.personalTracks) ? input.personalTracks : []).slice(0, 12).flatMap((value) => {
      const row = record(value)
      const field = (key: string) => typeof row[key] === 'string' ? row[key].slice(0, 120).trim() : undefined
      const id = field('id')
      if (!id) return []
      return [{ id, name: field('name') ?? '', keyword: field('keyword'), excludeKeyword: field('excludeKeyword'),
        category: CATEGORY_ORDER.find((item) => item === row.category),
        ruleId: field('ruleId'), customTopicId: field('customTopicId') }]
    }),
    hiddenBuiltInSubtags: Object.fromEntries(builtIns.flatMap((category) => {
      const known = new Set(getBuiltInSubtags(category).map(({ id }) => id))
      const ids = strings(hidden[category]).filter((id) => known.has(id))
      return ids.length ? [[category, ids]] : []
    })),
    pinnedChannels: strings(input.pinnedChannels)
      .filter((key) => /^(adapter|rss):[\w\u4e00-\u9fa5][\w\u4e00-\u9fa5 .-]{0,63}$/.test(key))
      .slice(0, 30),
    ...(input.pinnedChannelsSeeded === true ? { pinnedChannelsSeeded: true } : {}),
  }
}

export function resolveSidebarCategoryModel(navigation: NavigationSettings) {
  const pinnedSet = new Set(navigation.pinnedCategories)
  const pinned = navigation.pinnedCategories as MovableCategory[]
  const regular = navigation.categoryOrder.filter((id) => !pinnedSet.has(id)) as MovableCategory[]
  const labels = new Map<ActiveCategoryKey, string>(Object.entries(CATEGORY_LABELS) as [ActiveCategoryKey, string][])
  for (const rule of navigation.customTopics) labels.set(customCategoryKey(rule.id), rule.label)
  return { pinned, regular, order: ['all' as const, ...pinned, ...regular], labels }
}

export function resolveBuiltInCategoryOrder(navigation: NavigationSettings): BuiltInCategoryId[] {
  return resolveSidebarCategoryModel(navigation).order.filter(
    (id): id is BuiltInCategoryId => id !== 'all' && !isCustomCategoryKey(id),
  )
}

export type CategoryDropTarget = {
  group: 'pinned' | 'regular'
  target?: string
  edge?: 'before' | 'after'
}

export function reorderNavigationCategory(
  navigation: NavigationSettings, id: string, drop: CategoryDropTarget,
): NavigationSettings {
  if (!navigation.categoryOrder.includes(id) || drop.target === id) return navigation
  const pinned = navigation.pinnedCategories.filter((item) => item !== id)
  const order = [...navigation.categoryOrder]
  const targetOrder = drop.group === 'pinned' ? pinned : order
  if (drop.group === 'regular') order.splice(order.indexOf(id), 1)
  const target = drop.target ? targetOrder.indexOf(drop.target) : -1
  targetOrder.splice(target < 0 ? targetOrder.length : target + Number(drop.edge === 'after'), 0, id)
  return { ...navigation, categoryOrder: order, pinnedCategories: pinned }
}

export function toggleNavigationCategoryPin(navigation: NavigationSettings, id: string): NavigationSettings {
  if (!navigation.categoryOrder.includes(id)) return navigation
  const pinned = navigation.pinnedCategories
  return {
    ...navigation,
    pinnedCategories: pinned.includes(id) ? pinned.filter((item) => item !== id) : [...pinned, id],
  }
}

export function moveNavigationCategoryByStep(navigation: NavigationSettings, id: string, step: -1 | 1): NavigationSettings {
  const { pinned, regular } = resolveSidebarCategoryModel(navigation)
  const group = pinned.some((item) => item === id) ? 'pinned' : 'regular'
  const items: string[] = group === 'pinned' ? pinned : regular
  const index = items.indexOf(id)
  const target = items[index + step]
  if (index < 0 || !target) return navigation
  return reorderNavigationCategory(navigation, id, { group, target, edge: step < 0 ? 'before' : 'after' })
}

export function resetNavigationCategoryOrder(navigation: NavigationSettings): NavigationSettings {
  return { ...navigation, categoryOrder: [...builtIns, ...navigation.categoryOrder.filter((id) => id.startsWith('custom:'))], pinnedCategories: [] }
}

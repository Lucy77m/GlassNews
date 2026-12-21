import type { TopicCluster } from '@/contracts/glassnews'
import type { BuiltInCategoryId } from '@/settings/schema'
import { getAiSubfilterItems } from './ai-circle'
import { normalizeMatchText } from './bilingual-synonyms'
import { getCultureSubfilterItems, detectCultureSubtags, resolveClusterCultureTags } from './culture-subtags'
import { resolveClusterAiTags } from './workspace-filters'
import { tr } from '@/i18n/runtime'
import type { I18nKey } from '@/i18n'
import { KEYWORD_SUBTAG_RULES, matchKeywordSubtags } from '../core/keyword-subtags-pure'

type Subtag = { id: string; label: string }

const SUBTAG_LABEL_KEYS: Record<string, I18nKey> = {
  ucl: 'common.subtag.ucl',
  'top-leagues': 'common.subtag.topLeagues',
  'cn-football': 'common.subtag.cnFootball',
  olympics: 'common.subtag.olympics',
  'racing-fight': 'common.subtag.racingFight',
  apple: 'common.subtag.apple',
  huawei: 'common.subtag.huawei',
  hardware: 'common.subtag.hardware',
  auto: 'common.subtag.auto',
  chips: 'common.subtag.chips',
  'open-source': 'common.subtag.openSource',
  'big-tech': 'common.subtag.bigTech',
  'cn-stocks': 'common.subtag.cnStocks',
  'us-stocks': 'common.subtag.usStocks',
  macro: 'common.subtag.macro',
  commodities: 'common.subtag.commodities',
  earnings: 'common.subtag.earnings',
  crypto: 'common.subtag.crypto',
  property: 'common.subtag.property',
  world: 'common.subtag.world',
  policy: 'common.subtag.policy',
  work: 'common.subtag.work',
  'education-health': 'common.subtag.educationHealth',
  law: 'common.subtag.law',
  privacy: 'common.subtag.privacy',
  'cross-platform': 'common.subtag.crossPlatform',
  domestic: 'common.subtag.domestic',
  global: 'common.subtag.global',
  breaking: 'common.subtag.breaking',
}

function resolveSubtagLabel(id: string, fallback: string): string {
  const key = SUBTAG_LABEL_KEYS[id]
  return key ? tr(key) : fallback
}

const HOT_ITEM_IDS = ['cross-platform', 'domestic', 'global', 'breaking'] as const

export function getBuiltInSubtags(category: BuiltInCategoryId): Subtag[] {
  if (category === 'ai') return getAiSubfilterItems().filter(({ id }) => id !== 'all')
  if (category === 'culture') return getCultureSubfilterItems().filter(({ id }) => id !== 'all')
  if (category === 'hot') return HOT_ITEM_IDS.map((id) => ({ id, label: resolveSubtagLabel(id, id) }))
  return KEYWORD_SUBTAG_RULES[category].map(({ id }) => ({ id, label: resolveSubtagLabel(id, id) }))
}

function headlineText(cluster: TopicCluster) {
  return [cluster.headline, cluster.neutralSummary,
    ...cluster.sources.flatMap(({ title, excerpt }) => [title, excerpt])].join(' ')
}

export function resolveCategorySubtags(category: BuiltInCategoryId, cluster: TopicCluster, now = Date.now()): string[] {
  if (category === 'ai') return resolveClusterAiTags(cluster)
  if (category === 'culture') {
    const detected = detectCultureSubtags(headlineText(cluster))
    const existing = resolveClusterCultureTags(cluster)
    return detected.length && !cluster.cultureTags?.length && existing.length === 1 && existing[0] === 'pop-community'
      ? detected : [...new Set([...existing, ...detected])]
  }
  if (category === 'hot') {
    const { sources } = cluster
    const age = now - Date.parse(cluster.updatedAt)
    return [
      new Set(sources.map(({ platform, sourceLabel }) => sourceLabel || platform)).size >= 2 && 'cross-platform',
      sources.some(({ region }) => region === 'cn') && 'domestic',
      sources.some(({ region }) => region === 'en' || region === 'global') && 'global',
      age >= 0 && age <= 2 * 60 * 60 * 1000 && 'breaking',
    ].filter((id): id is string => Boolean(id))
  }
  const text = normalizeMatchText(headlineText(cluster))
  return matchKeywordSubtags(category, text)
}

export function orderSubfilterItems<T extends Subtag & { count: number }>(items: T[], hidden: readonly string[] = []): T[] {
  const hiddenSet = new Set(hidden)
  const shown = items.filter(({ id }) => !hiddenSet.has(id))
  return [...shown.filter(({ count }) => count > 0), ...shown.filter(({ count }) => count === 0)]
}

import type { TopicCluster } from '@/contracts/glassnews'
import type { CustomTopicRule, DesktopSettingsV1 } from '@/settings/schema'
import { compileKeywordMatcher, normalizeMatchText } from './bilingual-synonyms'
import { decodeDisplayEntities } from './editorial-display'
import { getCachedTranslationText } from './translation-store'
import { isClusterAiCircle, resolveClusterCategory } from './workspace-filters'

type MatcherRule = Pick<CustomTopicRule, 'scope' | 'keywords' | 'excludeKeywords'>

export function parseTopicKeywords(include: string, exclude = '') {
  const split = (text: string) => text.split(/[,，、;；\n|]+/).map((value) => value.trim()).filter(Boolean)
  const words = split(include)
  return {
    keywords: [...new Set(words.filter((word) => !word.startsWith('-')))],
    excludeKeywords: [...new Set([...words.filter((word) => word.startsWith('-')), ...split(exclude)]
      .map((word) => word.replace(/^-/, '').trim()).filter(Boolean))],
  }
}

export function buildCustomTopicIndex(clusters: TopicCluster[], settings: DesktopSettingsV1) {
  const translations = new Map<string, string | undefined>()
  const translatedTitle = (title: string) => {
    if (!translations.has(title)) translations.set(title, getCachedTranslationText(title, settings))
    return translations.get(title)
  }
  return clusters.map((cluster) => ({
    cluster,
    category: resolveClusterCategory(cluster),
    isAi: isClusterAiCircle(cluster),
    text: normalizeMatchText(decodeDisplayEntities([
      cluster.headline, translatedTitle(cluster.headline), cluster.neutralSummary,
      ...cluster.sources.flatMap(({ title, excerpt, sourceLabel }) => [
        title, translatedTitle(title), excerpt, sourceLabel,
      ]),
    ].join(' \u0000 '))),
  }))
}

export function matchCustomTopic(rule: MatcherRule, index: ReturnType<typeof buildCustomTopicIndex>): TopicCluster[] {
  const exclude = rule.excludeKeywords ?? []
  const inlineExclude = rule.keywords.filter((word) => word.startsWith('-')).map((word) => word.slice(1))
  const included = compileKeywordMatcher(rule.keywords.filter((word) => !word.startsWith('-')))
  const excluded = compileKeywordMatcher([...exclude, ...inlineExclude])
  return index.filter((item) => (rule.scope === 'all' || (rule.scope === 'ai' ? item.isAi : item.category === rule.scope))
    && included(item.text) && !excluded(item.text)).map(({ cluster }) => cluster)
}

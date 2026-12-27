import type { InterestRule, InterestStance } from '../contracts/r35'
import type { TopicCluster } from '../contracts/glassnews'
import { entityAliases, extractEntityCandidates } from '../core/entity-extract-pure'
import { isCurationSourceKey } from '../core/personal-curation-key-pure'
import { areCurationSourcesDemoted, extractCurationKeywords, getCurationSourceKeys } from '../core/personal-curation-pure'

export const MAX_INTERESTS = 200
const MAX_VALUE = 60
const ASCII = /^[\x20-\x7e]+$/
const WORD = /[a-z0-9]/

type InterestTopic = Pick<TopicCluster, 'headline' | 'neutralSummary' | 'tags' | 'sources'>
export type InterestHits = { more: InterestRule[]; less: InterestRule[] }

export const interestKey = ({ kind, value }: Pick<InterestRule, 'kind' | 'value'>) => `${kind}:${value.trim().toLowerCase()}`

/** 同一对象只保留最后一次的选择；超过上限时保留最近的。 */
export function sanitizeInterests(raw: unknown): InterestRule[] {
  if (!Array.isArray(raw)) return []
  const rules = new Map<string, InterestRule>()
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const { kind, value, stance, createdAt, label, origin } = item as Record<string, unknown>
    if (kind !== 'source' && kind !== 'entity' && kind !== 'keyword') continue
    if (stance !== 'more' && stance !== 'less') continue
    const text = typeof value === 'string' ? value.trim() : ''
    if (!text || (kind === 'source' ? !isCurationSourceKey(text) : text.length > MAX_VALUE)) continue
    const rule: InterestRule = {
      kind, value: text, stance,
      createdAt: typeof createdAt === 'string' && Number.isFinite(Date.parse(createdAt)) ? createdAt : new Date(0).toISOString(),
      ...(typeof label === 'string' && label.trim() ? { label: label.trim().slice(0, 80) } : {}),
      ...(typeof origin === 'string' && origin.trim() ? { origin: origin.trim().slice(0, 200) } : {}),
    }
    rules.delete(interestKey(rule))
    rules.set(interestKey(rule), rule)
  }
  return [...rules.values()].slice(-MAX_INTERESTS)
}

function includesWord(text: string, word: string): boolean {
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) {
    if (!WORD.test(text[at - 1] ?? '') && !WORD.test(text[at + word.length] ?? '')) return true
  }
  return false
}

const textOf = (topic: InterestTopic) =>
  [topic.headline, topic.neutralSummary, ...topic.tags, ...topic.sources.map(({ title, excerpt }) => `${title} ${excerpt}`)].join(' ').toLowerCase()

/** 实体按词典别名匹配，英文别名要求完整单词；关键词按字面匹配，与屏蔽词、提升词一致。 */
function textTest({ kind, value }: InterestRule): (text: string) => boolean {
  if (kind === 'keyword') {
    const word = value.toLowerCase()
    return (text) => text.includes(word)
  }
  const aliases = entityAliases(value).map((alias) => alias.toLowerCase())
  return (text) => aliases.some((alias) => ASCII.test(alias) ? includesWord(text, alias) : text.includes(alias))
}

/**
 * 找出话题命中的偏好。来源「想多看」只需任一来源命中；
 * 「少看」要求全部来源都被标记，避免一家来源拖低多方报道的话题。
 */
export function prepareInterestMatch(rules: readonly InterestRule[]): (topic: InterestTopic) => InterestHits {
  const texts = rules.filter(({ kind }) => kind !== 'source').map((rule) => ({ rule, test: textTest(rule) }))
  const sources = rules.filter(({ kind }) => kind === 'source')
  const liked = new Map(sources.filter(({ stance }) => stance === 'more').map((rule) => [rule.value, rule]))
  const disliked = new Map(sources.filter(({ stance }) => stance === 'less').map((rule) => [rule.value, rule]))
  const dislikedKeys = new Set(disliked.keys())
  return (topic) => {
    const hits: InterestHits = { more: [], less: [] }
    if (texts.length) {
      const text = textOf(topic)
      for (const { rule, test } of texts) if (test(text)) hits[rule.stance].push(rule)
    }
    if (sources.length) {
      const keys = new Set(topic.sources.flatMap((source) => getCurationSourceKeys(source)))
      for (const [key, rule] of liked) if (keys.has(key)) hits.more.push(rule)
      if (areCurationSourcesDemoted(topic.sources, dislikedKeys)) for (const [key, rule] of disliked) if (keys.has(key)) hits.less.push(rule)
    }
    return hits
  }
}

export type InterestTier = InterestStance | 'offset' | 'normal'

/** 同时命中两边时互相抵消，按正常处理。 */
export function interestTier({ more, less }: InterestHits): InterestTier {
  if (more.length && less.length) return 'offset'
  return more.length ? 'more' : less.length ? 'less' : 'normal'
}

const escaped = (words: readonly string[]) => words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')

/** 同一档的词合成一个正则，每条话题只扫一遍；判定与 `textTest` 相同。 */
function anyTextTest(rules: readonly InterestRule[]): RegExp | null {
  const literal: string[] = []
  const whole: string[] = []
  for (const { kind, value } of rules) {
    if (kind === 'keyword') literal.push(value.toLowerCase())
    else if (kind === 'entity') for (const alias of entityAliases(value)) (ASCII.test(alias) ? whole : literal).push(alias.toLowerCase())
  }
  const parts = [literal.length && escaped(literal), whole.length && `(?<![a-z0-9])(?:${escaped(whole)})(?![a-z0-9])`].filter(Boolean)
  return parts.length ? new RegExp(parts.join('|')) : null
}

/** 只判断落在哪一档，供整表排序使用；结果与 `interestTier(prepareInterestMatch(rules)(topic))` 一致。 */
export function prepareInterestTier(rules: readonly InterestRule[]): (topic: InterestTopic) => InterestTier {
  const more = anyTextTest(rules.filter(({ stance }) => stance === 'more'))
  const less = anyTextTest(rules.filter(({ stance }) => stance === 'less'))
  const sources = rules.filter(({ kind }) => kind === 'source')
  const matchSources = sources.length ? prepareInterestMatch(sources) : null
  return (topic) => {
    const bySource = matchSources?.(topic)
    const text = more || less ? textOf(topic) : ''
    const liked = Boolean(bySource?.more.length || more?.test(text))
    const disliked = Boolean(bySource?.less.length || less?.test(text))
    return liked && disliked ? 'offset' : liked ? 'more' : disliked ? 'less' : 'normal'
  }
}

/** 三档排列：置顶在最前，之后依次是想多看、正常、少看；每档内保持原有顺序，不隐藏任何话题。 */
export function rankByInterests<T extends InterestTopic & { id: string }>(
  topics: T[], rules: readonly InterestRule[] | undefined, paused?: boolean, isPinned?: (id: string) => boolean,
): T[] {
  if (!rules?.length || paused) return topics
  const tierOf = prepareInterestTier(rules)
  const tiers: Record<'pinned' | 'more' | 'normal' | 'less', T[]> = { pinned: [], more: [], normal: [], less: [] }
  for (const topic of topics) {
    if (isPinned?.(topic.id)) { tiers.pinned.push(topic); continue }
    const tier = tierOf(topic)
    tiers[tier === 'offset' ? 'normal' : tier].push(topic)
  }
  return tiers.more.length || tiers.less.length ? [...tiers.pinned, ...tiers.more, ...tiers.normal, ...tiers.less] : topics
}

/** 菜单里可选的实体与关键词；只给出确实能匹配到这个话题的。 */
export function interestChoices(topic: InterestTopic): { entities: string[]; keywords: string[] } {
  const matches = (kind: 'entity' | 'keyword', value: string) =>
    prepareInterestMatch([{ kind, value, stance: 'more', createdAt: '' }])(topic).more.length > 0
  const entities = extractEntityCandidates(topic.headline, 4).filter((name) => matches('entity', name))
  const covered = new Set(entities.flatMap((name) => [name, ...entityAliases(name)]).map((name) => name.toLowerCase()))
  const keywords = extractCurationKeywords(topic.headline).filter((word) => !covered.has(word.toLowerCase()) && matches('keyword', word))
  return { entities, keywords }
}

import { ALL_ADAPTER_CATALOG } from '../contracts/adapter-catalog'
import type { PlatformStance, SourceItem, TopicCluster } from '../contracts/glassnews'
import { stripWireBoilerplate } from './clustering/ontology'
import { extractLiteralHeadlineEntities } from './entity-extract-pure'
import { isCurationCategoryKey, isCurationSourceKey } from './personal-curation-key-pure'
import { computeClusterLifecycleBadges, platformKeyOf } from './report-diff-pure'

type CurationSourceItem = { platform: string; curationSourceKeys?: readonly string[] }
type CategoryExclusions = Readonly<Record<string, readonly string[]>>
type KeywordSource = { title: string; excerpt: string }
type KeywordSubject = { headline: string; neutralSummary: string; tags?: readonly string[]; sources: readonly KeywordSource[] }
type KeywordResult = { muted: boolean; boosted: boolean }

const NO_SOURCE_KEYS: readonly string[] = []
const EMPTY_RULES: ReadonlySet<string> = new Set<string>()
const ADAPTER_KEYS = new Map(
  [...ALL_ADAPTER_CATALOG.map(({ id }) => id), 'hf_papers', 'polymarket', 'zhihu_daily']
    .map((id): [string, readonly string[]] => [id, [`adapter:${id}`]]),
)
const FOLD = (value: string) => value.trim().toLowerCase()

function containsLiteralIn(text: string) {
  return (value: string) => {
    const needle = FOLD(value)
    return Boolean(needle) && text.includes(needle)
  }
}

export function getCurationSourceKeys(item: CurationSourceItem): readonly string[] {
  if (item.platform !== 'rss') return ADAPTER_KEYS.get(item.platform) ?? NO_SOURCE_KEYS
  return item.curationSourceKeys?.filter((key) => key.startsWith('feed:') && isCurationSourceKey(key)) ?? NO_SOURCE_KEYS
}

/** The ordinary network-mode filter still decides whether to display the article at all. */
export function restrictCurationSourceToDirect(source: SourceItem): SourceItem {
  if (source.platform !== 'rss' || !source.curationGlobalOnlySourceKeys?.length || !source.curationSourceKeys?.length) return source
  const globalOnly = new Set(source.curationGlobalOnlySourceKeys)
  return { ...source, curationSourceKeys: source.curationSourceKeys.filter((key) => !globalOnly.has(key)) }
}

/** A multiply listed article stays visible while any proven membership is still visible. */
export function isCurationSourceItemMuted(item: CurationSourceItem, muted: ReadonlySet<string>): boolean {
  if (!muted.size) return false
  const keys = getCurationSourceKeys(item)
  return keys.length > 0 && keys.every((key) => muted.has(key))
}

export function areCurationSourcesDemoted(
  items: readonly CurationSourceItem[], demoted: ReadonlySet<string>, muted: ReadonlySet<string> = EMPTY_RULES,
): boolean {
  if (!demoted.size) return false
  let anyVisible = false
  for (const item of items) {
    const keys = getCurationSourceKeys(item)
    if (!keys.length) return false
    const visible = keys.filter((key) => !muted.has(key))
    if (!visible.length) continue
    if (visible.some((key) => !demoted.has(key))) return false
    anyVisible = true
  }
  return anyVisible
}

function exclusionsAt(category: string, rules?: CategoryExclusions): readonly string[] {
  return isCurationCategoryKey(category) && rules && Object.hasOwn(rules, category) ? rules[category] ?? [] : []
}

export function isCurationTopicExcluded(id: string, category: string, rules?: CategoryExclusions): boolean {
  return exclusionsAt(category, rules).includes(id)
}

export function filterCurationCategory<T extends { id: string }>(items: T[], category: string, rules?: CategoryExclusions): T[] {
  const excluded = exclusionsAt(category, rules)
  if (!excluded.length) return items
  const ids = new Set(excluded)
  return items.filter(({ id }) => !ids.has(id))
}

/** Use the same case-folded, literal topic evidence in Pulse and today's headlines. */
export function prepareCurationKeywordMatch(mutedWords?: readonly string[], boostWords?: readonly string[]) {
  const muted = mutedWords?.map(FOLD).filter(Boolean) ?? []
  const boost = boostWords?.map(FOLD).filter(Boolean) ?? []
  return ({ headline, neutralSummary, tags = [], sources }: KeywordSubject): KeywordResult => {
    const haystack = FOLD([headline, neutralSummary, ...tags, ...sources.map(({ title, excerpt }) => `${title} ${excerpt}`)].join(' '))
    const contains = containsLiteralIn(haystack)
    if (muted.some(contains)) return { muted: true, boosted: false }
    return { muted: false, boosted: boost.some(contains) }
  }
}

const genericWords = new Set(['about', 'after', 'before', 'first', 'latest', 'more', 'report', 'reports', 'says', 'that', 'their',
  'these', 'they', 'this', 'today', 'what', 'when', 'where', 'while', 'with', 'would',
  '不是', '今天', '公开', '发布', '消息', '最新', '热点', '直播', '视频', '这个', '今日', '今回', 'これ', 'ニュース'])
const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' })

function headlineWords(title: string): string[] {
  return Array.from(segmenter.segment(title)).flatMap(({ segment, isWordLike }) => {
    const term = FOLD(segment)
    if (!isWordLike || genericWords.has(term)) return []
    const compactCjk = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+$/u.test(term)
    return (compactCjk ? Array.from(term).length >= 2 : /^[a-z][a-z0-9]{3,}$/i.test(term)) ? [segment] : []
  })
}

/** The menu uses up to five grounded, independently actionable title substrings. */
export function extractCurationKeywords(title: string): string[] {
  const input = title.trim()
  const words = new Map<string, string>()
  const lowered = FOLD(input)
  const append = (term: string) => {
    const keyword = FOLD(term)
    if (keyword.length >= 2 && keyword.length <= 60 && keyword !== lowered &&
      lowered.includes(keyword) && !words.has(keyword)) words.set(keyword, term.trim())
  }
  extractLiteralHeadlineEntities(input).forEach(append)
  if (words.size < 3) headlineWords(input).forEach(append)
  return [...words.values()].slice(0, 5)
}

/** Project only surviving evidence; persisted topic text and history are left as-is. */
export function projectCurationTopicText(
  headline: string, tags: readonly string[], evidence: readonly KeywordSource[],
) {
  const lead = evidence.find(({ title }) => FOLD(stripWireBoilerplate(title) || title) === FOLD(headline)) ?? evidence[0]
  const known = FOLD(evidence.map(({ title, excerpt }) => `${title} ${excerpt}`).join(' '))
  return {
    headline: lead ? stripWireBoilerplate(lead.title) || lead.title : '',
    neutralSummary: lead?.excerpt ?? '',
    tags: tags.filter(containsLiteralIn(known)),
  }
}

function projectStances(stances: PlatformStance[], sourceIds: ReadonlySet<string>): PlatformStance[] {
  return stances.flatMap((stance) => {
    const quotes = stance.representativeQuotes.filter(({ sourceId }) => sourceIds.has(sourceId))
    if (!quotes.length) return []
    return quotes.length === stance.representativeQuotes.length ? [stance]
      : [{ ...stance, representativeQuotes: quotes, stanceSummary: quotes[0].text }]
  })
}

function projectCurationCluster(cluster: TopicCluster, sources: SourceItem[], gapUnavailable: string): TopicCluster {
  const sourceIds = new Set(sources.map(({ id }) => id))
  const sourceTime = sources.map((source) => Date.parse(source.firstSeenAt ?? source.capturedAt ?? source.publishedAt)).filter(Number.isFinite)
  const firstSeenAt = sourceTime.length ? new Date(Math.min(...sourceTime)).toISOString() : undefined
  return {
    ...cluster,
    ...projectCurationTopicText(cluster.headline, cluster.tags, sources),
    sources,
    cnStances: projectStances(cluster.cnStances, sourceIds),
    enStances: projectStances(cluster.enStances, sourceIds),
    aiTags: [...new Set(sources.flatMap((source) => source.aiTags ?? []))],
    cultureTags: [...new Set(sources.flatMap((source) => source.cultureTags ?? []))],
    platformCount: new Set(sources.map((source) => platformKeyOf(source.platform, source.sourceLabel))).size,
    firstSeenAt,
    maxRankDelta: Math.max(0, ...sources.map((source) => source.rankDelta ?? 0)),
    lifecycleBadges: computeClusterLifecycleBadges({ firstSeenAt, sources }),
    temperatureGapScore: 0,
    temperatureGapLabel: gapUnavailable,
  }
}

export function filterPersonalCuratedClusters(
  clusters: TopicCluster[], mutedKeys: readonly string[] | undefined,
  hiddenTopicIds: readonly string[] | undefined, gapUnavailable: string,
): { visible: TopicCluster[]; mutedCount: number } {
  if (!mutedKeys?.length && !hiddenTopicIds?.length) return { visible: clusters, mutedCount: 0 }
  const muted = new Set(mutedKeys)
  const hidden = new Set(hiddenTopicIds)
  const visible = clusters.flatMap((cluster) => {
    if (hidden.has(cluster.id)) return []
    const sources = muted.size ? cluster.sources.filter((source) => !isCurationSourceItemMuted(source, muted)) : cluster.sources
    if (sources.length === cluster.sources.length) return [cluster]
    return sources.length ? [projectCurationCluster(cluster, sources, gapUnavailable)] : []
  })
  return { visible, mutedCount: clusters.length - visible.length }
}

/** Explicitly pinned topics stay in the existing order; source demotion never rewrites rank or heat. */
export function rankPersonalCuratedClusters<T extends { id: string; sources: readonly CurationSourceItem[] }>(
  clusters: T[], demotedKeys?: readonly string[], mutedKeys?: readonly string[], isPinned?: (id: string) => boolean,
): T[] {
  const demoted = new Set(demotedKeys)
  if (!demoted.size) return clusters
  const muted = new Set(mutedKeys)
  const kept: T[] = []
  const lowered: T[] = []
  for (const cluster of clusters) {
    const target = !isPinned?.(cluster.id) && areCurationSourcesDemoted(cluster.sources, demoted, muted) ? lowered : kept
    target.push(cluster)
  }
  return lowered.length ? [...kept, ...lowered] : clusters
}

import type { ClusterMatchCandidate, ClusterMatchSource } from './types'
import { normalizeClusteringText } from './ontology'
import { timeSpanDecayFactor } from './features'
import {
  cachedCanonicalUrl,
  computeWeightedSimilarity,
  CLUSTER_WINDOW_MS,
  DEFAULT_SIMILARITY_THRESHOLD,
  features,
  GENERIC_ENTITIES,
  getXlingualHooks,
  semanticSimilarity,
  tokenizeWeighted,
  type TextFeatures,
} from './scoring'

export function computeTopicSimilarity(
  source: ClusterMatchSource,
  candidate: ClusterMatchCandidate,
  options: { windowMs?: number } = {},
): number {
  return scoreCandidate(source, candidate, options.windowMs ?? CLUSTER_WINDOW_MS)
}

function scoreCandidate(
  source: ClusterMatchSource,
  candidate: ClusterMatchCandidate,
  windowMs: number,
  left = features(source.title, source.excerpt),
  primary = source.url && cachedCanonicalUrl(source.url),
  srcTime = Date.parse(source.publishedAt),
): number {
  if (candidate.updatedAt && Math.abs(srcTime - Date.parse(candidate.updatedAt)) > windowMs) return 0
  const right = features(candidate.headline, candidate.neutralSummary)
  if (primary && right.urls.has(primary)) return 0.85
  for (const url of left.urls) if (right.urls.has(url)) return 0.85
  if (primary || left.urls.size) {
    for (const raw of candidate.sourceUrls ?? []) {
      const url = cachedCanonicalUrl(raw)
      if (url && (url === primary || left.urls.has(url))) return 0.85
    }
  }
  return semanticSimilarity(left, right)
}

export function pickBestMatchingTopic(
  source: ClusterMatchSource,
  candidates: Array<ClusterMatchCandidate & { id: string }>,
  threshold = DEFAULT_SIMILARITY_THRESHOLD,
): { id: string; score: number } | null {
  let best: { id: string; score: number } | null = null
  const left = features(source.title, source.excerpt)
  const primary = source.url && cachedCanonicalUrl(source.url)
  const time = Date.parse(source.publishedAt)
  for (const candidate of candidates) {
    const score = scoreCandidate(source, candidate, CLUSTER_WINDOW_MS, left, primary, time)
    if (score >= threshold && (!best || score > best.score)) {
      best = { id: candidate.id, score }
    }
  }
  return best
}

type Candidate = ClusterMatchCandidate & { id: string }
type CandidateEntry = {
  candidate: Candidate
  titles: TextFeatures[]
  urls: Set<string>
  signals: Map<string, number>
  centroid: Map<string, number>
  updatedMs: number
}

function sourceSignals(text: TextFeatures, translatedTitle?: string, query = false) {
  const signals = new Map(Array.from(text.weights, ([key, value]) => [`word:${key}`, value]))
  // Only retrieve opposite-language titles through the bilingual index (desktop lexicon injection only).
  const hooks = getXlingualHooks()
  if (hooks?.active) {
    const lang = hooks.detectDominantLanguage(text.rawTitle)
    if (lang === 'en' || lang === 'zh') {
      const target = query ? (lang === 'en' ? 'zh' : 'en') : lang
      for (const id of hooks.extractEntityKeys(text.rawTitle)) signals.set('xl:' + target + ':' + id, 5)
    }
  }
  if (text.headline) signals.set(`title:${text.headline}`, 12)
  for (const key of text.concepts.entities) signals.set(`entity:${key}`, GENERIC_ENTITIES.has(key) ? 2 : 5)
  for (const key of text.concepts.specificTokens) signals.set(`model:${key}`, 9)
  for (const key of text.events) signals.set(`number:${key}`, 8)
  if (translatedTitle) {
    for (const [key, value] of tokenizeWeighted(translatedTitle)) {
      if (!signals.has(`word:${key}`)) signals.set(`word:${key}`, value)
    }
  }
  return signals
}

export class CandidateIndex {
  private entries = new Map<string, CandidateEntry>()
  private byUrl = new Map<string, Set<string>>()
  private bySignal = new Map<string, Set<string>>()
  private weightCache = new Map<string, number>()
  private translations = new Map<string, string>()

  constructor(
    candidates: Candidate[],
    translations?: ReadonlyMap<string, string>,
    private readonly windowHours = 72,
  ) {
    for (const [text, translation] of translations ?? []) {
      this.translations.set(normalizeClusteringText(text), translation)
    }
    for (const candidate of candidates) this.upsert(candidate)
  }

  private readonly translate = (headline: string) => this.translations.get(headline)

  private readonly weightFor = (key: string) => {
    const cached = this.weightCache.get(key)
    if (cached !== undefined) return cached
    const frequency = this.bySignal.get(`word:${key}`)?.size ?? 0
    const idf = Math.log1p((this.entries.size + 1) / (frequency + 1))
    this.weightCache.set(key, idf)
    return idf
  }

  private unindex(buckets: Map<string, Set<string>>, keys: Iterable<string>, id: string) {
    for (const key of keys) {
      const ids = buckets.get(key)
      ids?.delete(id)
      if (ids?.size === 0) buckets.delete(key)
    }
  }

  private index(buckets: Map<string, Set<string>>, keys: Iterable<string>, id: string) {
    for (const key of keys) {
      let ids = buckets.get(key)
      if (!ids) buckets.set(key, ids = new Set())
      ids.add(id)
    }
  }

  upsert(candidate: Candidate): void {
    const previous = this.entries.get(candidate.id)
    if (previous) {
      this.unindex(this.bySignal, previous.signals.keys(), candidate.id)
      this.unindex(this.byUrl, previous.urls, candidate.id)
    }
    const signals = new Map<string, number>()
    const centroid = new Map<string, number>()
    const urls = new Set<string>()
    const representatives = candidate.representatives?.slice(0, 4) ?? []
    const titles = (representatives.length ? representatives : [
      { title: candidate.headline, excerpt: candidate.neutralSummary, publishedAt: candidate.updatedAt ?? '' },
    ]).map((source) => features(source.title, source.excerpt))
    for (const text of titles) {
      for (const url of text.urls) urls.add(url)
      for (const [key, value] of sourceSignals(text, this.translate(text.headline))) {
        signals.set(key, Math.max(signals.get(key) ?? 0, value))
      }
      for (const [key, value] of text.weights) {
        centroid.set(key, (centroid.get(key) ?? 0) + value / titles.length)
      }
    }
    for (const raw of candidate.sourceUrls ?? []) {
      const url = cachedCanonicalUrl(raw)
      if (url) urls.add(url)
    }
    this.index(this.bySignal, signals.keys(), candidate.id)
    this.index(this.byUrl, urls, candidate.id)
    this.entries.set(candidate.id, {
      candidate, titles, centroid, urls, signals, updatedMs: Date.parse(candidate.updatedAt ?? ''),
    })
    this.weightCache.clear()
  }

  appendSource(topicId: string, source: ClusterMatchSource): void {
    const candidate = this.entries.get(topicId)?.candidate
    if (!candidate) return
    const representatives = candidate.representatives ?? []
    const sourceUrls = candidate.sourceUrls ?? []
    const newPublisher = representatives.length < 4 && !representatives.some((item) => item.publisher === source.publisher)
    const newUrl = source.url && !sourceUrls.includes(source.url)
    if (!newPublisher && !newUrl) return
    this.upsert({
      ...candidate,
      updatedAt: candidate.updatedAt && candidate.updatedAt > source.publishedAt ? candidate.updatedAt : source.publishedAt,
      sourceUrls: newUrl ? [...sourceUrls, source.url!] : sourceUrls,
      representatives: newPublisher ? [...representatives, source] : representatives,
    })
  }

  match(source: ClusterMatchSource, threshold = DEFAULT_SIMILARITY_THRESHOLD): { id: string; score: number } | null {
    const query = features(source.title, source.excerpt)
    const time = Date.parse(source.publishedAt)
    const windowMs = this.windowHours * 3_600_000
    const eligible = (entry: CandidateEntry) => !(Math.abs(time - entry.updatedMs) > windowMs)
    const referenceUrls = new Set(query.urls)
    const primaryUrl = source.url && cachedCanonicalUrl(source.url)
    if (primaryUrl) referenceUrls.add(primaryUrl)
    for (const url of referenceUrls) {
      for (const id of this.byUrl.get(url) ?? []) {
        if (eligible(this.entries.get(id)!)) return { id, score: 0.95 }
      }
    }
    const ranks = new Map<string, number>()
    const specificMatches = new Set<string>()
    for (const [key, value] of sourceSignals(query, this.translate(query.headline), true)) {
      const ids = this.bySignal.get(key)
      if (!ids || (!key.startsWith('title:') && ids.size > Math.max(120, this.entries.size * 0.25))) continue
      const weight = value * Math.log1p((this.entries.size + 1) / (ids.size + 1))
      for (const id of ids) ranks.set(id, (ranks.get(id) ?? 0) + weight)
      if ((key.startsWith('model:') || key.startsWith('title:')) && ids.size === 1) {
        for (const id of ids) specificMatches.add(id)
      }
    }

    const pick = (ids: Iterable<string>) => {
      let best: { id: string; score: number } | null = null
      for (const id of ids) {
        const entry = this.entries.get(id)!
        if (!eligible(entry)) continue
        const core = Math.max(...entry.titles.map((title) => semanticSimilarity(query, title, this.weightFor, this.translate)))
        if (core < threshold * 0.82) continue
        const centroidFit = computeWeightedSimilarity(query.weights, entry.centroid, this.weightFor)
        // 时间跨度衰减（运行时增量匹配）：窗口内相距越远可信度越低。
        const decay = timeSpanDecayFactor(Math.abs(time - entry.updatedMs), windowMs)
        const score = Math.max(core, core * 0.65 + centroidFit * 0.35) * decay
        if (score >= threshold && (!best || score > best.score)) best = { id, score }
      }
      return best
    }
    const specific = pick(specificMatches)
    if (specific && specific.score >= Math.max(0.34, threshold)) return specific
    return pick([...ranks].sort((a, b) => b[1] - a[1]).slice(0, 24).map(([id]) => id))
  }
}

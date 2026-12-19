import type { ClusterMatchCandidate, ClusterMatchSource } from './types'
import { normalizeClusteringText } from './ontology'
import { staticNewsTermWeight, timeSpanDecayFactor } from './features'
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
  cohesion?: number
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

  /** 归一化 IDF 系数（0–1），避免运行时候选池规模变化把相似度整体压缩或放大。 */
  private idfFactor(frequency: number): number {
    const denominator = Math.log1p(this.entries.size + 1)
    if (denominator <= 0) return 1
    return Math.log1p((this.entries.size + 1) / (frequency + 1)) / denominator
  }

  private readonly weightFor = (key: string) => {
    const cached = this.weightCache.get(key)
    if (cached !== undefined) return cached
    const frequency = this.bySignal.get(`word:${key}`)?.size ?? 0
    // 与 pairwise staticNewsTermWeight 统一口径：静态新闻词频先验 × 归一化运行时 IDF。
    const weight = this.idfFactor(frequency) * staticNewsTermWeight(key)
    this.weightCache.set(key, weight)
    return weight
  }

  private cohesionOf(entry: CandidateEntry): number {
    if (entry.cohesion !== undefined) return entry.cohesion
    if (entry.titles.length <= 1) {
      entry.cohesion = 1
      return 1
    }
    let min = 1
    for (let i = 0; i < entry.titles.length; i += 1) {
      for (let j = i + 1; j < entry.titles.length; j += 1) {
        min = Math.min(min, semanticSimilarity(entry.titles[i], entry.titles[j], this.weightFor, this.translate))
      }
    }
    entry.cohesion = min
    return min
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
    const rarePostings: Array<{ id: string; weight: number }> = []
    for (const [key, value] of sourceSignals(query, this.translate(query.headline), true)) {
      const ids = this.bySignal.get(key)
      if (!ids || (!key.startsWith('title:') && ids.size > Math.max(120, this.entries.size * 0.25))) continue
      const baseKey = key.startsWith('word:') ? key.slice(5) : key
      const weight = value * this.idfFactor(ids.size) * staticNewsTermWeight(baseKey)
      for (const id of ids) ranks.set(id, (ranks.get(id) ?? 0) + weight)
      if (!key.startsWith('title:') && ids.size <= 32) {
        for (const id of ids) rarePostings.push({ id, weight })
      }
      if ((key.startsWith('model:') || key.startsWith('title:')) && ids.size === 1) {
        for (const id of ids) specificMatches.add(id)
      }
    }

    const pick = (ids: Iterable<string>) => {
      let best: { id: string; score: number } | null = null
      for (const id of ids) {
        const entry = this.entries.get(id)!
        if (!eligible(entry)) continue
        const titleScores = entry.titles.map((title) => semanticSimilarity(query, title, this.weightFor, this.translate))
        const core = Math.max(...titleScores)
        if (core < threshold * 0.82) continue
        const centroidFit = computeWeightedSimilarity(query.weights, entry.centroid, this.weightFor)
        // 时间跨度衰减（运行时增量匹配）：窗口内相距越远可信度越低。
        const decay = timeSpanDecayFactor(Math.abs(time - entry.updatedMs), windowMs)
        let score = Math.max(core, core * 0.65 + centroidFit * 0.35) * decay
        // 抗链式桥接一致性：多来源簇若自身成员不凝聚，只在单一成员上勉强过线时不得继续吸并新来源。
        if (entry.titles.length > 1) {
          const bestIndex = titleScores.indexOf(core)
          const support = Math.max(0, ...titleScores.filter((_, index) => index !== bestIndex))
          const cohesion = this.cohesionOf(entry)
          if (cohesion < threshold * 0.35 && core < threshold + 0.08 && support < threshold * 0.75) continue
          if (support < threshold * 0.5) score *= 0.9
        }
        if (score >= threshold && (!best || score > best.score || (score === best.score && id.localeCompare(best.id) < 0))) {
          best = { id, score }
        }
      }
      return best
    }
    const specific = pick(specificMatches)
    if (specific && specific.score >= Math.max(0.34, threshold)) return specific
    const ranked = [...ranks].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([id]) => id)
    // Top-32 候选池：罕见信号（低文档频率）Posting + 综合排名前序，避免高频泛词淹没稀有型号/数字信号。
    const rarePool = [...rarePostings]
      .sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id))
      .map((item) => item.id)
    const pool: string[] = []
    const seen = new Set<string>()
    for (const id of [...rarePool, ...ranked]) {
      if (seen.has(id)) continue
      seen.add(id)
      pool.push(id)
      if (pool.length >= 32) break
    }
    return pick(pool)
  }

  /**
   * 灰区候选接口：返回与查询词法相似度落在 [low, high) 的候选（供可选 Embedding 重排按需触发）。
   * 默认关闭的 Zero-AI 路径不会调用；仅显式启用且 limits 配额允许时由运行时重排层消费。
   */
  findGrayZoneCandidates(
    source: ClusterMatchSource,
    options: { low?: number; high?: number; threshold?: number; excludeIds?: ReadonlySet<string>; limit?: number } = {},
  ): Array<{ id: string; headline: string; neutralSummary: string; lexicalScore: number }> {
    const low = options.low ?? 0.14
    const high = options.high ?? 0.36
    const threshold = options.threshold ?? DEFAULT_SIMILARITY_THRESHOLD
    const limit = Math.max(1, Math.min(8, options.limit ?? 4))
    const query = features(source.title, source.excerpt)
    const time = Date.parse(source.publishedAt)
    const windowMs = this.windowHours * 3_600_000
    const eligible = (entry: CandidateEntry) => !(Math.abs(time - entry.updatedMs) > windowMs)
    const ranks = new Map<string, number>()
    for (const [key, value] of sourceSignals(query, this.translate(query.headline), true)) {
      const ids = this.bySignal.get(key)
      if (!ids || (!key.startsWith('title:') && ids.size > Math.max(120, this.entries.size * 0.25))) continue
      const baseKey = key.startsWith('word:') ? key.slice(5) : key
      const weight = value * this.idfFactor(ids.size) * staticNewsTermWeight(baseKey)
      for (const id of ids) ranks.set(id, (ranks.get(id) ?? 0) + weight)
    }
    const excluded = options.excludeIds ?? new Set<string>()
    const ranked = [...ranks].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([id]) => id).slice(0, 32)
    const found: Array<{ id: string; headline: string; neutralSummary: string; lexicalScore: number }> = []
    for (const id of ranked) {
      if (excluded.has(id)) continue
      const entry = this.entries.get(id)
      if (!entry || !eligible(entry)) continue
      const core = Math.max(...entry.titles.map((title) => semanticSimilarity(query, title, this.weightFor, this.translate)))
      const centroidFit = computeWeightedSimilarity(query.weights, entry.centroid, this.weightFor)
      const decay = timeSpanDecayFactor(Math.abs(time - entry.updatedMs), windowMs)
      const lexicalScore = Math.max(core, core * 0.65 + centroidFit * 0.35) * decay
      if (lexicalScore < low || lexicalScore >= high) continue
      if (core >= threshold) continue
      found.push({
        id,
        headline: entry.candidate.headline,
        neutralSummary: entry.candidate.neutralSummary,
        lexicalScore,
      })
    }
    return found.sort((a, b) => b.lexicalScore - a.lexicalScore || a.id.localeCompare(b.id)).slice(0, limit)
  }
}

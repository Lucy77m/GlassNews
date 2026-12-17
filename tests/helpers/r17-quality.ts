import { readFileSync } from 'node:fs'
import { computeTopicSimilarity } from '../../electron/backend/clustering'

export type CorpusItem = {
  id: string
  sourceId: string
  sourceLabel: string
  category: string
  tier: string
  title: string
  excerpt: string
  url: string
  publishedAt: string
  timeBasis: string
}

export type AggregationPair = {
  id: string
  split: 'tuning' | 'validation'
  stratum: string
  itemA: string
  itemB: string
  label: 'same_event' | 'different_event'
}

export type CorpusManifest = {
  collectedAt: string
  windowStart: string
  items: number
  sources: number
  sourceList: string[]
  categories: string[]
  naturalDays: number
  firstPublishedAt: string
  lastPublishedAt: string
  hash: { items: string; aggregationPairs: string }
  aggregationPairs: { tuning: { total: number; positives: number; negatives: number }; validation: { total: number; positives: number; negatives: number } }
  splits: { method: string; boundary: string }
  collection: { method: string; failures: string }
  annotation: Record<string, unknown>
  changePairs: { status: string; reason: string }
}

export type PairOutcome = {
  id: string
  stratum: string
  label: 'same_event' | 'different_event'
  prediction: 'same_event' | 'different_event'
  score: number
  aTitle: string
  bTitle: string
  aSource: string
  bSource: string
  pairLanguage: string
}

export type Metrics = {
  total: number
  positives: number
  negatives: number
  tp: number
  fp: number
  fn: number
  tn: number
  precision: number
  recall: number
  f1: number
}

function langOf(text: string): string {
  if (/[\u3040-\u30ff]/.test(text)) return 'ja'
  if (/[\uac00-\ud7af]/.test(text)) return 'ko'
  if (/[\u4e00-\u9fff]/.test(text)) return 'zh'
  return 'en'
}

export function loadCorpus() {
  const dir = 'tests/fixtures/r17-corpus'
  const manifest = JSON.parse(readFileSync(`${dir}/manifest.json`, 'utf8')) as CorpusManifest
  const items = JSON.parse(readFileSync(`${dir}/items.json`, 'utf8')) as CorpusItem[]
  const pairs = JSON.parse(readFileSync(`${dir}/aggregation-pairs.json`, 'utf8')) as {
    tuning: AggregationPair[]
    validation: AggregationPair[]
  }
  const byId = new Map(items.map((item) => [item.id, item]))
  return { manifest, items, pairs, byId }
}

function summarize(outcomes: PairOutcome[]): Metrics {
  let tp = 0, fp = 0, fn = 0, tn = 0
  for (const o of outcomes) {
    const pred = o.prediction === 'same_event'
    const truth = o.label === 'same_event'
    if (pred && truth) tp++
    else if (pred) fp++
    else if (truth) fn++
    else tn++
  }
  const precision = tp + fp ? tp / (tp + fp) : 1
  const recall = tp + fn ? tp / (tp + fn) : 0
  return {
    total: outcomes.length, positives: tp + fn, negatives: fp + tn, tp, fp, fn, tn,
    precision, recall, f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0,
  }
}

export function evaluateCorpus(threshold = 0.24, windowHours = 48) {
  const { manifest, items, pairs, byId } = loadCorpus()
  const run = (list: AggregationPair[]): PairOutcome[] => list.map((pair) => {
    const a = byId.get(pair.itemA)
    const b = byId.get(pair.itemB)
    if (!a || !b) throw new Error(`Missing item for pair ${pair.id}`)
    const score = computeTopicSimilarity(
      { title: a.title, excerpt: a.excerpt, url: a.url, publishedAt: a.publishedAt, publisher: a.sourceId },
      { headline: b.title, neutralSummary: b.excerpt, updatedAt: b.publishedAt, sourceUrls: [b.url] },
      { windowMs: windowHours * 3_600_000 },
    )
    return {
      id: pair.id, stratum: pair.stratum, label: pair.label,
      prediction: score >= threshold ? 'same_event' : 'different_event',
      score: Number(score.toFixed(4)), aTitle: a.title, bTitle: b.title, aSource: a.sourceId, bSource: b.sourceId,
      pairLanguage: `${langOf(a.title)}-${langOf(b.title)}`,
    }
  })
  const tuning = run(pairs.tuning)
  const validation = run(pairs.validation)
  const validationByLanguage: Record<string, Metrics> = {}
  const languages = new Map<string, PairOutcome[]>()
  for (const o of validation) {
    const key = o.pairLanguage
    languages.set(key, [...(languages.get(key) ?? []), o])
  }
  for (const [key, list] of languages) validationByLanguage[key] = summarize(list)
  return {
    threshold, windowHours, manifest,
    tuning: { metrics: summarize(tuning), outcomes: tuning },
    validation: {
      metrics: summarize(validation),
      byLanguage: validationByLanguage,
      byStratum: Object.fromEntries([...new Set(validation.map((o) => o.stratum))].map((stratum) => [stratum, summarize(validation.filter((o) => o.stratum === stratum))])),
      falseMerges: validation.filter((o) => o.prediction === 'same_event' && o.label === 'different_event'),
      misses: validation.filter((o) => o.prediction === 'different_event' && o.label === 'same_event'),
      outcomes: validation,
    },
    dataset: {
      items: items.length,
      sources: manifest.sources,
      categories: manifest.categories,
      naturalDays: manifest.naturalDays,
      validationPairs: pairs.validation.length,
      validationPositives: pairs.validation.filter((p) => p.label === 'same_event').length,
      validationNegatives: pairs.validation.filter((p) => p.label === 'different_event').length,
      tuningPairs: pairs.tuning.length,
      tuningPositives: pairs.tuning.filter((p) => p.label === 'same_event').length,
    },
  }
}

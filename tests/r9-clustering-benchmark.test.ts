import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import type { SourceItem } from '../src/contracts/glassnews'
import { CandidateIndex, computeClusterHeat, extractEventNumbers, inferTopicCategory } from '../electron/backend/clustering'
import { BILINGUAL_ENTITY_GROUPS, BILINGUAL_FACET_GROUPS, normalizeClusteringText } from '../electron/backend/clustering-ontology'
import { selectRepresentativeSource } from '../electron/backend/topic-store'

vi.mock('electron', () => ({ app: {} }))

const golden = JSON.parse(readFileSync('tests/fixtures/clustering-golden.json', 'utf8')) as {
  comparisons: Array<{ id: string; a: string; b: string; match: boolean; url?: string; events: string[] }>
  classifications: Array<{ id: string; title: string; category: string }>
  events: Array<{ id: string; en: string; zh: string; reference: string }>
}
const now = '2026-12-15T00:00:00Z'

it('meets the bilingual precision, recall, F1 and classification gates', () => {
  expect(BILINGUAL_ENTITY_GROUPS.length).toBeGreaterThanOrEqual(200)
  expect(BILINGUAL_FACET_GROUPS.length).toBeGreaterThanOrEqual(50)
  expect(new Set(BILINGUAL_ENTITY_GROUPS.map(({ id }) => id)).size).toBe(BILINGUAL_ENTITY_GROUPS.length)
  expect(golden.comparisons.filter(({ match }) => match).length).toBeGreaterThanOrEqual(25)
  expect(golden.comparisons.filter(({ match }) => !match).length).toBeGreaterThanOrEqual(25)
  expect(golden.classifications.length).toBeGreaterThanOrEqual(20)
  let tp = 0
  let fp = 0
  let fn = 0
  const errors: string[] = []
  for (const pair of golden.comparisons) {
    const index = new CandidateIndex([{ id: pair.id, headline: pair.b, neutralSummary: '', updatedAt: now }])
    const result = index.match({ title: pair.a, excerpt: '', publishedAt: now, url: pair.url })
    if (result && pair.match) tp++
    else if (result) fp++
    else if (pair.match) fn++
    if (Boolean(result) !== pair.match) errors.push(`${pair.id} (${result ? 'false merge ' + result.score.toFixed(3) : 'miss'})`)
  }
  const precision = tp / (tp + fp)
  const recall = tp / (tp + fn)
  const f1 = 2 * precision * recall / (precision + recall)
  const negativeCount = golden.comparisons.filter(({ match }) => !match).length
  const misclassified = golden.classifications.flatMap(({ id, title, category }) => {
    const predicted = inferTopicCategory(title)
    return predicted === category ? [] : [`${id}: ${predicted} ≠ ${category}`]
  })
  const categoryAccuracy = 1 - misclassified.length / golden.classifications.length
  process.stdout.write('R9 Golden ' + JSON.stringify({
    precision, recall, f1, falseMergeRate: fp / negativeCount, categoryAccuracy, tp, fp, fn, errors, misclassified,
  }) + '\n')
  expect(precision, errors.join('\n')).toBeGreaterThanOrEqual(0.95)
  expect(recall, errors.join('\n')).toBeGreaterThanOrEqual(0.90)
  expect(f1, errors.join('\n')).toBeGreaterThanOrEqual(0.92)
  expect(categoryAccuracy, misclassified.join('\n')).toBeGreaterThanOrEqual(0.94)
})

it('keeps the candidate lookup under 250 ms for 300 queries across 1,000 topics', () => {
  const candidates = Array.from({ length: 1000 }, (_, i) => {
    const event = golden.events[i % golden.events.length]!
    return { id: String(i), headline: `${event.en} — release batch dossier-${i}`, neutralSummary: '', updatedAt: now }
  })
  const queries = candidates.slice(0, 300).map(({ id }, i) => ({
    title: `${golden.events[i % golden.events.length]!.zh} dossier-${id}`, excerpt: '', publishedAt: now,
  }))
  const prepareStarted = performance.now()
  const index = new CandidateIndex(candidates)
  const start = performance.now()
  const output = queries.map((query) => index.match(query))
  const elapsed = performance.now() - start
  const total = start - prepareStarted + elapsed
  process.stdout.write('R9 300×1000 ' + JSON.stringify({ lookupMs: elapsed, indexMs: start - prepareStarted, totalMs: total }) + '\n')
  expect(output.filter((item, i) => item?.id === String(i))).toHaveLength(300)
  expect(elapsed).toBeLessThan(250)
})

it('bridges with cached translations and prefers a complete Chinese title from a publisher', () => {
  const headline = 'Bennu dust lands in Utah'
  const translated = '贝努小行星尘埃样本降落犹他州'
  const source = { title: headline, excerpt: '', publishedAt: now }
  const index = new CandidateIndex([{ id: 'space', headline: translated, neutralSummary: '', updatedAt: now }],
    new Map([[headline, translated]]))
  expect(index.match(source)?.id).toBe('space')
  const withTitle = (title: string, platform: SourceItem['platform'], region: SourceItem['region']) =>
    ({ id: title, title, platform, region, excerpt: '', publishedAt: now, sourceRank: 1, engagementScore: 5 } as SourceItem)
  const short = withTitle('会宁地震', 'weibo', 'cn')
  const wire = withTitle('【快讯】甘肃会宁发生地震，现场救援工作持续进行', 'cls', 'cn')
  const clean = withTitle('甘肃会宁地震后，救援队继续搜救受灾居民', 'rss', 'cn')
  const foreign = withTitle('Rescuers look for survivors after earthquake in Huining', 'rss', 'en')
  expect(selectRepresentativeSource([short, wire, clean, foreign])).toBe(clean)
  expect(normalizeClusteringText('【快讯】OpenAI 推出 ＧＰＴ‑6.3 与 Rosalía')).toBe('openai 推出 gpt-6.3 与 rosalia')
  expect([...extractEventNumbers('2026年12月14日会宁发生5.8级地震，62人遇难，报价 €70')])
    .toEqual(expect.arrayContaining(['magnitude:5.8', 'people:62', 'eur:70']))
  const old = { ...short, publishedAt: new Date(Date.parse(now) - 38 * 3_600_000).toISOString() }
  expect(computeClusterHeat([short], Date.parse(now))).toBeGreaterThan(computeClusterHeat([old], Date.parse(now)))
  expect(inferTopicCategory('AI 提升办公效率与长文阅读体验')).toBe('ai')
})

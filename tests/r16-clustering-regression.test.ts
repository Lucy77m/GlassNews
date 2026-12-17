import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { CandidateIndex, inferTopicCategory } from '../electron/backend/clustering'

type Event = { id: string; en: string; zh: string; category: string }
type Comparison = { id: string; a: string; b: string; match: boolean; url?: string }
const golden = JSON.parse(readFileSync('tests/fixtures/clustering-golden.json', 'utf8')) as {
  events: Event[]
  comparisons: Comparison[]
  classifications: Array<{ title: string; category: string }>
}

it('checks both headline directions, next-day rewrites and distinct events in 300 regression cases', () => {
  const firstDay = '2026-12-15T00:00:00Z'
  const nextDay = '2026-12-16T00:00:00Z'
  const seed = golden.comparisons.map((pair) => ({ ...pair, publishedAt: firstDay }))
  const reverse = golden.comparisons.filter(({ match }) => match).map((pair) =>
    ({ ...pair, a: pair.b, b: pair.a, id: pair.id + '-next-day', publishedAt: nextDay }))
  const distinct: typeof seed = []
  // Start with nearby versions and names in the curated R9 event list.
  for (let distance = 1; distance < golden.events.length; distance++) {
    for (const [index, left] of golden.events.entries()) {
      const right = golden.events[index + distance]
      if (!right) continue
      distinct.push({ id: left.id + '/' + right.id, a: left.en, b: right.zh, match: false, publishedAt: firstDay })
    }
  }
  const comparisons = [...seed, ...reverse, ...distinct.slice(0, 300 - seed.length - reverse.length)]
  let correct = 0
  let incorrect = 0
  let missed = 0
  const errors: string[] = []
  for (const pair of comparisons) {
    const index = new CandidateIndex([{ id: pair.id, headline: pair.b, neutralSummary: '', updatedAt: firstDay }])
    const result = index.match({ title: pair.a, excerpt: '', publishedAt: pair.publishedAt, url: pair.url })
    if (result && pair.match) correct++
    else if (result) incorrect++
    else if (pair.match) missed++
    if (Boolean(result) !== pair.match) errors.push(pair.id)
  }
  const precision = correct / (correct + incorrect)
  const recall = correct / (correct + missed)
  const categoryAccuracy = golden.classifications.filter(({ title, category }) => inferTopicCategory(title) === category).length /
    golden.classifications.length
  process.stdout.write('R16 derived clustering regression ' + JSON.stringify({ precision, recall, categoryAccuracy, cases: comparisons.length, errors }) + '\n')
  expect(comparisons).toHaveLength(300)
  expect(precision, errors.join(', ')).toBeGreaterThanOrEqual(0.97)
  expect(recall, errors.join(', ')).toBeGreaterThanOrEqual(0.90)
  expect(categoryAccuracy).toBeGreaterThanOrEqual(0.95)
})


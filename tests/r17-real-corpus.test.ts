import { mkdirSync, writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { computeTopicSimilarity } from '../electron/backend/clustering'
import { evaluateCorpus, loadCorpus } from './helpers/r17-quality'

const { manifest, items, pairs, byId } = loadCorpus()

it('freezes an independent real-world corpus with labelled, leak-checked pairs', () => {
  expect(manifest.items).toBe(items.length)
  expect(manifest.sources).toBeGreaterThanOrEqual(12)
  expect(new Set(items.map((item) => item.sourceId)).size).toBe(manifest.sources)
  expect(manifest.naturalDays).toBeGreaterThanOrEqual(7)
  expect(manifest.categories.length).toBeGreaterThanOrEqual(6)
  expect(new Set(items.map((item) => item.id)).size).toBe(items.length)
  expect(items.every((item) => item.timeBasis === 'source-published')).toBe(true)
  expect(items.every((item) => /^https?:\/\//.test(item.url))).toBe(true)

  expect(pairs.validation.length).toBeGreaterThanOrEqual(600)
  expect(pairs.validation.filter((p) => p.label === 'same_event').length).toBeGreaterThanOrEqual(200)
  expect(pairs.tuning.length).toBeGreaterThan(0)
  expect(new Set([...pairs.tuning, ...pairs.validation].map((p) => p.id)).size).toBe(pairs.tuning.length + pairs.validation.length)
  for (const pair of [...pairs.tuning, ...pairs.validation]) {
    expect(['same_event', 'different_event']).toContain(pair.label)
    expect(byId.get(pair.itemA)?.sourceId).not.toBe(byId.get(pair.itemB)?.sourceId)
    const gap = Math.abs(Date.parse(byId.get(pair.itemA)!.publishedAt) - Date.parse(byId.get(pair.itemB)!.publishedAt))
    expect(gap).toBeLessThanOrEqual(48 * 3_600_000)
  }
  // Split check: no pair item crosses the 2026-12-15T00:00:00Z boundary.
  const boundary = Date.parse(manifest.splits.boundary)
  for (const pair of pairs.tuning) {
    expect(Date.parse(byId.get(pair.itemA)!.publishedAt)).toBeLessThan(boundary)
    expect(Date.parse(byId.get(pair.itemB)!.publishedAt)).toBeLessThan(boundary)
  }
  for (const pair of pairs.validation) {
    expect(Date.parse(byId.get(pair.itemA)!.publishedAt)).toBeGreaterThanOrEqual(boundary)
    expect(Date.parse(byId.get(pair.itemB)!.publishedAt)).toBeGreaterThanOrEqual(boundary)
  }
  // Boundary contamination check: no validation item is token-linked (>=2 rare tokens, <=48h) to a tuning item.
  const stop = new Set('the a an and or of to in on for at by with from as is are was were be been it its this that these those after before over under new says said will would can could has have had not but than into out up down about more most very just also you your we our they their he she his her i my me then so if no yes one two three first last year years day days week weeks time times amid via per against among between during without within while when where who whom which what how why all any some such only own same other another'.split(' '))
  const tokenize = (text: string) => {
    const s = text.toLowerCase().replace(/['’]s\b/g, '')
    const out = new Set<string>()
    for (const m of s.matchAll(/[a-z][a-z0-9'-]{2,}/g)) {
      const w = m[0].replace(/^[-']+|[-']+$/g, '')
      if (w.length >= 3 && !stop.has(w)) out.add(w)
    }
    const cjk = s.replace(/[^\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]+/g, ' ')
    for (const seg of cjk.split(' ')) {
      if (seg.length < 2) continue
      for (let i = 0; i < seg.length - 1; i++) out.add(seg.slice(i, i + 2))
    }
    return out
  }
  const itemTokens = new Map(items.map((item) => [item.id, tokenize(`${item.title} ${item.excerpt}`)]))
  const df = new Map<string, number>()
  for (const toks of itemTokens.values()) for (const tok of toks) df.set(tok, (df.get(tok) ?? 0) + 1)
  const rare = (tok: string) => tok.length >= 3 && (df.get(tok) ?? 0) <= 25
  const tuningIds = new Set(pairs.tuning.flatMap((p) => [p.itemA, p.itemB]))
  const validationIds = new Set(pairs.validation.flatMap((p) => [p.itemA, p.itemB]))
  let contaminated = 0
  for (const vid of validationIds) {
    const v = byId.get(vid)!
    const vTokens = itemTokens.get(vid)!
    for (const tid of tuningIds) {
      const t = byId.get(tid)!
      if (Math.abs(Date.parse(v.publishedAt) - Date.parse(t.publishedAt)) > 48 * 3_600_000) continue
      const tTokens = itemTokens.get(tid)!
      const [small, large] = vTokens.size < tTokens.size ? [vTokens, tTokens] : [tTokens, vTokens]
      let shared = 0
      for (const tok of small) if (large.has(tok) && rare(tok)) shared++
      if (shared >= 2) contaminated++
    }
  }
  expect(contaminated).toBe(0)
  expect(manifest.changePairs.status).toBe('NOT_RUN')
})

it('reports real-corpus clustering metrics without hiding collisions', () => {
  const report = evaluateCorpus(0.24, 48)
  mkdirSync('artifacts/r17', { recursive: true })
  writeFileSync('artifacts/r17/quality-report.json', JSON.stringify({
    dataset: report.dataset,
    threshold: report.threshold,
    tuning: report.tuning.metrics,
    validation: report.validation.metrics,
    validationByLanguage: report.validation.byLanguage,
    validationByStratum: report.validation.byStratum,
    falseMerges: report.validation.falseMerges.map((o) => ({ id: o.id, score: o.score, stratum: o.stratum, a: o.aTitle, b: o.bTitle })),
    misses: report.validation.misses.map((o) => ({ id: o.id, score: o.score, stratum: o.stratum, a: o.aTitle, b: o.bTitle })),
  }, null, 1))
  console.log('R17 real corpus metrics', JSON.stringify({
    dataset: report.dataset,
    threshold: report.threshold,
    tuning: report.tuning.metrics,
    validation: report.validation.metrics,
    byLanguage: report.validation.byLanguage,
    byStratum: report.validation.byStratum,
  }))
  // The engine's public threshold is 0.24 and has not been tuned on the frozen split.
  const sample = computeTopicSimilarity(
    { title: 'Example event headline', excerpt: 'Example excerpt', publishedAt: '2026-12-16T00:00:00.000Z' },
    { headline: 'Example event headline', neutralSummary: 'Example excerpt', updatedAt: '2026-12-16T00:00:00.000Z' },
    { windowMs: 48 * 3_600_000 },
  )
  expect(sample).toBeGreaterThan(0.9)
})

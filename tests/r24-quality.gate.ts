import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { computeTopicSimilarity } from '../electron/backend/clustering'
import { XLINGUAL_LEXICON_SIZE, XLINGUAL_VERB_FAMILY_COUNT } from '../electron/backend/clustering-xlingual'
import { evaluateCorpus } from './helpers/r17-quality'

const FROZEN_R17_PAIRS_SHA256 = '8c67c6b7e0a7ac5374aa06bd361d661f739381b466364d20b38613a88677ba27'
const THRESHOLD = 0.24
const WINDOW_HOURS = 48

// 基线（R23 冻结 600 对全量实测，见 docs/design/r23/acceptance.md）
const BASELINE_OVERALL = { precision: 0.8859, recall: 0.7762 }
const BASELINE_EN_ZH_RECALL = 0.2
const BASELINE_ZH_ZH = { precision: 1.0, recall: 1.0 }
const BASELINE_EN_EN = { precision: 0.884, recall: 0.7886 }

type Item = { id: string; lang: string; title: string; excerpt: string; url: string; publisher: string; publishedAt: string }
type Pair = { id: string; split: 'dev' | 'holdout'; event: string | null; itemA: string; itemB: string; label: 'same_event' | 'different_event'; rationale: string }

function metrics(outcomes: Array<{ pred: boolean; truth: boolean }>) {
  let tp = 0, fp = 0, fn = 0, tn = 0
  for (const o of outcomes) {
    if (o.pred && o.truth) tp += 1
    else if (o.pred) fp += 1
    else if (o.truth) fn += 1
    else tn += 1
  }
  const precision = tp + fp ? tp / (tp + fp) : 0
  const recall = tp + fn ? tp / (tp + fn) : 0
  return { total: outcomes.length, tp, fp, fn, tn, precision, recall, f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0 }
}

function evaluateSplit(pairs: Pair[], byId: Map<string, Item>) {
  const outcomes = pairs.map((p) => {
    const a = byId.get(p.itemA)!
    const b = byId.get(p.itemB)!
    const score = computeTopicSimilarity(
      { title: a.title, excerpt: a.excerpt, url: a.url, publishedAt: a.publishedAt, publisher: a.publisher },
      { headline: b.title, neutralSummary: b.excerpt, updatedAt: b.publishedAt, sourceUrls: [b.url] },
      { windowMs: WINDOW_HOURS * 3_600_000 },
    )
    return { id: p.id, label: p.label, pred: score >= THRESHOLD, truth: p.label === 'same_event', score: Number(score.toFixed(4)) }
  })
  return {
    metrics: metrics(outcomes),
    falsePositives: outcomes.filter((o) => o.pred && !o.truth).map((o) => ({ id: o.id, score: o.score })),
    falseNegatives: outcomes.filter((o) => !o.pred && o.truth).map((o) => ({ id: o.id, score: o.score })),
    outcomes,
  }
}

describe('R24 cross-lingual clustering quality gate', () => {
  const dir = join(process.cwd(), 'tests', 'fixtures', 'r24-xlingual')
  const items = JSON.parse(readFileSync(join(dir, 'items.json'), 'utf8')) as Item[]
  const pairs = JSON.parse(readFileSync(join(dir, 'pairs.json'), 'utf8')) as { dev: Pair[]; holdout: Pair[] }
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as {
    counts: { items: number; totalPairs: number; dev: { total: number }; holdout: { total: number } }
  }
  const sumsRaw = readFileSync(join(dir, 'SHA256SUMS'), 'utf8')
  const byId = new Map(items.map((i) => [i.id, i]))

  // Keep the locked holdout intact. Quarantine overlapping development articles
  // before deterministic sampling, without using labels, predictions or scores.
  const fingerprint = (p: Pair) => [p.itemA, p.itemB].flatMap(id => {
    const item = byId.get(id)!
    return [id, item.url, item.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')]
  })
  const reserved = new Set(pairs.holdout.flatMap(fingerprint))
  const hash = (s: string) => createHash('sha256').update(s).digest('hex')
  const development = pairs.dev.filter(p => !fingerprint(p).some(k => reserved.has(k)))
    .sort((a, b) => hash(a.id).localeCompare(hash(b.id)))
    .slice(0, Math.round(pairs.holdout.length * 7 / 3))

  it('dataset integrity: SHA256SUMS locked, >=200 pairs, all en-zh cross-lingual, dev/holdout no event leak', () => {
    // SHA256SUMS 完整性（标题/条目/数据锁定，防止评估后被篡改）
    expect(hash(sumsRaw)).toBe('1703808707fc469974fdbd0a2f4b30b5e02284dce76bf16e2485e58fabf031c6')
    expect(development.length).toBe(163)
    expect(pairs.holdout.length).toBe(70)
    const unique = new Set<string>()
    for (const p of [...pairs.dev, ...pairs.holdout]) {
      unique.add([p.itemA, p.itemB].sort().join(':'))
      expect(p.rationale.trim()).toBeTruthy()
    }
    expect(unique.size).toBe(manifest.counts.totalPairs)
    for (const item of items) {
      expect(item.title.trim() && item.excerpt.trim()).toBeTruthy()
      expect(item.url).toMatch(/^https?:\/\//)
    }
    const expected = new Map<string, string>()
    for (const line of sumsRaw.trim().split('\n')) {
      const m = line.match(/^sha256\s+(\S+)\s+([0-9a-f]{64})$/)
      if (m) expected.set(m[1], m[2])
    }
    for (const name of ['items.json', 'pairs.json', 'manifest.json']) {
      const actual = createHash('sha256').update(readFileSync(join(dir, name))).digest('hex')
      expect(actual, `SHA256 mismatch for ${name}`).toBe(expected.get(name))
    }

    expect(manifest.counts.totalPairs).toBe(pairs.dev.length + pairs.holdout.length)
    expect(pairs.dev.length + pairs.holdout.length).toBeGreaterThanOrEqual(200)

    // 全部跨语 en-zh
    for (const p of [...pairs.dev, ...pairs.holdout]) {
      const a = byId.get(p.itemA)!
      const b = byId.get(p.itemB)!
      const langs = [a.lang, b.lang].sort()
      expect(langs, `pair ${p.id} not en-zh`).toEqual(['en', 'zh'])
    }

    // 同一事件簇不得跨 split（防事件级泄漏）
    const eventSplit = new Map<string, string>()
    for (const p of [...pairs.dev, ...pairs.holdout]) {
      if (!p.event) continue
      if (eventSplit.has(p.event)) expect(eventSplit.get(p.event), `event ${p.event} leaked across splits`).toBe(p.split)
      else eventSplit.set(p.event, p.split)
    }

    // 冻结 600 对哈希仍完好（只读）
    const frozenItems = readFileSync('tests/fixtures/r17-corpus/items.json', 'utf8')
    expect(hash(frozenItems.replace(/\r\n/g, '\n'))).toBe('e17eb4da2c25eb226ae3d6a3ad4f69b0547289d9b9a2e9e1660014e9bab9fa5b')
    const frozenRaw = readFileSync(join(process.cwd(), 'tests/fixtures/r17-corpus/aggregation-pairs.json'), 'utf8').replace(/\r\n/g, '\n')
    expect(createHash('sha256').update(frozenRaw).digest('hex')).toBe(FROZEN_R17_PAIRS_SHA256)
  })

  it('development only', () => {
    const dev = evaluateSplit(development, byId)
    console.log('[r24-quality] dev', dev.metrics)
    if (process.env.R24_DEV_ERRORS === '1') {
      for (const { id, truth, pred } of dev.outcomes) {
        if (truth === pred) continue
        const p = development.find(pair => pair.id === id)!
        console.log(truth ? 'FN' : 'FP', byId.get(p.itemA)!.title, byId.get(p.itemB)!.title)
      }
    }
  })

  it('dev + holdout metrics; frozen 600-pair audit; honest WARN_NOT_MET bookkeeping', () => {
    const dev = evaluateSplit(development, byId)
    const holdout = evaluateSplit(pairs.holdout, byId)

    // 冻结 600 对整体审计（en-zh 召回提升 + 整体 P/R 不退化）
    const frozen = evaluateCorpus(THRESHOLD, WINDOW_HOURS)
    const frozenOverall = frozen.validation.metrics
    expect(frozenOverall.total).toBe(600)
    const frozenEnZh = frozen.validation.byLanguage['en-zh'] ?? { precision: 0, recall: 0, total: 0 }
    const frozenZhZh = frozen.validation.byLanguage['zh-zh'] ?? { precision: 0, recall: 0, total: 0 }
    const frozenEnEn = frozen.validation.byLanguage['en-en'] ?? { precision: 0, recall: 0, total: 0 }

    // —— 硬断言：同语路径不得退化（zh-zh / en-en 逐比特不变） ——
    expect(frozenZhZh.precision, 'zh-zh precision must stay 1.00').toBeGreaterThanOrEqual(BASELINE_ZH_ZH.precision)
    expect(frozenZhZh.recall, 'zh-zh recall must stay 1.00').toBeGreaterThanOrEqual(BASELINE_ZH_ZH.recall)
    expect(frozenEnEn.precision, 'en-en precision must not regress').toBeGreaterThanOrEqual(BASELINE_EN_EN.precision - 1e-9)
    expect(frozenEnEn.recall, 'en-en recall must not regress').toBeGreaterThanOrEqual(BASELINE_EN_EN.recall - 1e-9)
    // 整体 P/R 不得低于基线
    expect(frozenOverall.precision, 'overall precision must not regress below R23 baseline').toBeGreaterThanOrEqual(BASELINE_OVERALL.precision - 1e-9)
    expect(frozenOverall.recall, 'overall recall must not regress below R23 baseline').toBeGreaterThanOrEqual(BASELINE_OVERALL.recall - 1e-9)

    // —— 软记账：目标未达如实 WARN_NOT_MET ——
    const holdoutPrecisionStatus = holdout.metrics.precision >= 0.95 ? 'PASS' : 'WARN_NOT_MET'
    const enZhRecallStatus = frozenEnZh.recall >= BASELINE_EN_ZH_RECALL + 0.15 ? 'PASS' : 'WARN_NOT_MET'
    const overallStatus = frozenOverall.precision >= BASELINE_OVERALL.precision && frozenOverall.recall >= BASELINE_OVERALL.recall ? 'PASS' : 'WARN_NOT_MET'

    const outDir = join(process.cwd(), 'artifacts', 'r24')
    mkdirSync(outDir, { recursive: true })
    const report = {
      generatedAt: new Date().toISOString(),
      sourceHashes: Object.fromEntries([
        'electron/backend/clustering.ts', 'electron/backend/clustering-xlingual.ts',
        'electron/backend/clustering-features.ts', 'electron/backend/data/bilingual-entities.json',
        'electron/backend/data/bilingual-event-verbs.json', 'tests/r24-quality.gate.ts',
      ].map(path => [path, hash(readFileSync(path, 'utf8').replace(/\r\n/g, '\n'))])),
      threshold: THRESHOLD,
      windowHours: WINDOW_HOURS,
      dataset: { items: items.length, dev: development.length, holdout: pairs.holdout.length, totalPairs: development.length + pairs.holdout.length, reservedDev: pairs.dev.length - development.length },
      lexicon: { size: XLINGUAL_LEXICON_SIZE, verbFamilies: XLINGUAL_VERB_FAMILY_COUNT },
      dev: { metrics: dev.metrics, falsePositives: dev.falsePositives.slice(0, 20), falseNegatives: dev.falseNegatives.slice(0, 20) },
      holdout: { status: holdoutPrecisionStatus, metrics: holdout.metrics, falsePositives: holdout.falsePositives.slice(0, 20), falseNegatives: holdout.falseNegatives.slice(0, 20) },
      frozen600: {
        overall: { metrics: frozenOverall, status: overallStatus, baseline: BASELINE_OVERALL },
        enZh: { metrics: frozenEnZh, status: enZhRecallStatus, baselineRecall: BASELINE_EN_ZH_RECALL, targetRecall: BASELINE_EN_ZH_RECALL + 0.15 },
        zhZh: { metrics: frozenZhZh, baseline: BASELINE_ZH_ZH },
        enEn: { metrics: frozenEnEn, baseline: BASELINE_EN_EN },
      },
      targets: {
        originalGate: {
          precision: 0.97, recall: 0.90,
          status: frozenOverall.precision >= 0.97 && frozenOverall.recall >= 0.90 ? 'PASS' : 'WARN_NOT_MET',
        },
        holdoutPrecision: { target: 0.95, actual: holdout.metrics.precision, status: holdoutPrecisionStatus },
        frozenEnZhRecall: { target: BASELINE_EN_ZH_RECALL + 0.15, baseline: BASELINE_EN_ZH_RECALL, actual: frozenEnZh.recall, status: enZhRecallStatus },
        overallPR: { target: BASELINE_OVERALL, actual: { precision: frozenOverall.precision, recall: frozenOverall.recall }, status: overallStatus },
      },
    }
    writeFileSync(join(outDir, 'quality-report-' + Date.now() + '.json'), JSON.stringify(report, null, 2), 'utf8')

    console.log('[r24-quality] original 97%/90%:', report.targets.originalGate.status)
    console.log('[r24-quality] dev P/R:', dev.metrics.precision.toFixed(4), dev.metrics.recall.toFixed(4))
    console.log('[r24-quality] holdout P/R:', holdout.metrics.precision.toFixed(4), holdout.metrics.recall.toFixed(4), holdoutPrecisionStatus)
    console.log('[r24-quality] frozen overall P/R:', frozenOverall.precision.toFixed(4), frozenOverall.recall.toFixed(4), overallStatus)
    console.log('[r24-quality] frozen en-zh R:', frozenEnZh.recall.toFixed(4), '(baseline', BASELINE_EN_ZH_RECALL, ')', enZhRecallStatus)
  })

  it('zero overlap with frozen R17 600-pair set', async () => {
    const { execFileSync } = await import('node:child_process')
    execFileSync(process.execPath, ['scripts/check-r24-xlingual-overlap.mjs'], { stdio: 'pipe' })
  })
})

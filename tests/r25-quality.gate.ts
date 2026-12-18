import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, it } from 'vitest'
import { CandidateIndex, computeTopicSimilarity } from '../electron/backend/clustering'
import { compareLanguages, detectDominantLanguage } from '../electron/backend/clustering-xlingual'
import { evaluateCorpus, loadCorpus } from './helpers/r17-quality'

const THRESHOLD = 0.24
const WINDOW = 48 * 3_600_000
const OLD_REVISION = 'ae3d08a'
const BASELINE_SAME_LANGUAGE = '362bcf8c0015e4b4978cfafe0b2b64ce928afc08946b5a3bd5acb3fb29c33901'
const fixture = 'tests/fixtures/r25-xlingual'
const artifacts = 'artifacts/r25'
const freezeFile = 'docs/design/r25/xlingual-audit-lock.json'
const auditStarted = join(artifacts, 'quality-audit-started.json')
const auditReceipt = join(artifacts, 'quality-audit-receipt.json')
const sourceFiles = [
  'electron/backend/clustering.ts',
  'electron/backend/clustering-xlingual.ts',
  'electron/backend/clustering-features.ts',
  'electron/backend/clustering-ontology.ts',
  'electron/backend/data/bilingual-entities.json',
  'electron/backend/data/bilingual-entities.ts',
  'electron/backend/data/bilingual-event-verbs.json',
  'electron/backend/data/bilingual-event-verbs.ts',
  'src/lib/ai-circle.ts',
  'tests/helpers/r17-quality.ts',
  'tests/r25-quality.gate.ts',
  'vitest.r25-quality.config.ts',
  'scripts/check-r25-xlingual-overlap.mjs',
  'scripts/build-r25-xlingual-fixtures.mjs',
  'scripts/collect-r25-xlingual.mjs',
  'docs/design/r25/xlingual-spotcheck-30.md',
  'docs/design/r25/xlingual-corpus-provenance.md',
  'docs/adr/r25-xlingual-precision.md',
]

type Item = { id: string; title: string; excerpt: string; url: string; publishedAt?: string; publisher: string }
type Pair = { id: string; itemA: string; itemB: string; label: 'same-event' | 'different-event' }
type Dataset = { items: Item[]; pairs: Pair[] }
type Scorer = typeof computeTopicSimilarity
type ReportMetrics = { total: number; tp: number; fp: number; fn: number; tn: number; precision: number; recall: number; f1: number }
type SplitMetrics = { within48Hours: ReportMetrics; contentOnly: ReportMetrics; nearWindow: ReportMetrics; missingTimePairs: number }

const sha = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
const json = <T>(path: string) => JSON.parse(readFileSync(path, 'utf8')) as T
function saveOnce(file: string, data: unknown) {
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' })
}

function fingerprint() {
  return {
    baselineRevision: execFileSync('git', ['rev-parse', OLD_REVISION + '^{commit}'], { encoding: 'utf8' }).trim(),
    threshold: THRESHOLD,
    productionWindowHours: WINDOW / 3_600_000,
    corpusSHA256SUMS: sha(readFileSync(join(fixture, 'SHA256SUMS'))),
    sourceHashes: Object.fromEntries(sourceFiles.map(path =>
      [path, sha(readFileSync(path, 'utf8').replace(/\r\n/g, '\n'))],
    )),
  }
}
type Fingerprint = ReturnType<typeof fingerprint>

async function loadBaseline(): Promise<Scorer> {
  const requireHere = createRequire(import.meta.url)
  const bundlerPath = createRequire(requireHere.resolve('vite')).resolve('rolldown')
  const { rolldown } = await import(/* @vite-ignore */ pathToFileURL(bundlerPath).href)
  // Bake a read-only snapshot from the pinned Git object, never checkout/reset main.
  // Resolution is confined to program modules that this scorer imports.
  const bundle = await rolldown({
    input: resolve('electron/backend/clustering.ts'),
    platform: 'node',
    plugins: [{
      name: 'glassnews-r24-readonly-baseline',
      load(id: string) {
        const path = relative(process.cwd(), id).replace(/\\/g, '/')
        if (!/^(?:src|electron)\/.+\.ts$/.test(path)) return
        return {
          code: execFileSync('git', ['show', OLD_REVISION + ':' + path], { encoding: 'utf8', maxBuffer: 2 * 1024 * 1024 }),
          moduleType: 'ts',
        }
      },
    }],
  })
  try {
    const { output } = await bundle.generate({ format: 'es', codeSplitting: false })
    if (output.length !== 1 || output[0].type !== 'chunk') throw new Error('Expected a single self-contained baseline scorer')
    const url = 'data:text/javascript;base64,' + Buffer.from(output[0].code).toString('base64')
    const { computeTopicSimilarity: baseline } = await import(/* @vite-ignore */ url)
    return baseline as Scorer
  } finally {
    await bundle.close()
  }
}

function measure(data: Dataset, score: Scorer): SplitMetrics {
  const items = new Map(data.items.map(item => [item.id, item]))
  type Row = { truth: boolean; pred: boolean }
  const timed: Row[] = []
  const near: Row[] = []
  const untimed: Row[] = []
  let missingTimePairs = 0
  for (const pair of data.pairs) {
    const a = items.get(pair.itemA)!
    const b = items.get(pair.itemB)!
    const truth = pair.label === 'same-event'
    const delta = Math.abs(Date.parse(a.publishedAt ?? '') - Date.parse(b.publishedAt ?? ''))
    const pred = score(
      { title: a.title, excerpt: a.excerpt, publishedAt: a.publishedAt ?? '', publisher: a.publisher, url: a.url },
      { headline: b.title, neutralSummary: b.excerpt, updatedAt: b.publishedAt, sourceUrls: [b.url] },
      { windowMs: Infinity },
    ) >= THRESHOLD
    // computeTopicSimilarity has this same precheck, before scoring any content.
    // Derive both views from the same prediction to avoid a second holdout pass.
    timed.push({ truth, pred: pred && !(delta > WINDOW) })
    untimed.push({ truth, pred })
    if (Number.isFinite(delta) && delta <= WINDOW) near.push({ truth, pred })
    if (!Number.isFinite(delta)) missingTimePairs++
  }
  const total = (rows: Row[]): ReportMetrics => {
    let tp = 0, fp = 0, fn = 0, tn = 0
    for (const row of rows) {
      if (row.pred && row.truth) tp++
      else if (row.pred) fp++
      else if (row.truth) fn++
      else tn++
    }
    const precision = tp + fp ? tp / (tp + fp) : 0
    const recall = tp + fn ? tp / (tp + fn) : 0
    return { total: rows.length, tp, fp, fn, tn, precision, recall, f1: precision + recall ? 2 * precision * recall / (precision + recall) : 0 }
  }
  return { within48Hours: total(timed), contentOnly: total(untimed), nearWindow: total(near), missingTimePairs }
}

async function frozenProof() {
  execFileSync(process.execPath, ['scripts/check-frozen-clustering-hash.mjs'], { stdio: 'inherit' })
  const frozen = evaluateCorpus(THRESHOLD)
  const overall = frozen.validation.metrics
  const langs = frozen.validation.byLanguage
  expect(overall.total).toBe(600)
  // The public baseline is reported to four decimal places. In addition, compare
  // with the exact pinned baseline counts below (no representational rounding gap).
  expect(Number(overall.precision.toFixed(4))).toBeGreaterThanOrEqual(0.8883)
  expect(Number(overall.recall.toFixed(4))).toBeGreaterThanOrEqual(0.7952)
  expect(langs['zh-zh'].precision).toBe(1)
  expect(langs['zh-zh'].recall).toBe(1)
  expect(langs['en-en'].precision).toBeGreaterThanOrEqual(0.8840)
  expect(langs['en-en'].recall).toBeGreaterThanOrEqual(0.7886)
  expect(langs['en-zh'].recall).toBeGreaterThanOrEqual(0.35)

  // Confirm every same-language direct score AND the index result, not only aggregate P/R.
  const { pairs, byId, items } = loadCorpus()
  const baseline = await loadBaseline()
  const before = measure({
    items: items.map(item => ({ ...item, publisher: item.sourceId })),
    pairs: pairs.validation.map(pair => ({ ...pair, label: pair.label === 'same_event' ? 'same-event' : 'different-event' })),
  }, baseline).within48Hours
  expect(overall.precision).toBeGreaterThanOrEqual(before.precision)
  expect(overall.recall).toBeGreaterThanOrEqual(before.recall)
  const rows = []
  const tally = { en: 0, zh: 0 }
  for (const pair of pairs.validation) {
    const a = byId.get(pair.itemA)!
    const b = byId.get(pair.itemB)!
    const lang = detectDominantLanguage(a.title)
    if ((lang !== 'en' && lang !== 'zh') || lang !== detectDominantLanguage(b.title)) continue
    tally[lang]++
    const source = { title: a.title, excerpt: a.excerpt, publishedAt: a.publishedAt, url: a.url, publisher: a.sourceId }
    const candidate = { id: b.id, headline: b.title, neutralSummary: b.excerpt, updatedAt: b.publishedAt, sourceUrls: [b.url] }
    rows.push([pair.id, computeTopicSimilarity(source, candidate), new CandidateIndex([candidate], undefined, 48).match(source)])
  }
  const sameLanguageSHA256 = sha(JSON.stringify(rows))
  expect(tally).toEqual({ en: 554, zh: 15 })
  expect(sameLanguageSHA256).toBe(BASELINE_SAME_LANGUAGE)
  return { before, overall, byLanguage: langs, sameLanguageSHA256 }
}

function verifyDataset() {
  execFileSync(process.execPath, ['scripts/check-r25-xlingual-overlap.mjs'], { stdio: 'inherit' })
}

const mode = process.env.GLASSNEWS_R25_QUALITY_MODE ?? 'audit'
if (mode === 'dev') {
  it('evaluates just the separated R25 development data', async () => {
    const data = json<Dataset>(join(artifacts, 'corpus-dev.json'))
    expect(data.pairs.length).toBeGreaterThanOrEqual(150)
    const baseline = await loadBaseline()
    const dev = { before: measure(data, baseline), after: measure(data, computeTopicSimilarity) }
    saveOnce(join(artifacts, 'quality-dev-' + Date.now() + '.json'), { generatedAt: new Date().toISOString(), dev })
    console.log(JSON.stringify({ dev }))
  })
} else if (mode === 'control') {
  it('compares aggregate frozen metrics to the unchanged R24 commit; no held-out R25 access', async () => {
    const { pairs, items, byId } = loadCorpus()
    const baseline = await loadBaseline()
    const data = {
      items: items.map(item => ({ ...item, publisher: item.sourceId })),
      pairs: pairs.validation.map(pair => ({ ...pair, label: pair.label === 'same_event' ? 'same-event' : 'different-event' })) as Pair[],
    }
    const aggregate = {
      before: measure(data, baseline).within48Hours,
      after: measure(data, computeTopicSimilarity).within48Hours,
      lostByDecision: {} as Record<string, number>,
      gainedByDecision: {} as Record<string, number>,
    }
    for (const pair of pairs.validation) {
      const a = byId.get(pair.itemA)!
      const b = byId.get(pair.itemB)!
      const source = { ...a, publisher: a.sourceId }
      const candidate = { headline: b.title, neutralSummary: b.excerpt, updatedAt: b.publishedAt, sourceUrls: [b.url] }
      const oldMatch = baseline(source, candidate) >= THRESHOLD
      const newMatch = computeTopicSimilarity(source, candidate) >= THRESHOLD
      if (oldMatch === newMatch) continue
      const decision = compareLanguages(a, b)
      const key = decision === null ? 'unchanged-language-route' : (typeof decision === 'number' ? 'score' : decision)
      const group = oldMatch ? aggregate.lostByDecision : aggregate.gainedByDecision
      group[key] = (group[key] ?? 0) + 1
    }
    console.log(JSON.stringify(aggregate))
  })
} else if (mode === 'freeze') {
  it('freezes the evaluated source and corpus fingerprints without scoring either holdout', async () => {
    verifyDataset()
    const input = fingerprint()
    if (existsSync(freezeFile)) expect(json<{ input: Fingerprint }>(freezeFile).input).toEqual(input)
    const frozen600 = await frozenProof()
    if (!existsSync(freezeFile)) saveOnce(freezeFile, { frozenAt: new Date().toISOString(), input, frozen600 })
    console.log(JSON.stringify({ frozen600 }))
  })
} else if (mode === 'audit') {
  it('audits the frozen R25 holdout once; subsequent runs verify its report, never re-predict', async () => {
    verifyDataset()
    const frozen = json<{ frozenAt: string; input: Fingerprint; frozen600: Awaited<ReturnType<typeof frozenProof>> }>(freezeFile)
    expect(fingerprint()).toEqual(frozen.input)
    if (existsSync(auditReceipt)) {
      const receipt = json<{ report: string; sha256: string }>(auditReceipt)
      expect(receipt.report).toMatch(/^quality-report-\d+\.json$/)
      const report = join(artifacts, receipt.report)
      expect(sha(readFileSync(report))).toBe(receipt.sha256)
      const saved = json<{ input: Fingerprint; status: Record<string, string> }>(report)
      expect(saved.input).toEqual(frozen.input)
      console.log('[r25-quality] verified existing single audit', receipt.report, saved.status)
      return
    }
    if (existsSync(auditStarted)) {
      throw new Error('R25 holdout audit already started without a complete receipt; preserve evidence and do not re-score')
    }
    const baseline = await loadBaseline()
    const items = json<Item[]>(join(fixture, 'items.json'))
    const pairs = json<{ dev: Pair[]; holdout: Pair[] }>(join(fixture, 'pairs.json'))
    const dev = { before: measure({ items, pairs: pairs.dev }, baseline), after: measure({ items, pairs: pairs.dev }, computeTopicSimilarity) }
    mkdirSync(artifacts, { recursive: true })
    // Exclusive lock protects concurrent starts and interrupted runs. Do not retune or
    // discard this lock to get another prediction on the same labeled holdout.
    saveOnce(auditStarted, { startedAt: new Date().toISOString(), input: frozen.input })
    const holdout = {
      before: measure({ items, pairs: pairs.holdout }, baseline),
      after: measure({ items, pairs: pairs.holdout }, computeTopicSimilarity),
    }
    const verdict = (value: number, target: number) => value >= target ? 'PASS' : 'WARN_NOT_MET'
    const status = {
      precision48Hours: verdict(holdout.after.within48Hours.precision, 0.95),
      recall48Hours: verdict(holdout.after.within48Hours.recall, 0.40),
      precisionContentOnly: verdict(holdout.after.contentOnly.precision, 0.95),
      recallContentOnly: verdict(holdout.after.contentOnly.recall, 0.40),
    }
    const reportName = 'quality-report-' + Date.now() + '.json'
    const report = join(artifacts, reportName)
    saveOnce(report, {
      generatedAt: new Date().toISOString(), frozenAt: frozen.frozenAt, input: frozen.input,
      dev, holdout, status, targets: { precision: 0.95, recall: 0.40 }, frozen600: frozen.frozen600,
      note: 'The production 48h filter also rejects temporally distant negatives. The same scores without that filter are reported separately to expose this advantage.',
    })
    saveOnce(auditReceipt, { report: reportName, sha256: sha(readFileSync(report)) })
    console.log('[r25-quality] single audit', reportName, JSON.stringify({ dev, holdout, status }))
  })
} else {
  throw new Error('GLASSNEWS_R25_QUALITY_MODE must be dev, control, freeze, or audit')
}

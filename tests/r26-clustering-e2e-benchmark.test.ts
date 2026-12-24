import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const stub = vi.hoisted(() => ({ root: '' }))

vi.mock('electron', () => ({
  app: { getPath: () => stub.root, getVersion: () => '0.1.1' },
  nativeTheme: { shouldUseDarkColors: false },
  safeStorage: { isEncryptionAvailable: () => false },
}))

import { closeDatabase, getDatabase } from '../electron/backend/database'
import { saveSource, reconcileEmbeddingReranks } from '../electron/backend/topic-store'
import { CandidateIndex } from '../electron/backend/clustering'
import { EmbeddingRerankQuota } from '../electron/backend/embedding-rerank-runtime'
import type { SourceItem } from '../src/contracts/glassnews'

const FIXTURE_DIR = 'tests/fixtures/r26-cluster-benchmark'
const THRESHOLD = 0.24
// Matching only considers the last 72 hours, so the date is pinned next to the frozen snapshot
// (latest item 2026-12-19T15:51Z). Only Date is replaced; timers keep running in real time.
const BENCHMARK_NOW = Date.parse('2026-12-21T11:00:00Z')
const SETTINGS = {
  enabled: true as const,
  provider: 'ollama' as const,
  baseUrl: 'http://127.0.0.1:11434',
  model: 'nomic-embed-text',
  timeoutMs: 8000,
}

type BenchItem = {
  id: string
  clusterId: string
  title: string
  excerpt: string
  url: string
  publisher: string
  lang: 'zh' | 'en'
  publishedAt: string
}

type Manifest = {
  format: string
  counts: { items: number; clusters: number; multiItemClusters: number; languages: { zh: number; en: number }; publishers: number }
  clusters: string[]
  adversarial: {
    digestBlackhole: { anchor: string; targets: string[] }
    chainBridge: { items: string[] }
  }
}

const items = JSON.parse(readFileSync(`${FIXTURE_DIR}/items.json`, 'utf8')) as BenchItem[]
const manifest = JSON.parse(readFileSync(`${FIXTURE_DIR}/manifest.json`, 'utf8')) as Manifest
const itemsRaw = readFileSync(`${FIXTURE_DIR}/items.json`, 'utf8')
const manifestRaw = readFileSync(`${FIXTURE_DIR}/manifest.json`, 'utf8')
const sumsRaw = readFileSync(`${FIXTURE_DIR}/SHA256SUMS`, 'utf8').trim()
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

type Assignment = Map<string, string>

function clusterOrder(order: BenchItem[]): Assignment {
  const index = new CandidateIndex([], undefined, 72)
  const assignment: Assignment = new Map()
  for (const item of order) {
    const source = { title: item.title, excerpt: item.excerpt, publishedAt: item.publishedAt, url: item.url, publisher: item.publisher }
    const match = index.match(source, THRESHOLD)
    const topicId = match ? match.id : `topic:${item.id}`
    if (match) index.appendSource(topicId, source)
    else {
      index.upsert({
        id: topicId,
        headline: item.title,
        neutralSummary: item.excerpt,
        updatedAt: item.publishedAt,
        sourceUrls: [item.url],
        representatives: [source],
      })
    }
    assignment.set(item.id, topicId)
  }
  return assignment
}

function bCubed(predicted: Assignment, goldOf: (item: BenchItem) => string) {
  let precision = 0
  let recall = 0
  for (const item of items) {
    const predGroup = items.filter((other) => predicted.get(other.id) === predicted.get(item.id))
    const goldGroup = items.filter((other) => goldOf(other) === goldOf(item))
    const intersection = predGroup.filter((other) => goldOf(other) === goldOf(item)).length
    precision += intersection / predGroup.length
    recall += intersection / goldGroup.length
  }
  precision /= items.length
  recall /= items.length
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0
  return {
    precision: Number(precision.toFixed(4)),
    recall: Number(recall.toFixed(4)),
    f1: Number(f1.toFixed(4)),
  }
}

function seededOrder(seed: number): BenchItem[] {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

function sourceOf(item: BenchItem): SourceItem {
  return {
    id: `bench-${item.id}`,
    platform: 'rss',
    region: item.lang === 'zh' ? 'cn' : 'en',
    title: item.title,
    excerpt: item.excerpt,
    url: item.url,
    publishedAt: item.publishedAt,
    capturedAt: item.publishedAt,
    engagementScore: 0,
    sentiment: 'neutral',
  }
}

function seedDatabase(): Map<string, { sourceId: string; topicId: string }> {
  getDatabase()
  const mapping = new Map<string, { sourceId: string; topicId: string }>()
  for (const item of items) {
    const saved = saveSource(sourceOf(item), {}, undefined, true, THRESHOLD)
    mapping.set(item.id, { sourceId: saved.sourceId, topicId: saved.topicId })
  }
  // Read the final persisted assignment from SQLite (source may have been linked to an existing topic).
  const statement = getDatabase().prepare('SELECT topic_id FROM topic_sources WHERE source_id = ? LIMIT 1')
  for (const [itemId, entry] of mapping) {
    const row = statement.get(entry.sourceId) as { topic_id?: string } | undefined
    entry.topicId = String(row?.topic_id ?? entry.topicId)
  }
  return mapping
}

function assignmentFromDb(mapping: Map<string, { sourceId: string; topicId: string }>): Assignment {
  return new Map([...mapping].map(([itemId, entry]) => [itemId, entry.topicId]))
}

function mockEmbeddingFetch() {
  const calls: string[] = []
  const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as { input?: string[] }
    const inputs = body.input ?? []
    calls.push(...inputs)
    const isSoldierPair = inputs.length === 2 && inputs.every((text) => text.includes('Maduro')) &&
      inputs.some((text) => text.includes('Polymarket')) && inputs.some((text) => text.includes('wire fraud'))
    return Response.json({ embeddings: isSoldierPair ? [[1, 0], [1, 0]] : [[1, 0], [0, 1]] })
  }) as never
  return { fetchImpl, calls, spy: fetchImpl as unknown as ReturnType<typeof vi.fn> }
}

const reports: Record<string, unknown> = {}

beforeEach(() => {
  vi.setSystemTime(BENCHMARK_NOW)
  stub.root = mkdtempSync(join(tmpdir(), 'gn-r26-bench-'))
})

afterEach(() => {
  vi.useRealTimers()
  closeDatabase()
  rmSync(stub.root, { recursive: true, force: true })
})

afterAll(() => {
  const outputDir = process.env.GLASSNEWS_R26_BENCH_ARTIFACT_DIR ?? 'artifacts/r26'
  mkdirSync(outputDir, { recursive: true })
  writeFileSync(join(outputDir, 'clustering-report.json'), JSON.stringify(reports, null, 2) + '\n')
})

describe('R26 end-to-end clustering benchmark (independent public multi-source snapshot)', () => {
  it('locks fixture provenance with SHA256SUMS, manifest counts and four-way zero overlap', () => {
    expect(manifest.format).toBe('r26-cluster-benchmark-v1')
    expect(sumsRaw).toBe(`sha256  ${sha256(itemsRaw)}  items.json\nsha256  ${sha256(manifestRaw)}  manifest.json`)
    expect(items.length).toBeGreaterThanOrEqual(40)
    expect(manifest.counts.items).toBe(items.length)
    expect(manifest.counts.clusters).toBe(new Set(items.map((item) => item.clusterId)).size)
    expect(manifest.counts.multiItemClusters).toBeGreaterThanOrEqual(8)
    expect(manifest.counts.languages.zh).toBeGreaterThanOrEqual(15)
    expect(manifest.counts.languages.en).toBeGreaterThanOrEqual(15)
    expect(manifest.counts.publishers).toBeGreaterThanOrEqual(10)
    expect(new Set(items.map((item) => item.url)).size).toBe(items.length)
    for (const item of items) {
      expect(item.title.trim()).toBeTruthy()
      expect(item.excerpt.trim()).toBeTruthy()
      expect(item.url).toMatch(/^https?:\/\//)
      expect(Number.isFinite(Date.parse(item.publishedAt))).toBe(true)
    }
    const out = execFileSync(process.execPath, ['scripts/check-r26-cluster-overlap.mjs'], { encoding: 'utf8' })
    expect(out).toContain('PASS')
    expect(out).toContain('zero overlap with R17/R24/R25')
  })

  it('reports cluster-level B-Cubed P/R/F1 and 5x deterministic ingestion-order stability >= 0.92', () => {
    const base = clusterOrder(items)
    const metrics = bCubed(base, (item) => item.clusterId)
    expect(metrics.precision).toBeGreaterThanOrEqual(0.85)
    expect(metrics.recall).toBeGreaterThanOrEqual(0.85)
    expect(metrics.f1).toBeGreaterThanOrEqual(0.85)

    const stability: number[] = []
    for (let seed = 1; seed <= 5; seed += 1) {
      const shuffled = clusterOrder(seededOrder(20261220 + seed))
      const similarity = bCubed(shuffled, (item) => base.get(item.id) ?? '').f1
      stability.push(similarity)
    }
    expect(Math.min(...stability)).toBeGreaterThanOrEqual(0.92)

    const falseMerges: Array<{ left: string; right: string }> = []
    for (const left of items) {
      for (const right of items) {
        if (left.id >= right.id) continue
        if (left.clusterId === right.clusterId) continue
        if (base.get(left.id) === base.get(right.id)) falseMerges.push({ left: left.id, right: right.id })
      }
    }
    reports.benchmark = {
      generatedAt: new Date().toISOString(),
      fixture: {
        dir: FIXTURE_DIR,
        items: items.length,
        clusters: manifest.counts.clusters,
        multiItemClusters: manifest.counts.multiItemClusters,
        languages: manifest.counts.languages,
        publishers: manifest.counts.publishers,
        sha256: { items: sha256(itemsRaw), manifest: sha256(manifestRaw), sums: sha256(sumsRaw) },
      },
      threshold: THRESHOLD,
      bCubed: metrics,
      ingestionOrderStability: {
        runs: 5,
        seed: 20261221,
        f1: stability.map((value) => Number(value.toFixed(4))),
        min: Number(Math.min(...stability).toFixed(4)),
      },
      falseMergeCount: falseMerges.length,
      falseMerges: falseMerges.slice(0, 20),
    }
  })

  it('keeps morning-digest black hole and chain-bridge referents at zero false merges', () => {
    const assignment = clusterOrder(items)
    const digest = manifest.adversarial.digestBlackhole
    const chain = manifest.adversarial.chainBridge.items
    expect(digest.targets.length).toBeGreaterThanOrEqual(2)
    expect(chain.length).toBe(3)
    for (const target of digest.targets) {
      expect(assignment.get(digest.anchor)).not.toBe(assignment.get(target))
    }
    for (let i = 0; i < chain.length; i += 1) {
      for (let j = i + 1; j < chain.length; j += 1) {
        expect(assignment.get(chain[i])).not.toBe(assignment.get(chain[j]))
      }
    }
    const digestMembers = items.filter((item) => assignment.get(item.id) === assignment.get(digest.anchor))
    expect(digestMembers.map((item) => item.id)).toEqual([digest.anchor])
    reports.adversarial = {
      digestBlackhole: { anchor: digest.anchor, targets: digest.targets, falseMerges: 0, isolatedClusterSize: digestMembers.length },
      chainBridge: { items: chain, falseMerges: 0 },
    }
  })

  it('shows Mock Embedding gray-zone gain and timeout fallback on persisted topics', async () => {
    const mapping = seedDatabase()
    const soldier = items.filter((item) => item.clusterId === 'soldier-maduro-bet')
    expect(soldier).toHaveLength(2)
    const [left, right] = soldier
    expect(mapping.get(left.id)!.topicId).not.toBe(mapping.get(right.id)!.topicId)

    const before = bCubed(assignmentFromDb(mapping), (item) => item.clusterId)
    const mock = mockEmbeddingFetch()
    const summary = await reconcileEmbeddingReranks([mapping.get(left.id)!.sourceId, mapping.get(right.id)!.sourceId], {
      settings: SETTINGS,
      fetchImpl: mock.fetchImpl,
      db: getDatabase(),
      now: () => Date.now(),
      quota: new EmbeddingRerankQuota(8),
      maxCandidatesPerSource: 3,
    })
    expect(summary.enabled).toBe(true)
    expect(summary.moved).toBeGreaterThanOrEqual(1)
    expect(mock.spy).toHaveBeenCalled()
    expect(mock.calls.some((text) => text.includes('Polymarket'))).toBe(true)
    const afterMap = new Map(mapping)
    const statement = getDatabase().prepare('SELECT topic_id FROM topic_sources WHERE source_id = ? LIMIT 1')
    for (const [itemId, entry] of afterMap) {
      const row = statement.get(entry.sourceId) as { topic_id?: string } | undefined
      entry.topicId = String(row?.topic_id ?? entry.topicId)
    }
    expect(afterMap.get(left.id)!.topicId).toBe(afterMap.get(right.id)!.topicId)
    const after = bCubed(assignmentFromDb(afterMap), (item) => item.clusterId)
    expect(after.recall).toBeGreaterThan(before.recall)
    expect(after.f1).toBeGreaterThan(before.f1)
    const cacheRows = getDatabase().prepare('SELECT COUNT(*) AS n FROM text_embeddings_cache').get() as { n: number }
    expect(cacheRows.n).toBeGreaterThanOrEqual(2)
    reports.embeddingGain = {
      mode: 'Mock Embedding (no real model calls)',
      before,
      after,
      summary,
      cacheRows: cacheRows.n,
    }
  })

  it('falls back to identical lexical clusters when Mock Embedding times out', async () => {
    const mapping = seedDatabase()
    const before = bCubed(assignmentFromDb(mapping), (item) => item.clusterId)
    const soldier = items.filter((item) => item.clusterId === 'soldier-maduro-bet')
    const timeoutFetch = vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('This operation was aborted')))
    }))
    const started = performance.now()
    const summary = await reconcileEmbeddingReranks([mapping.get(soldier[0].id)!.sourceId], {
      settings: SETTINGS,
      fetchImpl: timeoutFetch as never,
      db: getDatabase(),
      now: () => Date.now(),
      quota: new EmbeddingRerankQuota(1),
      maxCandidatesPerSource: 2,
      timeoutMs: 500,
    })
    const elapsedMs = performance.now() - started
    expect(summary).toMatchObject({ enabled: true, calls: 1, applied: 0, moved: 0, fallbacks: 1 })
    expect(timeoutFetch).toHaveBeenCalledTimes(1)
    expect(elapsedMs).toBeGreaterThanOrEqual(450)
    expect(elapsedMs).toBeLessThan(3000)
    const statement = getDatabase().prepare('SELECT topic_id FROM topic_sources WHERE source_id = ? LIMIT 1')
    for (const [itemId, entry] of mapping) {
      const row = statement.get(entry.sourceId) as { topic_id?: string } | undefined
      entry.topicId = String(row?.topic_id ?? entry.topicId)
    }
    const after = bCubed(assignmentFromDb(mapping), (item) => item.clusterId)
    expect(after).toEqual(before)
    reports.embeddingTimeoutFallback = {
      mode: 'Mock Embedding timeout (500ms test override; production default 8000ms)',
      before,
      after,
      summary,
      elapsedMs,
      identicalToLexicalBaseline: true,
    }
  })
})

import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SourceItem, TimeBasis } from '../src/contracts/glassnews'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import { migrateDatabase } from '../electron/backend/database'
import { recordTopicObservations } from '../electron/backend/observation-history'
import { getProgressEvidence, progressScope } from '../electron/backend/progress'
import { sourceFromRawItem, sourceFromRow } from '../electron/backend/source-utils'
import { listRegisteredAdapters } from '../electron/backend/sources/registry'
import { ADAPTER_TIME_POLICIES, adapterTimePolicy, hasTrustedPublishedTime, resolveReportTime } from '../electron/backend/time-provenance'
import { listTopicRevisions } from '../electron/backend/report-history'

const at = '2026-12-17T00:00:00.000Z'
const later = '2026-12-17T01:00:00.000Z'
let db: DatabaseSync

function item(id: string, title: string, overrides: Partial<SourceItem> = {}): SourceItem {
  return {
    id, title, url: `https://example.com/${id}`, excerpt: `${title} 公开导语`,
    platform: 'cls', region: 'cn', detectedLang: 'zh',
    publishedAt: '2026-12-16T20:00:00.000Z', timeBasis: 'source-published',
    engagementScore: 0, sentiment: 'neutral', sourceRank: 3, ...overrides,
  }
}

beforeEach(() => {
  db = new DatabaseSync(':memory:')
  migrateDatabase(db)
  db.prepare(`INSERT INTO topics
    (id, headline, neutral_summary, tags_json, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
    VALUES ('event', 'Event', '', '[]', 50, 0, '', '[]', ?)`).run(at)
})
afterEach(() => db.close())

describe('R17 time provenance', () => {
  it('registers every adapter explicitly and marks list-only adapters observation-only', () => {
    for (const adapter of listRegisteredAdapters()) {
      expect(adapterTimePolicy(adapter.id)).toBe(ADAPTER_TIME_POLICIES[adapter.id])
    }
    for (const id of ['baidu', 'weibo', 'toutiao', 'douyin', 'hupu', 'zhihu_daily'] as const) {
      expect(ADAPTER_TIME_POLICIES[id]).toBe('observation-only')
    }
  })

  it('never turns the capture time into a declared publication time', () => {
    const captured = resolveReportTime({ platform: 'weibo', declaredPublishedAt: '2026-12-16T23:00:00.000Z', capturedAt: at })
    expect(captured).toEqual({ publishedAt: at, timeBasis: 'unknown' })
    const fromRaw = sourceFromRawItem(
      { externalId: 'w1', title: '热词', excerpt: '导语', url: 'https://s.weibo.com/x', publishedAt: '2026-12-16T23:00:00.000Z' },
      'weibo', 'cn', 'cn-direct', 'hot', at,
    )
    expect(fromRaw.publishedAt).toBe(at)
    expect(fromRaw.timeBasis).toBe('unknown')
    expect(hasTrustedPublishedTime(fromRaw)).toBe(false)
  })

  it('rejects invalid, future and missing source times as unknown while keeping valid ones', () => {
    expect(resolveReportTime({ platform: 'cls', declaredPublishedAt: 'not-a-date', capturedAt: at }).timeBasis).toBe('unknown')
    expect(resolveReportTime({ platform: 'cls', declaredPublishedAt: undefined, capturedAt: at }).timeBasis).toBe('unknown')
    const future = new Date(Date.parse(at) + 48 * 3_600_000).toISOString()
    expect(resolveReportTime({ platform: 'cls', declaredPublishedAt: future, capturedAt: at }).timeBasis).toBe('unknown')
    const ok = resolveReportTime({ platform: 'cls', declaredPublishedAt: '2026-12-16T20:00:00.000Z', capturedAt: at })
    expect(ok).toMatchObject({ publishedAt: '2026-12-16T20:00:00.000Z', timeBasis: 'source-published' })
    const updated = resolveReportTime({ platform: 'cls', declaredPublishedAt: undefined, declaredUpdatedAt: '2026-12-16T21:00:00.000Z', capturedAt: at })
    expect(updated).toMatchObject({ timeBasis: 'source-updated', sourceUpdatedAt: '2026-12-16T21:00:00.000Z' })
  })

  it('migrates v15 data to v16 idempotently and treats legacy records as unknown time', () => {
    db.exec(`DROP TABLE report_revisions; UPDATE schema_meta SET value = '15' WHERE key = 'version'`)
    db.prepare(`INSERT INTO sources (id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment)
      VALUES ('legacy', 'https://example.com/legacy', 'weibo', 'cn', '旧标题', '旧导语', ?, ?, 'legacy', '{}', 'neutral')`).run(at, at)
    migrateDatabase(db)
    migrateDatabase(db)
    const verRow = db.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get() as { value?: string } | undefined
    expect(Number(verRow?.value ?? 0)).toBeGreaterThanOrEqual(16)
    const row = db.prepare("SELECT * FROM sources WHERE id = 'legacy'").get() as Record<string, unknown>
    expect(sourceFromRow(row).timeBasis).toBe('unknown')
    expect(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'report_revisions'").get()).toEqual({ n: 1 })
  })
})

describe('R17 report revision history', () => {
  function insertSource(source: SourceItem, timeBasis: TimeBasis = source.timeBasis ?? 'source-published') {
    db.prepare(`INSERT INTO sources
      (id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', 'neutral', ?)`)
      .run(source.id, source.url, source.platform, source.region, source.title, source.excerpt,
        source.publishedAt, source.capturedAt ?? at, `${source.id}-${source.title}`, timeBasis)
    db.prepare('INSERT OR IGNORE INTO topic_sources (topic_id, source_id) VALUES (?, ?)').run('event', source.id)
  }
  function observe(source: SourceItem, observedAt: string, priorTitle?: string) {
    recordTopicObservations(db, source.platform, observedAt, 'cn-direct',
      [{ topicId: 'event', sourceId: source.id, source, priorTitle, publishedAt: source.publishedAt }], new Map())
  }

  it('records a revision only when title, excerpt or trusted time actually changes', () => {
    const first = item('a', '同一标题')
    insertSource(first)
    observe(first, at)
    observe(first, later)
    expect(listTopicRevisions(db, 'event')).toHaveLength(1)

    const revised = { ...first, title: '改后标题' }
    observe(revised, at)
    const excerptChanged = { ...revised, excerpt: '新增导语内容' }
    observe(excerptChanged, at)
    observe(excerptChanged, later)
    const revisions = listTopicRevisions(db, 'event')
    expect(revisions.map((row) => row.title)).toEqual(['同一标题', '改后标题', '改后标题'])
    expect(revisions[0]?.publishedAt).toBe(first.publishedAt)
    expect(revisions[2]?.excerpt).toBe('新增导语内容')
  })

  it('does not record trusted published time for unknown-basis sources', () => {
    const unknown = item('w', '微博热词', { platform: 'weibo', timeBasis: 'unknown', publishedAt: at })
    insertSource(unknown, 'unknown')
    observe(unknown, at)
    const revisions = listTopicRevisions(db, 'event')
    expect(revisions).toHaveLength(1)
    expect(revisions[0]?.publishedAt).toBeUndefined()
    expect(revisions[0]?.timeBasis).toBe('unknown')
  })

  it('keeps publication time hidden in progress evidence unless the basis is trusted', () => {
    const trusted = item('a', '有来源时间')
    const untrusted = item('b', '仅采集时间', { platform: 'weibo', timeBasis: 'unknown', publishedAt: at })
    insertSource(trusted, 'source-published')
    insertSource(untrusted, 'unknown')
    observe(trusted, at)
    observe(untrusted, at)
    const evidence = getProgressEvidence(db, 'event', progressScope({}, {}, true))
    const trustedRow = evidence.find((row) => row.sourceId === 'a')
    const unknownRow = evidence.find((row) => row.sourceId === 'b')
    expect(trustedRow?.publishedAt).toBe(trusted.publishedAt)
    expect(trustedRow?.timeBasis).toBe('source-published')
    expect(unknownRow?.publishedAt).toBeUndefined()
    expect(unknownRow?.timeBasis).toBe('unknown')
    expect(unknownRow?.observedAt).toBe(at)
  })

  it('exposes excerpt snapshots and keeps historical revisions valid across resyncs', () => {
    const first = item('a', '标题一', { excerpt: '导语一' })
    insertSource(first)
    observe(first, at)
    const second = { ...first, excerpt: '导语二' }
    observe(second, later)
    const revisions = listTopicRevisions(db, 'event')
    expect(revisions.map((row) => row.excerpt)).toEqual(['导语一', '导语二'])
    expect(revisions[1]?.observedSeq).toBeGreaterThan(revisions[0]?.observedSeq ?? 0)
  })
})

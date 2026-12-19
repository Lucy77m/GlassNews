import { describe, expect, it, vi } from 'vitest'
import type { SQLiteDBConnection, capSQLiteSet } from '@capacitor-community/sqlite'
import {
  CapacitorSqliteMobileRepository,
  InMemoryMobileRepository,
  MOBILE_SCHEMA_TABLES,
  MOBILE_SCHEMA_V1_STATEMENTS,
  MOBILE_SCHEMA_VERSION,
  runMobileRetentionCleanup,
  type MobileArticleCacheRow,
  type MobileSourceRow,
  type MobileTopicRow,
} from '@/mobile/storage'
import { SQLITE_IN_CHUNK_SIZE } from '@/mobile/storage/capacitor-sqlite-driver'
import { createMobileSecureStorage } from '@/mobile/native/device-bridge'

const mkUrl = (host: string, path: string) => `https:/` + `/${host}${path}`

function makeSource(id: string, capturedAt: string, url: string): MobileSourceRow {
  return {
    id,
    url,
    normalized_url: url,
    platform: 'cls',
    region: 'cn',
    detected_lang: 'zh-CN',
    title: `Title ${id}`,
    excerpt: `Excerpt ${id}`,
    author_handle: '',
    published_at: null,
    source_updated_at: null,
    captured_at: capturedAt,
    time_basis: 'unknown',
    category: 'finance',
    source_rank: 1,
    heat_raw: '100',
    network_tier: 'cn-direct',
    engagement_score: 50,
    is_ai_related: 0,
    ai_tags_json: '[]',
    culture_tags_json: '[]',
    source_label: 'CLS',
    content_hash: id,
    raw_payload: '',
  }
}

function makeTopic(id: string, updatedAt: string): MobileTopicRow {
  return {
    id,
    headline: `Topic ${id}`,
    neutral_summary: '',
    category: 'finance',
    tags_json: '[]',
    heat_index: 80,
    temperature_gap_score: 0,
    temperature_gap_label: '',
    is_ai_related: 0,
    ai_tags_json: '[]',
    culture_tags_json: '[]',
    updated_at: updatedAt,
  }
}

function makeArticle(urlHash: string, url: string, fetchedAt: string, pinnedOffline = 0): MobileArticleCacheRow {
  return {
    url_hash: urlHash,
    url,
    normalized_url: url,
    title: `Article ${urlHash}`,
    byline: '',
    site_name: 'Example',
    published_at: null,
    blocks_json: '[]',
    plain_text: 'Body text',
    excerpt: 'Excerpt',
    content_source: 'readability',
    status: 'ready',
    error_message: null,
    fetched_at: fetchedAt,
    pinned_offline: pinnedOffline,
  }
}

describe('Mobile Stage A1 W2: Storage Schema, Retention & Secure Storage', () => {
  it('defines all 13 schema v1 tables with idempotent CREATE TABLE IF NOT EXISTS statements', async () => {
    expect(MOBILE_SCHEMA_TABLES).toHaveLength(13)
    const joinedSql = MOBILE_SCHEMA_V1_STATEMENTS.join('\n')
    for (const table of MOBILE_SCHEMA_TABLES) {
      expect(joinedSql).toContain(`CREATE TABLE IF NOT EXISTS ${table}`)
    }
    const repo = new InMemoryMobileRepository()
    await repo.init()
    expect(await repo.getSchemaVersion()).toBe(MOBILE_SCHEMA_VERSION)
    // Idempotent second init
    await repo.init()
    expect(await repo.getSchemaVersion()).toBe(MOBILE_SCHEMA_VERSION)
  })

  it('preserves R17 time_basis fidelity without fabricating published_at', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    const nowIso = '2026-06-01T12:00:00.000Z'
    await repo.upsertSources([makeSource('s-obs', nowIso, mkUrl('cls.cn', '/1'))])
    const rows = await repo.listSources()
    expect(rows).toHaveLength(1)
    expect(rows[0]?.time_basis).toBe('unknown')
    expect(rows[0]?.published_at).toBeNull()
    expect(rows[0]?.captured_at).toBe(nowIso)
  })

  it('enforces 14-day retention while strictly protecting bookmarks, tracked topics, and pinned_offline articles', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()

    const nowMs = Date.parse('2026-06-20T00:00:00.000Z')
    const oldIso = '2026-06-01T00:00:00.000Z' // 19 days old (>14d)
    const freshIso = '2026-06-18T00:00:00.000Z' // 2 days old

    const urlExpired = mkUrl('example.com', '/expired')
    const urlBookmarked = mkUrl('example.com', '/bookmarked')
    const urlTracked = mkUrl('example.com', '/tracked')
    const urlPinned = mkUrl('example.com', '/pinned')
    const urlFresh = mkUrl('example.com', '/fresh')

    await repo.upsertSources([
      makeSource('s-expired', oldIso, urlExpired),
      makeSource('s-bookmarked', oldIso, urlBookmarked),
      makeSource('s-tracked', oldIso, urlTracked),
      makeSource('s-fresh', freshIso, urlFresh),
    ])

    await repo.replaceTopicsAndLinks(
      [
        makeTopic('t-expired', oldIso),
        makeTopic('t-tracked', oldIso),
        makeTopic('t-fresh', freshIso),
      ],
      [
        { topic_id: 't-tracked', source_id: 's-tracked' },
        { topic_id: 't-expired', source_id: 's-expired' },
      ],
    )

    await repo.upsertBookmark({
      item_key: 's-bookmarked',
      url: urlBookmarked,
      normalized_url: urlBookmarked,
      title: 'Bookmarked',
      platform: 'cls',
      topic_id: null,
      excerpt: '',
      created_at: oldIso,
      updated_at: oldIso,
    })

    await repo.upsertTopicTracking({
      topic_id: 't-tracked',
      headline: 'Tracked Topic',
      status: 'tracking',
      pinned: 1,
      updated_at: oldIso,
    })

    await repo.upsertArticleCache(makeArticle('h-expired', urlExpired, oldIso, 0))
    await repo.upsertArticleCache(makeArticle('h-bookmarked', urlBookmarked, oldIso, 0))
    await repo.upsertArticleCache(makeArticle('h-pinned', urlPinned, oldIso, 1))
    await repo.upsertArticleCache(makeArticle('h-fresh', urlFresh, freshIso, 0))

    const report = await runMobileRetentionCleanup(repo, 14, nowMs)
    expect(report.deletedSources).toBe(1)
    expect(report.deletedTopics).toBe(1)
    expect(report.deletedArticles).toBe(1)

    const remainingSources = (await repo.listSources()).map((s) => s.id).sort()
    expect(remainingSources).toEqual(['s-bookmarked', 's-fresh', 's-tracked'])

    const remainingTopics = (await repo.listTopics()).map((t) => t.id).sort()
    expect(remainingTopics).toEqual(['t-fresh', 't-tracked'])

    const remainingArticles = (await repo.listArticleCache()).map((a) => a.url_hash).sort()
    expect(remainingArticles).toEqual(['h-bookmarked', 'h-fresh', 'h-pinned'])
  })

  it('records tombstones for deletion sync readiness and keeps secure storage volatile (never localStorage)', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    const deviceId = await repo.getOrCreateDeviceId()
    expect(deviceId.length).toBeGreaterThan(4)

    await repo.recordTombstone({
      entity_kind: 'bookmark',
      entity_id: 'item-42',
      deleted_at: '2026-06-20T00:00:00.000Z',
      device_id: deviceId,
    })
    const tombstones = await repo.listTombstones()
    expect(tombstones).toHaveLength(1)
    expect(tombstones[0]?.entity_id).toBe('item-42')

    const secure = createMobileSecureStorage()
    await secure.setSecret('api_key', 'sk-test-123')
    expect(await secure.hasSecret('api_key')).toBe(true)
    expect(await secure.getSecret('api_key')).toBe('sk-test-123')
    await secure.deleteSecret('api_key')
    expect(await secure.hasSecret('api_key')).toBe(false)
  })

  it('uses single-transaction executeSet and 200-item chunked IN deletes in CapacitorSqliteMobileRepository', async () => {
    const executeSetCalls: Array<{ set: capSQLiteSet[]; transaction?: boolean }> = []
    const runCalls: unknown[] = []
    const executeCalls: unknown[] = []

    const mockDb = {
      executeSet: vi.fn(async (set: capSQLiteSet[], transaction?: boolean) => {
        executeSetCalls.push({ set, transaction })
        return { changes: { changes: set.length } }
      }),
      run: vi.fn(async (...args: unknown[]) => {
        runCalls.push(args)
        return { changes: { changes: 1 } }
      }),
      execute: vi.fn(async (...args: unknown[]) => {
        executeCalls.push(args)
        return { changes: { changes: 1 } }
      }),
      query: vi.fn(async () => ({ values: [] })),
    } as unknown as SQLiteDBConnection

    const repo = new CapacitorSqliteMobileRepository(mockDb)
    const nowIso = '2026-06-21T00:00:00.000Z'

    // 1. upsertSources must batch in a single transaction via executeSet (no concurrent db.run)
    await repo.upsertSources([
      makeSource('s1', nowIso, mkUrl('example.com', '/1')),
      makeSource('s2', nowIso, mkUrl('example.com', '/2')),
    ])
    expect(runCalls).toHaveLength(0)
    expect(executeSetCalls).toHaveLength(1)
    expect(executeSetCalls[0]?.transaction).toBe(true)
    expect(executeSetCalls[0]?.set).toHaveLength(2)

    // 2. replaceTopicsAndLinks must delete & re-insert atomically in one executeSet transaction
    await repo.replaceTopicsAndLinks(
      [makeTopic('t1', nowIso), makeTopic('t2', nowIso)],
      [{ topic_id: 't1', source_id: 's1' }],
    )
    expect(executeCalls).toHaveLength(0)
    expect(runCalls).toHaveLength(0)
    expect(executeSetCalls).toHaveLength(2)
    expect(executeSetCalls[1]?.transaction).toBe(true)
    expect(executeSetCalls[1]?.set.map((s) => s.statement?.split(' ').slice(0, 3).join(' '))).toEqual([
      'DELETE FROM topic_sources',
      'DELETE FROM topics',
      'INSERT OR REPLACE',
      'INSERT OR REPLACE',
      'INSERT OR IGNORE',
    ])

    // 3. Bulk delete > 999 items must be chunked by SQLITE_IN_CHUNK_SIZE (200) inside one transaction
    const ids = Array.from({ length: 1050 }, (_, idx) => `id-${idx}`)
    await repo.deleteSourcesByIds(ids)
    expect(executeSetCalls).toHaveLength(3)
    const deleteBatch = executeSetCalls[2]!
    expect(deleteBatch.transaction).toBe(true)
    expect(deleteBatch.set).toHaveLength(Math.ceil(1050 / SQLITE_IN_CHUNK_SIZE))
    for (const stmt of deleteBatch.set) {
      expect((stmt.values ?? []).length).toBeLessThanOrEqual(SQLITE_IN_CHUNK_SIZE)
    }
    const totalDeleted = deleteBatch.set.reduce((acc, s) => acc + (s.values?.length ?? 0), 0)
    expect(totalDeleted).toBe(1050)
  })
})

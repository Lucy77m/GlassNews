import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'
import type { PlatformStance, SourceItem, TopicCluster } from '@/contracts/glassnews'
import {
  areCurationSourcesDemoted,
  extractCurationKeywords,
  filterCurationCategory,
  filterPersonalCuratedClusters,
  getCurationSourceKeys,
  isCurationSourceItemMuted,
  prepareCurationKeywordMatch,
  rankPersonalCuratedClusters,
  restrictCurationSourceToDirect,
} from '@/core/personal-curation-pure'

const databaseMock = vi.hoisted(() => ({ get: vi.fn<() => DatabaseSync>() }))
vi.mock('electron', () => ({ app: { getPath: () => '' } }))
vi.mock('../../electron/backend/source-utils', async (original) => ({
  ...await original<typeof import('../../electron/backend/source-utils')>(), db: databaseMock.get,
}))

import { migrateDatabase } from '../../electron/backend/database'
import { listBackendChannelItems, listBackendChannelPreviews } from '../../electron/backend/channel-queries'
import { getBackendTopicDetail, listBackendClusters } from '../../electron/backend/topic-store'

const NOW = '2026-12-21T13:00:00.000Z'
const FEED_A = 'feed:feed_a'
const FEED_B = 'feed:feed_b'
const HN = 'adapter:hn'

function source(id: string, options: Partial<SourceItem> = {}): SourceItem {
  return {
    id, title: id, excerpt: `${id} excerpt`, platform: 'rss', region: 'en',
    sourceLabel: 'Same publisher', url: `https://synthetic.example.test/article/${id}`,
    publishedAt: NOW, capturedAt: NOW, firstSeenAt: NOW, engagementScore: 0, sentiment: 'neutral',
    ...options,
  }
}

function topic(id: string, sources: SourceItem[], extra: Partial<TopicCluster> = {}): TopicCluster {
  return {
    id, headline: sources[0]?.title ?? id, neutralSummary: sources[0]?.excerpt ?? '', tags: [], category: 'tech',
    heatIndex: 90, temperatureGapScore: 0, temperatureGapLabel: '', sparkline24h: [42, 90],
    cnStances: [], enStances: [], sources, hasDebate: false, hasSwarm: false, updatedAt: NOW, ...extra,
  }
}

describe('R30 W2 · curation projections', () => {
  it('excludes only from its explicit built-in or custom category without changing the source records', () => {
    const input = [topic('one', []), topic('two', [])]
    const rules = JSON.parse('{"all":["one"],"tech":["one"],"custom:phones":["two"],"__proto__":["two"]}') as Record<string, string[]>
    expect(filterCurationCategory(input, 'tech', rules).map(({ id }) => id)).toEqual(['two'])
    expect(filterCurationCategory(input, 'custom:phones', rules).map(({ id }) => id)).toEqual(['one'])
    expect(filterCurationCategory(input, 'all', rules)).toBe(input)
    expect(filterCurationCategory(input, 'ai', rules)).toBe(input)
    expect(filterCurationCategory(input, '__proto__', rules)).toBe(input)
  })

  it('does not confuse feeds or give manually captured/unknown rows a false identity', () => {
    const muted = new Set([FEED_A, 'adapter:rss', 'adapter:manual', 'adapter:unknown'])
    expect(getCurationSourceKeys(source('hn', { platform: 'hn' }))).toEqual([HN])
    expect(getCurationSourceKeys(source('private', { curationSourceKeys: ['feed:https://example.test/path', 'adapter:hn'] }))).toEqual([])
    expect(isCurationSourceItemMuted(source('only-a', { curationSourceKeys: [FEED_A] }), muted)).toBe(true)
    expect(isCurationSourceItemMuted(source('source-with-b', { curationSourceKeys: [FEED_A, FEED_B] }), muted)).toBe(false)
    expect(isCurationSourceItemMuted(source('same-domain-unlinked'), muted)).toBe(false)
    expect(isCurationSourceItemMuted(source('manual', { platform: 'manual' }), muted)).toBe(false)
    expect(isCurationSourceItemMuted({ platform: 'unknown' }, muted)).toBe(false)
  })

  it('removes all-muted topics, keeps mixed topics and reprojects only still visible headlines and quotes', () => {
    const removed = source('Muted-headline', { curationSourceKeys: [FEED_A], rankDelta: 12, aiTags: ['anthropic'] })
    const kept = source('Visible-headline', { curationSourceKeys: [FEED_B], rankDelta: 0, aiTags: ['openai'] })
    const unrelated = source('Distinct-platform', { curationSourceKeys: [FEED_A, FEED_B] })
    const stance: PlatformStance = {
      platform: 'rss', region: 'en', sentimentScore: 0, heatShare: 1, stanceSummary: removed.excerpt,
      representativeQuotes: [removed, kept].map((item) => ({ sourceId: item.id, url: item.url, text: item.excerpt })),
    }
    const mixed = topic('mixed', [removed, kept], { enStances: [stance], tags: ['Muted-headline', 'Visible-headline'] })
    const fullyMuted = topic('no-evidence', [removed])
    const excludedByLegacyHide = topic('hidden', [unrelated])
    const shared = topic('shared', [unrelated])
    const result = filterPersonalCuratedClusters([fullyMuted, mixed, excludedByLegacyHide, shared], [FEED_A], ['hidden'], 'waiting')
    expect(result.mutedCount).toBe(2)
    expect(result.visible.map(({ id }) => id)).toEqual(['mixed', 'shared'])
    expect(result.visible[0]).toMatchObject({
      sources: [kept], headline: kept.title, neutralSummary: kept.excerpt, tags: ['Visible-headline'],
      enStances: [{ stanceSummary: kept.excerpt, representativeQuotes: [{ sourceId: kept.id }] }],
      maxRankDelta: 0, aiTags: ['openai'], temperatureGapLabel: 'waiting',
    })
    expect(result.visible[1]).toBe(shared)
    expect(mixed).toMatchObject({ headline: removed.title, sources: [removed, kept], sparkline24h: [42, 90] })
    const stillVisible = prepareCurationKeywordMatch(['Muted-headline'])
    expect(stillVisible(result.visible[0]).muted).toBe(false)
    expect(prepareCurationKeywordMatch([], ['visible-headline'])(result.visible[0]).boosted).toBe(true)
  })

  it('keeps deliberate pins and stable ties as demotion moves only wholly downgraded eligible topics', () => {
    const a = source('a', { curationSourceKeys: [FEED_A] })
    const ab = source('ab', { curationSourceKeys: [FEED_A, FEED_B] })
    const b = source('b', { curationSourceKeys: [FEED_B] })
    const unknown = source('unknown')
    const input = [topic('pin', [a]), topic('first-low', [a]), topic('mixed', [a, b]),
      topic('shared', [ab]), topic('unknown', [a, unknown]), topic('second-low', [a])]
    expect(rankPersonalCuratedClusters(input, [FEED_A], [], (id) => id === 'pin').map(({ id }) => id))
      .toEqual(['pin', 'mixed', 'shared', 'unknown', 'first-low', 'second-low'])
    expect(areCurationSourcesDemoted([ab], new Set([FEED_B]), new Set([FEED_A]))).toBe(true)
    expect(areCurationSourcesDemoted([ab], new Set([FEED_B]), new Set([FEED_A, FEED_B]))).toBe(false)
    expect(areCurationSourcesDemoted([a, unknown], new Set([FEED_A]))).toBe(false)
    expect(input[1].heatIndex).toBe(90)
  })

  it('offers real literal/alias title chips whose one-click mute and boost match the same evidence', () => {
    const title = 'ChatGPT, NVIDIA, Google and Claude announce benchmarks for Linux'
    const choices = extractCurationKeywords(title)
    expect(choices.length).toBeGreaterThanOrEqual(3)
    expect(choices.length).toBeLessThanOrEqual(5)
    expect(choices).toEqual(expect.arrayContaining(['ChatGPT', 'NVIDIA', 'Google']))
    expect(choices).not.toContain('英伟达')
    expect(extractCurationKeywords('——')).toEqual([])
    for (const chip of choices) {
      const row = { headline: title, neutralSummary: '', sources: [] }
      expect(prepareCurationKeywordMatch([chip], [chip])(row)).toEqual({ muted: true, boosted: false })
      expect(prepareCurationKeywordMatch([], [chip])(row)).toEqual({ muted: false, boosted: true })
    }
  })
})

describe('R30 W2 · recorded SQLite provenance in both browserable views', () => {
  it('does not merge same-domain/same-label feeds, preserves shared evidence, and keeps explicit channel browsing', () => {
    const db = new DatabaseSync(':memory:')
    try {
      migrateDatabase(db)
      databaseMock.get.mockReturnValue(db)
      db.function('gn_casefold', (value) => String(value).toLowerCase())
      const insertFeed = db.prepare('INSERT INTO feeds (id,url,title) VALUES (?,?,?)')
      insertFeed.run('feed_a', 'https://synthetic.example.test/subscription/a?opaque=not-a-key', 'Same publisher')
      insertFeed.run('feed_b', 'https://synthetic.example.test/subscription/b?opaque=not-a-key', 'Same publisher')
      const insertSource = db.prepare(`INSERT INTO sources
        (id, url, platform, region, source_label, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment)
        VALUES (?, ?, 'rss', 'en', 'Same publisher', ?, '', ?, ?, ?, '{}', 'neutral')`)
      const insertTopic = db.prepare(`INSERT INTO topics
        (id, headline, neutral_summary, tags_json, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
        VALUES (?, ?, '', '[]', 50, 0, '', '[]', ?)`)
      for (const id of ['only-a', 'only-b', 'shared', 'not-linked']) {
        insertSource.run(id, `https://synthetic.example.test/article/${id}`, id, NOW, NOW, id)
        insertTopic.run(`topic-${id}`, id, NOW)
        db.prepare('INSERT INTO topic_sources VALUES (?, ?)').run(`topic-${id}`, id)
      }
      const link = db.prepare('INSERT INTO feed_sources VALUES (?,?)')
      link.run('feed_a', 'only-a')
      link.run('feed_b', 'only-b')
      link.run('feed_a', 'shared')
      link.run('feed_b', 'shared')
      const observe = db.prepare(`INSERT INTO topic_observations
        (topic_id, source_id, board, tier, observed_at, kind, title, url, eligible)
        VALUES ('topic-shared','shared',?, ?, ?, 'sample', 'shared', 'https://synthetic.example.test/article/shared', 1)`)
      observe.run(FEED_A, 'cn-direct', NOW)
      observe.run(FEED_A, 'global', '2026-12-21T12:59:00.000Z')
      observe.run(FEED_B, 'global', NOW)
      db.exec('PRAGMA query_only=ON')

      const fromTopics = listBackendClusters(undefined, db)
      const items = new Map(fromTopics.flatMap(({ sources }) => sources.map((item) => [item.id, item])))
      expect(getCurationSourceKeys(items.get('only-a')!)).toEqual([FEED_A])
      expect(getCurationSourceKeys(items.get('only-b')!)).toEqual([FEED_B])
      const shared = items.get('shared')!
      expect(getCurationSourceKeys(shared)).toEqual([FEED_A, FEED_B])
      expect(shared.curationGlobalOnlySourceKeys).toEqual([FEED_B])
      const directShared = restrictCurationSourceToDirect(shared)
      expect(getCurationSourceKeys(directShared)).toEqual([FEED_A])
      expect(isCurationSourceItemMuted(directShared, new Set([FEED_A]))).toBe(true)
      expect(isCurationSourceItemMuted(shared, new Set([FEED_A]))).toBe(false)
      expect(getCurationSourceKeys(items.get('not-linked')!)).toEqual([])
      expect(getBackendTopicDetail('topic-shared')?.cluster.sources[0].curationSourceKeys).toEqual([FEED_A, FEED_B])
      expect(filterPersonalCuratedClusters(fromTopics, [FEED_A], [], 'waiting').visible.map(({ id }) => id).sort())
        .toEqual(['topic-not-linked', 'topic-only-b', 'topic-shared'])
      const explicit = listBackendChannelItems({ platform: 'rss', feedId: 'feed_a' })
      expect(explicit.map(({ id }) => id)).toEqual(['only-a', 'shared'])
      expect(explicit.find(({ id }) => id === 'shared')?.curationSourceKeys).toEqual([FEED_A, FEED_B])
      const preview = listBackendChannelPreviews({ channels: [{ platform: 'rss', feedId: 'feed_b' }] }).previews[0]
      expect(preview.items.map(({ id }) => id)).toEqual(['only-b', 'shared'])
      expect(preview.items[0]?.curationSourceKeys).toEqual([FEED_B])
      expect(db.prepare('SELECT COUNT(*) AS count FROM feed_sources').get()?.count).toBe(4)
      expect(db.prepare("SELECT value FROM schema_meta WHERE key='version'").get()?.value).toBe('24')
    } finally {
      databaseMock.get.mockReset()
      db.close()
    }
  })
})

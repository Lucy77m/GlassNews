import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import { migrateDatabase } from '../electron/backend/database'
import { buildFrontPageOverview } from '../electron/backend/front-page'
import {
  buildTopicProvenancePacket,
  computeSimHash64,
  computeTopicProvenanceRecords,
  extractCitedAttribution,
  extractShingles,
  hammingDistance64,
  saveSourceProvenanceRecords,
  type ProvenanceSourceInput,
} from '../electron/backend/provenance'

const makeUrl = (host: string, path: string) => ['https:', '', host, path].join('/')

describe('R18 Provenance & Reprint Folding', () => {
  it('folds syndicated reprints via SimHash/Shingles and picks official/earliest representative', () => {
    const sources: ProvenanceSourceInput[] = [
      {
        id: 's-weibo',
        url: makeUrl('s.weibo.com', 'weibo?q=openai-release'),
        platform: 'weibo',
        sourceLabel: '微博热搜',
        title: '【转】OpenAI 发布新一代多模态推理模型，支持实时语音与代码执行',
        excerpt: 'OpenAI 正式发布新一代多模态推理模型，支持实时语音与代码执行，面向全球开发者开放。',
        publishedAt: '2026-12-17T08:30:00.000Z',
        capturedAt: '2026-12-17T08:35:00.000Z',
        timeBasis: 'source-published',
      },
      {
        id: 's-official',
        url: makeUrl('openai.com', 'blog/new-reasoning-model'),
        platform: 'rss',
        sourceLabel: 'OpenAI Blog',
        title: 'OpenAI 发布新一代多模态推理模型，支持实时语音与代码执行',
        excerpt: 'OpenAI 正式发布新一代多模态推理模型，支持实时语音与代码执行，面向全球开发者开放。',
        publishedAt: '2026-12-17T08:00:00.000Z',
        capturedAt: '2026-12-17T08:10:00.000Z',
        timeBasis: 'source-published',
        articleCached: true,
      },
      {
        id: 's-secondary',
        url: makeUrl('tech.example.org', 'analysis-1'),
        platform: 'rss',
        sourceLabel: 'Tech Digest',
        title: '据路透社报道，行业分析师评估该模型对云端算力成本的长期影响',
        excerpt: '据路透社报道，多家云服务商正在测算新模型推理成本与定价变化。',
        publishedAt: '2026-12-17T09:00:00.000Z',
        capturedAt: '2026-12-17T09:05:00.000Z',
        timeBasis: 'source-published',
      },
    ]

    const records = computeTopicProvenanceRecords('topic-1', sources)
    const byId = new Map(records.map((r) => [r.sourceId, r]))

    expect(byId.get('s-official')?.isReprint).toBe(false)
    expect(byId.get('s-official')?.provenanceKind).toBe('primary_clue')

    expect(byId.get('s-weibo')?.isReprint).toBe(true)
    expect(byId.get('s-weibo')?.provenanceKind).toBe('syndicated_reprint')
    expect(byId.get('s-weibo')?.reprintGroupKey).toBe(byId.get('s-official')?.reprintGroupKey)

    expect(byId.get('s-secondary')?.isReprint).toBe(false)
    expect(byId.get('s-secondary')?.provenanceKind).toBe('secondary_attribution')
    expect(byId.get('s-secondary')?.citedOutlet).toBe('路透社')
    expect(byId.get('s-secondary')?.citedDomain).toBe('reuters.com')
  })

  it('extracts explicit CN and EN secondary attribution phrases', () => {
    expect(extractCitedAttribution('据彭博社报道，苹果正在测试新芯片', '').citedDomain).toBe('bloomberg.com')
    expect(extractCitedAttribution('Apple tests new M5 chip, according to Bloomberg', '').citedDomain).toBe('bloomberg.com')
    expect(extractCitedAttribution('来源：财联社 央行公布最新数据', '').citedOutlet).toContain('财联社')
  })

  it('computes deterministic 64-bit SimHash with small hamming distance for near-duplicates', () => {
    const h1 = computeSimHash64(extractShingles('央行今日宣布下调存款准备金率零点五个百分点'))
    const h2 = computeSimHash64(extractShingles('【财联社电】央行今日宣布下调存款准备金率零点五个百分点'))
    expect(hammingDistance64(h1, h2)).toBeLessThanOrEqual(6)
  })

  it('deduplicates syndicated reprints in front-page coverage and builds provenance packet', () => {
    const db = new DatabaseSync(':memory:')
    try {
      migrateDatabase(db)
      const now = new Date('2026-12-17T10:00:00.000Z')
      const nowIso = now.toISOString()
      const historyIso = new Date(now.getTime() - 48 * 3_600_000).toISOString()

      db.prepare(`
        INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
        VALUES ('t-reprint', '央行宣布降准 0.5 个百分点', '央行发布公告', '[]', 'finance', 85, 0, '', '[]', ?)
      `).run(nowIso)

      const wireSources: ProvenanceSourceInput[] = [
        { id: 's1', url: makeUrl('www.reuters.com', 'news/1'), platform: 'reuters', sourceLabel: 'Reuters', title: '央行宣布降准 0.5 个百分点释放长期流动性', excerpt: '央行发布公告称降准 0.5 个百分点释放长期流动性。', publishedAt: nowIso, capturedAt: nowIso, timeBasis: 'source-published' },
        { id: 's2', url: makeUrl('weibo.com', 'n/2'), platform: 'weibo', sourceLabel: '微博', title: '【快讯】央行宣布降准 0.5 个百分点释放长期流动性', excerpt: '央行发布公告称降准 0.5 个百分点释放长期流动性。', publishedAt: nowIso, capturedAt: nowIso, timeBasis: 'source-published' },
        { id: 's3', url: makeUrl('baidu.com', 'n/3'), platform: 'baidu', sourceLabel: '百度', title: '央行宣布降准 0.5 个百分点释放长期流动性 - 转载', excerpt: '央行发布公告称降准 0.5 个百分点释放长期流动性。', publishedAt: nowIso, capturedAt: nowIso, timeBasis: 'source-published' },
      ]

      const insertSrc = db.prepare(`
        INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
        VALUES (?, ?, ?, 'cn', ?, ?, ?, ?, ?, '{}', 'neutral', 'source-published', ?)
      `)
      for (const s of wireSources) {
        insertSrc.run(s.id, s.url, s.platform, s.title, s.excerpt, nowIso, nowIso, `h-${s.id}`, s.sourceLabel ?? '')
        db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('t-reprint', s.id)
        db.prepare(`
          INSERT INTO topic_observations(topic_id, source_id, board, tier, observed_at, kind, title, url, published_at, rank, rank_delta, eligible, excerpt, time_basis)
          VALUES ('t-reprint', ?, ?, 'cn-direct', ?, 'discovered', ?, ?, ?, 1, 5, 1, ?, 'source-published')
        `).run(s.id, `b-${s.id}`, nowIso, s.title, s.url, nowIso, s.excerpt)
      }
      db.prepare("INSERT INTO observation_runs(board, observed_at, status, tier) VALUES ('h', ?, 'success', 'cn-direct')").run(historyIso)
      db.prepare("INSERT INTO observation_runs(board, observed_at, status, tier) VALUES ('b-s1', ?, 'success', 'cn-direct')").run(nowIso)

      const provRecords = computeTopicProvenanceRecords('t-reprint', wireSources, undefined, nowIso)
      saveSourceProvenanceRecords(db, provRecords)

      const packet = buildTopicProvenancePacket(db, 't-reprint')
      expect(packet).not.toBeNull()
      expect(packet!.primaryAndTimeline.totalSourceCount).toBe(3)
      expect(packet!.primaryAndTimeline.independentSourceCount).toBe(1)
      expect(packet!.primaryAndTimeline.reprintCollapsedCount).toBe(2)

      const overview = buildFrontPageOverview(db, {}, {}, now)
      expect(overview).toBeDefined()
    } finally {
      db.close()
    }
  })
})

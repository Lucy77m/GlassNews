import { describe, expect, it } from 'vitest'
import {
  buildDailyBuckets,
  buildDeterministicLeadSummary,
  computeDomainBreakdown,
  computeStreakDays,
  formatLocalDateKey,
  formatWeekKey,
  getWeekRange,
} from '@/core'
import { InMemoryMobileRepository, type MobileSourceRow, type MobileTopicRow } from '@/mobile/storage'
import {
  generateMobileDailyBriefing,
  generateMobileWeeklyReview,
  getMobileReadingStats,
  getMobileWeeklyReview,
} from '@/mobile/engine/briefing-and-stats-service'
import { recordMobileReportRevisions } from '@/mobile/engine/front-page-diff-service'

const mkUrl = (host: string, path: string) => `https:/` + `/${host}${path}`

function makeSource(id: string, url: string, label: string, title: string, excerpt: string): MobileSourceRow {
  return {
    id,
    url,
    normalized_url: url,
    platform: 'cls',
    region: 'cn',
    detected_lang: 'zh-CN',
    title,
    excerpt,
    author_handle: '',
    published_at: null,
    source_updated_at: null,
    captured_at: '2026-06-20T00:00:00.000Z',
    time_basis: 'unknown',
    category: 'tech',
    source_rank: 1,
    heat_raw: '100',
    network_tier: 'cn-direct',
    engagement_score: 50,
    is_ai_related: 0,
    ai_tags_json: '[]',
    culture_tags_json: '[]',
    source_label: label,
    content_hash: id,
    raw_payload: '',
  }
}

function makeTopic(id: string, headline: string, heat: number): MobileTopicRow {
  return {
    id,
    headline,
    neutral_summary: '',
    category: 'tech',
    tags_json: '[]',
    heat_index: heat,
    temperature_gap_score: 0,
    temperature_gap_label: '',
    is_ai_related: 0,
    ai_tags_json: '[]',
    culture_tags_json: '[]',
    updated_at: '2026-06-20T00:00:00.000Z',
  }
}

describe('Mobile Stage A3 W6 — R21 Zero-AI briefing, weekly review & reading stats', () => {
  it('derives local date / ISO week keys, streak, daily buckets and domain breakdown', () => {
    expect(formatLocalDateKey(new Date(2026, 5, 20, 12, 0, 0))).toBe('2026-06-20')
    expect(formatWeekKey(new Date(2026, 5, 20, 12, 0, 0))).toMatch(/^\d{4}-W\d{2}$/)

    const range = getWeekRange('2026-W25', new Date(2026, 5, 20))
    expect(range.weekKey).toBe('2026-W25')
    expect(Date.parse(range.rangeStart)).toBeLessThan(Date.parse(range.rangeEnd))

    const counts = new Map<string, number>([
      ['2026-06-20', 3],
      ['2026-06-19', 2],
      ['2026-06-17', 1],
    ])
    expect(computeStreakDays(counts, new Date(2026, 5, 20, 9, 0, 0))).toBe(2)

    const buckets = buildDailyBuckets(counts, 7, new Date(2026, 5, 20, 9, 0, 0))
    expect(buckets).toHaveLength(7)
    expect(buckets[buckets.length - 1]?.date).toBe('2026-06-20')
    expect(buckets[buckets.length - 1]?.count).toBe(3)

    const domains = computeDomainBreakdown(new Map([['https://www.example.com/a', 3], ['https://news.example.org/b', 1]]))
    expect(domains[0]).toEqual({ domain: 'example.com', count: 3 })

    const lead = buildDeterministicLeadSummary({
      dateKey: '2026-06-20',
      topTopics: [{ topicId: 't1', headline: 'AI 芯片', category: 'tech', sourceCount: 2, heatIndex: 90, leadUrl: mkUrl('e.com', '/1'), sourceLabels: ['CLS'] }],
      keywordHits: [],
      watchedUpdates: [],
      githubReleases: [],
    })
    expect(lead).toContain('头版热点')
    const emptyLead = buildDeterministicLeadSummary({ dateKey: '2026-06-20', topTopics: [], keywordHits: [], watchedUpdates: [], githubReleases: [] })
    expect(emptyLead).toContain('尚无')
  })

  it('reports honest 7/30-day reading stats (streak, distribution, noisy-source diagnosis)', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    const now = new Date('2026-06-20T12:00:00.000Z')

    await repo.upsertSources([
      makeSource('s-read', mkUrl('news.example.com', '/a'), 'Signal', 'AI 芯片', 'AI 芯片摘要'),
      makeSource('s-noisy-1', mkUrl('noisy.example.com', '/1'), 'Noisy', '噪声一', '无关'),
      makeSource('s-noisy-2', mkUrl('noisy.example.com', '/2'), 'Noisy', '噪声二', '无关'),
      makeSource('s-noisy-3', mkUrl('noisy.example.com', '/3'), 'Noisy', '噪声三', '无关'),
      makeSource('s-noisy-4', mkUrl('noisy.example.com', '/4'), 'Noisy', '噪声四', '无关'),
      makeSource('s-noisy-5', mkUrl('noisy.example.com', '/5'), 'Noisy', '噪声五', '无关'),
    ])
    await repo.replaceTopicsAndLinks([makeTopic('t-read', 'AI 芯片', 90)], [{ topic_id: 't-read', source_id: 's-read' }])

    await repo.markRead(mkUrl('news.example.com', '/a'), '2026-06-20T09:00:00.000Z')
    await repo.markRead(mkUrl('news.example.com', '/a') + '?x=1', '2026-06-19T09:00:00.000Z')

    const stats = await getMobileReadingStats(repo, 7, now)
    expect(stats.totalRead).toBe(2)
    expect(stats.readToday).toBe(1)
    expect(stats.streakDays).toBe(2)
    expect(stats.daily).toHaveLength(7)
    expect(stats.byDomain.some((d) => d.domain === 'news.example.com')).toBe(true)
    expect(stats.noisySources.some((s) => s.sourceLabel === 'Noisy')).toBe(true)
    expect(stats.topSources.some((s) => s.sourceLabel === 'Signal')).toBe(true)

    const stats30 = await getMobileReadingStats(repo, 30, now)
    expect(stats30.windowDays).toBe(30)
    expect(stats30.daily).toHaveLength(30)
  })

  it('generates a deterministic daily briefing with keyword hits & watched updates', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    await repo.saveSettings({ spotlightKeywords: ['AI'] })
    const first = new Date(2026, 5, 20, 9)
    const revised = new Date(2026, 5, 20, 10)
    const now = new Date(2026, 5, 20, 12)
    const source = makeSource('s1', mkUrl('news.example.com', '/1'), 'Signal', 'AI 芯片重磅发布', 'AI 相关内容')
    await repo.upsertSources([{ ...source, captured_at: first.toISOString() }])
    await repo.replaceTopicsAndLinks([makeTopic('t1', 'AI 芯片发布', 95)], [{ topic_id: 't1', source_id: 's1' }])
    await repo.upsertTopicTracking({ topic_id: 't1', headline: 'AI 芯片发布', status: 'tracking', pinned: 1, updated_at: first.toISOString() })
    await recordMobileReportRevisions(repo, first.toISOString())
    await repo.upsertSources([{ ...source, excerpt: 'AI 芯片公布了新规格', captured_at: revised.toISOString() }])
    await recordMobileReportRevisions(repo, revised.toISOString())

    const briefing = await generateMobileDailyBriefing(repo, now)
    expect(briefing.dateKey).toBe('2026-06-20')
    expect(briefing.topTopics.length).toBe(1)
    expect(briefing.keywordHits.length).toBeGreaterThanOrEqual(1)
    expect(briefing.watchedUpdates.length).toBeGreaterThanOrEqual(1)
    expect(briefing.leadSummary.length).toBeGreaterThan(0)
    expect(briefing.totalItems).toBe(1)
  })

  it('generates and persists a Zero-AI weekly review readable back by week key', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    const localMorning = new Date(2026, 5, 20, 9)
    await repo.upsertSources([{ ...makeSource('s1', mkUrl('news.example.com', '/1'), 'Signal', 'AI 芯片', 'AI'), captured_at: localMorning.toISOString() }])
    await repo.replaceTopicsAndLinks([makeTopic('t1', 'AI 芯片发布', 95)], [{ topic_id: 't1', source_id: 's1' }])

    const now = new Date(2026, 5, 20, 12)
    const weekly = await generateMobileWeeklyReview(repo, '2026-W25', now)
    expect(weekly.weekKey).toBe('2026-W25')
    expect(weekly.payload.caveats.length).toBeGreaterThan(0)
    expect(weekly.payload.topTopics.length).toBe(1)

    const loaded = await getMobileWeeklyReview(repo, '2026-W25')
    expect(loaded?.weekKey).toBe('2026-W25')
    expect(loaded?.payload.headline).toContain('2026-W25')
    expect(await getMobileWeeklyReview(repo, '2020-W01')).toBeNull()
  })
})

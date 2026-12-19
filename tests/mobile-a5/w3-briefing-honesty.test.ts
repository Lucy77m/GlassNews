import { describe, expect, it } from 'vitest'
import { formatWeekKey } from '@/core'
import { generateMobileDailyBriefing, generateMobileWeeklyReview, getMobileWeeklyReview } from '@/mobile/engine/briefing-and-stats-service'
import { recordMobileReportRevisions } from '@/mobile/engine/front-page-diff-service'
import { InMemoryMobileRepository, type MobileSourceRow, type MobileTopicRow } from '@/mobile/storage'

const today = new Date(2026, 5, 17, 12)
const midnight = new Date(2026, 5, 17)
const yesterday = new Date(2026, 5, 16, 23, 59, 59, 999)
const lastWeek = new Date(2026, 5, 10, 12)

function source(id: string, published: Date | null, captured: Date, excerpt = 'A briefing fixture'): MobileSourceRow {
  const url = `https://news.example.test/${id}`
  return {
    id, url, normalized_url: url, platform: 'rss', region: 'global', detected_lang: 'en',
    title: `Signal ${id}`, excerpt, author_handle: '', published_at: published?.toISOString() ?? null,
    source_updated_at: null, captured_at: captured.toISOString(), time_basis: published ? 'published' : 'unknown',
    category: 'tech', source_rank: 1, heat_raw: '100', network_tier: 'global',
    engagement_score: 50, is_ai_related: 0, ai_tags_json: '[]', culture_tags_json: '[]',
    source_label: 'Fixture', content_hash: id, raw_payload: '',
  }
}

function topic(id: string): MobileTopicRow {
  return {
    id, headline: `Signal ${id}`, neutral_summary: '', category: 'tech', tags_json: '[]',
    heat_index: 90, temperature_gap_score: 0, temperature_gap_label: '', is_ai_related: 0,
    ai_tags_json: '[]', culture_tags_json: '[]', updated_at: today.toISOString(),
  }
}

async function seed(repo: InMemoryMobileRepository, sources: MobileSourceRow[]): Promise<void> {
  await repo.upsertSources(sources)
  await repo.replaceTopicsAndLinks(sources.map((row) => topic(row.id)),
    sources.map((row) => ({ topic_id: row.id, source_id: row.id })))
}

describe('A5 S08 / N05: windowed and localized briefings', () => {
  it('does not count old cached or re-fetched reports and unchanged follows as new', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    await repo.saveSettings({ spotlightKeywords: ['Signal'] })
    const oldUnknown = source('old-observed', null, lastWeek)
    const oldPublished = source('old-published', lastWeek, lastWeek)
    await seed(repo, [oldUnknown, oldPublished])
    await recordMobileReportRevisions(repo, lastWeek.toISOString())
    await repo.upsertTopicTracking({ topic_id: 'old-published', headline: 'Signal old-published', status: 'tracking', pinned: 0, updated_at: today.toISOString() })
    await repo.upsertSources([source('old-observed', null, today), source('old-published', lastWeek, today)])
    await recordMobileReportRevisions(repo, today.toISOString())

    const report = await generateMobileDailyBriefing(repo, today)
    expect(report.totalItems).toBe(0)
    expect(report.topTopics).toEqual([])
    expect(report.keywordHits).toEqual([])
    expect(report.watchedUpdates).toEqual([])
    expect(await repo.listSources()).toHaveLength(2)
  })

  it('includes the local midnight boundary and a genuinely changed tracked report, not mere recapture', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    const before = source('changed', lastWeek, lastWeek)
    const stable = source('stable', lastWeek, lastWeek)
    await seed(repo, [before, stable])
    await recordMobileReportRevisions(repo, lastWeek.toISOString())
    for (const id of ['changed', 'stable']) {
      await repo.upsertTopicTracking({ topic_id: id, headline: `Signal ${id}`, status: 'tracking', pinned: 0, updated_at: yesterday.toISOString() })
    }
    await seed(repo, [
      source('changed', lastWeek, today, 'Genuine change in the report'),
      source('stable', lastWeek, today),
      source('before-midnight', yesterday, today),
      source('at-midnight', midnight, today),
      source('future', new Date(2026, 5, 17, 22), today),
    ])
    await recordMobileReportRevisions(repo, today.toISOString())

    const report = await generateMobileDailyBriefing(repo, today)
    expect(report.topTopics.map((item) => item.topicId)).toEqual(['at-midnight'])
    expect(report.watchedUpdates.map((item) => item.topicId)).toEqual(['changed'])
    expect(report.watchedUpdates[0]?.updatedAt).toBe(today.toISOString())
  })

  it('uses the requested historical week rather than the newest overall cache', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    await seed(repo, [source('historic', lastWeek, lastWeek), source('current', today, today)])
    const oldWeekKey = formatWeekKey(lastWeek)
    const review = await generateMobileWeeklyReview(repo, oldWeekKey, today)
    expect(review.payload.topTopics.map((item) => item.topicId)).toEqual(['historic'])
    expect(await getMobileWeeklyReview(repo, oldWeekKey)).toEqual(review)
  })

  it.each([
    ['zh-CN', '本机没有符合今日时段', '周报'],
    ['ja-JP', '記録は端末にありません', '週次レビュー'],
    ['ko-KR', '뉴스 근거가 기기에 없습니다', '주간 리뷰'],
    ['en-US', 'No local news evidence', 'Weekly review'],
  ] as const)('localizes empty cache and weekly title for %s', async (locale, empty, weekTitle) => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    await repo.saveSettings({ locale })
    const report = await generateMobileDailyBriefing(repo, today)
    expect(report.leadSummary).toContain(empty)
    const review = await generateMobileWeeklyReview(repo, formatWeekKey(today), today)
    expect(review.payload.headline).toContain(weekTitle)
    expect(review.payload.headline).toContain(formatWeekKey(today))
  })

  it('renders its own system sentences in the chosen locale without translating source text', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    await repo.saveSettings({ locale: 'en-US' })
    await seed(repo, [source('original', today, today)])
    const report = await generateMobileDailyBriefing(repo, today)
    expect(report.topTopics[0]?.headline).toBe('Signal original')
    expect(report.leadSummary).toMatch(/local|headlines|topics/i)
    expect(report.leadSummary).not.toMatch(/[\u3400-\u9fff]/)
    const review = await generateMobileWeeklyReview(repo, formatWeekKey(today), today)
    expect(review.payload.headline).toMatch(/weekly review/i)
    expect(review.payload.caveats.join(' ')).not.toMatch(/[\u3400-\u9fff]/)
  })
})

import { describe, expect, it } from 'vitest'
import {
  R39_CHANNELS, R39_EMPTY, R39_FAILED, R39_INDEX, R39_ORIGIN, R39_REPOS, R39_SPARSE, R39_TOPIC_COUNT, r39Dataset,
} from '../../e2e/helpers/r39-dense-data'
import { resolveDistinctSummary } from '@/lib/editorial-display'
import { computeClusterLifecycleBadges } from '@/core/report-diff-pure'

const now = Date.parse('2026-12-29T04:00:00.000Z')
const topics = r39Dataset(now)
const domestic = topics.map((topic) => topic.sources.filter((source) => !source.channel.global))
const isNew = (topic: typeof topics[number]) =>
  computeClusterLifecycleBadges({ sources: topic.sources.map((source) => ({
    platform: source.channel.platform, sourceLabel: source.channel.label, firstSeenAt: source.firstSeen,
    lastSeenAt: new Date(now).toISOString(), consecutiveRuns: source.runs, rankDelta: source.rankDelta,
  })) }, now).includes('new')

describe('R39 dense fixture', () => {
  it('is deterministic, synthetic and uniquely identified', () => {
    expect(r39Dataset(now)).toEqual(topics)
    const sources = topics.flatMap((topic) => topic.sources)
    expect(topics).toHaveLength(R39_TOPIC_COUNT)
    expect(new Set(sources.map((source) => source.id)).size).toBe(sources.length)
    expect(new Set(sources.map((source) => source.url)).size).toBe(sources.length)
    expect(sources.every((source) => source.url.startsWith(R39_ORIGIN + '/'))).toBe(true)
    expect(new Set(topics.map((topic) => topic.headline)).size).toBeGreaterThan(190)
  })

  it('has about 35 percent multi-source topics spanning two to seven distinct platforms', () => {
    const counts = domestic.map((sources) => new Set(sources.map((source) => source.channel.board)).size)
    expect(domestic.map((sources) => sources.length)).toEqual(counts)
    expect(counts.filter((count) => count > 1)).toHaveLength(70)
    expect(new Set(counts.filter((count) => count > 1))).toEqual(new Set([2, 3, 4, 5, 6, 7]))
  })

  it('mixes title lengths and scripts', () => {
    const titles = topics.map((topic) => topic.headline)
    const chinese = titles.filter((title) => /[\u4e00-\u9fff]/.test(title) && !/[\u3040-\u30ff\uac00-\ud7af]/.test(title))
    expect(chinese.filter((title) => title.length <= 20).length).toBeGreaterThan(50)
    expect(chinese.filter((title) => title.length >= 32).length).toBeGreaterThan(70)
    expect(titles.some((title) => /^[\x20-\x7e]{80,}$/.test(title))).toBe(true)
    expect(titles.some((title) => /[\u3040-\u30ff]/.test(title))).toBe(true)
    expect(titles.some((title) => /[\uac00-\ud7af]/.test(title))).toBe(true)
    expect(titles.filter((title) => /[\u4e00-\u9fff][A-Za-z0-9]|[A-Za-z0-9][\u4e00-\u9fff]/.test(title)).length).toBeGreaterThan(100)
  })

  it('leaves about 20 percent without a distinct summary and includes promotional ones', () => {
    const missing = topics.filter((topic) => !resolveDistinctSummary(topic.headline, topic.summary))
    expect(missing.length).toBeGreaterThanOrEqual(38)
    expect(missing.length).toBeLessThanOrEqual(42)
    expect(topics.filter((topic) => /扫码|关注/.test(topic.summary)).length).toBeGreaterThanOrEqual(4)
    expect(topics[R39_INDEX.promo].summary).toMatch(/扫码|关注/)
  })

  it('offers both a partly new and an entirely new list', () => {
    const fresh = topics.filter(isNew).length
    expect(fresh).toBeGreaterThan(40)
    expect(fresh).toBeLessThan(90)
    expect(r39Dataset(now, 'all-new').every(isNew)).toBe(true)
  })

  it('covers one failing, one empty and one sparse source among the default 27', () => {
    const count = (board: string) => topics.flatMap((topic) => topic.sources).filter((source) => source.channel.board === board).length
    expect(R39_CHANNELS).toHaveLength(27)
    expect(count(R39_EMPTY.board)).toBe(0)
    expect(count(R39_SPARSE.board)).toBe(3)
    expect(count(R39_FAILED.board)).toBeGreaterThanOrEqual(5)
    for (const channel of R39_CHANNELS) {
      if (channel !== R39_EMPTY && channel !== R39_SPARSE) expect(count(channel.board), channel.label).toBeGreaterThanOrEqual(5)
    }
  })

  it('keeps the named topics fit for their measurements', () => {
    expect(domestic[R39_INDEX.sevenPlatforms]).toHaveLength(7)
    expect(domestic[R39_INDEX.measured]).toHaveLength(5)
    expect(domestic[R39_INDEX.single]).toHaveLength(1)
    expect(resolveDistinctSummary(topics[R39_INDEX.noSummary].headline, topics[R39_INDEX.noSummary].summary)).toBeNull()
    expect(topics[R39_INDEX.bilingual].sources.filter((source) => source.channel.global)).toHaveLength(2)
    expect(new Set(R39_REPOS.map((repo) => repo.name)).size).toBe(R39_REPOS.length)
  })
})

import { it, expect } from 'vitest'
import { computeSourceQualityGrade } from '../electron/backend/source-quality'
import { sortTopicSourcesByQuality } from '../electron/backend/source-ranking'
import { editorialWeight } from '../src/contracts/editorial-weight'
import type { SourceItem } from '../src/contracts/glassnews'

it('grades measured issues only and respects inclusive boundaries', () => {
  const bad = { readabilityRate: 0, wallRate: 1, reprintRatio: 1 }
  expect(computeSourceQualityGrade({ ...bad, readabilitySamples: 2 })).toMatchObject({ qualityGrade: 'A', qualityScore: 80 })
  expect(computeSourceQualityGrade({ ...bad, readabilitySamples: 3 })).toMatchObject({ qualityGrade: 'B', qualityScore: 55 })
  expect(computeSourceQualityGrade({ ...bad, readabilitySamples: 3, stale: true }).qualityGrade).toBe('C')
})

it('preserves all sources and only downweights unexpanded single-board topics', () => {
  const rows = [{ platform: 'weibo', title: '热搜词条', url: 'https://weibo.com/a' },
    { platform: 'rss', title: '本周新发布的城市公共交通规划详解', url: 'https://news.example/a' }] as SourceItem[]
  expect(sortTopicSourcesByQuality(rows)).toEqual([rows[1], rows[0]])
  expect(editorialWeight(rows, true)).toBe(1)
  expect(editorialWeight([rows[0]])).toBe(0.78)
  expect(editorialWeight([rows[0]], true)).toBe(0.52)
  expect(editorialWeight([{ ...rows[0], articleCached: true }], true)).toBe(1)
})

it('leads mixed-language topics with Chinese reporting unless Chinese only has trending words', () => {
  const english = { id: 'en', platform: 'rss', region: 'en', title: 'City council approves the new transit plan', url: 'https://news.example/en', articleCached: true, timeBasis: 'source-published', excerpt: 'Details' }
  const chinese = { id: 'cn', platform: 'rss', region: 'cn', title: '公交新规', url: 'https://news.example/cn' }
  const trending = { id: 'hot', platform: 'weibo', region: 'cn', title: '公交新规', url: 'https://weibo.com/b' }
  const lead = (...rows: object[]) => sortTopicSourcesByQuality(rows as SourceItem[])[0].id
  expect(lead(english, chinese, trending)).toBe('cn')
  expect(lead(trending, english)).toBe('en')
})

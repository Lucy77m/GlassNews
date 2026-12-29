import { expect, it } from 'vitest'
import { quotedLead } from '@/views/pulse/topic-summary'
import { spreadNodes } from '@/views/pulse/spread-nodes'
import type { SourceItem } from '@/contracts/glassnews'

const story = '记者在现场了解到，本月图书馆将延长周末开放时间。' + '市民可以携带借阅证进入阅览室。'.repeat(3)
const source = (id: string, excerpt: string) => ({
  id, excerpt, platform: 'rss', sourceLabel: id, url: 'https://example.test/' + id, title: '开放安排',
} as SourceItem)

it('quotes a single untouched source, never a short, repeated or promotional excerpt', () => {
  const valid = source('valid', story)
  expect(quotedLead('新闻', [
    source('short', story.slice(0, 59)), source('repeat', '新闻'.repeat(30)),
    source('promo', '关注公众号并扫码进群。'.repeat(6)), valid,
  ])).toBe(valid)
  expect(quotedLead(story, [valid])).toBeUndefined()
  expect(quotedLead('新闻', [source('60', story.slice(0, 60))])?.excerpt).toHaveLength(60)
})

it('keeps distinct feeds, avoids invented offsets, and merges partial timelines by platform key', () => {
  const a = source('A', ''), b = source('B', '')
  const sources = [a, b, { ...a, id: 'another' }]
  const fallback = spreadNodes(sources, [])
  expect(fallback.map(node => node.label)).toEqual(['A', 'B'])
  expect(fallback[0].offsetMinutes).toBeUndefined()
  const nodes = spreadNodes(sources, [{
    platformKey: 'rss:B', sourceId: 'B', platform: 'rss', label: 'B', url: b.url, title: b.title,
    firstSeenAt: '2026-12-01T00:00:00Z', region: 'cn', offsetMinutes: 0, bestRank: 2,
  }])
  expect(nodes.map(node => node.label)).toEqual(['B', 'A'])
  expect(nodes[0].bestRank).toBe(2)
  expect(nodes[1].offsetMinutes).toBeUndefined()
})

import { describe, expect, it } from 'vitest'
import type { SourceQualityMetric } from '@/contracts/provenance'
import type { ChannelEntry } from '@/lib/channel-directory'
import { newsstandIssues } from '@/lib/newsstand-issues'
import { consumeWatchlistTracks, peekWatchlistTracks, requestWatchlistTracks } from '@/lib/watchlist-intent'
import { watchGroupOf } from '@/views/watchlist/watch-groups'

describe('R41 入口收拢', () => {
  it('六个旧目标值全部落在四组里', () => {
    expect((['topics', 'saved', 'history', 'local', 'highlights', 'dossiers'] as const).map(watchGroupOf))
      .toEqual(['topics', 'saved', 'saved', 'local', 'highlights', 'highlights'])
  })

  it('页面未挂载时记住个人追踪轨请求，只取一次', () => {
    requestWatchlistTracks()
    expect(peekWatchlistTracks()).toBe(true)
    consumeWatchlistTracks()
    expect(peekWatchlistTracks()).toBe(false)
  })

  it('报摊只标异常源，最多两条', () => {
    const entry = { id: 'rss', label: '甲报' } as ChannelEntry
    const metric = { platform: 'rss', sourceLabel: '甲报', totalItems: 9, reprintRatio: 0, consecutiveFailures: 0 } as SourceQualityMetric
    expect(newsstandIssues(entry, [metric])).toEqual([])
    expect(newsstandIssues(entry, [{ ...metric, sourceLabel: '乙报', stale: true }])).toEqual([])
    expect(newsstandIssues(entry, [{ ...metric, totalItems: 4, reprintRatio: 1 }])).toEqual([])
    expect(newsstandIssues(entry, [{ ...metric, consecutiveFailures: 3, stale: true, paywallHint: 'hard', reprintRatio: 1 }]))
      .toEqual(['r41.issue.failures', 'r41.issue.stale'])
  })
})

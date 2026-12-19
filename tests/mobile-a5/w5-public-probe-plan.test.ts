import { describe, expect, it } from 'vitest'
import { discoverFeedsForUrl, type FetchLike } from '@/core'
import { fetchMobileArticleComments } from '@/mobile/engine/comments-service'
import { syncSingleChannel } from '@/mobile/engine/sync-service'
import { InMemoryMobileRepository } from '@/mobile/storage'

// W5 plan contract only. All responses below are synthetic, and an unexpected URL
// fails closed within the fixture. These are not Android/public connectivity receipts.
const BBC_SPORT_FEED = 'https://feeds.bbci.co.uk/sport/rss.xml'
const BBC_TECH_RSS = 'https://feeds.bbci.co.uk/news/technology/rss.xml'
const HN_THREAD = 'https://news.ycombinator.com/item?id=43279239'
const HN_ITEM_API = 'https://hn.algolia.com/api/v1/items/43279239'

function singleRequest(target: string, response: () => Response) {
  const calls: Array<{url: string; method: string}> = []
  const fetchImpl: FetchLike = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = init?.method ?? (typeof input !== 'string' && !(input instanceof URL) ? input.method : 'GET')
    calls.push({ url, method })
    if (url !== target || method !== 'GET') throw new Error('Fixture rejects unapproved URL or method')
    return response()
  }
  return { calls, fetchImpl }
}

function rss(feed: string, article: string) {
  return new Response(
    `<?xml version="1.0"?><rss version="2.0"><channel><title>Synthetic W5 feed</title><link>${feed}</link><description>Fixture only</description><item><title>Synthetic W5 title</title><link>${article}</link><description>Synthetic item from the single selected feed.</description></item></channel></rss>`,
    { headers: { 'Content-Type': 'application/rss+xml' } },
  )
}

async function repository() {
  const repo = new InMemoryMobileRepository()
  await repo.init()
  await repo.saveSettings({ networkMode: 'global', wifiAutoRefreshOnLaunch: false })
  return repo
}

describe('W5 public probe plan: synthetic, no external requests', () => {
  it('the fixed default BBC Sport channel can run alone, without invoking global refresh', async () => {
    const repo = await repository()
    const fixture = singleRequest(BBC_SPORT_FEED, () => rss(BBC_SPORT_FEED, 'https://fixture-news.example.test/sport'))
    const result = await syncSingleChannel(repo, 'rss-preset:bbc-sport', { fetchImpl: fixture.fetchImpl })
    expect(result).toEqual({ ok: true, itemCount: 1 })
    expect(fixture.calls).toEqual([{ url: BBC_SPORT_FEED, method: 'GET' }])
    expect((await repo.listAdapterStates()).map((row) => row.adapter_id)).toEqual(['rss-preset:bbc-sport'])
  })

  it('the chosen public HN discussion view uses only that item API, not broad search', async () => {
    const repo = await repository()
    const fixture = singleRequest(HN_ITEM_API, () => Response.json({
      id: 43279239,
      children: [{ id: 1, text: 'Synthetic fixture only.', children: [] }],
    }))
    const result = await fetchMobileArticleComments(repo, { url: HN_THREAD }, {
      fetchImpl: fixture.fetchImpl, minDomainIntervalMs: 0,
    })
    expect(result.sources).toHaveLength(1)
    expect(result.sources[0]).toMatchObject({ platform: 'hackernews', status: 'ok' })
    expect(result.comments).toHaveLength(1)
    expect(fixture.calls).toEqual([{ url: HN_ITEM_API, method: 'GET' }])
  })

  it('a valid direct feed response returns immediately and a limited endpoint does not trigger fallback', async () => {
    const fixture = singleRequest(BBC_TECH_RSS, () => rss(BBC_TECH_RSS, 'https://fixture-news.example.test/tech'))
    const initial = await discoverFeedsForUrl(BBC_TECH_RSS, { fetchImpl: fixture.fetchImpl })
    expect(initial.ok).toBe(true)
    expect(initial.candidates).toHaveLength(1)
    expect(initial.candidates[0]).toMatchObject({ url: BBC_TECH_RSS, format: 'rss', itemCount: 1 })
    expect(fixture.calls).toEqual([{ url: BBC_TECH_RSS, method: 'GET' }])

    const limit = singleRequest(BBC_TECH_RSS, () => new Response('Synthetic limit', { status: 429 }))
    const refused = await discoverFeedsForUrl(BBC_TECH_RSS, { fetchImpl: limit.fetchImpl })
    expect(refused).toMatchObject({ ok: false, candidates: [], error: 'HTTP 429' })
    expect(limit.calls).toEqual([{ url: BBC_TECH_RSS, method: 'GET' }])
  })
})

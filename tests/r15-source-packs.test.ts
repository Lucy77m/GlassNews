import { describe, expect, it } from 'vitest'
import { parseHuggingFaceDailyPapers } from '../electron/backend/sources/global/hf-papers'
import { parsePolymarketEvents } from '../electron/backend/sources/global/polymarket'
import { listRegisteredAdapters } from '../electron/backend/sources/registry'
import { guardRawItems, checkSourceItemUrl } from '../electron/backend/domain-guard'
import { buildSyncAllOptionsFromSettings } from '../electron/background-sync'
import { sanitizeSettings } from '../src/settings/defaults'
import { ALL_ADAPTER_CATALOG } from '../src/settings/schema'
import { SOURCE_PACKS, SOURCE_PACK_IDS, allPackSourceIds } from '../src/contracts/source-packs'

describe('R15 可选专业源包契约', () => {
  it('defines 11 packs that are all disabled by default and never pollute the default catalog', () => {
    expect(SOURCE_PACKS).toHaveLength(11)
    expect(SOURCE_PACKS.map((pack) => pack.id)).toEqual(SOURCE_PACK_IDS)
    expect(SOURCE_PACKS.filter((pack) => pack.networkMode === 'cn-direct')).toHaveLength(3)
    expect(SOURCE_PACKS.filter((pack) => pack.networkMode === 'global')).toHaveLength(8)
    const settings = sanitizeSettings({})
    for (const pack of SOURCE_PACKS) {
      expect(settings.sources.enabledSourcePacks?.[pack.id]).toBe(false)
    }
    expect(settings.sources.disabledPackSources).toEqual([])
    const catalogIds = ALL_ADAPTER_CATALOG.map((item) => item.id as string)
    expect(catalogIds).not.toContain('hf_papers')
    expect(catalogIds).not.toContain('polymarket')
    expect(catalogIds).not.toContain('zhihu_daily')
    expect(settings.sources.enabledAdapters.hf_papers).toBeUndefined()
    expect(settings.sources.enabledAdapters.polymarket).toBeUndefined()
    expect(settings.sources.enabledAdapters.zhihu_daily).toBeUndefined()
  })

  it('registers pack adapters by pack network mode, disabled by default and isolated by mode', () => {
    const globalAdapters = listRegisteredAdapters('global')
    const hf = globalAdapters.find((adapter) => adapter.id === 'hf_papers')
    const pm = globalAdapters.find((adapter) => adapter.id === 'polymarket')
    const zhihuDaily = globalAdapters.find((adapter) => adapter.id === 'zhihu_daily')
    expect(hf).toMatchObject({ defaultEnabled: false, networkTier: 'global', packId: 'ai-research' })
    expect(pm).toMatchObject({ defaultEnabled: false, networkTier: 'global', packId: 'macro-markets' })
    expect(zhihuDaily).toMatchObject({ defaultEnabled: false, networkTier: 'cn-direct', packId: 'cn-culture-community' })
    const cnIds = listRegisteredAdapters('cn-direct').map((adapter) => adapter.id as string)
    expect(cnIds).not.toContain('hf_papers')
    expect(cnIds).not.toContain('polymarket')
    expect(cnIds).toContain('zhihu_daily')
  })

  it('parses Hugging Face Daily Papers into normalized items', () => {
    const items = parseHuggingFaceDailyPapers([
      {
        publishedAt: '2026-12-13T19:00:00.000Z',
        title: 'Fish Audio Automatic Turn Detection Technical Report',
        summary: 'A compact paper on turn detection.',
        paper: {
          id: '2612.21921',
          upvotes: 12,
          publishedAt: '2026-12-14T00:00:00.000Z',
          authors: [{ name: 'Alice' }, { name: 'Bob' }],
          organization: { name: 'Fish Audio' },
        },
      },
      { paper: { id: '', title: 'missing id' }, title: '无效条目' },
    ], new Date('2026-12-16T00:00:00.000Z'))
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      externalId: '2612.21921',
      title: 'Fish Audio Automatic Turn Detection Technical Report',
      url: 'https://huggingface.co/papers/2612.21921',
      authorHandle: 'Alice',
      sourceRank: 1,
      heatRaw: 'HF ▲ 12',
    })
    expect(items[0]!.excerpt).toContain('▲ 12 upvotes')
    expect(items[0]!.excerpt).toContain('作者：Alice, Bob')
    expect(items[0]!.excerpt).toContain('机构：Fish Audio')
    expect(items[0]!.publishedAt).toBe('2026-12-13T19:00:00.000Z')
  })

  it('parses Polymarket events with implied probability and volume summary', () => {
    const items = parsePolymarketEvents([
      {
        id: 'evt-1',
        title: 'Next French Presidential Election',
        slug: 'next-french-presidential-election',
        description: 'Who will win the next French presidential election?',
        volume24hr: 1_234_567,
        startDate: '2025-11-13T23:09:35.8119Z',
        markets: [
          {
            question: 'Will A win?',
            groupItemTitle: 'Candidate A',
            outcomes: '["Yes", "No"]',
            outcomePrices: '["0.62", "0.38"]',
            closed: false,
          },
          {
            question: 'Will B win?',
            groupItemTitle: 'Candidate B',
            outcomes: '["Yes", "No"]',
            outcomePrices: '["0.20", "0.80"]',
            closed: false,
          },
          {
            question: 'Closed market',
            groupItemTitle: 'Closed',
            outcomes: '["Yes", "No"]',
            outcomePrices: '["0.99", "0.01"]',
            closed: true,
          },
        ],
      },
    ], new Date('2026-12-16T00:00:00.000Z'))
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      externalId: 'next-french-presidential-election',
      url: 'https://polymarket.com/event/next-french-presidential-election',
      sourceRank: 1,
      heatRaw: 'Vol24h $1.2M',
    })
    expect(items[0]!.excerpt).toContain('隐含概率 62%（Candidate A）')
    expect(items[0]!.excerpt).toContain('24h 成交量 $1.2M')
  })

  it('enforces expectedDomains whitelist for new adapters', () => {
    expect(checkSourceItemUrl('hf_papers', 'https://huggingface.co/papers/2612.21921').ok).toBe(true)
    expect(checkSourceItemUrl('hf_papers', 'https://evil.example.com/papers/1')).toEqual({ ok: false, reason: 'unexpected_domain' })
    expect(checkSourceItemUrl('polymarket', 'https://polymarket.com/event/abc').ok).toBe(true)
    expect(checkSourceItemUrl('polymarket', 'https://gamma-api.polymarket.com.evil.example/events').ok).toBe(false)
    expect(checkSourceItemUrl('polymarket', 'javascript:alert(1)').ok).toBe(false)
    const guarded = guardRawItems('hf_papers', [
      { url: 'https://huggingface.co/papers/1' },
      { url: 'https://evil.example/2' },
    ])
    expect(guarded.items).toHaveLength(1)
    expect(guarded.blockedDomainCount).toBe(1)
  })
})

describe('源包与同步选项组合逻辑', () => {
  function buildRawSettings(patch: Record<string, unknown> = {}) {
    return {
      sources: {
        networkMode: 'global',
        enabledAdapters: { hn: true, weibo: true, hf_papers: false, polymarket: false },
        cnRssPresets: [],
        globalRssPresets: [],
        enabledSourcePacks: {},
        disabledPackSources: [],
        ...patch,
      },
    }
  }

  it('does not add any pack source when packs are disabled or mode is cn-direct', () => {
    const off = buildSyncAllOptionsFromSettings(buildRawSettings())
    expect(off.enabledAdapterIds).toEqual(['weibo', 'hn'])
    expect(off.globalRssFeeds ?? []).toHaveLength(0)

    const cnDirect = buildSyncAllOptionsFromSettings(buildRawSettings({
      networkMode: 'cn-direct',
      enabledSourcePacks: { 'ai-research': true, 'macro-markets': true },
    }))
    expect(cnDirect.enabledAdapterIds).toEqual(['weibo'])
    expect(cnDirect.globalRssFeeds ?? []).toHaveLength(0)
  })

  it('merges enabled pack adapters and feeds only in global mode with per-source opt-out', () => {
    const options = buildSyncAllOptionsFromSettings(buildRawSettings({
      enabledSourcePacks: { 'ai-research': true, 'macro-markets': true, 'dev-security': true },
      disabledPackSources: ['polymarket', 'pack-arxiv-cs-cl', 'pack-cisa-news'],
    }))
    expect(options.enabledAdapterIds).toEqual(expect.arrayContaining(['hf_papers', 'hn', 'weibo']))
    expect(options.enabledAdapterIds).not.toContain('polymarket')
    const urls = (options.globalRssFeeds ?? []).map((feed) => feed.url)
    expect(urls.some((url) => url.includes('export.arxiv.org') && url.includes('cs.AI'))).toBe(true)
    expect(urls.some((url) => url.includes('cs.CL'))).toBe(false)
    expect(urls).toContain('https://www.federalreserve.gov/feeds/press_all.xml')
    expect(urls).toContain('https://www.sec.gov/news/pressreleases.rss')
    expect(urls).toContain('https://www.ecb.europa.eu/rss/press.html')
    expect(urls).toContain('https://lobste.rs/rss')
    expect(urls).not.toContain('https://www.cisa.gov/news.xml')
    const devFeed = (options.globalRssFeeds ?? []).find((feed) => feed.url === 'https://lobste.rs/rss')
    expect(devFeed).toMatchObject({ label: 'Lobsters', category: 'tech' })
  })

  it('tracks every pack source id uniquely', () => {
    const ids = allPackSourceIds()
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toEqual(expect.arrayContaining(['hf_papers', 'polymarket', 'pack-arxiv-cs-ai', 'pack-geeknews', 'zhihu_daily']))
    for (const pack of SOURCE_PACKS) {
      for (const feed of pack.feeds) expect(feed.url.startsWith('https://'), feed.url).toBe(true)
    }
  })
})

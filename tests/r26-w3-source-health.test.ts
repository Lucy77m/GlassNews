import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseFeedXml } from '../electron/backend/feed-parser'
import { listRegisteredAdapters } from '../electron/backend/sources/desktop-registry'
import { DEFAULT_CN_RSS_PRESETS, DEFAULT_GLOBAL_RSS_PRESETS } from '../src/contracts/desktop-rss-catalog'
import { SOURCE_PACKS } from '../src/contracts/desktop-source-packs'
import { SOURCE_DIRECTORY, getDirectoryEntryById } from '../src/contracts/desktop-source-directory'
import {
  DONGQIUDI_COMMENT_PROVIDER,
  JUEJIN_COMMENT_PROVIDER,
  SSPAI_COMMENT_PROVIDER,
  THEPAPER_COMMENT_PROVIDER,
} from '../src/core/comments/providers-cn'
import type { CommentProviderRuntime } from '../src/core/comments/types'
import { sanitizeSettings } from '../src/settings/defaults'
import { RETIRED_RSS_PRESETS, RSS_CATALOG_VERSION } from '../src/settings/constants'
import { parseZhihuDailyStories } from '../electron/backend/sources/cn/zhihu-daily'
import { EXPECTED_SOURCE_DOMAINS } from '../electron/backend/domain-guard'
import { adapterTimePolicy } from '../electron/backend/time-provenance'

const START = Date.parse('2026-12-20T10:00:00.000Z')

function runtimeWithJson(payload: unknown) {
  const calls: Array<{ url: string; options?: { method?: string; body?: string } }> = []
  const runtime = {
    now: () => START,
    http: {
      requestText: async () => {
        throw new Error('unexpected requestText')
      },
      requestJson: async (url: string, options?: { method?: string; body?: string }) => {
        calls.push({ url, options })
        return payload
      },
    },
  } as unknown as CommentProviderRuntime
  return { runtime, calls }
}

describe('R26 W3 · feed parser date normalization', () => {
  const rss = (fields: string) =>
    `<rss version="2.0"><channel><title>Feed</title><item><title>Item</title><link>https://example.org/a</link>${fields}</item></channel></rss>`
  const parsed = (xml: string) => parseFeedXml(xml)[0]

  it('normalizes unambiguous timezone abbreviations, dotted/slash/Chinese dates and preserves parseable raw values', () => {
    const kst = parsed(rss('<pubDate>Thu, 19 Dec 2026 10:30:00 KST</pubDate>'))
    expect(kst?.publishedAt).toBe('Thu, 19 Dec 2026 10:30:00 +09:00')
    expect(Date.parse(kst?.publishedAt ?? '')).toBe(Date.parse('2026-12-19T01:30:00.000Z'))

    const jst = parsed(rss('<pubDate>Thu, 19 Dec 2026 10:30:00 JST</pubDate>'))
    expect(Date.parse(jst?.publishedAt ?? '')).toBe(Date.parse('2026-12-19T01:30:00.000Z'))

    expect(Date.parse(parsed(rss('<pubDate>2026.12.19 10:30:00</pubDate>'))?.publishedAt ?? '')).toBe(Date.parse('2026-12-19T10:30:00'))
    expect(Date.parse(parsed(rss('<pubDate>2026/12/19</pubDate>'))?.publishedAt ?? '')).toBe(Date.parse('2026-12-19'))
    expect(parsed(rss('<pubDate>2026年12月19日 10:30</pubDate>'))?.publishedAt).toBe('2026-12-19 10:30')
    expect(parsed(rss('<created>2026-12-13</created>'))?.publishedAt).toBe('2026-12-13')
  })

  it('supports Atom issued/modified tags and falls back to the next parseable date tag', () => {
    const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Atom</title><link href="https://example.org/atom"/><issued>2026-12-19T10:30:00Z</issued></entry></feed>`
    expect(parsed(atom)?.publishedAt).toBe('2026-12-19T10:30:00Z')

    const modified = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Modified</title><link href="https://example.org/atom"/><modified>2026-12-19T10:30:00+09:00</modified></entry></feed>`
    expect(parsed(modified)?.publishedAt).toBe('2026-12-19T10:30:00+09:00')

    const fallback = parsed(rss('<pubDate>not-a-date</pubDate><updated>2026-12-19T10:30:00Z</updated>'))
    expect(fallback?.publishedAt).toBe('2026-12-19T10:30:00Z')

    const missing = parsed(rss(''))
    expect(missing?.publishedAt).toBe('')
  })
})

describe('R26 W3 · source catalog 1:1 maintenance', () => {
  it('keeps 30 CN / 59 global defaults, 11 packs, 95 directory entries and exact pack mirrors', () => {
    const adapters = listRegisteredAdapters()
    const cnAdapters = listRegisteredAdapters('cn-direct')
    expect(DEFAULT_CN_RSS_PRESETS).toHaveLength(8)
    expect(DEFAULT_GLOBAL_RSS_PRESETS).toHaveLength(48)
    expect(cnAdapters.filter((adapter) => adapter.defaultEnabled)).toHaveLength(24)
    expect(
      cnAdapters.filter((adapter) => adapter.defaultEnabled).length +
      DEFAULT_CN_RSS_PRESETS.filter((preset) => preset.enabled).length,
    ).toBe(30)
    expect(
      adapters.filter((adapter) => adapter.defaultEnabled).length +
      DEFAULT_CN_RSS_PRESETS.filter((preset) => preset.enabled).length +
      DEFAULT_GLOBAL_RSS_PRESETS.filter((preset) => preset.enabled).length,
    ).toBe(59)
    expect(cnAdapters.find((adapter) => adapter.id === 'zhihu_daily')).toMatchObject({ defaultEnabled: false })
    expect(adapters.find((adapter) => adapter.id === 'sspai')).toMatchObject({ defaultEnabled: true })

    expect(SOURCE_PACKS).toHaveLength(11)
    expect(SOURCE_DIRECTORY).toHaveLength(95)
    const packFeedUrls = new Set(SOURCE_PACKS.flatMap((pack) => pack.feeds.map((feed) => feed.url)))
    const mirrorEntries = SOURCE_DIRECTORY.filter((entry) => entry.packId)
    expect(mirrorEntries).toHaveLength(34)
    for (const entry of mirrorEntries) {
      expect(packFeedUrls.has(entry.url), entry.id).toBe(true)
      const owner = SOURCE_PACKS.find((pack) => pack.feeds.some((feed) => feed.url === entry.url))
      expect(entry.packId).toBe(owner?.id)
    }
    expect(new Set(mirrorEntries.map((entry) => entry.packId))).toEqual(new Set([
      'cn-tech-indie',
      'cn-business-macro',
      'cn-culture-community',
      'global-tech-engineering',
      'global-security-infra',
      'global-world-design-gaming',
    ]))
  })

  it('replaces structural/zombie sources 1:1 and removes the sspai pack/directory duplicate', () => {
    expect(RSS_CATALOG_VERSION).toBe(5)
    expect(RETIRED_RSS_PRESETS.get('nikkei-asia')).toBe('https://asia.nikkei.com/rss/feed/nar')
    expect(RETIRED_RSS_PRESETS.get('hiphopdx')).toBe('https://hiphopdx.com/rss/news.xml')
    expect(RETIRED_RSS_PRESETS.get('meituan-tech')).toBe('https://tech.meituan.com/feed/')

    expect(DEFAULT_CN_RSS_PRESETS.find((preset) => preset.id === 'meituan-tech')).toMatchObject({
      url: 'https://tech.meituan.com/atom.xml',
      category: 'tech',
      enabled: false,
    })
    expect(DEFAULT_GLOBAL_RSS_PRESETS.find((preset) => preset.id === 'economic-times-markets')).toMatchObject({
      url: 'https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms',
      category: 'finance',
      enabled: false,
    })
    expect(DEFAULT_GLOBAL_RSS_PRESETS.find((preset) => preset.id === 'spin')).toMatchObject({
      url: 'https://www.spinmagazine.com/feed/',
      category: 'culture',
      enabled: false,
    })
    const globalIds = DEFAULT_GLOBAL_RSS_PRESETS.map((preset) => preset.id)
    expect(globalIds).not.toContain('nikkei-asia')
    expect(globalIds).not.toContain('hiphopdx')

    const packFeedUrls = SOURCE_PACKS.flatMap((pack) => pack.feeds.map((feed) => feed.url))
    expect(packFeedUrls).toEqual(expect.arrayContaining([
      'https://news.web.nhk/n-data/conf/na/rss/cat0.xml',
      'https://blog.google/security/rss/',
      'https://feed.cnblogs.com/blog/sitehome/rss',
    ]))
    expect(packFeedUrls).not.toContain('https://sspai.com/feed')

    const directoryUrls = SOURCE_DIRECTORY.map((entry) => entry.url)
    expect(directoryUrls).not.toContain('https://sspai.com/feed')
    expect(directoryUrls).not.toContain('https://juejin.cn/rss')
    expect(directoryUrls).toEqual(expect.arrayContaining([
      'https://blog.google/security/rss/',
      'https://feed.cnblogs.com/blog/sitehome/rss',
      'https://www.cnbeta.com.tw/backend.php',
      'https://magazine.sebastianraschka.com/feed',
      'https://www.interconnects.ai/feed',
      'https://news.mit.edu/rss/topic/artificial-intelligence2',
      'https://podcasts.files.bbci.co.uk/p07mdbhg.rss',
      'https://uxcoffee.typlog.io/feed/audio.xml',
      'https://www.thetype.com/typechat/feed/',
      'https://rss.donga.com/total.xml',
    ]))
    expect(getDirectoryEntryById('dir-cn-cnblogs')?.packId).toBe('cn-tech-indie')
    expect(getDirectoryEntryById('dir-gl-googlesec')?.packId).toBe('global-security-infra')
    expect(new Set(SOURCE_DIRECTORY.map((entry) => entry.id)).size).toBe(95)
    expect(new Set(directoryUrls).size).toBe(95)
  })

  it('migrates version 4 catalog settings to the R26 catalog without dropping unrelated presets', () => {
    const migrated = sanitizeSettings({
      version: 1,
      sources: {
        rssCatalogVersion: 4,
        cnRssPresets: [
          { id: 'meituan-tech', label: '美团技术团队', url: 'https://tech.meituan.com/feed/', category: 'tech', enabled: true },
          { id: 'custom-cn', label: '自定义', url: 'https://example.org/cn.xml', category: 'tech', enabled: true },
        ],
        globalRssPresets: [
          { id: 'nikkei-asia', label: 'Nikkei Asia', url: 'https://asia.nikkei.com/rss/feed/nar', category: 'finance', enabled: true },
          { id: 'hiphopdx', label: 'HipHopDX', url: 'https://hiphopdx.com/rss/news.xml', category: 'culture', enabled: false },
          { id: 'custom-global', label: 'Custom Global', url: 'https://example.org/global.xml', category: 'society', enabled: false },
        ],
      },
    })
    expect(migrated.sources.rssCatalogVersion).toBe(5)
    expect(migrated.sources.cnRssPresets).toHaveLength(9)
    expect(migrated.sources.globalRssPresets).toHaveLength(49)
    expect(migrated.sources.cnRssPresets.find((preset) => preset.id === 'meituan-tech')?.url).toBe('https://tech.meituan.com/atom.xml')
    expect(migrated.sources.cnRssPresets.find((preset) => preset.id === 'custom-cn')?.url).toBe('https://example.org/cn.xml')
    expect(migrated.sources.globalRssPresets.find((preset) => preset.id === 'economic-times-markets')?.enabled).toBe(false)
    expect(migrated.sources.globalRssPresets.find((preset) => preset.id === 'spin')).toMatchObject({ url: 'https://www.spinmagazine.com/feed/', enabled: false })
    expect(migrated.sources.globalRssPresets.find((preset) => preset.id === 'custom-global')?.url).toBe('https://example.org/global.xml')
    expect(migrated.sources.globalRssPresets.map((preset) => preset.id)).not.toContain('nikkei-asia')
    expect(migrated.sources.globalRssPresets.map((preset) => preset.id)).not.toContain('hiphopdx')
  })

  it('moves zhihu_daily to the live daily.zhihu.com endpoint', () => {
    expect(parseZhihuDailyStories({ date: '20261219', stories: [{ id: 1, title: 'A', hint: 'B' }] })[0]?.url).toBe('https://daily.zhihu.com/story/1')
    expect(readFileSync('electron/backend/sources/cn/zhihu-daily.ts', 'utf8')).toContain("'https://daily.zhihu.com/api/4/news/latest'")
    expect(readFileSync('electron/backend/sources/cn/zhihu-daily.ts', 'utf8')).not.toContain('news-at.zhihu.com')
    expect(EXPECTED_SOURCE_DOMAINS.zhihu_daily?.domains).toContain('zhihu.com')
    expect(adapterTimePolicy('zhihu_daily')).toBe('observation-only')
  })
})

describe('R26 W3 · public comment providers live response shapes', () => {
  it('parses real SSPai array payload with likes_count and nickname', async () => {
    const target = { url: 'https://sspai.com/post/120995', platform: 'sspai' }
    const match = SSPAI_COMMENT_PROVIDER.match(target)
    expect(match).toMatchObject({ externalId: '120995' })
    const { runtime, calls } = runtimeWithJson({
      error: 0,
      data: [{ id: 435838, comment: '还会去看，但预期变了', created_at: 1797610391, likes_count: 1, user: { nickname: 'BlueFish' } }],
      total: 1,
    })
    const result = await SSPAI_COMMENT_PROVIDER.fetchComments(match!, runtime, target)
    expect(result.totalCount).toBe(1)
    expect(result.comments[0]).toMatchObject({
      externalId: '435838',
      author: 'BlueFish',
      body: '还会去看，但预期变了',
      likeCount: 1,
    })
    expect(result.comments[0]?.publishedAt).toBeDefined()
    expect(calls[0]?.url).toContain('article_id=120995')
  })

  it('parses real Juejin data-array payload with reply_infos wrappers', async () => {
    const target = { url: 'https://juejin.cn/post/7720206215184007206', platform: 'juejin' }
    const match = JUEJIN_COMMENT_PROVIDER.match(target)
    expect(match).toMatchObject({ externalId: '7720206215184007206' })
    const { runtime, calls } = runtimeWithJson({
      err_no: 0,
      data: [
        {
          comment_id: '7720813149146792713',
          comment_info: {
            comment_id: '7720813149146792713',
            comment_content: '多开 agent 瓶颈真在屏幕不在脑子',
            ctime: 1797642509,
            digg_count: 1,
            reply_count: 1,
          },
          user_info: { user_name: '小编' },
          reply_infos: [
            {
              reply_id: 7720822171950532000,
              reply_info: {
                reply_id: '7720822171950531371',
                reply_comment_id: '7720813149146792713',
                reply_content: '精髓[呲牙]',
                ctime: 1797644524,
                digg_count: 0,
              },
              user_info: { user_name: '有来技术' },
            },
          ],
        },
      ],
      count: 2,
      has_more: false,
    })
    const result = await JUEJIN_COMMENT_PROVIDER.fetchComments(match!, runtime, target)
    expect(result.totalCount).toBe(2)
    expect(result.comments.find((item) => item.externalId === '7720813149146792713')).toMatchObject({
      author: '小编',
      body: '多开 agent 瓶颈真在屏幕不在脑子',
      likeCount: 1,
    })
    expect(result.comments.find((item) => item.externalId === '7720822171950531371')).toMatchObject({
      parentId: 'juejin:7720813149146792713',
      depth: 1,
      author: '有来技术',
      body: '精髓[呲牙]',
    })
    const body = JSON.parse(calls[0]?.options?.body ?? '{}') as Record<string, unknown>
    expect(body).toMatchObject({ item_id: '7720206215184007206', item_type: 2, client_type: 2608, sort: 0 })
  })

  it('parses real ThePaper POST talkList payload with userInfo.sname and commentReply', async () => {
    const target = { url: 'https://www.thepaper.cn/newsDetail_forward_34734335', platform: 'thepaper' }
    const match = THEPAPER_COMMENT_PROVIDER.match(target)
    expect(match).toMatchObject({ externalId: '34734335' })
    const { runtime, calls } = runtimeWithJson({
      code: 200,
      data: {
        list: [
          {
            commentId: 45430634,
            content: '这就太过分了，完全背离了教育的目的',
            createTime: '13小时前',
            originCreateTime: '2026-12-19 09:17:20',
            praiseTimes: '37',
            userInfo: { sname: '澎湃网友uaURFj' },
            commentReply: [
              {
                commentId: 45430744,
                content: '教育不是流量生意',
                originCreateTime: '2026-12-19 09:35:03',
                praiseTimes: '0',
                userInfo: { sname: '回复者' },
              },
            ],
          },
        ],
        total: 2,
      },
    })
    const result = await THEPAPER_COMMENT_PROVIDER.fetchComments(match!, runtime, target)
    expect(result.totalCount).toBe(2)
    expect(result.comments.find((item) => item.externalId === '45430634')).toMatchObject({
      author: '澎湃网友uaURFj',
      body: '这就太过分了，完全背离了教育的目的',
      likeCount: 37,
    })
    expect(result.comments.find((item) => item.externalId === '45430744')).toMatchObject({
      parentId: 'thepaper:45430634',
      depth: 1,
      author: '回复者',
      body: '教育不是流量生意',
    })
    expect(result.comments.find((item) => item.externalId === '45430634')?.publishedAt).toBeDefined()
    expect(calls[0]).toMatchObject({
      url: 'https://api.thepaper.cn/comment/news/comment/talkList',
      options: { method: 'POST' },
    })
    const body = JSON.parse(calls[0]?.options?.body ?? '{}') as Record<string, unknown>
    expect(body).toMatchObject({ contId: '34734335', pageSize: 20, pageNum: 1 })
  })

  it('parses real Dongqiudi comment_list with user_list author lookup', async () => {
    const target = { url: 'https://www.dongqiudi.com/articles/6768649', platform: 'dongqiudi' }
    const match = DONGQIUDI_COMMENT_PROVIDER.match(target)
    expect(match).toMatchObject({ externalId: '6768649' })
    const { runtime, calls } = runtimeWithJson({
      errCode: 0,
      data: {
        comment_list: [
          {
            id: '447108091',
            content: '格伊鲁本这俩首发中卫每场自带丢1球',
            created_at: '2026-12-19 22:49:28',
            user_id: '640053201',
            up_count: 3,
            reply_total: '0',
          },
        ],
        user_list: [{ id: '640053201', username: '火星球迷' }],
      },
    })
    const result = await DONGQIUDI_COMMENT_PROVIDER.fetchComments(match!, runtime, target)
    expect(result.totalCount).toBe(1)
    expect(result.comments[0]).toMatchObject({
      externalId: '447108091',
      author: '火星球迷',
      body: '格伊鲁本这俩首发中卫每场自带丢1球',
      likeCount: 3,
    })
    expect(result.comments[0]?.publishedAt).toBeDefined()
    expect(calls[0]?.url).toContain('/v2/article/6768649/comment')
  })
})

describe('R26 W3 · probe scripts expose multidimensional checks', () => {
  it('keeps probe-sources freshness/duplicate/readability/rounds and probe-comments fallback_sample contract', () => {
    const sources = readFileSync('scripts/probe-sources.mjs', 'utf8')
    for (const token of ['sample-readability', 'rounds', 'freshnessStatus', 'newestItemAgeDays', 'domainDrift', 'failureClass', 'duplicateUrlGroupCount']) {
      expect(sources).toContain(token)
    }
    const comments = readFileSync('scripts/probe-comments.mjs', 'utf8')
    expect(comments).toContain('glassnews-r26-comments-probe-v1')
    expect(comments).toContain('fallback_sample')
    expect(comments).toContain('probe-comments-r26.json')
    expect(comments).toContain('record.pass = record.ok && record.commentCount > 0 && record.sampleSource === \'discovered\'')
  })
})

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const tempRoot = mkdtempSync(join(tmpdir(), 'glassnews-adapters-'))

vi.mock('electron', () => ({
  app: { getPath: () => tempRoot },
}))

const backend = await import('../electron/backend-service')
const { fetchText, NetHttpError } = await import('../electron/backend/net-client')
const { listRegisteredAdapters } = await import('../electron/backend/sources/desktop-registry')
const { buildClsRollUrl, buildClsSign } = await import('../electron/backend/sources/cn/cls')

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })
}

function createFixtureFetch(options: { failZhihu?: boolean } = {}) {
  return vi.fn(async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url

    if (url.includes('cls.cn/v1/roll/get_roll_list')) {
      return jsonResponse({
        data: {
          roll_data: [
            {
              id: 2560766,
              title: '央行宣布加大科技再贷款支持力度',
              brief: '支持集成电路与算力基础设施建设',
              shareurl: 'https://api3.cls.cn/share/article/2560766',
              ctime: 1797180000,
              reading_num: 12800,
            },
          ],
        },
      })
    }

    if (url.includes('api.bilibili.com/x/web-interface/popular')) {
      return jsonResponse({
        data: {
          list: [
            {
              bvid: 'BV1test123',
              title: '开源大模型本地部署全流程实测',
              desc: '消费级显卡跑通量化推理',
              pubdate: 1797180000,
              owner: { name: '极客测试' },
              stat: { view: 320000 },
            },
          ],
        },
      })
    }

    if (url.includes('s.search.bilibili.com/main/hotword')) {
      return jsonResponse({
        list: [{ keyword: 'AI 编程', show_name: 'AI 编程新进展', heat_score: 98000 }],
      })
    }

    if (url.includes('daily.zhihu.com/api/4/news/latest')) {
      return jsonResponse({
        date: '20261217',
        top_stories: [
          { id: 9794710, title: '今日头图：深海探测器', hint: '头图推荐', url: 'https://daily.zhihu.com/story/9794710' },
        ],
        stories: [
          { id: 9794710, title: '今日头图：深海探测器', hint: '头图推荐', url: 'https://daily.zhihu.com/story/9794710' },
          { id: 9794711, title: '知乎日报测试标题', hint: '2 分钟阅读', url: 'https://daily.zhihu.com/story/9794711' },
        ],
      })
    }

    if (url.includes('api.zhihu.com/topstory/hot-list')) {
      if (options.failZhihu) {
        return new Response('upstream error', { status: 500 })
      }
      return jsonResponse({
        data: [
          {
            detail_text: '1200 万热度',
            target: {
              id: 9001,
              title_area: { text: '如何评价最新开源推理架构突破' },
              excerpt_area: { text: '社区热议推理成本下降与端侧部署前景' },
              metrics_area: { text: '1200 万热度' },
              link: { url: 'https://www.zhihu.com/question/9001' },
              created: 1797180000,
            },
          },
        ],
      })
    }

    if (url.includes('weibo.com/ajax/side/hotSearch')) {
      return jsonResponse({
        data: {
          realtime: [
            { word: '新能源汽车出口创新高', num: 1850000, category: '财经', label_name: '热' },
            { word: '品牌推广活动', is_ad: 1, num: 999999 },
          ],
        },
      })
    }

    if (url.includes('top.baidu.com/board')) {
      const payload = {
        data: {
          cards: [
            {
              content: [
                {
                  word: 'G20 峰会聚焦全球供应链稳定',
                  desc: '多国代表讨论数字贸易与绿色能源合作',
                  hotScore: 4920000,
                  url: 'https://www.baidu.com/s?wd=G20',
                },
              ],
            },
          ],
        },
      }
      return new Response(`<html><!--s-data:${JSON.stringify(payload)}--></html>`, {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      })
    }

    if (url.includes('top.baidu.com/api/board')) {
      return jsonResponse({
        data: {
          cards: [
            {
              content: [
                {
                  content: [{ word: '百度兜底热搜词', desc: '来自 wise api', hotScore: 3100000 }],
                },
              ],
            },
          ],
        },
      })
    }

    if (url.includes('toutiao.com/hot-event/hot-board')) {
      return jsonResponse({
        data: [
          {
            ClusterId: 'tt-1',
            Title: '多地发布高校毕业生就业补贴新政',
            Url: 'https://www.toutiao.com/trending/1/',
            HotValue: 2680000,
            LabelDesc: '热',
          },
        ],
      })
    }

    if (url.includes('cache.thepaper.cn/contentapi/wwwIndex/rightSidebar')) {
      return jsonResponse({
        data: {
          hotNews: [
            {
              contId: '34692341',
              name: '全国高铁新线开通助力区域通勤提速',
              pubTimeLong: 1797180000000,
              praiseTimes: 1840,
              nodeInfo: { name: '中国政库' },
            },
          ],
        },
      })
    }

    if (url.includes('iesdouyin.com/web/api/v2/hotsearch/billboard/word')) {
      return jsonResponse({
        word_list: [{ word: '非遗手作短视频出圈', sentence_id: 'dy-101', hot_value: 9200000 }],
      })
    }

    if (url.includes('aweme.snssdk.com/aweme/v1/hot/search/list')) {
      return jsonResponse({
        data: {
          word_list: [{ word: '抖音备用热点词', hot_value: 4500000 }],
        },
      })
    }

    if (url.includes('ithome.com/rss')) {
      return new Response(
        `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel><title>IT之家</title><item><guid>ithome-1</guid><title>英伟达发布新一代 Blackwell 芯片算力翻倍</title><description>芯片能效比大幅提升。</description><link>https://www.ithome.com/1/041/263.htm</link><pubDate>Sun, 13 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>`,
        { status: 200, headers: { 'content-type': 'text/xml; charset=utf-8' } },
      )
    }

    if (url.includes('sspai.com/api/v1/article/tag/page/get')) {
      return jsonResponse({
        data: [
          {
            id: 120244,
            title: '本地效率工作流与知识库整理实践',
            summary: '分享零依赖本地工具链配置经验',
            released_time: 1797180000,
            like_count: 230,
            author: { nickname: '少数派作者' },
          },
        ],
      })
    }

    if (url.includes('sspai.com/feed')) {
      return new Response(
        `<rss><channel><item><guid>sp-rss-1</guid><title>少数派 RSS 备用文章</title><description>RSS 摘要</description><link>https://sspai.com/post/999</link></item></channel></rss>`,
        { status: 200, headers: { 'content-type': 'text/xml; charset=utf-8' } },
      )
    }

    if (url.includes('api.juejin.cn/content_api/v1/content/article_rank')) {
      return jsonResponse({
        data: [
          {
            content: {
              content_id: '7717589133097435190',
              title: 'TypeScript 单栈本地索引架构实战',
              brief: '基于 SQLite WAL 的低延迟设计',
              ctime: '1797180000',
            },
            author: { name: '掘金开发者' },
            content_counter: { hot_rank: 64200 },
          },
        ],
      })
    }

    if (url.includes('qbitai.com/feed')) {
      return new Response(
        `<?xml version="1.0" encoding="utf-8"?><rss><channel><item><guid>qb-1</guid><title>量子位：开源推理模型效率再突破</title><description>支持长上下文。</description><link>https://www.qbitai.com/2026/12/516918.html</link><pubDate>Sun, 13 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>`,
        { status: 200, headers: { 'content-type': 'text/xml; charset=utf-8' } },
      )
    }

    if (url.includes('aibase.com/zh/news')) {
      return new Response(
        `<html><body><a href="/news/32859"><h2>今天 · AIbase 英伟达发布新一代推理集群</h2><p>性能显著提升</p></a></body></html>`,
        { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } },
      )
    }

    if (url.includes('api-one-wscn.awtmt.com/apiv1/content/lives')) {
      return jsonResponse({
        data: {
          items: [
            {
              id: 3214478,
              title: '华尔街见闻：美联储释放最新流动性预期',
              content_text: '完整快讯正文内容：市场关注下周利率路径。',
              uri: 'https://wallstreetcn.com/livenews/3214478',
              display_time: 1797180000,
            },
          ],
        },
      })
    }

    if (url.includes('r.inews.qq.com/gw/event/pc_hot_ranking_list')) {
      return jsonResponse({
        idlist: [
          {
            newslist: [
              { id: 'TIP2022042216544300', title: '腾讯新闻用户最关注的热点，每10分钟更新一次' },
              {
                id: 'qq-2026-1',
                title: '全国新能源汽车充电基础设施再扩容',
                url: 'https://new.qq.com/rain/a/qq-2026-1',
                abstract: '覆盖高速与县域场景',
                timestamp: 1797180000,
                hotEvent: { hotScore: 950000 },
              },
            ],
          },
        ],
      })
    }

    if (url.includes('m.163.com/fe/api/hot/news/flow')) {
      return jsonResponse({
        data: {
          list: [
            {
              docid: 'LE2USNRF0549BAP0',
              title: '网易热点：多地出台文旅消费补贴政策',
              source: '网易新闻',
              ptime: 1797180000000,
              hotScore: 760000,
            },
          ],
        },
      })
    }

    if (url.includes('gateway.36kr.com/api/mis/nav/newsflash/flow')) {
      return jsonResponse({
        data: {
          itemList: [
            {
              itemId: '4110517103085318',
              templateMaterial: {
                widgetTitle: '36氪快讯：海辰储能发布长时储能方案',
                widgetContent: '面向 GWh 级场站场景落地。',
                publishTime: 1797180000000,
              },
            },
          ],
        },
      })
    }

    if (url.includes('jin10.com/flash_newest.js')) {
      return new Response(
        `var newest = ${JSON.stringify([{ id: 'j10-1', time: '2026-12-14 02:00:00', data: { content: '【微软总裁呼吁加快 AI 安全监管】强调模型可验证性。' } }])};`,
        { status: 200, headers: { 'content-type': 'application/javascript; charset=utf-8' } },
      )
    }

    if (url.includes('gelonghui.com/api/live-channels')) {
      return jsonResponse({
        result: [{ id: 'glh-1', title: '格隆汇快讯', content: '半导体板块早盘走强', route: '/live/glh-1', createTimestamp: 1797180000 }],
      })
    }

    if (url.includes('np-listapi.eastmoney.com/comm/web/getFastNewsList')) {
      return jsonResponse({
        data: { fastNewsList: [{ code: 'em-1', title: '东方财富：机器人产业链订单增长', summary: '核心部件出货提升', showTime: '2026-12-14 01:30:00' }] },
      })
    }

    if (url.includes('www.ifeng.com')) {
      return new Response(
        `<script>var allData = {"hotNews1":[{"id":"if-1","title":"凤凰网热点报道","url":"https://news.ifeng.com/c/1","newsTime":"2026-12-14 01:00:00"}]};\n</script>`,
        { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } },
      )
    }

    if (url.includes('chinanews.com.cn/rss/importnews.xml')) {
      return new Response(
        `<?xml version="1.0" encoding="utf-8"?><rss><channel><item><guid>cn-1</guid><title>中新网：作家对谈 AI 时代文学创作</title><description>保留人的温度</description><link>https://www.chinanews.com.cn/cul/2026/12-13/10747926.shtml</link></item></channel></rss>`,
        { status: 200, headers: { 'content-type': 'text/xml; charset=utf-8' } },
      )
    }

    if (url.includes('v2ex.com/api/topics/hot.json')) {
      return jsonResponse([
        { id: 1264381, title: 'V2EX：本地运行大模型心得分享', url: 'https://www.v2ex.com/t/1264381', created: 1797180000, replies: 42, node: { title: '分享发现' }, member: { username: 'v2user' } },
      ])
    }

    if (url.includes('mainssl.geekpark.net/api/v2')) {
      return jsonResponse({
        homepage_posts: [{ post: { id: 375295, title: '极客公园：智能终端硬件拐点', abstract: '端侧算力持续演进', published_timestamp: 1797180000, views: 5400 } }],
      })
    }

    if (url.includes('tieba.baidu.com/hottopic/browse/topicList')) {
      return jsonResponse({
        data: { bang_topic: { topic_list: [{ topic_id: 'tb-1', topic_name: '贴吧热议话题', topic_url: 'https://tieba.baidu.com/hottopic/browse/hottopic?topic_id=1', discuss_num: 32000 }] } },
      })
    }

    if (url.includes('api.dongqiudi.com')) {
      return jsonResponse({ articles: [{title: '足球比赛', share: 'https://www.dongqiudi.com/article/42', published_at: '2026-12-14 09:00:00'}] })
    }
    if (url.includes('bbs.hupu.com/all-gambia')) {
      return new Response(
        `<html><body><a href="https://bbs.hupu.com/644615873.html">虎扑热帖讨论</a></body></html>`,
        { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } },
      )
    }

    if (url.includes('post.smzdm.com/rank/json_more')) {
      return jsonResponse({
        data: [{ article_id: 'sm-1', title: '值得买：桌面效率外设评测', article_url: 'https://post.smzdm.com/p/apqwmnv7/', content: '实测体验总结', nickname: '生活家' }],
      })
    }

    return new Response('Not Found', { status: 404 })
  })
}

describe('net-client 与 27 个国内直连适配器', () => {
  beforeEach(() => {
    backend.closeBackend()
    rmSync(join(tempRoot, 'glassnews.db'), { force: true })
    rmSync(join(tempRoot, 'glassnews.db-wal'), { force: true })
    rmSync(join(tempRoot, 'glassnews.db-shm'), { force: true })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('net-client 拦截私有地址、4xx 立即止损、5xx 自动重试并支持 GBK 解码', async () => {
    const spy = vi.fn()
    await expect(fetchText('http://127.0.0.1/secret', { fetchImpl: spy })).rejects.toThrow(/私有网络/)
    expect(spy).not.toHaveBeenCalled()

    const fetch403 = vi.fn().mockResolvedValue(new Response('forbidden', { status: 403 }))
    await expect(fetchText('https://example.test/denied', { fetchImpl: fetch403, retries: 2 })).rejects.toBeInstanceOf(NetHttpError)
    expect(fetch403).toHaveBeenCalledTimes(1)

    const fetchRetry = vi
      .fn()
      .mockResolvedValueOnce(new Response('err', { status: 502 }))
      .mockResolvedValueOnce(new Response('ok-body', { status: 200 }))
    expect(await fetchText('https://example.test/retry', { fetchImpl: fetchRetry, retries: 1 })).toBe('ok-body')
    expect(fetchRetry).toHaveBeenCalledTimes(2)

    const fetchHuge = vi
      .fn()
      .mockResolvedValue(new Response('1234567890', { status: 200 }))
    await expect(
      fetchText('https://example.test/huge', { fetchImpl: fetchHuge, maxBytes: 5, retries: 0 }),
    ).rejects.toThrow(/限制/)

    const gbkBytes = new Uint8Array([0xd6, 0xd0, 0xce, 0xc4]) // "中文" in GBK
    const fetchGbk = vi.fn().mockResolvedValue(
      new Response(gbkBytes, { status: 200, headers: { 'content-type': 'text/plain; charset=gbk' } }),
    )
    expect(await fetchText('https://example.test/gbk', { fetchImpl: fetchGbk, retries: 0 })).toBe('中文')
  })

  it('cls 签名算法与 28 个国内直连适配器全部按 R5.0 契约稳定解析（含备用降级与过滤规则）', async () => {
    expect(buildClsSign({ b: 2, a: 1 })).toHaveLength(32)
    expect(buildClsRollUrl(20)).toContain('sign=')

    const adapters = listRegisteredAdapters('cn-direct')
    expect(adapters).toHaveLength(29)
    expect(adapters.filter((a) => a.defaultEnabled)).toHaveLength(24)

    const fixtureFetch = createFixtureFetch()
    for (const adapter of adapters) {
      const items = await adapter.fetchItems({ fetchImpl: fixtureFetch, retries: 0 })
      expect(items.length, `${adapter.id} 应返回至少 1 条`).toBeGreaterThan(0)
      expect(items[0]?.title).toBeTruthy()
      expect(items[0]?.url).toMatch(/^https?:\/\//)
    }

    // 验证 AIbase 去除日期前缀、腾讯新闻过滤 TIP 公告、金十剥离 JS 赋值
    const aibaseItems = await adapters.find((a) => a.id === 'aibase')!.fetchItems({ fetchImpl: fixtureFetch, retries: 0 })
    expect(aibaseItems[0]?.title).toBe('英伟达发布新一代推理集群')

    const qqItems = await adapters.find((a) => a.id === 'qqnews')!.fetchItems({ fetchImpl: fixtureFetch, retries: 0 })
    expect(qqItems).toHaveLength(1)
    expect(qqItems[0]?.title).toBe('全国新能源汽车充电基础设施再扩容')

    const jin10Items = await adapters.find((a) => a.id === 'jin10')!.fetchItems({ fetchImpl: fixtureFetch, retries: 0 })
    expect(jin10Items[0]?.title).toBe('微软总裁呼吁加快 AI 安全监管')

    // 验证知乎日报零登录 JSON 适配器：头图与列表去重、不伪造发布时间
    const zhihuDailyItems = await adapters.find((a) => a.id === 'zhihu_daily')!.fetchItems({ fetchImpl: fixtureFetch, retries: 0 })
    expect(zhihuDailyItems).toHaveLength(2)
    expect(zhihuDailyItems[0]).toMatchObject({
      externalId: '9794710',
      title: '今日头图：深海探测器',
      url: 'https://daily.zhihu.com/story/9794710',
      sourceRank: 1,
    })
    expect(zhihuDailyItems[0]?.publishedAt).toBeFalsy()

    // 验证微博过滤广告条目
    const weiboAdapter = adapters.find((a) => a.id === 'weibo')!
    const weiboItems = await weiboAdapter.fetchItems({ fetchImpl: fixtureFetch, retries: 0 })
    expect(weiboItems).toHaveLength(1)
    expect(weiboItems[0]?.title).toBe('新能源汽车出口创新高')

    // 验证 B 站 popular 失败时自动回退 hotword
    const biliAdapter = adapters.find((a) => a.id === 'bilibili')!
    const biliFallbackFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url.includes('popular')) return new Response('err', { status: 500 })
      return jsonResponse({ list: [{ keyword: 'AI', show_name: 'B站热搜兜底', heat_score: 500 }] })
    })
    const biliFallbackItems = await biliAdapter.fetchItems({ fetchImpl: biliFallbackFetch, retries: 0 })
    expect(biliFallbackItems[0]?.title).toBe('B站热搜兜底')

    // 验证百度 HTML 失败时回退 wise API
    const baiduAdapter = adapters.find((a) => a.id === 'baidu')!
    const baiduFallbackFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url.includes('/api/board')) {
        return jsonResponse({ data: { cards: [{ content: [{ content: [{ word: '百度备用热搜', hotScore: 100 }] }] }] } })
      }
      return new Response('<html>no s-data</html>', { status: 200 })
    })
    const baiduFallbackItems = await baiduAdapter.fetchItems({ fetchImpl: baiduFallbackFetch, retries: 0 })
    expect(baiduFallbackItems[0]?.title).toBe('百度备用热搜')
  })

  it('syncBackendAll 单源失败隔离、持久化健康状态并支持重复同步去重', async () => {
    const fetchWithZhihuDown = createFixtureFetch({ failZhihu: true })
    const first = await backend.syncBackendAll({
      networkMode: 'cn-direct',
      fetchImpl: fetchWithZhihuDown,
      retries: 0,
    })

    expect(first.ok).toBe(true)
    expect(first.adapterResults).toHaveLength(24)
    expect(first.adapterResults.filter((r) => r.ok)).toHaveLength(23)
    expect(first.totalImported).toBe(23)

    const zhihuResult = first.adapterResults.find((r) => r.adapterId === 'zhihu')
    expect(zhihuResult?.ok).toBe(false)
    expect(zhihuResult?.error).toContain('500')

    const statuses = backend.listBackendAdapterStatuses('cn-direct')
    const zhihuStatus = statuses.find((s) => s.adapterId === 'zhihu')
    const clsStatus = statuses.find((s) => s.adapterId === 'cls')
    expect(zhihuStatus?.consecutiveFailures).toBe(1)
    expect(zhihuStatus?.lastError).toContain('500')
    expect(clsStatus?.consecutiveFailures).toBe(0)
    expect(clsStatus?.itemCount).toBe(1)
    expect(clsStatus?.lastSuccessAt).toBeTruthy()

    // 重复同步同一批热榜数据时，应更新而非重复插入
    const second = await backend.syncBackendAll({
      networkMode: 'cn-direct',
      fetchImpl: createFixtureFetch(),
      retries: 0,
    })
    expect(second.adapterResults.filter((r) => r.ok)).toHaveLength(24)
    expect(second.totalImported).toBe(1) // 仅补入上轮失败的 zhihu

    const clsItems = backend.listBackendChannelItems({ platform: 'cls' })
    expect(clsItems).toHaveLength(1)
    expect(clsItems[0]?.sourceRank).toBe(1)
    expect(clsItems[0]?.heatRaw).toContain('12800')
  })
})

afterAll(() => {
  backend.closeBackend()
  rmSync(tempRoot, { recursive: true, force: true })
})

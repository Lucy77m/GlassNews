import { CN_ADAPTER_CATALOG } from '../../src/contracts/adapter-catalog'
import { DEFAULT_CN_RSS_PRESETS } from '../../src/contracts/rss-catalog'

/**
 * R39 高密度样本：200 个专题，全部为合成标题与虚构机构，不含真实新闻。
 * 内容由序号决定，同一参数两次生成完全相同，时间只相对传入的 now 偏移。
 */
export type R39Category = 'ai' | 'hot' | 'tech' | 'finance' | 'society' | 'culture' | 'sports'
export type R39Listing = 'mixed' | 'all-new'
export type R39Channel = { board: string; platform: string; label: string; feedUrl?: string; global?: boolean }
export type R39Source = {
  id: string; topicId: string; url: string; channel: R39Channel; title: string; excerpt: string; rank: number
  rankDelta: number; runs: number; firstSeen: string; published: string; reprintOf?: string
  sentiment: 'positive' | 'neutral' | 'negative'
}
export type R39Topic = {
  id: string; headline: string; summary: string; category: R39Category; heat: number; updated: string
  sparkline: number[]; gap: number; sources: R39Source[]
}

export const R39_TOPIC_COUNT = 200
export const R39_ORIGIN = 'https://glassnews-r39-dense.test'
/** 固定用途的专题，度量脚本按序号取用。 */
export const R39_INDEX = {
  sevenPlatforms: 0,
  /** 标题一行、导语两行的多来源专题，验收 B1、B2 用它。 */
  measured: 1,
  noSummary: 2,
  longEnglish: 4,
  single: 5,
  promo: 6,
  bilingual: 8,
} as const
export const r39TopicId = (index: number) => 'r39-topic-' + String(index).padStart(3, '0')
export const r39TopicOf = (name: keyof typeof R39_INDEX) => r39TopicId(R39_INDEX[name])

const adapters: R39Channel[] = CN_ADAPTER_CATALOG.filter((item) => item.defaultEnabled)
  .map((item) => ({ board: item.id, platform: item.id, label: item.label }))
const feeds: R39Channel[] = DEFAULT_CN_RSS_PRESETS.filter((item) => item.enabled)
  .map((item) => ({ board: 'rss:' + item.url, platform: 'rss', label: item.label, feedUrl: item.url }))
/** 默认国内直连信源，与首次启动一致。 */
export const R39_CHANNELS = [...adapters, ...feeds]
const byId = (id: string) => R39_CHANNELS.find((item) => item.board === id)!
/** 唯一同步失败的信源，旧条目仍在。 */
export const R39_FAILED = byId('jin10')
/** 从未缓存过条目的信源。 */
export const R39_EMPTY = R39_CHANNELS.find((item) => item.feedUrl)!
/** 不足 5 条的信源。 */
export const R39_SPARSE = byId('tieba')
const SPARSE_LIMIT = 3
const overseas: R39Channel[] = [
  { board: 'hn', platform: 'hn', label: 'Hacker News', global: true },
  { board: 'googletrends', platform: 'googletrends', label: 'Google Trends US', global: true },
]
const hotBoards = ['zhihu', 'weibo', 'baidu', 'toutiao', 'douyin', 'bilibili'].map(byId)
const media = R39_CHANNELS.filter((item) => !hotBoards.includes(item) && item !== R39_EMPTY && item !== R39_SPARSE)

const places = ['青澜市', '北岭港', '云汀新区', '石岐县', '临溪市', '白榆镇', '南浦湾', '赤松岛', '望舒城', '沧原省']
const orgs = ['星槎航天', '墨羽科技', '拾光汽车', '青穗银行', '海棠影社', '澜芯半导体', '鹿溪医药', '归鸿物流', '澄心实验室', '飞梭机器人']
const teams = ['青澜海燕', '北岭雪豹', '云汀飞鱼', '临溪木兰', '望舒星火']
const categories: R39Category[] = ['hot', 'society', 'finance', 'tech', 'ai', 'hot', 'culture', 'society', 'sports', 'hot']

type Words = { p: string; o: string; t: string; n: number }
const shortTitles: Record<R39Category, (w: Words) => string> = {
  hot: ({ p, n }) => `${p}第${n}届灯会今晚开幕`,
  society: ({ p, n }) => `${p}新增${n}条夜间公交线`,
  finance: ({ o, n }) => `${o}前三季度营收增长${n}%`,
  tech: ({ o, n }) => `${o}发布第${n}代折叠屏`,
  ai: ({ o, n }) => `${o}开源${n}B语音模型`,
  culture: ({ o, n }) => `${o}公布${n}部新片片单`,
  sports: ({ t, n }) => `${t}主场${n}分大胜`,
}
const longTitles: Record<R39Category, (w: Words) => string> = {
  hot: ({ p, n }) => `${p}回应“地铁站内种了${n}棵树”：为保留原有古树调整站厅方案，工期将顺延约两个月`,
  society: ({ p, n }) => `${p}明年起为${n}万名老人免费安装居家防跌倒设备，首批覆盖12个街道并公布申请方式`,
  finance: ({ o, n }) => `${o}拟投资${n}.6亿元扩建二期工厂，预计2028年投产，公司称不影响现有订单交付`,
  tech: ({ o, n }) => `${o}公开NebulaOS ${n}.2升级计划：老机型也能用上离线翻译，首批推送覆盖30款设备`,
  ai: ({ o, n }) => `${o}称新版Agent在内部测试中独立完成${n}%的客服工单，但仍需要人工复核退款与投诉`,
  culture: ({ o, n }) => `${o}修复${n}年前的胶片长片并将在10座城市重映，部分场次安排修复师现场讲解`,
  sports: ({ t, n }) => `${t}加时赛连追${n}分逆转晋级，主教练赛后表示下一场将给年轻队员更多上场时间`,
}
const english = [
  ({ n }: Words) => `Synthetic Harbor Robotics opens its warehouse simulator after ${n} months of closed testing with 40 partner labs`,
  ({ n }: Words) => `Fictional chip maker Lanxin says its NebulaChip ${n} cuts inference power by a third in internal tests`,
]
const japanese = ({ n }: Words) => `架空の港町で小型ロボットバスの試験運行を開始、市民${n}人がモニターとして参加する見込み`
const korean = ({ n }: Words) => `가상 도시 청란시, 도서관 ${n}곳에서 야간 개방 시범 운영을 시작하고 이용자 의견을 받기로`

/** 被测专题的各家标题，都围绕同一件事。 */
const measuredTitles = [
  '墨羽科技发布第三代家用机器人并开放预订',
  '如何看待墨羽科技第三代家用机器人开放预订？',
  '墨羽科技称首批家用机器人下月进入3座城市的家庭，可租可买，售价尚未公布',
  '墨羽科技发布第三代家用机器人并开放预订',
  '家用机器人开放预订，首批交付3城',
]

const leads = [
  ({ p, n }: Words) => `${p}在说明会上公布了${n}项安排，涉及施工时段、绕行路线和居民补偿。相关负责人表示，具体时间表会在下周向社会公开，并预留意见反馈渠道。`,
  ({ o, n }: Words) => `${o}称，这项计划已在内部试行${n}周，参与团队反馈总体平稳。公司会先在三个城市小范围推出，再根据结果决定是否扩大。`,
  ({ p, o, n }: Words) => `${o}与${p}签署合作协议，双方将在未来${n}个月内共同推进。协议没有披露金额，外界关注的数据归属问题仍待进一步说明。`,
  ({ n }: Words) => `现场记录显示，活动吸引了约${n}00名参与者。组织方提醒，后续场次需要提前预约，未预约者可以在线观看完整回放。`,
]
const promos = [
  '关注公众号并扫码进群，回复“资料”即可免费领取完整版，数量有限先到先得。',
  '点击上方蓝字关注我们，设为星标不错过每一次更新，转发本文可参与抽奖。',
]

const multiSource = (index: number) => index < 40 ? index % 8 !== 5 : (index - 40) % 32 < 7
const platformCounts = [5, 2, 7, 3, 4, 2, 6, 3, 2, 4]

function headlineFor(index: number, category: R39Category, words: Words) {
  if (index === R39_INDEX.measured) return '墨羽科技发布第三代家用机器人并开放预订'
  if (index === R39_INDEX.bilingual) return longTitles.ai(words)
  if (index === R39_INDEX.longEnglish || index % 17 === 4) return english[index % 2](words)
  if (index % 41 === 9) return japanese(words)
  if (index % 47 === 12) return korean(words)
  if (index % 50 === 14) return `网传${words.p}将停办${words.n}所夜校，官方尚未证实`
  return (index % 5 === 0 || index % 5 === 3 ? shortTitles : longTitles)[category](words)
}

function summaryFor(index: number, headline: string, words: Words) {
  if (index === R39_INDEX.measured) {
    return '墨羽科技在线上发布会介绍了新一代家用机器人，重点是搬运、叠衣和看护提醒。首批将在三个城市交付，售价与租赁方案会在下月公布。'
  }
  // 两成专题没有独立摘要：一半与标题相同，一半只有热度数字。
  if (index % 10 === 2) return headline
  if (index % 10 === 7) return `热度 ${100 + index} 万`
  if (index % 25 === 6) return promos[index % promos.length]
  return leads[index % leads.length](words)
}

export function r39Dataset(now: number, listing: R39Listing = 'mixed'): R39Topic[] {
  const minutesAgo = (minutes: number) => new Date(now - minutes * 60_000).toISOString()
  const ranks = new Map<string, number>()
  const nextRank = (channel: R39Channel) => {
    const rank = (ranks.get(channel.board) ?? 0) + 1
    ranks.set(channel.board, rank)
    return rank
  }
  let mediaCursor = 0
  return Array.from({ length: R39_TOPIC_COUNT }, (_, index) => {
    const id = r39TopicId(index)
    const category = index === R39_INDEX.measured || index === R39_INDEX.bilingual ? 'ai' : categories[index % categories.length]
    const words: Words = {
      p: places[(index * 3) % places.length], o: orgs[(index * 7) % orgs.length], t: teams[index % teams.length], n: 3 + (index * 11) % 89,
    }
    const headline = headlineFor(index, category, words)
    const summary = summaryFor(index, headline, words)
    const count = !multiSource(index) ? 1
      : index === R39_INDEX.sevenPlatforms ? 7
        : index === R39_INDEX.measured ? 5 : platformCounts[index % platformCounts.length]
    const channels: R39Channel[] = []
    const takeMedia = () => {
      do mediaCursor++
      while (channels.includes(media[mediaCursor % media.length]))
      channels.push(media[mediaCursor % media.length])
    }
    // 多来源专题热搜与媒体交替，单来源专题以媒体为主。
    if (count === 1 && index % 4 === 3) channels.push(hotBoards[index % hotBoards.length])
    while (channels.length < count) {
      if (channels.length % 2 === 1) channels.push(hotBoards[(index + channels.length) % hotBoards.length])
      else takeMedia()
    }
    if (count === 1 && index % 40 === 25 && (ranks.get(R39_SPARSE.board) ?? 0) < SPARSE_LIMIT) channels[0] = R39_SPARSE
    if (index === R39_INDEX.bilingual || (multiSource(index) && index % 40 === 18)) channels.push(...overseas)

    const isNew = listing === 'all-new' || index % 10 < 3
    const firstMinutes = listing === 'all-new' ? 6 + index % 30 : isNew ? 20 + index % 80 : 240 + (index * 37) % 1100
    const runs = isNew ? 1 : 2 + index % 7
    const sources = channels.map((channel, order): R39Source => {
      const foreign = channel.global
      const title = foreign ? english[order % 2](words)
        : index === R39_INDEX.measured ? measuredTitles[order]
        : order === 0 || order === 3 ? headline
          : order === 1 ? '如何看待' + headline.replace(/[，：].*$/, '') + '？'
            : order === 2 ? longTitles[category]({ ...words, n: words.n + order }) : shortTitles[category]({ ...words, n: words.n + order })
      const excerpt = order === 0 ? summary
        : foreign ? 'Synthetic excerpt for an offline layout test. It describes an invented product trial and is not a published report.'
          : hotBoards.includes(channel) && order % 4 === 3 ? `热度 ${90 + index} 万` : leads[(index + order) % leads.length](words)
      // 热搜平台往往比媒体更早被本机看到。
      const delay = order === 0 ? 9 : order === 1 ? 0 : order * 13
      const first = Math.max(2, firstMinutes - delay)
      return {
        id: `${id}-s${order}`, topicId: id, url: `${R39_ORIGIN}/${id}/${order}`, channel, title, excerpt,
        rank: nextRank(channel), rankDelta: !isNew && index % 6 === 1 ? 1 + index % 9 : 0, runs,
        firstSeen: minutesAgo(first), published: minutesAgo(3 + (index * 7 + order * 5) % Math.max(4, first)),
        ...(index === R39_INDEX.sevenPlatforms && order === 4 ? { reprintOf: `${id}-s0` } : {}),
        sentiment: (['neutral', 'positive', 'negative'] as const)[(index + order) % 3],
      }
    })
    return {
      id, headline, summary, category, heat: Math.max(5, 99 - Math.floor(index * 0.45)),
      updated: minutesAgo(3 + Math.floor(index / 4)), sparkline: Array.from({ length: 12 }, (_, hour) => 12 + (index * 5 + hour * (7 + index % 5)) % 60),
      gap: channels.some((channel) => channel.global) ? 34 : 0, sources,
    }
  })
}

const repoWords = ['harbor', 'lantern', 'orchard', 'pebble', 'quill', 'ripple', 'saffron', 'thicket', 'umbra', 'willow']
const repoNotes = [
  'A synthetic local-first notes engine with plain files and no account.',
  'Synthetic toolkit for building, testing and replaying long-running agent workflows on a laptop, with a visual trace viewer, budget limits and a plug-in system for custom tools.',
  '合成示例：把杂乱的网页存成干净的本地 Markdown，支持批量导入、去重和全文搜索，适合长期整理资料。',
  '',
]
/** 合成仓库，字段与 GitHub 热榜缓存一致。 */
export const R39_REPOS = Array.from({ length: 25 }, (_, index) => ({
  name: `synthetic-${repoWords[index % 10]}/${repoWords[(index * 3 + 1 + Math.floor(index / 10)) % 10]}-${['kit', 'long-running-workspace-runtime', 'cli', 'notes', 'server'][index % 5]}`,
  description: repoNotes[index % repoNotes.length], language: ['TypeScript', 'Rust', 'Python', 'Go'][index % 4],
  stars: 48_200 - index * 1_733, forks: 3_100 - index * 97, gain: 1_920 - index * 71, license: 'MIT',
}))

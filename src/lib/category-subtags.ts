import type { TopicCluster } from '@/contracts/glassnews'
import type { BuiltInCategoryId } from '@/settings/schema'
import { getAiSubfilterItems } from './ai-circle'
import { compileKeywordMatcher, normalizeMatchText } from './bilingual-synonyms'
import { getCultureSubfilterItems, detectCultureSubtags, resolveClusterCultureTags } from './culture-subtags'
import { resolveClusterAiTags } from './workspace-filters'
import { tr } from '@/i18n/runtime'
import type { I18nKey } from '@/i18n'

type Subtag = { id: string; label: string }
type KeywordRule = [id: string, label: string, words: string]
type KeywordCategory = Exclude<BuiltInCategoryId, 'ai' | 'culture' | 'hot'>

const SUBTAG_LABEL_KEYS: Record<string, I18nKey> = {
  ucl: 'common.subtag.ucl',
  'top-leagues': 'common.subtag.topLeagues',
  'cn-football': 'common.subtag.cnFootball',
  olympics: 'common.subtag.olympics',
  'racing-fight': 'common.subtag.racingFight',
  apple: 'common.subtag.apple',
  huawei: 'common.subtag.huawei',
  hardware: 'common.subtag.hardware',
  auto: 'common.subtag.auto',
  chips: 'common.subtag.chips',
  'open-source': 'common.subtag.openSource',
  'big-tech': 'common.subtag.bigTech',
  'cn-stocks': 'common.subtag.cnStocks',
  'us-stocks': 'common.subtag.usStocks',
  macro: 'common.subtag.macro',
  commodities: 'common.subtag.commodities',
  earnings: 'common.subtag.earnings',
  crypto: 'common.subtag.crypto',
  property: 'common.subtag.property',
  world: 'common.subtag.world',
  policy: 'common.subtag.policy',
  work: 'common.subtag.work',
  'education-health': 'common.subtag.educationHealth',
  law: 'common.subtag.law',
  privacy: 'common.subtag.privacy',
  'cross-platform': 'common.subtag.crossPlatform',
  domestic: 'common.subtag.domestic',
  global: 'common.subtag.global',
  breaking: 'common.subtag.breaking',
}

function resolveSubtagLabel(id: string, fallback: string): string {
  const key = SUBTAG_LABEL_KEYS[id]
  return key ? tr(key) : fallback
}

/* i18n-exempt-start: Chinese keyword matching data and taxonomy labels mapped by id */
const keywords: Record<KeywordCategory, KeywordRule[]> = {
  sports: [
    ['nba', 'NBA', 'nba|湖人|勇士|warriors|celtics|凯尔特人|lebron|詹姆斯|库里'],
    ['ucl', '欧冠', '欧冠|欧洲联赛冠军杯|欧联杯|europa league|皇马|巴萨'],
    ['top-leagues', '英超与五大联赛', '英超|西甲|德甲|意甲|法甲|la liga|bundesliga|serie a|ligue 1'],
    ['cn-football', '国足与中超', '国足|中超|中甲|中国女足|china women football'],
    ['cba', 'CBA', 'cba|中国男篮|男篮联赛|chinese basketball association'],
    ['olympics', '乒羽与奥运', '乒乓球|羽毛球|奥运会|残奥|paralympic|世乒赛|苏迪曼杯'],
    ['racing-fight', '网球·F1·格斗', '网球|tennis|atp|wta|温网|wimbledon|一级方程式|格斗|ufc|拳击|boxing|mma'],
    ['us-leagues', 'NFL/MLB', 'nfl|mlb|美式橄榄球|超级碗|super bowl|world series|美国职业棒球'],
  ],
  tech: [
    ['apple', '苹果', '苹果|iphone|ipad|macbook|ios|macos|vision pro'],
    ['huawei', '华为·鸿蒙', '华为|鸿蒙|matebook|麒麟芯片'],
    ['hardware', '手机与硬件', '手机|硬件|笔记本|智能手表|smartphone|android|pixel|laptop|wearable|lithium battery'],
    ['auto', '汽车与智驾', '汽车|智驾|自动驾驶|新能源车|特斯拉|electric vehicle|self-driving|ev|robotaxi|byd|比亚迪'],
    ['chips', '芯片与半导体', '芯片|半导体|英伟达|chip|semiconductor|tsmc|台积电|gpu|amd|intel'],
    ['open-source', '开源与开发', '开源|开发者|github|linux|编程|rust|python|javascript|developer|software engineering'],
    ['big-tech', '互联网大厂', '阿里|字节|腾讯|京东|百度|美团|微软|谷歌|amazon|meta platforms|tiktok|alibaba|tencent'],
  ],
  finance: [
    ['cn-stocks', 'A股与港股', 'a股|沪指|深成指|港股|科创板|csi 300|shanghai composite'],
    ['us-stocks', '美股与华尔街', '美股|华尔街|纳斯达克|道琼斯|标普500|wall street|nasdaq|dow jones|us stocks'],
    ['macro', '宏观与央行', '央行|宏观|美联储|cpi|gdp|通胀|降息|加息|central bank|inflation|rate cut|rate hike'],
    ['commodities', '黄金与大宗', '黄金|白银|原油|大宗商品|gold|silver|crude oil|commodity|commodities|brent'],
    ['earnings', '财报与公司', '财报|业绩|并购|回购|上市|earnings|quarterly results|revenue|acquisition|merger|ipo'],
    ['crypto', '加密资产', '加密货币|加密资产|比特币|以太坊|crypto|stablecoin|稳定币|blockchain'],
    ['property', '楼市与消费', '楼市|房价|房地产|消费|零售|property market|housing market|real estate|retail sales|consumer spending'],
  ],
  society: [
    ['world', '国际局势', '外交|停火|联合国|国际局势|大使|diplomacy|ceasefire|united nations|sanctions|nato|北约'],
    ['policy', '政策与政务', '政府|政务|新规|政策|预算案|government|legislation|public policy|election|选举'],
    ['work', '民生与职场', '就业|社保|退休|职场|工时|工资|失业|employment|pension|wage|labor market|layoffs'],
    ['education-health', '教育与医疗', '教育|招生|高考|医疗|疫苗|医保|医院|education|university|healthcare|hospital|vaccine'],
    ['law', '突发与法治', '突发|地震|火灾|事故|警方|法院|判决|earthquake|wildfire|accident|police|court|verdict'],
    ['privacy', '监管与隐私', '监管|隐私|个人信息|数据泄露|privacy|data breach|antitrust|反垄断|regulator'],
  ],
}

/* i18n-exempt-end */

const HOT_ITEM_IDS = ['cross-platform', 'domestic', 'global', 'breaking'] as const

const compiledRules = Object.fromEntries(Object.entries(keywords).map(([category, rules]) => [
  category, rules.map(([id, , words]) => ({ id, match: compileKeywordMatcher(words.split('|')) })),
])) as Record<KeywordCategory, { id: string; match: (text: string) => boolean }[]>

export function getBuiltInSubtags(category: BuiltInCategoryId): Subtag[] {
  if (category === 'ai') return getAiSubfilterItems().filter(({ id }) => id !== 'all')
  if (category === 'culture') return getCultureSubfilterItems().filter(({ id }) => id !== 'all')
  if (category === 'hot') return HOT_ITEM_IDS.map((id) => ({ id, label: resolveSubtagLabel(id, id) }))
  return keywords[category].map(([id, label]) => ({ id, label: resolveSubtagLabel(id, label) }))
}

function headlineText(cluster: TopicCluster) {
  return [cluster.headline, cluster.neutralSummary,
    ...cluster.sources.flatMap(({ title, excerpt }) => [title, excerpt])].join(' ')
}

export function resolveCategorySubtags(category: BuiltInCategoryId, cluster: TopicCluster, now = Date.now()): string[] {
  if (category === 'ai') return resolveClusterAiTags(cluster)
  if (category === 'culture') {
    const detected = detectCultureSubtags(headlineText(cluster))
    const existing = resolveClusterCultureTags(cluster)
    return detected.length && !cluster.cultureTags?.length && existing.length === 1 && existing[0] === 'pop-community'
      ? detected : [...new Set([...existing, ...detected])]
  }
  if (category === 'hot') {
    const { sources } = cluster
    const age = now - Date.parse(cluster.updatedAt)
    return [
      new Set(sources.map(({ platform, sourceLabel }) => sourceLabel || platform)).size >= 2 && 'cross-platform',
      sources.some(({ region }) => region === 'cn') && 'domestic',
      sources.some(({ region }) => region === 'en' || region === 'global') && 'global',
      age >= 0 && age <= 2 * 60 * 60 * 1000 && 'breaking',
    ].filter((id): id is string => Boolean(id))
  }
  const text = normalizeMatchText(headlineText(cluster))
  return compiledRules[category].filter(({ match }) => match(text)).map(({ id }) => id)
}

export function orderSubfilterItems<T extends Subtag & { count: number }>(items: T[], hidden: readonly string[] = []): T[] {
  const hiddenSet = new Set(hidden)
  const shown = items.filter(({ id }) => !hiddenSet.has(id))
  return [...shown.filter(({ count }) => count > 0), ...shown.filter(({ count }) => count === 0)]
}

import type { NetworkMode, Platform, TopicCategory } from './glassnews'

export type AdapterCatalogItem = {
  id: Platform
  label: string
  networkTier: NetworkMode
  defaultCategory: Exclude<TopicCategory, 'all'>
  defaultEnabled: boolean
  hasFullText: boolean
}

export type CNAdapterCatalogItem = AdapterCatalogItem

/* i18n-exempt-start: Chinese media/source brand names stay untranslated */
export const CN_ADAPTER_CATALOG: AdapterCatalogItem[] = [
  { id: 'cls', label: '财联社', networkTier: 'cn-direct', defaultCategory: 'finance', defaultEnabled: true, hasFullText: true },
  { id: 'thepaper', label: '澎湃新闻', networkTier: 'cn-direct', defaultCategory: 'society', defaultEnabled: true, hasFullText: true },
  { id: 'zhihu', label: '知乎热榜', networkTier: 'cn-direct', defaultCategory: 'hot', defaultEnabled: true, hasFullText: false },
  { id: 'weibo', label: '微博热搜', networkTier: 'cn-direct', defaultCategory: 'hot', defaultEnabled: true, hasFullText: false },
  { id: 'baidu', label: '百度热搜', networkTier: 'cn-direct', defaultCategory: 'hot', defaultEnabled: true, hasFullText: false },
  { id: 'toutiao', label: '今日头条', networkTier: 'cn-direct', defaultCategory: 'hot', defaultEnabled: true, hasFullText: false },
  { id: 'bilibili', label: 'B站热门', networkTier: 'cn-direct', defaultCategory: 'culture', defaultEnabled: true, hasFullText: false },
  { id: 'douyin', label: '抖音热点', networkTier: 'cn-direct', defaultCategory: 'hot', defaultEnabled: true, hasFullText: false },
  { id: 'ithome', label: 'IT之家', networkTier: 'cn-direct', defaultCategory: 'tech', defaultEnabled: true, hasFullText: true },
  { id: 'sspai', label: '少数派', networkTier: 'cn-direct', defaultCategory: 'tech', defaultEnabled: true, hasFullText: true },
  { id: 'juejin', label: '稀土掘金', networkTier: 'cn-direct', defaultCategory: 'tech', defaultEnabled: true, hasFullText: true },
  { id: 'qbitai', label: '量子位', networkTier: 'cn-direct', defaultCategory: 'ai', defaultEnabled: true, hasFullText: true },
  { id: 'aibase', label: 'AIbase 快讯', networkTier: 'cn-direct', defaultCategory: 'ai', defaultEnabled: true, hasFullText: true },
  { id: 'wallstreetcn', label: '华尔街见闻', networkTier: 'cn-direct', defaultCategory: 'finance', defaultEnabled: true, hasFullText: true },
  { id: 'qqnews', label: '腾讯新闻', networkTier: 'cn-direct', defaultCategory: 'society', defaultEnabled: true, hasFullText: true },
  { id: 'netease', label: '网易新闻', networkTier: 'cn-direct', defaultCategory: 'society', defaultEnabled: true, hasFullText: true },
  { id: 'kr36', label: '36氪快讯', networkTier: 'cn-direct', defaultCategory: 'tech', defaultEnabled: true, hasFullText: true },
  { id: 'jin10', label: '金十数据', networkTier: 'cn-direct', defaultCategory: 'finance', defaultEnabled: true, hasFullText: true },
  { id: 'gelonghui', label: '格隆汇', networkTier: 'cn-direct', defaultCategory: 'finance', defaultEnabled: false, hasFullText: true },
  { id: 'eastmoney', label: '东方财富', networkTier: 'cn-direct', defaultCategory: 'finance', defaultEnabled: false, hasFullText: true },
  { id: 'ifeng', label: '凤凰网', networkTier: 'cn-direct', defaultCategory: 'society', defaultEnabled: true, hasFullText: true },
  { id: 'chinanews', label: '中新网', networkTier: 'cn-direct', defaultCategory: 'society', defaultEnabled: false, hasFullText: true },
  { id: 'v2ex', label: 'V2EX', networkTier: 'cn-direct', defaultCategory: 'tech', defaultEnabled: false, hasFullText: true },
  { id: 'geekpark', label: '极客公园', networkTier: 'cn-direct', defaultCategory: 'tech', defaultEnabled: false, hasFullText: true },
  { id: 'tieba', label: '百度贴吧', networkTier: 'cn-direct', defaultCategory: 'culture', defaultEnabled: true, hasFullText: false },
  { id: 'dongqiudi', label: '懂球帝', networkTier: 'cn-direct', defaultCategory: 'sports', defaultEnabled: true, hasFullText: true },
  { id: 'hupu', label: '虎扑步行街', networkTier: 'cn-direct', defaultCategory: 'sports', defaultEnabled: true, hasFullText: true },
  { id: 'smzdm', label: '什么值得买', networkTier: 'cn-direct', defaultCategory: 'culture', defaultEnabled: false, hasFullText: true },
]

export const GLOBAL_ADAPTER_CATALOG: AdapterCatalogItem[] = [
  { id: 'googletrends', label: 'Google Trends US', networkTier: 'global', defaultCategory: 'hot', defaultEnabled: true, hasFullText: false },
  { id: 'hn', label: 'Hacker News', networkTier: 'global', defaultCategory: 'tech', defaultEnabled: true, hasFullText: true },
  { id: 'github', label: 'GitHub Trending', networkTier: 'global', defaultCategory: 'tech', defaultEnabled: true, hasFullText: true },
  { id: 'producthunt', label: 'Product Hunt', networkTier: 'global', defaultCategory: 'tech', defaultEnabled: true, hasFullText: false },
  { id: 'anthropic', label: 'Anthropic News', networkTier: 'global', defaultCategory: 'ai', defaultEnabled: true, hasFullText: true },
]

export const ALL_ADAPTER_CATALOG: AdapterCatalogItem[] = [
  ...CN_ADAPTER_CATALOG,
  ...GLOBAL_ADAPTER_CATALOG,
]
/* i18n-exempt-end */


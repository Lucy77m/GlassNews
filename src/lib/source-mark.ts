import { ALL_ADAPTER_CATALOG } from '@/contracts/desktop-adapter-catalog'
import type { Platform, TopicCategory } from '@/contracts/glassnews'
import { channelBadgeText } from './channel-directory'

// i18n-exempt-start: stable source monograms
const marks: Record<Platform, string> = {
  cls: '财', wallstreetcn: '见', jin10: '金', gelonghui: '格', eastmoney: '东',
  thepaper: '澎', qqnews: '腾', netease: '网', ifeng: '凤', chinanews: '中',
  zhihu: '知', weibo: '微', baidu: '百', toutiao: '头', douyin: '抖', googletrends: 'GT',
  bilibili: 'B', tieba: '贴', smzdm: '值', ithome: 'IT', sspai: '少', juejin: '掘',
  kr36: '36', v2ex: 'V2', geekpark: '极', hn: 'HN', github: 'GH', producthunt: 'PH',
  qbitai: '量', aibase: 'AI', anthropic: 'An', dongqiudi: '懂', hupu: '虎',
  x: 'X', reddit: 'Re', zhihu_daily: '日', hf_papers: 'HF', polymarket: 'PM', manual: '入', rss: 'R',
}

const categories = new Map(ALL_ADAPTER_CATALOG.map(item => [item.id, item.defaultCategory]))
categories.set('hf_papers', 'ai')
categories.set('polymarket', 'finance')

export function sourceMark(platform: Platform, label?: string, category?: TopicCategory, small = false) {
  const rss = platform === 'rss'
  const text = rss && label ? channelBadgeText(label) : marks[platform]
  return {
    category: rss && category && category !== 'all' ? category : categories.get(platform) ?? 'hot',
    text: small && platform === 'kr36' ? '氪' : Array.from(text).slice(0, small ? 1 : 2).join(''),
  }
}
// i18n-exempt-end

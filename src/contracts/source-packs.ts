import type { NetworkMode, Platform, RegionTag, TopicCategory } from './glassnews'
import { tr } from '../i18n/runtime'

export type SourcePackId =
  | 'ai-research'
  | 'macro-markets'
  | 'dev-security'
  | 'east-asia-jp-kr'
  | 'rumors-signals'
  | 'cn-tech-indie'
  | 'cn-business-macro'
  | 'cn-culture-community'
  | 'global-tech-engineering'
  | 'global-security-infra'
  | 'global-world-design-gaming'

export const SOURCE_PACK_IDS: SourcePackId[] = [
  'ai-research',
  'macro-markets',
  'dev-security',
  'east-asia-jp-kr',
  'rumors-signals',
  'cn-tech-indie',
  'cn-business-macro',
  'cn-culture-community',
  'global-tech-engineering',
  'global-security-infra',
  'global-world-design-gaming',
]

export interface SourcePackFeed {
  id: string
  label: string
  url: string
  category: Exclude<TopicCategory, 'all'>
  region?: RegionTag
}

export interface SourcePackAdapterSpec {
  id: Platform
  label: string
  category: Exclude<TopicCategory, 'all'>
  hasFullText: boolean
}

export interface SourcePackDefinition {
  id: SourcePackId
  name: string
  description: string
  networkMode: NetworkMode
  adapters: SourcePackAdapterSpec[]
  feeds: SourcePackFeed[]
}

export const PACK_ADAPTER_SPECS: Record<'hf_papers' | 'polymarket' | 'zhihu_daily', SourcePackAdapterSpec> = {
  hf_papers: { id: 'hf_papers', label: 'Hugging Face Daily Papers', category: 'ai', hasFullText: false },
  polymarket: { id: 'polymarket', get label() { return tr('common.polymarketPredictionMarket') }, category: 'finance', hasFullText: false },
  zhihu_daily: { id: 'zhihu_daily', get label() { return tr('r22.packs.zhihuDaily') }, category: 'culture', hasFullText: false },
}

/**
 * 11 套默认全部关闭的可选专业情报源包；绝不改变默认 27 / 56 源开箱集。
 * networkMode 为 'cn-direct' 的源包在两种网络模式下启用即生效；'global' 源包仅在「全球全源」模式下并入同步，绝不静默切换用户网络模式。
 * 所有条目均经过实网只读探针 100% 通过后锁定（tests/fixtures/sources-probe.json）。
 */
export const SOURCE_PACKS: SourcePackDefinition[] = [
  {
    id: 'ai-research',
    get name() { return tr('common.aiAndPaperFrontiers') },
    get description() { return tr('common.arxivArtificialIntelligenceComputationalLang') },
    networkMode: 'global',
    adapters: [PACK_ADAPTER_SPECS.hf_papers],
    feeds: [
      {
        id: 'pack-arxiv-cs-ai',
        label: 'arXiv cs.AI',
        url: 'https://export.arxiv.org/api/query?search_query=cat:cs.AI&sortBy=submittedDate&sortOrder=descending&max_results=20',
        category: 'ai',
      },
      {
        id: 'pack-arxiv-cs-cl',
        label: 'arXiv cs.CL',
        url: 'https://export.arxiv.org/api/query?search_query=cat:cs.CL&sortBy=submittedDate&sortOrder=descending&max_results=20',
        category: 'ai',
      },
      {
        id: 'pack-arxiv-cs-lg',
        label: 'arXiv cs.LG',
        url: 'https://export.arxiv.org/api/query?search_query=cat:cs.LG&sortBy=submittedDate&sortOrder=descending&max_results=20',
        category: 'ai',
      },
    ],
  },
  {
    id: 'macro-markets',
    get name() { return tr('common.macroCentralBankAndPrediction') },
    get description() { return tr('common.polymarketSPopularForecastEvent') },
    networkMode: 'global',
    adapters: [PACK_ADAPTER_SPECS.polymarket],
    feeds: [
      {
        id: 'pack-fed-press',
        label: 'Federal Reserve Press Releases',
        url: 'https://www.federalreserve.gov/feeds/press_all.xml',
        category: 'finance',
      },
      {
        id: 'pack-sec-press',
        label: 'SEC Press Releases',
        url: 'https://www.sec.gov/news/pressreleases.rss',
        category: 'finance',
      },
      {
        id: 'pack-ecb-press',
        label: 'ECB Press Releases',
        url: 'https://www.ecb.europa.eu/rss/press.html',
        category: 'finance',
      },
    ],
  },
  {
    id: 'dev-security',
    get name() { return tr('common.engineeringAndSafetyRadar') },
    get description() { return tr('common.lobstersEngineeringCommunityCloudflareBlog') },
    networkMode: 'global',
    adapters: [],
    feeds: [
      {
        id: 'pack-lobsters',
        label: 'Lobsters',
        url: 'https://lobste.rs/rss',
        category: 'tech',
      },
      {
        id: 'pack-cloudflare-blog',
        label: 'Cloudflare Blog',
        url: 'https://blog.cloudflare.com/rss/',
        category: 'tech',
      },
      {
        id: 'pack-cisa-news',
        label: 'CISA News',
        url: 'https://www.cisa.gov/news.xml',
        category: 'tech',
      },
    ],
  },
  {
    id: 'east-asia-jp-kr',
    get name() { return tr('common.japaneseAndKoreanTechnologyAnd') },
    get description() { return tr('common.hatenaBookmarkItHotList') },
    networkMode: 'global',
    adapters: [],
    feeds: [
      {
        id: 'pack-hatena-it',
        label: 'Hatena Bookmark IT',
        url: 'https://b.hatena.ne.jp/hotentry/it.rss',
        category: 'tech',
      },
      {
        id: 'pack-nhk-news',
        label: 'NHK News',
        url: 'https://news.web.nhk/n-data/conf/na/rss/cat0.xml',
        category: 'hot',
      },
      {
        id: 'pack-geeknews',
        label: 'GeekNews',
        url: 'https:' + '//feeds.feedburner.com/geeknews-feed',
        category: 'tech',
      },
    ],
  },
  {
    id: 'rumors-signals',
    get name() { return tr('common.rumorsAndSignalsPack') },
    get description() { return tr('common.rumorsAndSignalsPackDesc') },
    networkMode: 'global',
    adapters: [],
    feeds: [
      {
        id: 'pack-snopes',
        label: 'Snopes Fact Checks',
        url: 'https:' + '//www.snopes.com/feed/',
        category: 'society',
      },
      {
        id: 'pack-politifact',
        label: 'PolitiFact',
        url: 'https:' + '//www.politifact.com/rss/factchecks/',
        category: 'society',
      },
      {
        id: 'pack-macrumors',
        label: 'MacRumors',
        url: 'https:' + '//feeds.macrumors.com/MacRumors-All',
        category: 'tech',
      },
      {
        id: 'pack-9to5mac',
        label: '9to5Mac',
        url: 'https:' + '//9to5mac.com/feed/',
        category: 'tech',
      },
    ],
  },
  {
    id: 'cn-tech-indie',
    get name() { return tr('r22.packs.cnTechIndie') },
    get description() { return tr('r22.packs.cnTechIndieDesc') },
    networkMode: 'cn-direct',
    adapters: [],
    feeds: [
      {
        id: 'pack-cn-solidot',
        label: 'Solidot',
        url: 'https://www.solidot.org/index.rss',
        category: 'tech',
      },
      {
        id: 'pack-cn-leiphone',
        label: '雷锋网',
        url: 'https://www.leiphone.com/feed',
        category: 'tech',
      },
      {
        id: 'pack-cn-dgtle',
        label: '数字尾巴',
        url: 'https://www.dgtle.com/rss/dgtle.xml',
        category: 'tech',
      },
      {
        id: 'pack-cn-appinn',
        label: '小众软件',
        url: 'https://www.appinn.com/feed/',
        category: 'tech',
      },
      {
        id: 'pack-cn-cnblogs',
        label: '博客园',
        url: 'https://feed.cnblogs.com/blog/sitehome/rss',
        category: 'tech',
      },
    ],
  },
  {
    id: 'cn-business-macro',
    get name() { return tr('r22.packs.cnBusinessMacro') },
    get description() { return tr('r22.packs.cnBusinessMacroDesc') },
    networkMode: 'cn-direct',
    adapters: [],
    feeds: [
      {
        id: 'pack-cn-jiemian',
        label: '界面新闻',
        url: 'https://a.jiemian.com/index.php?m=article&a=rss',
        category: 'finance',
      },
      {
        id: 'pack-cn-tmtpost',
        label: '钛媒体',
        url: 'https://www.tmtpost.com/feed',
        category: 'finance',
      },
      {
        id: 'pack-cn-cyzone',
        label: '创业邦',
        url: 'https://www.cyzone.cn/rss/',
        category: 'finance',
      },
      {
        id: 'pack-cn-chinanews-finance',
        label: '中新网财经',
        url: 'https://www.chinanews.com.cn/rss/finance.xml',
        category: 'finance',
      },
      {
        id: 'pack-cn-chinanews-world',
        label: '中新网国际',
        url: 'https://www.chinanews.com.cn/rss/world.xml',
        category: 'society',
      },
    ],
  },
  {
    id: 'cn-culture-community',
    get name() { return tr('r22.packs.cnCultureCommunity') },
    get description() { return tr('r22.packs.cnCultureCommunityDesc') },
    networkMode: 'cn-direct',
    adapters: [PACK_ADAPTER_SPECS.zhihu_daily],
    feeds: [
      {
        id: 'pack-cn-douban-movie',
        label: '豆瓣影评',
        url: 'https://www.douban.com/feed/review/movie',
        category: 'culture',
      },
      {
        id: 'pack-cn-douban-book',
        label: '豆瓣书评',
        url: 'https://www.douban.com/feed/review/book',
        category: 'culture',
      },
      {
        id: 'pack-cn-chinanews-culture',
        label: '中新网文化',
        url: 'https://www.chinanews.com.cn/rss/culture.xml',
        category: 'culture',
      },
      {
        id: 'pack-cn-chinanews-life',
        label: '中新网生活',
        url: 'https://www.chinanews.com.cn/rss/life.xml',
        category: 'culture',
      },
    ],
  },
  {
    id: 'global-tech-engineering',
    get name() { return tr('r22.packs.globalTechEngineering') },
    get description() { return tr('r22.packs.globalTechEngineeringDesc') },
    networkMode: 'global',
    adapters: [],
    feeds: [
      {
        id: 'pack-gl-techcrunch',
        label: 'TechCrunch',
        url: 'https://techcrunch.com/feed/',
        category: 'tech',
      },
      {
        id: 'pack-gl-wired',
        label: 'Wired',
        url: 'https://www.wired.com/feed/rss',
        category: 'tech',
      },
      {
        id: 'pack-gl-404media',
        label: '404 Media',
        url: 'https://www.404media.co/rss/',
        category: 'tech',
      },
      {
        id: 'pack-gl-nvidia',
        label: 'NVIDIA Blog',
        url: 'https://blogs.nvidia.com/feed/',
        category: 'ai',
      },
      {
        id: 'pack-gl-lwn',
        label: 'LWN.net',
        url: 'https://lwn.net/headlines/rss',
        category: 'tech',
      },
      {
        id: 'pack-gl-phoronix',
        label: 'Phoronix',
        url: 'https://www.phoronix.com/rss.php',
        category: 'tech',
      },
      {
        id: 'pack-gl-devto',
        label: 'DEV Community',
        url: 'https://dev.to/feed',
        category: 'tech',
      },
    ],
  },
  {
    id: 'global-security-infra',
    get name() { return tr('r22.packs.globalSecurityInfra') },
    get description() { return tr('r22.packs.globalSecurityInfraDesc') },
    networkMode: 'global',
    adapters: [],
    feeds: [
      {
        id: 'pack-gl-krebs',
        label: 'Krebs on Security',
        url: 'https://krebsonsecurity.com/feed/',
        category: 'tech',
      },
      {
        id: 'pack-gl-thn',
        label: 'The Hacker News',
        url: 'https://feeds.feedburner.com/TheHackersNews',
        category: 'tech',
      },
      {
        id: 'pack-gl-schneier',
        label: 'Schneier on Security',
        url: 'https://www.schneier.com/feed/atom/',
        category: 'tech',
      },
      {
        id: 'pack-gl-trailofbits',
        label: 'Trail of Bits Blog',
        url: 'https://blog.trailofbits.com/feed/',
        category: 'tech',
      },
      {
        id: 'pack-gl-googlesec',
        label: 'Google Security Blog',
        url: 'https://blog.google/security/rss/',
        category: 'tech',
      },
      {
        id: 'pack-gl-githubblog',
        label: 'GitHub Blog',
        url: 'https://github.blog/feed/',
        category: 'tech',
      },
      {
        id: 'pack-gl-rustblog',
        label: 'Rust Blog',
        url: 'https://blog.rust-lang.org/feed.xml',
        category: 'tech',
      },
      {
        id: 'pack-gl-k8sblog',
        label: 'Kubernetes Blog',
        url: 'https://kubernetes.io/feed.xml',
        category: 'tech',
      },
    ],
  },
  {
    id: 'global-world-design-gaming',
    get name() { return tr('r22.packs.globalWorldDesignGaming') },
    get description() { return tr('r22.packs.globalWorldDesignGamingDesc') },
    networkMode: 'global',
    adapters: [],
    feeds: [
      {
        id: 'pack-gl-scmp',
        label: 'South China Morning Post',
        url: 'https://www.scmp.com/rss/91/feed',
        category: 'society',
      },
      {
        id: 'pack-gl-cna',
        label: 'Channel NewsAsia',
        url: 'https://www.channelnewsasia.com/api/v1/rss-outbound-feed?_format=xml',
        category: 'society',
      },
      {
        id: 'pack-gl-france24',
        label: 'France 24',
        url: 'https://www.france24.com/en/rss',
        category: 'society',
      },
      {
        id: 'pack-gl-economist-finance',
        label: 'The Economist Finance & Economics',
        url: 'https://www.economist.com/finance-and-economics/rss.xml',
        category: 'finance',
      },
      {
        id: 'pack-gl-smashing',
        label: 'Smashing Magazine',
        url: 'https://www.smashingmagazine.com/feed/',
        category: 'tech',
      },
      {
        id: 'pack-gl-dezeen',
        label: 'Dezeen',
        url: 'https://www.dezeen.com/feed/',
        category: 'culture',
      },
      {
        id: 'pack-gl-pcgamer',
        label: 'PC Gamer',
        url: 'https://www.pcgamer.com/rss/',
        category: 'culture',
      },
      {
        id: 'pack-gl-gematsu',
        label: 'Gematsu',
        url: 'https://www.gematsu.com/feed',
        category: 'culture',
      },
    ],
  },
]

export function getSourcePack(id: string): SourcePackDefinition | undefined {
  return SOURCE_PACKS.find((pack) => pack.id === id)
}

export function listPackSourceIds(pack: SourcePackDefinition): string[] {
  return [...pack.adapters.map((adapter) => adapter.id), ...pack.feeds.map((feed) => feed.id)]
}

export function isPackSourceDisabled(disabledPackSources: string[] | undefined, sourceId: string): boolean {
  return Array.isArray(disabledPackSources) && disabledPackSources.includes(sourceId)
}

export function allPackSourceIds(): string[] {
  return SOURCE_PACKS.flatMap((pack) => listPackSourceIds(pack))
}

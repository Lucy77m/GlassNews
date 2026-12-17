import type { Platform, RegionTag, TopicCategory } from './glassnews'
import { tr } from '../i18n/runtime'

export type SourcePackId = 'ai-research' | 'macro-markets' | 'dev-security' | 'east-asia-jp-kr' | 'rumors-signals'

export const SOURCE_PACK_IDS: SourcePackId[] = [
  'ai-research',
  'macro-markets',
  'dev-security',
  'east-asia-jp-kr',
  'rumors-signals',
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
  networkMode: 'global'
  adapters: SourcePackAdapterSpec[]
  feeds: SourcePackFeed[]
}

export const PACK_ADAPTER_SPECS: Record<'hf_papers' | 'polymarket', SourcePackAdapterSpec> = {
  hf_papers: { id: 'hf_papers', label: 'Hugging Face Daily Papers', category: 'ai', hasFullText: false },
  polymarket: { id: 'polymarket', get label() { return tr('common.polymarketPredictionMarket') }, category: 'finance', hasFullText: false },
}

/**
 * 4 套默认全部关闭的可选专业情报源包；绝不改变默认 56 源开箱集。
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
        url: 'https://www3.nhk.or.jp/rss/news/cat0.xml',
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

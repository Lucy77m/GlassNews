import type {
  PlatformStance,
  SourceItem,
  TopicCategory,
  TopicCluster,
  TopicDomainTheme,
} from '@/contracts/glassnews'

export type CategoryThemeSpec = {
  id: Exclude<TopicCategory, 'all'>
  label: string
  accentColor: string
}

export const CATEGORY_THEMES: Record<Exclude<TopicCategory, 'all'>, CategoryThemeSpec> = {
  ai: {
    id: 'ai',
    label: 'AI 圈',
    accentColor: 'var(--accent)',
  },
  hot: {
    id: 'hot',
    label: '综合热榜',
    accentColor: 'var(--accent)',
  },
  tech: {
    id: 'tech',
    label: '科技与数码',
    accentColor: 'var(--accent)',
  },
  finance: {
    id: 'finance',
    label: '财经快讯',
    accentColor: 'var(--amber)',
  },
  society: {
    id: 'society',
    label: '社会与民生',
    accentColor: 'var(--ink-muted)',
  },
  sports: {
    id: 'sports',
    label: '体育',
    accentColor: 'var(--pine)',
  },
  culture: {
    id: 'culture',
    label: '文娱与社区',
    accentColor: 'var(--vermilion)',
  },
}

export type DomainThemeSpec = {
  id: TopicDomainTheme
  label: string
  meshClass: string
  accentColor: string
  pillClass: string
  stripColor: string
}

export const DOMAIN_THEMES: Record<TopicDomainTheme, DomainThemeSpec> = {
  ai: {
    id: 'ai',
    label: 'AI 模型',
    meshClass: '',
    accentColor: 'var(--accent)',
    pillClass: 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]',
    stripColor: 'var(--accent)',
  },
  finance: {
    id: 'finance',
    label: '产业链财经',
    meshClass: '',
    accentColor: 'var(--amber)',
    pillClass: 'border-[var(--amber-border)] bg-[var(--amber-soft)] text-[var(--amber)]',
    stripColor: 'var(--amber)',
  },
  governance: {
    id: 'governance',
    label: '产品与治理',
    meshClass: '',
    accentColor: 'var(--ink-muted)',
    pillClass: 'border-[var(--rule)] bg-[var(--surface-subtle)] text-[var(--ink-muted)]',
    stripColor: 'var(--ink-muted)',
  },
  creator: {
    id: 'creator',
    label: '创作者生态',
    meshClass: '',
    accentColor: 'var(--vermilion)',
    pillClass: 'border-[var(--vermilion-border)] bg-[var(--vermilion-soft)] text-[var(--vermilion)]',
    stripColor: 'var(--vermilion)',
  },
}

export function getDomainTheme(cluster: TopicCluster): DomainThemeSpec {
  if (cluster.domainTheme && cluster.domainTheme in DOMAIN_THEMES) {
    return DOMAIN_THEMES[cluster.domainTheme]
  }
  if (cluster.tags.includes('财经')) return DOMAIN_THEMES.finance
  if (cluster.tags.includes('产品') || cluster.tags.includes('治理')) return DOMAIN_THEMES.governance
  if (cluster.tags.includes('创作')) return DOMAIN_THEMES.creator
  return DOMAIN_THEMES.ai
}

export function getClusterCategoryTheme(cluster: TopicCluster): CategoryThemeSpec {
  if (cluster.category && cluster.category in CATEGORY_THEMES) {
    return CATEGORY_THEMES[cluster.category]
  }
  if (cluster.domainTheme === 'ai') return CATEGORY_THEMES.tech
  if (cluster.domainTheme === 'finance') return CATEGORY_THEMES.finance
  if (cluster.domainTheme === 'governance') return CATEGORY_THEMES.society
  if (cluster.domainTheme === 'creator') return CATEGORY_THEMES.culture
  return CATEGORY_THEMES.hot
}

export type QuoteSnapshot = {
  platform: SourceItem['platform']
  text: string
  sourceId: string
  url: string
  stanceSummary: string
}

export type RegionMetrics = {
  cnSharePct: number | null
  enSharePct: number | null
  cnAvgSentiment: number | null
  enAvgSentiment: number | null
  cnSentimentLabel: string
  enSentimentLabel: string
  leadCnQuote: QuoteSnapshot | null
  leadEnQuote: QuoteSnapshot | null
}

function weightedSentiment(stances: PlatformStance[]): number | null {
  const available = stances.filter((item) => Number.isFinite(item.heatShare) && item.heatShare > 0 && Number.isFinite(item.sentimentScore))
  const totalWeight = available.reduce((sum, item) => sum + item.heatShare, 0)
  if (totalWeight <= 0) return null
  const weighted = available.reduce(
    (sum, item) => sum + item.sentimentScore * item.heatShare,
    0,
  )
  return Math.max(-1, Math.min(1, Math.round((weighted / totalWeight) * 100) / 100))
}

function sentimentDescriptor(score: number | null): string {
  if (score === null) return '暂无情绪数据'
  if (score >= 0.32) return '偏热烈积极'
  if (score >= 0.08) return '温和偏正'
  if (score <= -0.18) return '质疑偏紧'
  return '分化观望'
}

function pickLeadQuote(stances: PlatformStance[], sources: SourceItem[]): QuoteSnapshot | null {
  const sorted = [...stances].sort((a, b) => b.heatShare - a.heatShare)
  for (const stance of sorted) {
    for (const quote of stance.representativeQuotes) {
      const source = sources.find((item) => item.id === quote.sourceId)
      if (source && quote.text.trim() && /^https?:\/\//i.test(source.url)) {
        return { platform: stance.platform, text: quote.text, sourceId: source.id, url: source.url, stanceSummary: stance.stanceSummary }
      }
    }
  }
  return null
}

export function computeRegionMetrics(cluster: TopicCluster): RegionMetrics {
  const volume = (stances: PlatformStance[]) => stances.reduce((sum, item) => sum + (Number.isFinite(item.heatShare) ? Math.max(0, item.heatShare) : 0), 0)
  const cnRaw = volume(cluster.cnStances)
  const enRaw = volume(cluster.enStances)
  const total = cnRaw + enRaw

  const cnSharePct = total > 0 ? Math.round((cnRaw / total) * 100) : null
  const enSharePct = cnSharePct === null ? null : 100 - cnSharePct

  const cnAvgSentiment = weightedSentiment(cluster.cnStances)
  const enAvgSentiment = weightedSentiment(cluster.enStances)

  return {
    cnSharePct,
    enSharePct,
    cnAvgSentiment,
    enAvgSentiment,
    cnSentimentLabel: sentimentDescriptor(cnAvgSentiment),
    enSentimentLabel: sentimentDescriptor(enAvgSentiment),
    leadCnQuote: pickLeadQuote(cluster.cnStances, cluster.sources),
    leadEnQuote: pickLeadQuote(cluster.enStances, cluster.sources),
  }
}

export function getContrastSummary(cluster: TopicCluster): string {
  const cnLead = [...cluster.cnStances].sort((a, b) => b.heatShare - a.heatShare)[0]
  const enLead = [...cluster.enStances].sort((a, b) => b.heatShare - a.heatShare)[0]

  if (cnLead && enLead) {
    return `中文主声量侧重「${cnLead.stanceSummary.replace(/。$/, '')}」；英文主声量更关注「${enLead.stanceSummary.replace(/。$/, '')}」。`
  }

  if (cnLead) return `中文侧观点为「${cnLead.stanceSummary}」，英文侧暂无可对照观点。`
  if (enLead) return `英文侧观点为「${enLead.stanceSummary}」，中文侧暂无可对照观点。`
  return '暂无足够的社区观点用于中外对照。'
}

export function formatShare(value: number | null): string {
  return value === null ? '暂无声量' : `${value}%`
}

export function formatSentiment(value: number | null): string {
  return value === null ? '暂无数据' : `${value > 0 ? '+' : ''}${value.toFixed(2)}`
}

export function uniquePlatforms(sources: SourceItem[]): SourceItem['platform'][] {
  const seen = new Set<SourceItem['platform']>()
  for (const item of sources) {
    seen.add(item.platform)
  }
  return Array.from(seen)
}

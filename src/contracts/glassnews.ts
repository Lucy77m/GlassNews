import type { LifecycleBadge } from './lifecycle'

export type RegionTag = 'cn' | 'en' | 'global'
export type SentimentPolarity = 'positive' | 'neutral' | 'mixed' | 'negative'
export type NetworkMode = 'cn-direct' | 'global'
export type TopicCategory = 'all' | 'ai' | 'hot' | 'tech' | 'finance' | 'society' | 'culture' | 'sports'
export type CultureSubTag = 'music-rap' | 'film-ent' | 'gaming-acg' | 'pop-community'
export type AiCircleTier = 'none' | 'core' | 'broad'
export type AiEntityTag =
  | 'openai'
  | 'anthropic'
  | 'google'
  | 'xai'
  | 'deepseek'
  | 'kimi'
  | 'cn-labs'
  | 'compute'
  | 'science'
  | 'voices'
export type Platform =
  | 'cls'
  | 'bilibili'
  | 'zhihu'
  | 'weibo'
  | 'baidu'
  | 'toutiao'
  | 'thepaper'
  | 'douyin'
  | 'wallstreetcn'
  | 'kr36'
  | 'ithome'
  | 'sspai'
  | 'juejin'
  | 'qbitai'
  | 'aibase'
  | 'jin10'
  | 'gelonghui'
  | 'eastmoney'
  | 'qqnews'
  | 'netease'
  | 'ifeng'
  | 'chinanews'
  | 'v2ex'
  | 'geekpark'
  | 'tieba'
  | 'dongqiudi'
  | 'googletrends'
  | 'hupu'
  | 'smzdm'
  | 'hn'
  | 'reddit'
  | 'github'
  | 'producthunt'
  | 'anthropic'
  | 'x'
  | 'rss'
  | 'manual'
  | 'hf_papers'
  | 'polymarket'
  | 'zhihu_daily'
export type TopicDomainTheme = 'ai' | 'finance' | 'governance' | 'creator'

/** R17 时间依据：来源声明的发布时间、来源声明更新时间，或无法证明（未知）。 */
export type TimeBasis = 'source-published' | 'source-updated' | 'unknown'

export interface SourceItem {
  sourceLabel?: string
  /** R30 desktop projection: exact local feed membership keys, never article URLs or display names. */
  curationSourceKeys?: readonly string[]
  /** For shared RSS items, memberships known only from the global network's observations. */
  curationGlobalOnlySourceKeys?: readonly string[]
  cultureTags?: CultureSubTag[]
  id: string
  platform: Platform
  region: RegionTag
  detectedLang?: string
  title: string
  excerpt: string
  url: string
  authorHandle?: string
  avatarProxyUrl?: string
  publishedAt: string
  /** R17 发布时间可信依据；缺省表示旧记录（按 unknown 处理）。 */
  timeBasis?: TimeBasis
  /** 来源声明的更新时间（仅当来源明确提供时）。 */
  sourceUpdatedAt?: string
  capturedAt?: string
  engagementScore: number
  sentiment: SentimentPolarity
  category?: Exclude<TopicCategory, 'all'>
  isAiRelated?: boolean
  /** R29：AI 圈三层分级（无关噪声 none / 硬核核心 core / 泛 AI 讨论 broad）。 */
  aiCircleTier?: AiCircleTier
  aiTags?: AiEntityTag[]
  sourceRank?: number
  heatRaw?: string
  networkTier?: NetworkMode
  articleCached?: boolean
  /** R15 生命周期字段（由 SQLite v14 维护）。 */
  firstSeenAt?: string
  lastSeenAt?: string
  consecutiveRuns?: number
  bestRank?: number
  prevRank?: number
  rankDelta?: number
  lifecycleBadges?: LifecycleBadge[]
  /** R21：经白名单校验的播客音频附件。 */
  audioUrl?: string
  audioMime?: string
  audioDurationSec?: number
  /** R22：来源平台稳定外部 ID（公开评论按需查询键，例如 B站 aid / 懂球帝 / HN item id）。 */
  externalItemId?: string
  /** R22：经公网 SSRF 校验的标准 RSS `<wfw:commentRss>` 评论源地址。 */
  commentRssUrl?: string
}

export interface PlatformStance {
  sourceLabel?: string
  platform: Platform
  region: RegionTag
  sentimentScore: number
  heatShare: number
  stanceSummary: string
  representativeQuotes: Array<{ text: string; sourceId: string; url: string }>
}

export interface TopicCluster {
  ruleBoosted?: boolean
  cultureTags?: CultureSubTag[]
  id: string
  headline: string
  neutralSummary: string
  domainTheme?: TopicDomainTheme
  category?: Exclude<TopicCategory, 'all'>
  isAiRelated?: boolean
  aiCircleTier?: AiCircleTier
  aiTags?: AiEntityTag[]
  tags: string[]
  heatIndex: number
  temperatureGapScore: number
  temperatureGapLabel: string
  sparkline24h: number[]
  cnStances: PlatformStance[]
  enStances: PlatformStance[]
  sources: SourceItem[]
  hasDebate: boolean
  hasSwarm: boolean
  boosted?: boolean
  muted?: boolean
  /** R15 轻量聚合指标（完整折线/扩散路径按需经 backend:topic-timeline 读取）。 */
  firstSeenAt?: string
  platformCount?: number
  maxRankDelta?: number
  lifecycleBadges?: LifecycleBadge[]
  updatedAt: string
}

export type ObserverRole = 'insider' | 'public' | 'skeptic' | 'historian' | 'viral_analyst'

export interface DebateMessage {
  id: string
  observerRole: ObserverRole
  observerName: string
  stanceTag: string
  stanceSide?: 'constructive' | 'skeptic' | 'neutral'
  replyToMessageId?: string
  content: string
  citedSourceIds: string[]
  round: 1 | 2 | 3
}

export interface DebateSession {
  id: string
  clusterId: string
  modelUsed: string
  durationMs: number
  createdAt: string
  /**
   * 是否为本地演示会话（未调用真实模型）。真实模型研判必须显式 `false`，
   * 界面据此区分「演示建议」与「模型研判建议 · 待核验」。
   */
  isDemo?: boolean
  messages: DebateMessage[]
  verdict: {
    consensus: string[]
    coreDivergences: string[]
    branches72h: Array<{ title: string; probabilityRange: string; triggerSignal: string; outcomeSummary: string }>
  }
  suggestedCapsules: Array<{ claim: string; dueAt: string; checkCriteria: string }>
}

export interface WhatIfVariable {
  id: string
  label: string
  isPreset: boolean
  active: boolean
  impactSummary?: string
}

export interface SwarmCohortSnapshot {
  stepHour: number
  cohorts: Array<{
    id: string
    name: string
    /** R10：群体归属（国内 / 海外 / 跨区），用于中外预测温差。 */
    regionFocus?: RegionTag
    sharePercent: number
    avgSentiment: number
    dominantNarrative: string
    x: number
    y: number
  }>
  syntheticPosts: Array<{
    id: string
    personaId: string
    personaName: string
    cohortName: string
    content: string
    isSynthetic: true
  }>
}

export interface SwarmSimulation {
  id: string
  clusterId: string
  agentCount: number
  maxHour: number
  estimatedTokens: number
  actualTokens: number
  status: 'ready' | 'running' | 'completed' | 'aborted'
  variables: WhatIfVariable[]
  activeVariableIds?: string[]
  timeline: SwarmCohortSnapshot[]
  forkedTimeline?: SwarmCohortSnapshot[]
  executiveBrief: string
}

export type CapsuleStatus =
  | 'pending'
  | 'verified_true'
  | 'verified_partial'
  | 'verified_reversed'
  | 'verified_unclear'

export interface PredictionCapsule {
  id: string
  clusterId: string
  clusterHeadline: string
  originMode: 'debate' | 'swarm'
  claim: string
  checkCriteria: string
  confidenceLabel: string
  confidenceScore?: number
  modelUsed?: string
  /** 归一前的历史模型展示名，用于史实追溯与回滚；仅旧数据回填。 */
  originalModelUsed?: string
  createdAt: string
  dueAt: string
  status: CapsuleStatus
  verifiedAt?: string
  snoozedUntil?: string
  verificationSourceIds?: string[]
  verificationNote?: string
  evidenceUrls?: string[]
  missedVariables?: string[]
}

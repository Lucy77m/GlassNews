import type { Platform, RegionTag, TopicCategory } from './glassnews'

/** 零 AI 确定性热点生命周期徽章。 */
export type LifecycleBadge = 'new' | 'surging' | 'evergreen'

export interface SourceLifecycleMeta {
  firstSeenAt?: string
  lastSeenAt?: string
  consecutiveRuns: number
  bestRank?: number
  prevRank?: number
  /** 上一轮排名 - 本轮排名；正值表示排名上升。 */
  rankDelta?: number
  badges: LifecycleBadge[]
}

export interface SourceRankPoint {
  observedAt: string
  rank?: number
  engagementScore: number
  heatRaw?: string
}

export interface TopicSpreadHop {
  platformKey: string
  platform: Platform
  label: string
  region: RegionTag
  firstSeenAt: string
  offsetMinutes: number
  bestRank?: number
  currentRank?: number
  sourceId: string
  url: string
  title: string
}

export interface CrossRegionLag {
  fromRegion: 'cn' | 'en'
  toRegion: 'cn' | 'en'
  lagMinutes: number
  firstOriginAt: string
  firstEchoAt: string
}

export interface TopicSpreadTimeline {
  topicId: string
  firstSeenAt: string
  originPlatform: string
  originRegion: RegionTag
  hops: TopicSpreadHop[]
  crossRegionLag?: CrossRegionLag
}

export interface TopicTimelineResult extends TopicSpreadTimeline {
  rankSeriesBySourceId: Record<string, SourceRankPoint[]>
}

export interface BurstRadarHourBucket {
  hourLabel: string
  hourIso: string
  newCount: number
  surgingCount: number
  crossPlatformCount: number
  intensity: number
}

export interface BurstRadarItem {
  topicId: string
  headline: string
  category?: Exclude<TopicCategory, 'all'>
  heatIndex: number
  sourceCount: number
  platformCount: number
  firstSeenAt: string
  updatedAt: string
  originPlatform?: string
  originRegion?: RegionTag
  originLabel?: string
  lifecycleBadges: LifecycleBadge[]
  maxRankDelta: number
  /** 最后一个平台接力相对首发平台的偏移分钟数。 */
  spreadMinutes?: number
  crossRegionLagMinutes?: number
  bestRank?: number
}

export interface BurstRadarSnapshot {
  generatedAt: string
  windowHours: number
  hourlyMatrix: BurstRadarHourBucket[]
  surgingTopics: BurstRadarItem[]
  newlyAppearedTopics: BurstRadarItem[]
  crossPlatformTopics: BurstRadarItem[]
  crossRegionLagTopics: BurstRadarItem[]
}

export interface BurstRadarOptions {
  windowHours?: number
  category?: TopicCategory
}

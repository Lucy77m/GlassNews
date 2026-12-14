import type { NetworkMode, Platform, RegionTag, TopicCategory } from '../../../src/contracts/glassnews'
import type { FetchLike } from '../net-client'

export type SourceCategory = Exclude<TopicCategory, 'all'>

export interface RawFeedItem {
  externalId?: string
  title: string
  excerpt?: string
  url: string
  authorHandle?: string
  publishedAt?: string
  sourceRank?: number
  heatRaw?: string
  engagementScore?: number
  rawPayload?: unknown
}

export interface AdapterContext {
  fetchImpl?: FetchLike
  timeoutMs?: number
  retries?: number
  now?: Date
}

export interface SourceAdapter {
  readonly id: Platform
  readonly label: string
  readonly region: RegionTag
  readonly networkTier: NetworkMode
  readonly defaultCategory: SourceCategory
  readonly defaultEnabled: boolean
  readonly hasFullText: boolean
  fetchItems(ctx?: AdapterContext): Promise<RawFeedItem[]>
}

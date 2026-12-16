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
  /** 可选专业源包标识（默认不参与同步，仅在用户显式启用对应源包与会话为全球全源时并入）。 */
  readonly packId?: string
  fetchItems(ctx?: AdapterContext): Promise<RawFeedItem[]>
}

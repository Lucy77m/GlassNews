import type { NetworkMode, Platform, RegionTag, TopicCategory } from '../../../src/contracts/glassnews'
import type { FetchLike } from '../../../src/core/http-fetch'

export type SourceCategory = Exclude<TopicCategory, 'all'>

export interface RawFeedItem {
  externalId?: string
  title: string
  excerpt?: string
  url: string
  authorHandle?: string
  /** 来源声明的发布时间；不提供时按时间依据登记表处理，绝不把采集时刻伪装成发布时间。 */
  publishedAt?: string
  /** 来源声明的更新时间（可选）。 */
  sourceUpdatedAt?: string
  /** R22：经校验的评论源地址（可选，通常由 RSS `<wfw:commentRss>` 提供）。 */
  commentRssUrl?: string
  /** R21：经白名单校验的播客音频附件（可选，由 RSS enclosure/media:content 提供）。 */
  audioUrl?: string
  audioMime?: string
  audioDurationSec?: number
  sourceRank?: number
  heatRaw?: string
  engagementScore?: number
  rawPayload?: unknown
}

export interface AdapterContext {
  desktop?: boolean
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

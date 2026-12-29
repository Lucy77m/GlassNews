import type { RefObject } from 'react'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import type { SavedArticleItem, TopicTracking } from '@/contracts/workspace'
import type { VisibleRange } from '@/components/common/virtual-list-model'
import type { ReadStateController } from '@/lib/use-read-state'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import type { useHighlightsWallState } from './useHighlightsWallState'
import type { LocalDocsRailModel } from './LocalDocsRail'

export type WatchlistTab = 'topics' | 'saved' | 'highlights' | 'dossiers'
export type TopicFilter = 'all' | 'pinned' | 'unread' | 'archived'
export type SavedFilter = 'all' | 'unread' | 'read'

export interface WatchlistRailProps {
  scrollRef: RefObject<HTMLDivElement | null>
  railTitle: string
  tab: WatchlistTab
  hasMoreClusters?: boolean
  onLoadMoreClusters?: () => Promise<boolean>
  loadingMore: boolean
  setLoadingMore: (loading: boolean) => void
  highlightsState: ReturnType<typeof useHighlightsWallState>
  topicFilter: TopicFilter
  setTopicFilter: (value: TopicFilter) => void
  filteredTracked: TopicCluster[]
  activeTopic: TopicCluster | null
  settings?: SettingsV1
  trackings: Record<string, TopicTracking>
  unreadCountByTopic: Record<string, number>
  setSelectedTopicId: (id: string) => void
  rightRailCollapsed: boolean
  setRange: (range: VisibleRange) => void
  savedSearch: string
  setSavedSearch: (value: string) => void
  savedFilter: SavedFilter
  setSavedFilter: (value: SavedFilter) => void
  savedSubView?: 'saved' | 'local' | 'history'
  setSavedSubView?: (value: 'saved' | 'local' | 'history') => void
  /** R37 W4：本地文档子视图的左侧栏模型（搜索 / 格式计数 / 分页 / 入选题单）。 */
  localDocsRail?: LocalDocsRailModel
  /** Opens the reader's own story lines; only where the desktop records progress. */
  onOpenTracks?: () => void
  allSavedTags: string[]
  selectedTag: string
  setSelectedTag: (value: string) => void
  filteredSaved: SavedArticleItem[]
  activeSaved: SavedArticleItem | null
  isSavedItemRead: (item: SavedArticleItem) => boolean
  onToggleSaveArticle: (source: SourceItem, clusterId?: string) => void
  setSelectedSavedUrl: (url: string) => void
  readState?: ReadStateController
  onMarkArticleRead: (url: string) => void
}

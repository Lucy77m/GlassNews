import type { WatchTab } from '@/views/watchlist/WatchlistView'
import { useListKeyboardNav } from '@/lib/use-list-keyboard-nav'
import { openExternalUrl } from '@/lib/format'
import type { ReadStateController } from '@/lib/use-read-state'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import type { SavedArticleItem } from '@/contracts/workspace'
import { savedToSourceItem } from './watchlist-rows-model'

interface WatchlistKeysInput {
  tab: WatchTab
  activeTopic: TopicCluster | null
  activeSaved: SavedArticleItem | null
  filteredTracked: TopicCluster[]
  filteredSaved: SavedArticleItem[]
  readState?: ReadStateController
  webViewSuppressed: boolean
  readingTopicSource: SourceItem | null
  setSelectedTopicId: (id: string) => void
  setSelectedSavedUrl: (url: string) => void
  onMarkArticleRead: (url: string) => void
  onToggleSaveArticle: (source: SourceItem, clusterId?: string) => void
}

export function useWatchlistKeys({ tab, activeTopic, activeSaved, filteredTracked, filteredSaved, readState,
  webViewSuppressed, readingTopicSource, setSelectedTopicId, setSelectedSavedUrl, onMarkArticleRead, onToggleSaveArticle }: WatchlistKeysInput) {
  // J/K/O/S keyboard navigation for topics tab
  const selectedTopicIndex = filteredTracked.findIndex((item) => item.id === activeTopic?.id)
  useListKeyboardNav({
    enabled: tab === 'topics' && !webViewSuppressed && !readingTopicSource,
    items: filteredTracked,
    selectedIndex: selectedTopicIndex,
    onSelectItem: (cluster) => {
      setSelectedTopicId(cluster.id)
      readState?.markClusterRead(cluster)
    },
    onOpenExternal: (cluster) => {
      const leadUrl = cluster.sources[0]?.url
      if (leadUrl && /^https?:\/\//i.test(leadUrl)) {
        void openExternalUrl(leadUrl)
      }
    },
    onToggleSave: (cluster) => {
      const leadSource = cluster.sources[0]
      if (leadSource) {
        onToggleSaveArticle(leadSource, cluster.id)
      }
    },
  })

  // J/K/O/S keyboard navigation for saved tab
  const selectedSavedIndex = filteredSaved.findIndex((item) => item.url === activeSaved?.url)
  useListKeyboardNav({
    enabled: tab === 'saved' && !webViewSuppressed,
    items: filteredSaved,
    selectedIndex: selectedSavedIndex,
    onSelectItem: (item) => {
      setSelectedSavedUrl(item.url)
      readState?.markSourceRead(item)
      onMarkArticleRead(item.url)
    },
    onOpenExternal: (item) => {
      if (/^https?:\/\//i.test(item.url)) {
        void openExternalUrl(item.url)
      }
    },
    onToggleSave: (item) => {
      onToggleSaveArticle(savedToSourceItem(item), item.clusterId)
    },
  })
}

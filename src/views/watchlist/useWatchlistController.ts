import { peekWatchlistTracks } from '@/lib/watchlist-intent'
import type { WatchTab } from '@/views/watchlist/WatchlistView'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { EMPTY_VISIBLE_RANGE } from '@/components/common/virtual-list-model'
import { useVisibleTitleTranslation } from '@/lib/use-visible-title-translation'
import { resolveDistinctSummary } from '@/lib/editorial-display'
import type { ReadStateController } from '@/lib/use-read-state'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import type { SavedArticleItem, TopicChange, TopicTracking } from '@/contracts/workspace'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { useHighlightsWallState } from './useHighlightsWallState'
import { useWatchlistFilters } from './useWatchlistFilters'
import { useWatchlistKeys } from './useWatchlistKeys'
import { useSavedArticleSelection } from './useSavedArticleSelection'

const getTopicTitle = (item: TopicCluster) => item.headline
const getSavedTitle = (item: SavedArticleItem) => item.title

export function useWatchlistController({
  initialTarget,
  savedArticlesVisible = true,
  tab,
  clusters,
  settings,
  trackings,
  changes,
  unreadCountByTopic,
  savedArticles,
  readState,
  rightRailCollapsed = false,
  webViewSuppressed = false,
  onToggleSaveArticle,
  onMarkArticleRead,
}: {
  savedArticlesVisible?: boolean
  initialTarget?: { id: string; highlight?: import('@/contracts/r8').ArticleHighlight }
  tab: WatchTab
  clusters: TopicCluster[]
  settings?: SettingsV1
  trackings: Record<string, TopicTracking>
  changes: TopicChange[]
  unreadCountByTopic: Record<string, number>
  savedArticles: SavedArticleItem[]
  readState?: ReadStateController
  rightRailCollapsed?: boolean
  webViewSuppressed?: boolean
  onToggleSaveArticle: (source: SourceItem, clusterId?: string) => void
  onMarkArticleRead: (url: string) => void
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [showTracks, setShowTracks] = useState(() => tab === 'topics' && peekWatchlistTracks())
  const showingSaved = tab === 'saved' && savedArticlesVisible
  const [range, setRange] = useState(EMPTY_VISIBLE_RANGE)
  const [loadingMore, setLoadingMore] = useState(false)
  const [selectedTopicId, setSelectedTopicId] = useState<string>('')
  const [readingTopicSource, setReadingTopicSource] = useState<SourceItem | null>(null)
  const highlightsState = useHighlightsWallState(tab === 'highlights',initialTarget?.highlight)

  const { topicFilter, setTopicFilter, savedFilter, setSavedFilter, savedSearch, setSavedSearch,
    selectedTag, setSelectedTag, isSavedItemRead, allSavedTags, filteredTracked, filteredSaved } = useWatchlistFilters({
    clusters, trackings, unreadCountByTopic, savedArticles, readState,
  })

  useVisibleTitleTranslation(
    filteredTracked,
    range,
    settings,
    getTopicTitle,
    tab === 'topics' && !rightRailCollapsed && !webViewSuppressed,
  )
  useVisibleTitleTranslation(
    filteredSaved,
    range,
    settings,
    getSavedTitle,
    showingSaved && !rightRailCollapsed && !webViewSuppressed,
  )
  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0
  }, [tab])

  const topicResetKey = `${selectedTopicId ?? ''}\n${tab}`
  const [prevTopicResetKey, setPrevTopicResetKey] = useState(topicResetKey)
  if (prevTopicResetKey !== topicResetKey) {
    setPrevTopicResetKey(topicResetKey)
    setReadingTopicSource(null)
  }

  const activeTopic =
    filteredTracked.find((item) => item.id === selectedTopicId) ??
    filteredTracked[0] ??
    null
  const distinctSummary = activeTopic && resolveDistinctSummary(activeTopic.headline, activeTopic.neutralSummary)
  const { activeSaved, selectedSavedUrl, setSelectedSavedUrl } = useSavedArticleSelection({
    tab: showingSaved ? tab : null, initialTarget, filteredSaved, savedArticles, readState, onMarkArticleRead,
  })

  useWatchlistKeys({ tab, activeTopic, activeSaved, filteredTracked, filteredSaved, readState,
    webViewSuppressed: webViewSuppressed || (tab === 'saved' && !showingSaved),
    readingTopicSource, setSelectedTopicId, setSelectedSavedUrl, onMarkArticleRead, onToggleSaveArticle })

  const savedUrlSet = useMemo(
    () => new Set(savedArticles.map((item) => item.url)),
    [savedArticles],
  )

  const activeTopicChanges = useMemo(
    () =>
      activeTopic
        ? changes
            .filter((ch) => ch.topicId === activeTopic.id)
            .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        : [],
    [activeTopic, changes],
  )

  return {
    scrollRef,
    showTracks,
    setShowTracks,
    range,
    setRange,
    loadingMore,
    setLoadingMore,
    topicFilter,
    setTopicFilter,
    savedFilter,
    setSavedFilter,
    savedSearch,
    setSavedSearch,
    selectedTag,
    setSelectedTag,
    selectedTopicId,
    setSelectedTopicId,
    selectedSavedUrl,
    setSelectedSavedUrl,
    readingTopicSource,
    setReadingTopicSource,
    highlightsState,
    isSavedItemRead,
    allSavedTags,
    filteredTracked,
    filteredSaved,
    activeTopic,
    distinctSummary,
    activeSaved,
    savedUrlSet,
    activeTopicChanges,
  }
}

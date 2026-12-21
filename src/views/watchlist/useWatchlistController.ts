import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { EMPTY_VISIBLE_RANGE } from '@/components/common/virtual-list-model'
import { useVisibleTitleTranslation } from '@/lib/use-visible-title-translation'
import { useListKeyboardNav } from '@/lib/use-list-keyboard-nav'
import { resolveDistinctSummary } from '@/lib/editorial-display'
import { openExternalUrl } from '@/lib/format'
import { isWindowsEditorialMenu } from '@/lib/editorial-context-menu'
import type { ReadStateController } from '@/lib/use-read-state'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import type { SavedArticleItem, TopicChange, TopicTracking } from '@/contracts/workspace'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { useHighlightsWallState } from './HighlightsTab'
import { savedToSourceItem } from './watchlist-rows-model'

const getTopicTitle = (item: TopicCluster) => item.headline
const getSavedTitle = (item: SavedArticleItem) => item.title
type TopicFilter = 'all' | 'pinned' | 'unread' | 'archived'
type SavedFilter = 'all' | 'unread' | 'read'

export function useWatchlistController({
  initialTarget,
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
  initialTarget?: { id: string; highlight?: import('@/contracts/r8').ArticleHighlight }
  tab: 'topics' | 'saved' | 'highlights' | 'dossiers'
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
  const [showTracks, setShowTracks] = useState(false)
  const [range, setRange] = useState(EMPTY_VISIBLE_RANGE)
  const [loadingMore, setLoadingMore] = useState(false)
  const [topicFilter, setTopicFilter] = useState<TopicFilter>('all')
  const [savedFilter, setSavedFilter] = useState<SavedFilter>('all')
  const [savedSearch, setSavedSearch] = useState('')
  const [selectedTag, setSelectedTag] = useState<string>('all')
  const [selectedTopicId, setSelectedTopicId] = useState<string>('')
  const [selectedSavedUrl, setSelectedSavedUrl] = useState<string>(initialTarget?.highlight?'':initialTarget?.id??'')
  const [readingTopicSource, setReadingTopicSource] = useState<SourceItem | null>(null)
  const highlightsState = useHighlightsWallState(tab === 'highlights',initialTarget?.highlight)

  const isSavedItemRead = useCallback(
    (item: SavedArticleItem): boolean => {
      if (readState) {
        return readState.isSourceRead(item) || Boolean(item.readAt)
      }
      return Boolean(item.readAt)
    },
    [readState],
  )

  const allSavedTags = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of savedArticles) {
      for (const tag of item.tags ?? []) {
        const clean = tag.trim()
        if (!clean) continue
        counts.set(clean, (counts.get(clean) ?? 0) + 1)
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([tag]) => tag)
  }, [savedArticles])

  const [prevAllSavedTags, setPrevAllSavedTags] = useState(allSavedTags)
  if (prevAllSavedTags !== allSavedTags) {
    setPrevAllSavedTags(allSavedTags)
    if (selectedTag !== 'all' && !allSavedTags.includes(selectedTag)) {
      setSelectedTag('all')
    }
  }

  const trackedClusters = useMemo(() => {
    const list = clusters.filter((cluster) => {
      const tr = trackings[cluster.id]
      if (!tr) return false
      return tr.pinned || tr.status !== 'untracked'
    })
    return list.sort((a, b) => {
      const pinA = trackings[a.id]?.pinned ? 1 : 0
      const pinB = trackings[b.id]?.pinned ? 1 : 0
      if (pinA !== pinB) return pinB - pinA
      const unreadA = unreadCountByTopic[a.id] ?? 0
      const unreadB = unreadCountByTopic[b.id] ?? 0
      if (unreadA !== unreadB) return unreadB - unreadA
      return Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
    })
  }, [clusters, trackings, unreadCountByTopic])

  const filteredTracked = useMemo(() => {
    if (topicFilter === 'all') return trackedClusters
    return trackedClusters.filter((cluster) => {
      const tr = trackings[cluster.id]
      if (topicFilter === 'pinned') return Boolean(tr?.pinned)
      if (topicFilter === 'unread') return (unreadCountByTopic[cluster.id] ?? 0) > 0
      return tr?.status === 'resolved' || tr?.status === 'closed'
    })
  }, [topicFilter, trackedClusters, trackings, unreadCountByTopic])

  const filteredSaved = useMemo(() => {
    const q = savedSearch.trim().toLowerCase()
    return savedArticles.filter((item) => {
      const read = isSavedItemRead(item)
      if (savedFilter === 'unread' && read) return false
      if (savedFilter === 'read' && !read) return false
      if (selectedTag !== 'all' && !new Set(item.tags ?? []).has(selectedTag)) return false
      if (q) {
        const hay = [
          item.title,
          item.excerpt,
          item.note ?? '',
          item.sourceLabel ?? '',
          ...(item.tags ?? []),
        ]
          .join(' ')
          .toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [isSavedItemRead, savedArticles, savedFilter, savedSearch, selectedTag])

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
    tab === 'saved' && !rightRailCollapsed && !webViewSuppressed,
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
  const windows = isWindowsEditorialMenu()
  const activeSaved =
    filteredSaved.find((item) => item.url === selectedSavedUrl) ??
    (windows && selectedSavedUrl ? savedArticles.find((item) => item.url === selectedSavedUrl) : undefined) ??
    filteredSaved[0] ??
    null

  const enterSavedArticle = useEffectEvent(() => {
    if (!activeSaved) return
    if (!activeSaved.readAt) onMarkArticleRead(activeSaved.url)
    if (!readState?.isSourceRead(activeSaved)) readState?.markSourceRead(activeSaved)
  })
  // Repainting read metadata is not re-entering the article on Windows: the
  // editor can explicitly mark the open item unread without it rebounding.
  const autoReadItem = windows ? activeSaved?.url : activeSaved
  const autoReadStore = windows ? readState?.hydrated : readState
  useEffect(() => {
    if (tab === 'saved' && autoReadItem) queueMicrotask(enterSavedArticle)
  }, [autoReadItem, autoReadStore, tab])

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

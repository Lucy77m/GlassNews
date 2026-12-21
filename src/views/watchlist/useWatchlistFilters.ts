import { useCallback, useMemo, useState } from 'react'
import type { ReadStateController } from '@/lib/use-read-state'
import type { TopicCluster } from '@/contracts/glassnews'
import type { SavedArticleItem, TopicTracking } from '@/contracts/workspace'

type TopicFilter = 'all' | 'pinned' | 'unread' | 'archived'
type SavedFilter = 'all' | 'unread' | 'read'

interface FilterInput {
  clusters: TopicCluster[]
  trackings: Record<string, TopicTracking>
  unreadCountByTopic: Record<string, number>
  savedArticles: SavedArticleItem[]
  readState?: ReadStateController
}

export function useWatchlistFilters({ clusters, trackings, unreadCountByTopic, savedArticles, readState }: FilterInput) {
  const [topicFilter, setTopicFilter] = useState<TopicFilter>('all')
  const [savedFilter, setSavedFilter] = useState<SavedFilter>('all')
  const [savedSearch, setSavedSearch] = useState('')
  const [selectedTag, setSelectedTag] = useState<string>('all')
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

  return { topicFilter, setTopicFilter, savedFilter, setSavedFilter, savedSearch, setSavedSearch,
    selectedTag, setSelectedTag, isSavedItemRead, allSavedTags, filteredTracked, filteredSaved }
}

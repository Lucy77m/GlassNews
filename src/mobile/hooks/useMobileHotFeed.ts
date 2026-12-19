import { useEffect, useMemo, useRef, useState, type TouchEvent } from 'react'
import { filterByKeywordBlocklist } from '@/core'
import type { FrontPageOverview } from '@/contracts/front-page'
import {
  buildMobileFrontPageOverview,
  searchMobileLocal,
  type MobileSearchResults,
  type ReadMobileArticleInput,
} from '@/mobile/engine'
import type {
  MobileAdapterStateRow,
  MobileBookmarkRow,
  MobileRepository,
  MobileSettings,
  MobileSourceRow,
  MobileTopicRow,
  MobileTopicRumorStateRow,
  MobileTopicSourceRow,
} from '@/mobile/storage'
import type { MobileHotCategory } from '@/mobile/views/MobileHotSearchPanel'
import type { MobileHotSort } from '@/mobile/views/MobileHotTab'
import type { MobileTranslateFn } from '@/mobile/views/time-format'

const PAGE_SIZE = 40

export interface UseMobileHotFeedInput {
  repo: MobileRepository | null
  settings: MobileSettings
  topics: MobileTopicRow[]
  sources: MobileSourceRow[]
  topicSources: MobileTopicSourceRow[]
  adapterStates: MobileAdapterStateRow[]
  bookmarks: MobileBookmarkRow[]
  readKeys: Set<string>
  syncing: boolean
  onRefresh: () => void
  onRunOfflinePack: (items: ReadMobileArticleInput[]) => void
}

/** Stage A4 W6 — hot feed state, derived topics and pull-to-refresh handlers extracted from MobileHotTab. */
export function useMobileHotFeed({
  repo,
  settings,
  topics,
  sources,
  topicSources,
  adapterStates,
  bookmarks,
  readKeys,
  syncing,
  onRefresh,
  onRunOfflinePack,
}: UseMobileHotFeedInput) {
  const [category, setCategory] = useState<MobileHotCategory>('all')
  const [sortBy, setSortBy] = useState<MobileHotSort>('heat')
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<MobileSearchResults | null>(null)
  const [pullDistance, setPullDistance] = useState(0)
  const [frontPageOverview, setFrontPageOverview] = useState<FrontPageOverview | null>(null)
  const [rumorStates, setRumorStates] = useState<MobileTopicRumorStateRow[]>([])
  const pullStartYRef = useRef<number | null>(null)

  useEffect(() => {
    if (!repo) return
    let active = true
    void buildMobileFrontPageOverview(repo).then((overview) => {
      if (active) setFrontPageOverview(overview)
    })
    return () => {
      active = false
    }
  }, [repo, topics, sources])

  useEffect(() => {
    if (!repo) return
    let active = true
    void repo.listTopicRumorStates().then((rows) => {
      if (active) setRumorStates(rows)
    })
    return () => {
      active = false
    }
  }, [repo, topics])

  useEffect(() => {
    setVisibleCount(PAGE_SIZE)
  }, [category, sortBy, unreadOnly])

  useEffect(() => {
    if (!repo || !searchOpen || !searchQuery.trim()) {
      setSearchResults(null)
      return
    }
    let active = true
    void searchMobileLocal(repo, searchQuery, 25).then((res) => {
      if (active) setSearchResults(res)
    })
    return () => {
      active = false
    }
  }, [repo, searchOpen, searchQuery])

  const handleTouchStart = (e: TouchEvent<HTMLElement>) => {
    if (syncing || e.touches.length !== 1) return
    if (typeof window !== 'undefined' && window.scrollY > 2) return
    pullStartYRef.current = e.touches[0]?.clientY ?? null
  }

  const handleTouchMove = (e: TouchEvent<HTMLElement>) => {
    if (pullStartYRef.current === null || syncing) return
    const delta = (e.touches[0]?.clientY ?? 0) - pullStartYRef.current
    setPullDistance(delta <= 0 ? 0 : Math.min(96, Math.round(delta * 0.5)))
  }

  const handleTouchEnd = () => {
    if (pullStartYRef.current === null) return
    const shouldRefresh = pullDistance >= 64 && !syncing
    pullStartYRef.current = null
    setPullDistance(0)
    if (shouldRefresh) onRefresh()
  }

  const showNonZhBanner =
    settings.locale !== 'zh-CN' &&
    settings.networkMode === 'cn-direct' &&
    !settings.dismissedGlobalHint

  const failedAdaptersCount = useMemo(
    () => adapterStates.filter((s) => s.consecutive_failures > 0).length,
    [adapterStates],
  )
  const sourceMap = useMemo(() => new Map(sources.map((s) => [s.id, s])), [sources])
  const topicSourceMap = useMemo(() => {
    const map = new Map<string, MobileSourceRow[]>()
    for (const link of topicSources) {
      const src = sourceMap.get(link.source_id)
      if (!src) continue
      const list = map.get(link.topic_id) ?? []
      list.push(src)
      map.set(link.topic_id, list)
    }
    return map
  }, [topicSources, sourceMap])
  const bookmarkedUrls = useMemo(() => new Set(bookmarks.map((b) => b.normalized_url)), [bookmarks])

  const unmutedTopics = useMemo(
    () =>
      filterByKeywordBlocklist(
        topics,
        settings.mutedKeywords,
        (topic) => `${topic.headline} ${topic.neutral_summary}`,
      ),
    [topics, settings.mutedKeywords],
  )
  const mutedCount = Math.max(0, topics.length - unmutedTopics.length)

  const rumorByTopic = useMemo(
    () => new Map(rumorStates.map((r) => [r.topic_id, r.effective_state])),
    [rumorStates],
  )
  const feedTopics = useMemo(() => {
    if (!settings.hideUnverifiedRumorsInFeed) return unmutedTopics
    return unmutedTopics.filter((topic) => rumorByTopic.get(topic.id) !== 'unverified')
  }, [unmutedTopics, settings.hideUnverifiedRumorsInFeed, rumorByTopic])

  const rumorBadgeKey = (topicId: string): Parameters<MobileTranslateFn>[0] | null => {
    const state = rumorByTopic.get(topicId)
    if (state === 'unverified') return 'mobile.a3.rumor.badge'
    if (state === 'debunked') return 'mobile.a3.rumorDesk.status.debunked'
    if (state === 'confirmed') return 'mobile.a3.rumorDesk.status.confirmed'
    return null
  }

  const frontPageStories = useMemo(() => {
    return [...feedTopics]
      .map((topic) => {
        const linked = topicSourceMap.get(topic.id) ?? []
        const distinctPlatforms = new Set(linked.map((s) => s.source_label || s.platform)).size
        return { topic, distinctPlatforms: Math.max(1, distinctPlatforms), sourceCount: linked.length }
      })
      .sort(
        (a, b) =>
          b.distinctPlatforms - a.distinctPlatforms || b.topic.heat_index - a.topic.heat_index,
      )
      .slice(0, 3)
  }, [feedTopics, topicSourceMap])

  const filteredTopics = useMemo(() => {
    const list = feedTopics.filter((topic) => {
      if (category === 'ai') {
        if (topic.is_ai_related !== 1 && topic.category !== 'ai') return false
      } else if (category !== 'all' && topic.category !== category) {
        return false
      }
      if (unreadOnly) {
        const lead = (topicSourceMap.get(topic.id) ?? [])[0]
        if (lead && readKeys.has(lead.normalized_url)) return false
      }
      return true
    })
    return [...list].sort((a, b) => {
      if (sortBy === 'latest') return b.updated_at.localeCompare(a.updated_at)
      if (sortBy === 'gap') return b.temperature_gap_score - a.temperature_gap_score
      return b.heat_index - a.heat_index
    })
  }, [feedTopics, category, unreadOnly, topicSourceMap, readKeys, sortBy])

  const handleFrontPageOfflinePack = () => {
    const targets: ReadMobileArticleInput[] = []
    const seen = new Set<string>()
    const candidates = [...frontPageStories.map((e) => e.topic), ...filteredTopics.slice(0, 15)]
    for (const topic of candidates) {
      const lead = (topicSourceMap.get(topic.id) ?? [])[0]
      if (!lead || seen.has(lead.normalized_url)) continue
      seen.add(lead.normalized_url)
      targets.push({ url: lead.url, title: lead.title, topicId: topic.id })
      if (targets.length >= 15) break
    }
    onRunOfflinePack(targets)
  }

  const visibleTopics = filteredTopics.slice(0, visibleCount)
  const remainingCount = Math.max(0, filteredTopics.length - visibleTopics.length)
  const showSearchResults = searchOpen && searchQuery.trim().length > 0 && searchResults !== null

  return {
    category,
    setCategory,
    sortBy,
    setSortBy,
    unreadOnly,
    setUnreadOnly,
    searchOpen,
    setSearchOpen,
    searchQuery,
    setSearchQuery,
    searchResults,
    pullDistance,
    frontPageOverview,
    topicSourceMap,
    bookmarkedUrls,
    mutedCount,
    failedAdaptersCount,
    showNonZhBanner,
    rumorBadgeKey,
    handleTouchStart,
    handleTouchMove,
    handleTouchEnd,
    handleFrontPageOfflinePack,
    filteredTopics,
    visibleTopics,
    remainingCount,
    showSearchResults,
    loadMore: () => setVisibleCount((prev) => prev + PAGE_SIZE),
  }
}

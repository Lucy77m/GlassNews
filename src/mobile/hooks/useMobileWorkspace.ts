import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { translate, type I18nKey, type TranslateVars } from '@/i18n'
import {
  applyMobileAppearanceToDocument,
  subscribeMobileSystemDark,
} from '@/mobile/bootstrap-platform'
import {
  markItemRead,
  syncMobileAll,
  toggleBookmark,
  toggleOfflinePin,
  toggleTopicPin,
  toggleTopicTracking,
  unmarkItemRead,
  type MobileSyncProgress,
} from '@/mobile/engine'
import {
  createMobileRepository,
  DEFAULT_MOBILE_SETTINGS,
  type MobileAdapterStateRow,
  type MobileArticleCacheRow,
  type MobileBookmarkRow,
  type MobileFeedRow,
  type MobileReadItemRow,
  type MobileRepository,
  type MobileSettings,
  type MobileSourceRow,
  type MobileTopicRow,
  type MobileTopicSourceRow,
  type MobileTopicTrackingRow,
} from '@/mobile/storage'

export function useMobileWorkspace() {
  const repoRef = useRef<MobileRepository | null>(null)
  const syncingRef = useRef(false)
  const [driverName, setDriverName] = useState('loading')
  const [settings, setSettings] = useState<MobileSettings>(DEFAULT_MOBILE_SETTINGS)
  const [topics, setTopics] = useState<MobileTopicRow[]>([])
  const [sources, setSources] = useState<MobileSourceRow[]>([])
  const [topicSources, setTopicSources] = useState<MobileTopicSourceRow[]>([])
  const [adapterStates, setAdapterStates] = useState<MobileAdapterStateRow[]>([])
  const [feeds, setFeeds] = useState<MobileFeedRow[]>([])
  const [bookmarks, setBookmarks] = useState<MobileBookmarkRow[]>([])
  const [trackings, setTrackings] = useState<MobileTopicTrackingRow[]>([])
  const [articles, setArticles] = useState<MobileArticleCacheRow[]>([])
  const [readItems, setReadItems] = useState<MobileReadItemRow[]>([])
  const [syncing, setSyncing] = useState(false)
  const [syncProgress, setSyncProgress] = useState<MobileSyncProgress | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  const t = useCallback(
    (key: I18nKey, vars?: TranslateVars) => translate(settings.locale, key, vars),
    [settings.locale],
  )

  const showToast = useCallback((message: string) => setToast(message), [])

  const loadSnapshot = useCallback(async (repo: MobileRepository) => {
    const [
      loadedSettings,
      loadedTopics,
      loadedSources,
      loadedLinks,
      loadedStates,
      loadedFeeds,
      loadedBookmarks,
      loadedTrackings,
      loadedArticles,
      loadedReads,
    ] = await Promise.all([
      repo.getSettings(),
      repo.listTopics(),
      repo.listSources(),
      repo.listTopicSources(),
      repo.listAdapterStates(),
      repo.listFeeds(),
      repo.listBookmarks(),
      repo.listTopicTrackings(),
      repo.listArticleCache(),
      repo.listReadItems(),
    ])
    setSettings(loadedSettings)
    setTopics(loadedTopics)
    setSources(loadedSources)
    setTopicSources(loadedLinks)
    setAdapterStates(loadedStates)
    setFeeds(loadedFeeds)
    setBookmarks(loadedBookmarks)
    setTrackings(loadedTrackings)
    setArticles(loadedArticles)
    setReadItems(loadedReads)
    applyMobileAppearanceToDocument(loadedSettings)
  }, [])

  const reloadSnapshot = useCallback(async () => {
    if (repoRef.current) await loadSnapshot(repoRef.current)
  }, [loadSnapshot])

  useEffect(() => {
    let active = true
    void createMobileRepository().then(async (repo) => {
      if (!active) return
      repoRef.current = repo
      setDriverName(repo.driverName)
      await loadSnapshot(repo)
    })
    return () => {
      active = false
    }
  }, [loadSnapshot])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 2600)
    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    return subscribeMobileSystemDark(settings)
  }, [settings])

  const updateSettings = useCallback(async (patch: Partial<MobileSettings>) => {
    const repo = repoRef.current
    if (!repo) return
    const next = await repo.saveSettings(patch)
    setSettings(next)
    applyMobileAppearanceToDocument(next)
  }, [])

  const handleRefresh = useCallback(async () => {
    const repo = repoRef.current
    if (!repo || syncingRef.current) return
    syncingRef.current = true
    setSyncing(true)
    setSyncProgress({ completed: 0, total: 1, currentLabel: '' })
    try {
      const result = await syncMobileAll(repo, { onProgress: (p) => setSyncProgress(p) })
      await loadSnapshot(repo)
      if (result.failedTasks > 0 && result.succeededTasks === 0) {
        showToast(t('mobile.sync.partialError', { failed: result.failedTasks }))
      } else {
        showToast(
          t('mobile.sync.syncedSummary', {
            sources: result.sourceCount,
            topics: result.topicCount,
          }),
        )
      }
    } catch {
      showToast(t('mobile.sync.partialError', { failed: 1 }))
    } finally {
      syncingRef.current = false
      setSyncing(false)
      setSyncProgress(null)
    }
  }, [loadSnapshot, showToast, t])

  const readKeys = useMemo(() => new Set(readItems.map((r) => r.item_key)), [readItems])

  const actions = useMemo(
    () => ({
      toggleSourceBookmark: async (src: MobileSourceRow, topicId?: string | null) => {
        if (!repoRef.current) return
        await toggleBookmark(repoRef.current, {
          itemKey: src.normalized_url,
          url: src.url,
          title: src.title,
          platform: src.source_label || src.platform,
          topicId,
          excerpt: src.excerpt,
        })
        await reloadSnapshot()
      },
      removeBookmark: async (b: MobileBookmarkRow) => {
        if (!repoRef.current) return
        await toggleBookmark(repoRef.current, {
          itemKey: b.item_key,
          url: b.url,
          title: b.title,
          platform: b.platform,
        })
        await reloadSnapshot()
      },
      toggleTracking: async (topic: MobileTopicRow) => {
        if (!repoRef.current) return
        await toggleTopicTracking(repoRef.current, topic.id, topic.headline)
        await reloadSnapshot()
      },
      removeTracking: async (tr: MobileTopicTrackingRow) => {
        if (!repoRef.current) return
        await toggleTopicTracking(repoRef.current, tr.topic_id, tr.headline)
        await reloadSnapshot()
      },
      togglePin: async (topicId: string) => {
        if (!repoRef.current) return
        await toggleTopicPin(repoRef.current, topicId)
        await reloadSnapshot()
      },
      unpinOffline: async (url: string) => {
        if (!repoRef.current) return
        await toggleOfflinePin(repoRef.current, url)
        await reloadSnapshot()
      },
      unmarkRead: async (itemKey: string) => {
        if (!repoRef.current) return
        await unmarkItemRead(repoRef.current, itemKey)
        await reloadSnapshot()
      },
      markAllRead: async (items: MobileSourceRow[]) => {
        if (!repoRef.current) return
        const repo = repoRef.current
        await Promise.all(items.map((item) => markItemRead(repo, item.normalized_url)))
        await reloadSnapshot()
      },
      upsertFeed: async (feed: MobileFeedRow) => {
        if (!repoRef.current) return
        await repoRef.current.upsertFeed(feed)
        await reloadSnapshot()
      },
      deleteFeed: async (feedId: string) => {
        if (!repoRef.current) return
        const deviceId = await repoRef.current.getOrCreateDeviceId()
        await repoRef.current.deleteFeed(feedId)
        await repoRef.current.recordTombstone({
          entity_kind: 'feed',
          entity_id: feedId,
          deleted_at: new Date().toISOString(),
          device_id: deviceId,
        })
        await reloadSnapshot()
      },
    }),
    [reloadSnapshot],
  )

  return {
    repo: repoRef.current,
    driverName,
    settings,
    topics,
    sources,
    topicSources,
    adapterStates,
    feeds,
    bookmarks,
    trackings,
    articles,
    readItems,
    readKeys,
    syncing,
    syncProgress,
    toast,
    t,
    showToast,
    reloadSnapshot,
    updateSettings,
    handleRefresh,
    actions,
  }
}

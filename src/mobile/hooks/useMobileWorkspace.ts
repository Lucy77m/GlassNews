import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { I18nKey, TranslateVars } from '@/i18n'
import { ensureMobileLocale, translateMobile } from '@/mobile/i18n/mobile-i18n-loader'
import {
  applyMobileAppearanceToDocument,
  subscribeMobileSystemDark,
} from '@/mobile/bootstrap-platform'
import {
  createMobileHighlight,
  deleteMobileHighlight,
  markItemRead,
  markMobileSourcesReadByScope,
  recordAutoRefreshTimestamp,
  runMobileOfflinePack,
  runMobileWebdavSync,
  shouldAutoRefreshOnLaunch,
  shouldRunAutoWebdavSync,
  recordAutoWebdavSyncTimestamp,
  syncAllMobileFeedSyncAccounts,
  syncMobileAll,
  toggleBookmark,
  toggleOfflinePin,
  toggleTopicPin,
  toggleTopicTracking,
  unmarkItemRead,
  updateMobileHighlight,
  type CreateMobileHighlightInput,
  type MobileSyncProgress,
  type OfflinePackProgress,
  type ReadMobileArticleInput,
  type UpdateMobileHighlightInput,
} from '@/mobile/engine'
import {
  getMobileNetworkStatus,
  hideMobileSplashScreen,
  subscribeMobileAppStateChange,
  subscribeMobileNetwork,
  triggerMobileHaptic,
  type MobileNetworkInfo,
} from '@/mobile/native/device-bridge'
import { createMobileVault } from '@/mobile/native/vault-bridge'
import {
  createMobileRepository,
  DEFAULT_MOBILE_SETTINGS,
  type MobileAdapterStateRow,
  type MobileArticleCacheRow,
  type MobileBookmarkRow,
  type MobileFeedRow,
  type MobileHighlightRow,
  type MobileLocalSyncRunRow,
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
  const [repoInstance, setRepoInstance] = useState<MobileRepository | null>(null)
  const syncingRef = useRef(false)
  const autoRefreshCheckedRef = useRef(false)

  const [driverName, setDriverName] = useState('loading')
  const [storageAttempt, setStorageAttempt] = useState(0)
  const retryStorage = useCallback(() => {
    setDriverName('loading')
    setStorageAttempt((attempt) => attempt + 1)
  }, [])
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
  const [highlights, setHighlights] = useState<MobileHighlightRow[]>([])
  const [syncRuns, setSyncRuns] = useState<MobileLocalSyncRunRow[]>([])
  const [syncing, setSyncing] = useState(false)
  const [syncProgress, setSyncProgress] = useState<MobileSyncProgress | null>(null)
  const [offlinePackProgress, setOfflinePackProgress] = useState<OfflinePackProgress | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [networkInfo, setNetworkInfo] = useState<MobileNetworkInfo>(() => ({
    connected: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
    connectionType: typeof navigator === 'undefined' || navigator.onLine !== false ? 'wifi' : 'none',
    isWifi: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
    isCellular: false,
  }))

  const [loadedLocale, setLoadedLocale] = useState<MobileSettings['locale']>('zh-CN')
  useEffect(() => {
    let active = true
    void ensureMobileLocale(settings.locale)
      .then(() => {
        if (active) setLoadedLocale(settings.locale)
      })
      .catch(() => {
        // Locale chunk failures fall back to the bundled zh-CN dictionary.
      })
    return () => {
      active = false
    }
  }, [settings.locale])

  const t = useCallback(
    (key: I18nKey, vars?: TranslateVars) => {
      void loadedLocale
      return translateMobile(settings.locale, key, vars)
    },
    [settings.locale, loadedLocale],
  )

  const showToast = useCallback((message: string) => setToast(message), [])

  const settingsRef = useRef(settings)
  useEffect(() => {
    settingsRef.current = settings
  }, [settings])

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
      loadedHighlights,
      loadedRuns,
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
      repo.listHighlights(),
      repo.listLocalSyncRuns(10),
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
    setHighlights(loadedHighlights)
    setSyncRuns(loadedRuns)
    applyMobileAppearanceToDocument(loadedSettings)
  }, [])

  const reloadSnapshot = useCallback(async () => {
    if (repoRef.current) await loadSnapshot(repoRef.current)
  }, [loadSnapshot])

  useEffect(() => {
    let active = true
    void getMobileNetworkStatus().then((info) => {
      if (active) setNetworkInfo(info)
    })
    const unsubNet = subscribeMobileNetwork((info) => {
      if (active) setNetworkInfo(info)
    })
    return () => {
      active = false
      unsubNet()
    }
  }, [])

  const handleRefresh = useCallback(
    async (silent = false) => {
      const repo = repoRef.current
      if (!repo || syncingRef.current) return
      syncingRef.current = true
      setSyncing(true)
      setSyncProgress({ completed: 0, total: 1, currentLabel: '' })
      try {
        const result = await syncMobileAll(repo, { onProgress: (p) => setSyncProgress(p) })
        await recordAutoRefreshTimestamp(repo)
        await loadSnapshot(repo)
        if (!silent) {
          void triggerMobileHaptic('success', settings.hapticsEnabled)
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
        }
      } catch {
        if (!silent) {
          showToast(t('mobile.sync.partialError', { failed: 1 }))
        }
      } finally {
        syncingRef.current = false
        setSyncing(false)
        setSyncProgress(null)
      }
    },
    [loadSnapshot, settings.hapticsEnabled, showToast, t],
  )

  const refreshRef = useRef(handleRefresh)
  useEffect(() => {
    refreshRef.current = handleRefresh
  }, [handleRefresh])

  useEffect(() => {
    let active = true
    void createMobileRepository().then(async (repo) => {
      if (!active) return
      await loadSnapshot(repo)
      if (!active) return
      repoRef.current = repo
      setRepoInstance(repo)
      setDriverName(repo.driverName)
      void hideMobileSplashScreen()

      if (!autoRefreshCheckedRef.current) {
        autoRefreshCheckedRef.current = true
        const gate = await shouldAutoRefreshOnLaunch(repo).catch(() => null)
        if (active && gate?.shouldRefresh) {
          void refreshRef.current(true)
        }
      }
    }).catch(() => {
      if (!active) return
      repoRef.current = null
      setRepoInstance(null)
      setDriverName('error')
      void hideMobileSplashScreen()
    })
    return () => {
      active = false
    }
  }, [loadSnapshot, storageAttempt])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 2600)
    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    return subscribeMobileSystemDark(settings)
  }, [settings])

  const networkRef = useRef(networkInfo)
  useEffect(() => {
    networkRef.current = networkInfo
  }, [networkInfo])
  const autoWebdavBusyRef = useRef(false)

  const runAutoWebdavSync = useCallback(async () => {
    const repo = repoRef.current
    if (!repo || autoWebdavBusyRef.current) return
    autoWebdavBusyRef.current = true
    try {
      const decision = await shouldRunAutoWebdavSync(repo, { networkInfo: networkRef.current })
      if (!decision.shouldSync) return
      const vault = createMobileVault()
      const res = await runMobileWebdavSync(repo, { vault })
      if (res.ok) await recordAutoWebdavSyncTimestamp(repo)
      await syncAllMobileFeedSyncAccounts(repo, { vault }).catch(() => [])
      await reloadSnapshot()
    } catch {
      // Non-fatal: auto-sync failures must never block reading
    } finally {
      autoWebdavBusyRef.current = false
    }
  }, [reloadSnapshot])

  useEffect(() => {
    if (!settings.webdavAutoSync || !settings.webdavEnabled || !settings.webdavUrl.trim()) return
    const timer = window.setTimeout(() => {
      void runAutoWebdavSync()
    }, 1800)
    return () => window.clearTimeout(timer)
  }, [
    settings.webdavAutoSync,
    settings.webdavEnabled,
    settings.webdavUrl,
    settings.webdavUsername,
    settings.webdavRemotePath,
    runAutoWebdavSync,
  ])

  useEffect(() => {
    return subscribeMobileAppStateChange((isActive) => {
      if (isActive) void runAutoWebdavSync()
    })
  }, [runAutoWebdavSync])

  const updateSettings = useCallback(async (patch: Partial<MobileSettings>) => {
    const repo = repoRef.current
    if (!repo) return
    const next = await repo.saveSettings(patch)
    setSettings(next)
    applyMobileAppearanceToDocument(next)
  }, [])

  const readKeys = useMemo(() => new Set(readItems.map((r) => r.item_key)), [readItems])

  const actions = useMemo(
    () => ({
      toggleSourceBookmark: async (src: MobileSourceRow, topicId?: string | null) => {
        if (!repoRef.current) return
        void triggerMobileHaptic('light', settings.hapticsEnabled)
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
        void triggerMobileHaptic('light', settings.hapticsEnabled)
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
      markRead: async (src: MobileSourceRow) => {
        if (!repoRef.current) return
        void triggerMobileHaptic('light', settings.hapticsEnabled)
        await markItemRead(repoRef.current, src.normalized_url)
        await reloadSnapshot()
      },
      markAllRead: async (items: MobileSourceRow[]) => {
        if (!repoRef.current) return
        const repo = repoRef.current
        await Promise.all(items.map((item) => markItemRead(repo, item.normalized_url)))
        await reloadSnapshot()
      },
      markReadByScope: async (scope: 'older-24h' | 'all') => {
        if (!repoRef.current) return
        const count = await markMobileSourcesReadByScope(repoRef.current, scope)
        await reloadSnapshot()
        showToast(t('mobile.a2.hot.markedCount', { count }))
      },
      upsertFeed: async (feed: MobileFeedRow) => {
        if (!repoRef.current) return
        await repoRef.current.upsertFeed(feed)
        await reloadSnapshot()
      },
      toggleSourcePack: async (packId: string, requiresGlobal: boolean) => {
        if (!repoRef.current) return
        const current = settingsRef.current
        const exists = current.enabledSourcePacks.includes(packId)
        const next = exists
          ? current.enabledSourcePacks.filter((id) => id !== packId)
          : [...current.enabledSourcePacks, packId]
        await updateSettings({ enabledSourcePacks: next })
        if (!exists) {
          showToast(
            requiresGlobal && current.networkMode !== 'global'
              ? t('mobile.channels.packGlobalNeedHint')
              : t('mobile.channels.packEnabledHint'),
          )
        }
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
      createHighlight: async (input: CreateMobileHighlightInput) => {
        if (!repoRef.current) return null
        const row = await createMobileHighlight(repoRef.current, input)
        void triggerMobileHaptic('light', settings.hapticsEnabled)
        await reloadSnapshot()
        return row
      },
      updateHighlight: async (id: string, patch: UpdateMobileHighlightInput) => {
        if (!repoRef.current) return null
        const row = await updateMobileHighlight(repoRef.current, id, patch)
        await reloadSnapshot()
        return row
      },
      deleteHighlight: async (id: string) => {
        if (!repoRef.current) return false
        const removed = await deleteMobileHighlight(repoRef.current, id)
        await reloadSnapshot()
        return removed
      },
      runOfflinePack: async (items: ReadMobileArticleInput[]) => {
        if (!repoRef.current || offlinePackProgress) return
        if (items.length === 0) return
        setOfflinePackProgress({
          completed: 0,
          total: items.length,
          cached: 0,
          skippedCached: 0,
          loginWall: 0,
          failed: 0,
          currentTitle: items[0]?.title ?? '',
        })
        try {
          const res = await runMobileOfflinePack(repoRef.current, items, {
            onProgress: (p) => setOfflinePackProgress(p),
          })
          await reloadSnapshot()
          void triggerMobileHaptic('success', settings.hapticsEnabled)
          showToast(
            t('mobile.a2.hot.offlinePackDone', {
              cached: res.cached,
              skipped: res.skippedCached,
            }),
          )
        } finally {
          setOfflinePackProgress(null)
        }
      },
    }),
    [offlinePackProgress, reloadSnapshot, settings.hapticsEnabled, showToast, t],
  )

  return {
    repo: repoInstance,
    driverName,
    retryStorage,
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
    highlights,
    syncRuns,
    readKeys,
    networkInfo,
    syncing,
    syncProgress,
    offlinePackProgress,
    toast,
    t,
    showToast,
    reloadSnapshot,
    updateSettings,
    handleRefresh,
    actions,
  }
}

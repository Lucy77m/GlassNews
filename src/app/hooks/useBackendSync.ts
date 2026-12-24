import { welcomeProgress } from '@/lib/welcome-progress'
import type { FeedSubscription } from '@/contracts/backend'
import { type ChannelEntry } from '@/lib/channel-directory'
import { useCallback, useEffect, useRef, useState } from 'react'
import { showToast } from '@/lib/toast-store'
import type { BackendSyncStatus, BackendSyncProgress, SourceAdapterStatus } from '@/contracts/backend'
import type { NetworkMode, Platform, TopicCluster } from '@/contracts/glassnews'
import { hydrateTranslationStore } from '@/lib/translation-store'
import { type ViewId } from '@/lib/workspace-filters'
import { hydrateWorkspaceStore } from '@/lib/workspace-store'
import { applyKeywordFilterToClustersClient } from '@/lib/workspace-filters'
import { getPlatformAdapter } from '@/platform'
import { buildSyncAllOptionsFromSettings } from '@/contracts/sync-options'
import { updateSettings, useDesktopSettings } from '@/settings/store'
import { useI18n } from '@/i18n/useI18n'
import { watchFirstLocalPage } from './first-local-page'

export type EnsureClusterStatus = 'added' | 'already' | 'filtered' | 'missing'
type SyncRun = {
  intent: 'manual-refresh' | 'automatic' | 'network-mode-change'
  silent?: boolean
  networkModeOverride?: NetworkMode
  coldStart?: AbortSignal
}

function enabledUrls(sources:DesktopSettings['sources']){
  const disabled=new Set(sources.disabledCustomRssUrls)
  return sources.customRssUrls.filter(url=>url && !disabled.has(url))
}
function computeLatestSyncTimestamp(statuses: SourceAdapterStatus[]): string | null {
  let latestMs = 0
  let latestIso: string | null = null
  for (const item of statuses) {
    const ts = item.lastSuccessAt ?? (!item.lastError ? item.lastSyncedAt : undefined)
    if (!ts) continue
    const parsed = Date.parse(ts)
    if (Number.isFinite(parsed) && parsed > latestMs) {
      latestMs = parsed
      latestIso = ts
    }
  }
  return latestIso
}
type DesktopSettings = ReturnType<typeof useDesktopSettings>['settings']

export const BACKEND_CLUSTER_PAGE_SIZE = 200
const BACKEND_CLUSTER_MAX_WINDOW = 1000

import { inSafeMode } from '@/platform/stability'
export function useBackendSync({ settings, isCaptureWindow, view }: {
  settings: DesktopSettings
  isCaptureWindow: boolean
  view: ViewId
}) {
  const { t } = useI18n()
  
  const generation = useRef(0)
  const autoSyncedRef = useRef(false)
  const backendRefreshInFlightRef = useRef(false)
  const clusterLimitRef = useRef(BACKEND_CLUSTER_PAGE_SIZE)
  const loadedCountRef = useRef(0)
  const loadingMoreClustersRef = useRef(false)
  const clusterIdsRef = useRef(new Set<string>())
  const runSyncRef = useRef<((run: SyncRun) => Promise<void>) | null>(null)
  const [hasMoreClusters, setHasMoreClusters] = useState(false)
  const [clustersRevision, setClustersRevision] = useState(0)
  const [directoryFeeds, setDirectoryFeeds] = useState<FeedSubscription[]>([])
  const [syncingChannelKey, setSyncingChannelKey] = useState<string | null>(null)
  const [backendClusters, setBackendClusters] = useState<TopicCluster[]>([])
  const [backendSyncStatuses, setBackendSyncStatuses] = useState<BackendSyncStatus[]>([])
  const [adapterStatuses, setAdapterStatuses] = useState<SourceAdapterStatus[]>([])
  const [backendSyncing, setBackendSyncing] = useState(false)
  const [syncProgress, setSyncProgress] = useState<BackendSyncProgress | null>(null)
  const [syncingAdapterId, setSyncingAdapterId] = useState<Platform | null>(null)
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null)
  const commitClusters = useCallback((rows: TopicCluster[]) => {
    clusterIdsRef.current = new Set(rows.map((item) => item.id))
    loadedCountRef.current = rows.length
    setBackendClusters(rows)
    setClustersRevision((value) => value + 1)
  }, [])
  const refreshBackendState = useCallback(
    async (modeOverride?: NetworkMode) => {
      const request = generation.current
      const mode = modeOverride ?? settings.sources.networkMode
      const backend = getPlatformAdapter().backend
      const limit = Math.min(
        BACKEND_CLUSTER_MAX_WINDOW,
        Math.max(BACKEND_CLUSTER_PAGE_SIZE, clusterLimitRef.current),
      )
      const [items, statuses, adapters] = await Promise.all([
        backend.listClusters({ offset: 0, limit }),
        backend.getSyncStatus(),
        backend.listAdapterStatuses(mode),
      ])
      if (request !== generation.current) return {items, adapters}
      clusterLimitRef.current = limit
      setHasMoreClusters(items.length === limit && limit < BACKEND_CLUSTER_MAX_WINDOW)
      commitClusters(items)
      setBackendSyncStatuses(statuses)
      setAdapterStatuses(adapters)
      const latest = computeLatestSyncTimestamp(adapters)
      if (latest) setLastSyncedAt(latest)
      return { items, adapters }
    },
    [commitClusters, settings.sources.networkMode],
  )

  const loadMoreBackendClusters = useCallback(async () => {
    if (loadingMoreClustersRef.current || clusterLimitRef.current >= BACKEND_CLUSTER_MAX_WINDOW) {
      return false
    }
    loadingMoreClustersRef.current = true
    try {
      const previousCount = loadedCountRef.current
      const nextLimit = Math.min(
        BACKEND_CLUSTER_MAX_WINDOW,
        clusterLimitRef.current + BACKEND_CLUSTER_PAGE_SIZE,
      )
      const rows = await getPlatformAdapter().backend.listClusters({ offset: 0, limit: nextLimit })
      clusterLimitRef.current = nextLimit
      commitClusters(rows)
      setHasMoreClusters(rows.length === nextLimit && nextLimit < BACKEND_CLUSTER_MAX_WINDOW)
      return rows.length > previousCount
    } catch {
      return false
    } finally {
      loadingMoreClustersRef.current = false
    }
  }, [commitClusters])

  const ensureBackendCluster = useCallback(async (topicId: string): Promise<EnsureClusterStatus> => {
    if (!topicId) return 'missing'
    try {
      const detail = await getPlatformAdapter().backend.getTopicDetail(topicId)
      const cluster = detail?.cluster ?? null
      if (!cluster) return 'missing'
      if (settings.sources.networkMode !== 'global') {
        const networkVisible = cluster.sources.some(
          (source) => source.networkTier !== 'global' || source.platform === 'manual',
        )
        if (!networkVisible) return 'filtered'
      }
      const { visible } = applyKeywordFilterToClustersClient(
        [cluster],
        settings.sources.mutedKeywords,
        settings.sources.boostKeywords,
      )
      if (!visible.some((item) => item.id === cluster.id)) return 'filtered'
      if (clusterIdsRef.current.has(cluster.id)) return 'already'
      clusterIdsRef.current.add(cluster.id)
      setBackendClusters((current) =>
        current.some((item) => item.id === cluster.id) ? current : [...current, cluster],
      )
      setClustersRevision((value) => value + 1)
      return 'added'
    } catch {
      return 'missing'
    }
  }, [settings.sources.boostKeywords, settings.sources.mutedKeywords, settings.sources.networkMode])

  const runSync = useCallback(
    async (run: SyncRun) => {
      if (backendRefreshInFlightRef.current && !run.networkModeOverride) return
      const request = ++generation.current
      backendRefreshInFlightRef.current = true
      setBackendSyncing(true)
      const targetMode = run.networkModeOverride ?? settings.sources.networkMode
      const platform = getPlatformAdapter()
      const initialIds = clusterIdsRef.current
      const stopPreview = run.coldStart && platform.runtime === 'electron'
        ? watchFirstLocalPage(run.coldStart,
          () => request === generation.current && initialIds === clusterIdsRef.current && !initialIds.size
            && !loadingMoreClustersRef.current && clusterLimitRef.current === BACKEND_CLUSTER_PAGE_SIZE,
          () => platform.backend.listClusters({ offset: 0, limit: 32 }), commitClusters)
        : undefined
      try {
        const result = await platform.backend.syncAll({
          ...buildSyncAllOptionsFromSettings({ sources: { ...settings.sources, networkMode: targetMode } }),
          bypassCooldown: run.intent === 'manual-refresh',
        })
        stopPreview?.()
        if (request !== generation.current) return
        await refreshBackendState(targetMode)
        if (request !== generation.current) return
        const rows = [...result.adapterResults,...result.feedResults]
        const ok = rows.filter(r=>r.ok).length
        const skipped = rows.filter(r=>r.skipped).length
        const failed = rows.length-ok-skipped
        if (ok) setLastSyncedAt(result.syncedAt)
        if (!run.silent) showToast(!rows.length ? t('common.theSourceIsNotEnabled')
          : skipped === rows.length ? t('common.allSourcesAreCoolingDown')
          : !ok ? t('common.refreshFailedRetainTheLast')
          : t('common.successFailedSuspendedAddedUpdated', { ok, failed, skipped, totalImported: result.totalImported, v4: rows.reduce((sum,r)=>sum+r.updated,0), length: rows.filter(r=>r.notModified).length, v6: failed ? t('common.seeSourceSettingsForDetails') : '' }), ok ? (failed ? 'warning' : 'success') : rows.length && skipped !== rows.length ? 'error' : 'warning')
      } catch (error) {
        if (!run.silent) {
          showToast(error instanceof Error ? error.message : t('common.hotspotSynchronizationFailedPleaseCheck'), 'error')
        }
      } finally {
        stopPreview?.()
        if (request === generation.current) {
          setBackendSyncing(false)
          setSyncProgress(null)
          backendRefreshInFlightRef.current = false
        }
      }
    },
    [
      commitClusters,
      refreshBackendState,
      settings.sources,
      t,
    ],
  )

  // Public buttons, toolbar and hotkeys call this action; automatic work never does.
  const syncAllSources = useCallback(() => runSync({ intent: 'manual-refresh' }), [runSync])

  const handleSwitchNetworkMode = useCallback(
    (nextMode: NetworkMode) => {
      if (nextMode === settings.sources.networkMode) return
      welcomeProgress.navigate()
      updateSettings((s) => ({
        ...s,
        sources: { ...s.sources, networkMode: nextMode },
      }))
      if (nextMode === 'global') {
        showToast(t('common.hasSwitchedToGlobalAll'), 'info')
        void runSync({ intent: 'network-mode-change', networkModeOverride: 'global' })
      } else {
        showToast(t('common.switchedBackToPureDomestic'), 'success')
        void runSync({ intent: 'network-mode-change', networkModeOverride: 'cn-direct' })
      }
    },
    [settings.sources.networkMode, runSync, t],
  )

  const syncSingleAdapter = useCallback(
    async (adapterId: Platform) => {
      if (syncingAdapterId || backendRefreshInFlightRef.current) return
      setSyncingAdapterId(adapterId)
      try {
        const res = await getPlatformAdapter().backend.syncAdapter(adapterId)
        await refreshBackendState()
        if (res.ok) setLastSyncedAt(new Date().toISOString())
        if (res.ok) {
          showToast(t('common.hotspotItemsHaveBeenRefreshed', { itemCount: res.itemCount }), 'success')
        } else {
          showToast(res.error ? t('common.refreshFailed', { error: res.error }) : t('common.theSourceIsTemporarilyUnreachable'), 'error')
        }
      } catch (error) {
        showToast(error instanceof Error ? error.message : t('common.singleSourceRefreshFailed'), 'error')
      } finally {
        setSyncingAdapterId(null)
      }
    },
    [refreshBackendState, syncingAdapterId, t],
  )

  const refreshChannel = useCallback(async (entry: ChannelEntry) => {
    if (syncingChannelKey || backendRefreshInFlightRef.current) return
    if (!entry.feedUrl) {
      await syncSingleAdapter(entry.id)
      return
    }
    setSyncingChannelKey(entry.key)
    try {
      const [result] = await getPlatformAdapter().backend.syncFeeds([entry.feedUrl], entry.kind === 'media' ? {
        sourceLabel: entry.media ?? entry.label,
        category: entry.category,
        networkTier: entry.region === 'global' ? 'global' : 'cn-direct',
      } : undefined)
      await refreshBackendState()
      if (result?.ok) setLastSyncedAt(new Date().toISOString())
      showToast(result?.ok
        ? t('common.itemsHaveBeenRefreshed', { label: entry.label, imported: result.imported })
        : t('common.failedToRefresh', { label: entry.label, v1: result?.error ?? t('common.theSourceIsTemporarilyUnreachable2') }), result?.ok ? 'success' : 'error')
    } catch (error) {
      showToast(error instanceof Error ? error.message : t('common.failedToRefresh2', { label: entry.label }), 'error')
    } finally {
      setSyncingChannelKey(null)
    }
  }, [refreshBackendState, syncSingleAdapter, syncingChannelKey, t])

  const syncFolderFeeds = useCallback(async (feedUrls: string[], label?: string) => {
    const urls = Array.from(new Set(feedUrls.filter((url) => /^https?:\/\//i.test(url))))
    const name = label ?? `${urls.length}`
    if (urls.length === 0) return { ok: false, imported: 0, failed: 0 }
    if (backendRefreshInFlightRef.current) return { ok: false, imported: 0, failed: 0 }
    backendRefreshInFlightRef.current = true
    setBackendSyncing(true)
    try {
      const results = await getPlatformAdapter().backend.syncFeeds(urls)
      await refreshBackendState()
      const imported = results.reduce((sum, item) => sum + item.imported, 0)
      const failedList = results.filter((item) => !item.ok)
      const failed = failedList.length
      if (results.some((item) => item.ok)) setLastSyncedAt(new Date().toISOString())
      if (results.length > 0 && failed === 0) {
        showToast(t('r22.newsstand.folderSynced', { name, count: urls.length }), 'success')
      } else {
        const error = failedList[0]?.error ?? t('common.theSourceIsTemporarilyUnreachable')
        showToast(t('r22.newsstand.folderSyncFailed', { name, error }), 'error')
      }
      return { ok: results.length > 0 && failed === 0, imported, failed }
    } catch (error) {
      showToast(t('r22.newsstand.folderSyncFailed', {
        name,
        error: error instanceof Error ? error.message : String(error),
      }), 'error')
      return { ok: false, imported: 0, failed: urls.length }
    } finally {
      setBackendSyncing(false)
      backendRefreshInFlightRef.current = false
    }
  }, [refreshBackendState, t])

  const syncConfiguredFeeds = useCallback(async () => {
    const urls = enabledUrls(settings.sources)
    if (!urls.length) {
      showToast(t('common.pleaseAddRssAtomSubscription'), 'warning')
      return
    }
    if (backendRefreshInFlightRef.current) return
    backendRefreshInFlightRef.current = true
    setBackendSyncing(true)
    try {
      const results = await getPlatformAdapter().backend.syncFeeds(urls)
      await refreshBackendState()
      const imported = results.reduce((sum, item) => sum + item.imported, 0)
      const failed = results.filter((item) => !item.ok).length
      showToast(
        failed
          ? t('common.rssImportItemsSubscriptionsSynchronization', { imported, failed })
          : t('common.rssHasSyncedRealTime', { imported }), failed ? 'warning' : 'success',
      )
    } catch (error) {
      showToast(error instanceof Error ? error.message : t('common.subscriptionSynchronizationFailedPleaseTry'), 'error')
    } finally {
      setBackendSyncing(false)
      backendRefreshInFlightRef.current = false
    }
  }, [refreshBackendState, settings.sources, t])

  useEffect(() => {
    runSyncRef.current = runSync
  }, [runSync])

  useEffect(() => {
    void hydrateWorkspaceStore([], [])
    void hydrateTranslationStore()
    let active = true
    const coldStart = new AbortController()
    const backend = getPlatformAdapter().backend
    const request = generation.current
    void backend.listClusters({ offset: 0, limit: BACKEND_CLUSTER_PAGE_SIZE }).then((first) => {
      if (!active || request !== generation.current) return
      clusterLimitRef.current = BACKEND_CLUSTER_PAGE_SIZE
      commitClusters(first)
      setHasMoreClusters(
        first.length === BACKEND_CLUSTER_PAGE_SIZE && BACKEND_CLUSTER_PAGE_SIZE < BACKEND_CLUSTER_MAX_WINDOW,
      )
      return Promise.all([
        backend.getSyncStatus(),
        backend.listAdapterStatuses(settings.sources.networkMode),
      ]).then(([statuses, adapters]) => {
        if (!active || request !== generation.current) return
        setBackendSyncStatuses(statuses)
        setAdapterStatuses(adapters)
        setLastSyncedAt(computeLatestSyncTimestamp(adapters))

        if (!inSafeMode && first.length === 0 && !isCaptureWindow && !autoSyncedRef.current) {
          autoSyncedRef.current = true
          void runSyncRef.current?.({ intent: 'automatic', silent: true, coldStart: coldStart.signal })
        }
      })
    }).catch(() => {
      if (active) showToast(t('common.theLocalSourceDatabaseFailed'), 'error')
    })
    return () => {
      active = false
      coldStart.abort()
    }
  }, [commitClusters, isCaptureWindow, settings.sources.networkMode, t])

  useEffect(() => {
    const adapter = getPlatformAdapter()
    if (isCaptureWindow) return
    if (adapter.runtime === 'electron' && adapter.desktop?.onSyncProgress) {
      return adapter.desktop.onSyncProgress((payload) => {
        if (!payload || typeof payload !== 'object') return
        setSyncProgress(payload as BackendSyncProgress)
      })
    }
    return undefined
  }, [isCaptureWindow])

  useEffect(() => {
    const adapter = getPlatformAdapter()
    if (isCaptureWindow) return
    if (adapter.runtime === 'electron' && adapter.desktop?.onBackgroundSynced) {
      return adapter.desktop.onBackgroundSynced((payload) => {
        if (payload?.syncedAt) setLastSyncedAt(payload.syncedAt)
        void refreshBackendState()
      })
    }
    const intervalMinutes = settings.sources.refreshIntervalMin
    if (intervalMinutes === 0) return
    const timer = window.setInterval(() => {
      void runSync({ intent: 'automatic', silent: true })
    }, intervalMinutes * 60_000)
    return () => window.clearInterval(timer)
  }, [isCaptureWindow, refreshBackendState, settings.sources.refreshIntervalMin, runSync])

  useEffect(() => {
    if (isCaptureWindow) return
    let active = true
    void getPlatformAdapter().backend.listFeeds().then((rows) => {
      if (active) setDirectoryFeeds(rows)
    }).catch(() => {
      if (active) showToast(t('common.subscriptionReadFailedLastList'), 'error')
    })
    return () => { active = false }
  }, [view, adapterStatuses, isCaptureWindow, t])

  return {
    directoryFeeds, syncingChannelKey, backendClusters, clustersRevision, backendSyncStatuses, adapterStatuses,
    backendSyncing, syncProgress, syncingAdapterId, lastSyncedAt, hasMoreClusters, loadMoreBackendClusters, ensureBackendCluster, refreshBackendState, syncAllSources, handleSwitchNetworkMode, syncSingleAdapter,
    refreshChannel, syncConfiguredFeeds, syncFolderFeeds,
  }
}

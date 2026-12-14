import type { FeedSubscription } from '@/contracts/backend'
import { type ChannelEntry } from '@/lib/channel-directory'
import { useCallback, useEffect, useRef, useState } from 'react'
import { showToast } from '@/lib/toast-store'
import type { BackendChangeRecord, BackendSnapshotRecord, BackendSyncStatus, SourceAdapterStatus } from '@/contracts/backend'
import type { NetworkMode, Platform, TopicCluster } from '@/contracts/glassnews'
import { hydrateTranslationStore } from '@/lib/translation-store'
import { type ViewId } from '@/lib/workspace-filters'
import { hydrateWorkspaceStore } from '@/lib/workspace-store'
import { getPlatformAdapter } from '@/platform'
import { ALL_ADAPTER_CATALOG } from '@/settings/schema'
import { updateSettings, useDesktopSettings } from '@/settings/store'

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

export function useBackendSync({ settings, isCaptureWindow, view }: {
  settings: DesktopSettings
  isCaptureWindow: boolean
  view: ViewId
}) {
  const generation = useRef(0)
  const autoSyncedRef = useRef(false)
  const backendRefreshInFlightRef = useRef(false)
  const [directoryFeeds, setDirectoryFeeds] = useState<FeedSubscription[]>([])
  const [syncingChannelKey, setSyncingChannelKey] = useState<string | null>(null)
  const [backendClusters, setBackendClusters] = useState<TopicCluster[]>([])
  const [backendSyncStatuses, setBackendSyncStatuses] = useState<BackendSyncStatus[]>([])
  const [adapterStatuses, setAdapterStatuses] = useState<SourceAdapterStatus[]>([])
  const [backendSnapshots, setBackendSnapshots] = useState<BackendSnapshotRecord[]>([])
  const [backendChanges, setBackendChanges] = useState<BackendChangeRecord[]>([])
  const [backendSyncing, setBackendSyncing] = useState(false)
  const [syncingAdapterId, setSyncingAdapterId] = useState<Platform | null>(null)
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null)
  const refreshBackendState = useCallback(
    async (modeOverride?: NetworkMode) => {
      const request = generation.current
      const mode = modeOverride ?? settings.sources.networkMode
      const backend = getPlatformAdapter().backend
      const [items, snapshots, changes, statuses, adapters] = await Promise.all([
        backend.listClusters(),
        backend.listSnapshots(),
        backend.listChanges(),
        backend.getSyncStatus(),
        backend.listAdapterStatuses(mode),
      ])
      if (request !== generation.current) return {items, adapters}
      setBackendClusters(items)
      setBackendSnapshots(snapshots)
      setBackendChanges(changes)
      setBackendSyncStatuses(statuses)
      setAdapterStatuses(adapters)
      const latest = computeLatestSyncTimestamp(adapters)
      if (latest) setLastSyncedAt(latest)
      return { items, adapters }
    },
    [settings.sources.networkMode],
  )

  const syncAllSources = useCallback(
    async (options?: { silent?: boolean; networkModeOverride?: NetworkMode }) => {
      if (backendRefreshInFlightRef.current && !options?.networkModeOverride) return
      const request = ++generation.current
      backendRefreshInFlightRef.current = true
      setBackendSyncing(true)
      const targetMode = options?.networkModeOverride ?? settings.sources.networkMode
      try {
        const enabledAdapterIds = ALL_ADAPTER_CATALOG.filter(
          (item) =>
            (targetMode === 'global' || item.networkTier === 'cn-direct') &&
            (settings.sources.enabledAdapters[item.id] ?? item.defaultEnabled),
        ).map((item) => item.id)

        const cnRssFeeds = settings.sources.cnRssPresets
          .filter((preset) => preset.enabled)
          .map((preset) => ({
            url: preset.url,
            label: preset.label,
            category: preset.category,
          }))

        const globalRssFeeds =
          targetMode === 'global'
            ? settings.sources.globalRssPresets
                .filter((preset) => preset.enabled)
                .map((preset) => ({
                  url: preset.url,
                  label: preset.label,
                  category: preset.category,
                }))
            : []

        const result = await getPlatformAdapter().backend.syncAll({
          networkMode: targetMode,
          enabledAdapterIds,
          cnRssFeeds,
          globalRssFeeds,
          customRssUrls: settings.sources.customRssUrls.filter((url) => url && !settings.sources.disabledCustomRssUrls.includes(url)),
          mutedKeywords: settings.sources.mutedKeywords,
          boostKeywords: settings.sources.boostKeywords,
          clusterSensitivity: settings.sources.clusterSensitivity,
        })
        if (request !== generation.current) return
        await refreshBackendState(targetMode)
        if (request !== generation.current) return
        const rows = [...result.adapterResults,...result.feedResults]
        const ok = rows.filter(r=>r.ok).length
        const skipped = rows.filter(r=>r.skipped).length
        const failed = rows.length-ok-skipped
        if (ok) setLastSyncedAt(result.syncedAt)
        if (!options?.silent) showToast(!rows.length ? '没有启用来源，请前往信源设置'
          : skipped === rows.length ? '全部来源冷却中，请稍后重试'
          : !ok ? '刷新失败，保留上次成功内容'
          : `成功 ${ok} · 失败 ${failed} · 暂缓 ${skipped} · 新增 ${result.totalImported} · 更新 ${rows.reduce((sum,r)=>sum+r.updated,0)} · 未变化 ${rows.filter(r=>r.notModified).length}${failed ? '，详见信源设置' : ''}`)
      } catch (error) {
        if (!options?.silent) {
          showToast(error instanceof Error ? error.message : '热点同步失败，请检查网络连接')
        }
      } finally {
        if (request === generation.current) {
          setBackendSyncing(false)
          backendRefreshInFlightRef.current = false
        }
      }
    },
    [
      refreshBackendState,
      settings.sources.boostKeywords,
      settings.sources.clusterSensitivity,
      settings.sources.cnRssPresets,
      settings.sources.customRssUrls,
      settings.sources.disabledCustomRssUrls,
      settings.sources.enabledAdapters,
      settings.sources.globalRssPresets,
      settings.sources.mutedKeywords,
      settings.sources.networkMode,
    ],
  )

  const handleSwitchNetworkMode = useCallback(
    (nextMode: NetworkMode) => {
      if (nextMode === settings.sources.networkMode) return
      updateSettings((s) => ({
        ...s,
        sources: { ...s.sources, networkMode: nextMode },
      }))
      if (nextMode === 'global') {
        showToast('已切换至全球全源模式，正在同步海外公开源…')
        void syncAllSources({ networkModeOverride: 'global' })
      } else {
        showToast('已切回纯国内直连模式')
        void syncAllSources({ networkModeOverride:'cn-direct' })
      }
    },
    [refreshBackendState, settings.sources.networkMode, syncAllSources],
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
          showToast(`已刷新 ${res.itemCount} 条热点条目`)
        } else {
          showToast(res.error ? `刷新失败：${res.error}` : '该信源暂时不可达')
        }
      } catch (error) {
        showToast(error instanceof Error ? error.message : '单源刷新失败')
      } finally {
        setSyncingAdapterId(null)
      }
    },
    [refreshBackendState, syncingAdapterId],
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
        ? `已刷新「${entry.label}」${result.imported} 条`
        : `「${entry.label}」刷新失败：${result?.error ?? '源暂时不可达'}`)
    } catch (error) {
      showToast(error instanceof Error ? error.message : `「${entry.label}」刷新失败`)
    } finally {
      setSyncingChannelKey(null)
    }
  }, [refreshBackendState, syncSingleAdapter, syncingChannelKey])

  const syncConfiguredFeeds = useCallback(async () => {
    const urls = settings.sources.customRssUrls.filter((url) => url && !settings.sources.disabledCustomRssUrls.includes(url))
    if (!urls.length) {
      showToast('请先添加 RSS / Atom 订阅地址')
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
          ? `RSS 导入 ${imported} 条，${failed} 个订阅同步失败`
          : `RSS 已同步 ${imported} 条实时资讯`,
      )
    } catch (error) {
      showToast(error instanceof Error ? error.message : '订阅同步失败，请重试')
    } finally {
      setBackendSyncing(false)
      backendRefreshInFlightRef.current = false
    }
  }, [refreshBackendState, settings.sources.customRssUrls, settings.sources.disabledCustomRssUrls])

  useEffect(() => {
    void hydrateWorkspaceStore([], [])
    void hydrateTranslationStore()
    let active = true
    const backend = getPlatformAdapter().backend
    const request = generation.current
    void backend.listClusters({offset:0,limit:200}).then(async first=>{
      if (!active || request!==generation.current) return
      setBackendClusters(first)
      const all = [...first]
      while (all.length && all.length%200===0) {
        const rows=await backend.listClusters({offset:all.length,limit:200})
        if (!active || request!==generation.current) return
        if (!rows.length) break
        all.push(...rows)
      }
      return Promise.all([
      all,
      backend.listSnapshots(),
      backend.listChanges(),
      backend.getSyncStatus(),
      backend.listAdapterStatuses(settings.sources.networkMode),
    ])
      .then(([items, snapshots, changes, statuses, adapters]) => {
        if (!active || request!==generation.current) return
        setBackendClusters(items)
        setBackendSnapshots(snapshots)
        setBackendChanges(changes)
        setBackendSyncStatuses(statuses)
        setAdapterStatuses(adapters)
        setLastSyncedAt(computeLatestSyncTimestamp(adapters))

        if (items.length === 0 && !isCaptureWindow && !autoSyncedRef.current) {
          autoSyncedRef.current = true
          void syncAllSources({ silent: true })
        }
      })
    }).catch(() => {
        if (active) showToast('本地信源数据库载入失败，请稍后重试')
      })
    return () => {
      active = false
    }
  }, [isCaptureWindow, settings.sources.networkMode, syncAllSources])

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
      void syncAllSources({ silent: true })
    }, intervalMinutes * 60_000)
    return () => window.clearInterval(timer)
  }, [isCaptureWindow, refreshBackendState, settings.sources.refreshIntervalMin, syncAllSources])

  useEffect(() => {
    if (view !== 'channels') return
    let active = true
    void getPlatformAdapter().backend.listFeeds().then((rows) => {
      if (active) setDirectoryFeeds(rows)
    }).catch(() => {
      if (active) showToast('订阅读取失败，保留上次列表')
    })
    return () => { active = false }
  }, [view, adapterStatuses])

  return {
    directoryFeeds, syncingChannelKey, backendClusters, backendSyncStatuses, adapterStatuses, backendSnapshots, backendChanges,
    backendSyncing, syncingAdapterId, lastSyncedAt, refreshBackendState, syncAllSources, handleSwitchNetworkMode, syncSingleAdapter,
    refreshChannel, syncConfiguredFeeds,
  }
}

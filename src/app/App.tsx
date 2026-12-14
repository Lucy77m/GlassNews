import type { FeedSubscription } from '@/contracts/backend'
import { ChannelDirectory } from '@/components/shell/ChannelDirectory'
import { ContextTabs } from '@/components/shell/ContextTabs'
import { customCategoryKey } from '@/lib/category-preferences'
import { buildCustomTopicIndex, matchCustomTopic } from '@/lib/custom-topic-matcher'
import { CustomTopicPopover } from '@/components/modals/CustomTopicPopover'
import type { CustomTopicRule } from '@/settings/schema'
import {
  buildChannelDirectory,
  reorderPinnedChannels,
  seedPinnedChannels,
  togglePinnedChannel,
  type ChannelDirectoryModel,
  type ChannelEntry,
  type NewsstandFilter,
} from '@/lib/channel-directory'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ContentState } from '@/components/common/ContentState'
import { EditorialButton } from '@/components/common/EditorialButton'
import { ErrorBoundary } from '@/components/common/ErrorBoundary'
import { ChangeLogDrawer } from '@/components/drawers/ChangeLogDrawer'
import { ContrastDrawer } from '@/components/drawers/ContrastDrawer'
import { InterviewDrawer } from '@/components/drawers/InterviewDrawer'
import { ToastViewport } from '@/components/common/ToastViewport'
import { DailyBriefingModal } from '@/components/briefing/DailyBriefingModal'
import { showToast } from '@/lib/toast-store'
import { useAlertsState } from '@/lib/use-alerts'
import { useReadState } from '@/lib/use-read-state'
import { CommandPaletteModal } from '@/components/modals/CommandPaletteModal'
import { ExportPreviewModal } from '@/components/modals/ExportPreviewModal'
import { HelpGlossaryModal } from '@/components/modals/HelpGlossaryModal'
import {
  CaptureWindowView,
  QuickCaptureModal,
  type CaptureSubmitPayload,
} from '@/components/modals/QuickCaptureModal'
import { SettingsOverlay } from '@/components/settings/SettingsOverlay'
import { AppShell } from '@/components/shell/AppShell'
import type {
  BackendChangeRecord,
  BackendDebateResult,
  BackendDebateRun,
  BackendSnapshotRecord,
  BackendSyncStatus,
  SourceAdapterStatus,
} from '@/contracts/backend'
import type {
  DebateSession,
  NetworkMode,
  Platform,
  PredictionCapsule,
  SourceItem,
  SwarmCohortSnapshot,
  TopicCluster,
} from '@/contracts/glassnews'
import type {
  TopicChange,
  TopicSnapshot,
  TopicTracking,
  TopicTrackingStatus,
} from '@/contracts/workspace'
import { debateSessionFromResult, debateSessionFromRun } from '@/lib/debate-session'
import { probeLiquidGlass, type LiquidGlassProbe } from '@/lib/liquid-glass-probe'
import { formatLocalDateKey, isReminderMuted } from '@/lib/review-queue'
import { hydrateTranslationStore, translateUnits, useTranslationCacheRevision } from '@/lib/translation-store'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import {
  captureMaterialToWorkspace,
  markAllTopicChangesRead,
  markSavedArticleRead,
  markSingleChangeRead,
  resumeWorkspaceCapsule,
  saveManualTopicSnapshot,
  setTopicTrackingStatus,
  snoozeWorkspaceCapsule,
  toggleSavedArticle,
  toggleTopicPinnedState,
  updateSavedArticleMeta,
} from '@/lib/workspace-actions'
import { useHighlightsCount } from '@/lib/use-article-highlights'
import {
  applyCapsuleVerification,
  applyKeywordFilterToClustersClient,
  CATEGORY_LABELS,
  filterCapsulesByCategory,
  filterClustersByCategory,
  normalizeCategoryFilter,
  normalizeViewId,
  resolveClusterCategory,
  type AiDeskTab,
  type CategoryFilter,
  type ActiveCategoryKey,
  isCustomCategoryKey,
  type VerificationPayload,
  type ViewId,
} from '@/lib/workspace-filters'
import {
  getDueReviewCapsules,
  getEffectiveClusters,
  getEffectiveTracking,
  getTotalUnreadWatchingChanges,
  getUnreadChangeCountForTopic,
  hydrateWorkspaceStore,
  resetWorkspaceStore,
  retryWorkspaceSave,
  updateWorkspace,
  useWorkspace,
} from '@/lib/workspace-store'
import { getPlatformAdapter } from '@/platform'
import { formatAcceleratorForDisplay, matchesAcceleratorEvent } from '@/settings/defaults'
import { ALL_ADAPTER_CATALOG, SETTINGS_SECTIONS, type SettingsSectionId } from '@/settings/schema'
import { retrySettingsSave, updateSessionMemory, updateSettings, useDesktopSettings, useSettingsSaveStatus } from '@/settings/store'
import { getPaperTheme, type PaperThemeId } from '@/styles/palette'
import { AiDeskView } from '@/views/ai-desk/AiDeskView'
import { ChannelsView } from '@/views/channels/ChannelsView'
import { GitHubView } from '@/views/github/GitHubView'
import { GitHubSidebarNav } from '@/views/github/GitHubSidebarNav'
import type { LedgerQueueFilter } from '@/views/ledger/LedgerView'
import { PulseView } from '@/views/pulse/PulseView'
import { WatchlistView } from '@/views/watchlist/WatchlistView'

export type { ToastPayload } from '@/lib/toast-store'

function PersistenceAlert({ workspaceError }: { workspaceError?: string }) {
  const { saveStatus, saveError } = useSettingsSaveStatus()
  if (!workspaceError && saveStatus !== 'error') return null
  return (
    <div role="alert" className="gn-persistence-alert">
      <span>{workspaceError || saveError || '本地保存失败，当前修改仍保留在会话中。'}</span>
      <button type="button" onClick={() => {
        retryWorkspaceSave()
        retrySettingsSave()
      }}>重试保存</button>
    </div>
  )
}

type DrawerState =
  | { kind: 'contrast'; clusterId: string }
  | { kind: 'changelog'; clusterId: string }
  | {
      kind: 'interview'
      clusterId: string
      cohort: SwarmCohortSnapshot['cohorts'][number]
      stepHour: number
      activeVariables: string[]
    }
  | null

function resolveInitialView(s: ReturnType<typeof useDesktopSettings>['settings']): ViewId {
  const next = s.appearance.startupView === 'last'
    ? normalizeViewId(s.sessionMemory.lastView)
    : 'realtime'
  return next === 'github' && !getPlatformAdapter().desktop?.github ? 'realtime' : next
}

function resolveInitialCategory(s: ReturnType<typeof useDesktopSettings>['settings']): ActiveCategoryKey {
  if (s.reading.defaultDomain === 'last' && s.sessionMemory.lastCustomTopicId) {
    return customCategoryKey(s.sessionMemory.lastCustomTopicId)
  }
  return s.reading.defaultDomain === 'last'
    ? normalizeCategoryFilter(s.sessionMemory.lastDomain)
    : normalizeCategoryFilter(s.reading.defaultDomain)
}

function resolveInitialCollapsed(s: ReturnType<typeof useDesktopSettings>['settings']): boolean {
  if (s.appearance.sidebarDefault === 'collapsed') return true
  if (s.appearance.sidebarDefault === 'remember') return s.sessionMemory.lastSidebarCollapsed
  return false
}

function resolveInitialRightRailCollapsed(s: ReturnType<typeof useDesktopSettings>['settings']): boolean {
  if (s.appearance.rightRailDefault === 'collapsed') return true
  if (s.appearance.rightRailDefault === 'remember') return s.sessionMemory.lastRightRailCollapsed
  return false
}

function computeLatestSyncTimestamp(statuses: SourceAdapterStatus[]): string | null {
  let latestMs = 0
  let latestIso: string | null = null
  for (const item of statuses) {
    const ts = item.lastSuccessAt ?? item.lastSyncedAt
    if (!ts) continue
    const parsed = Date.parse(ts)
    if (Number.isFinite(parsed) && parsed > latestMs) {
      latestMs = parsed
      latestIso = ts
    }
  }
  return latestIso
}

export default function App() {
  const isCaptureWindow =
    window.location.hash === '#capture' || window.location.hash === '#/capture'
  const readState = useReadState()
  const {
    settings,
    hydrated,
    storageBackend,
    credentials,
    shortcutStatus,
  } = useDesktopSettings()
  const { workspace, hydrated: workspaceHydrated, persistence } = useWorkspace()

  const userInteractedRef = useRef(false)
  const appliedHydratedDefaultsRef = useRef(false)
  const startupNotifiedRef = useRef(false)
  const autoSyncedRef = useRef(false)
  const backendRefreshInFlightRef = useRef(false)
  const focusSnapshotRef = useRef<{ sidebar: boolean; rightRail: boolean } | null>(null)

  const [view, setView] = useState<ViewId>(() => resolveInitialView(settings))
  const [githubLanguage, setGitHubLanguage] = useState('')
  const [githubTopic, setGitHubTopic] = useState('')
  const [aiDeskTab, setAiDeskTab] = useState<AiDeskTab>('debate')
  const [watchTab, setWatchTab] = useState<'topics' | 'saved' | 'highlights'>('topics')
  const highlightsCount = useHighlightsCount()
  const [directoryFeeds, setDirectoryFeeds] = useState<FeedSubscription[]>([])
  const [utilityMenuOpen, setUtilityMenuOpen] = useState(false)
  const [channelTarget, setChannelTarget] = useState<{
    channelKey?: string
    platform?: Platform
    sourceLabel?: string
    sourceUrl?: string
  } | null>(null)
  /** 平台与频道双态：会话内保留上次停留态；首次进入为报摊总览。 */
  const [channelMode, setChannelMode] = useState<'overview' | 'reader'>('overview')
  const [newsstandFilter, setNewsstandFilter] = useState<NewsstandFilter>('pinned')
  const [syncingChannelKey, setSyncingChannelKey] = useState<string | null>(null)
  const [selectedCategory, setDomainFilter] = useState<ActiveCategoryKey>(() =>
    resolveInitialCategory(settings),
  )
  const [topicEditor, setTopicEditor] = useState<{ scope: CustomTopicRule['scope']; rule?: CustomTopicRule } | null>(null)
  const [categoryMenuOpen, setCategoryMenuOpen] = useState(false)
  const customTopics = settings.navigation.customTopics
  const activeCustomTopic = customTopics.find((rule) => rule.promotedToSidebar && customCategoryKey(rule.id) === selectedCategory)
  const domainFilter = isCustomCategoryKey(selectedCategory) && !activeCustomTopic ? 'all' : selectedCategory
  useEffect(() => {
    if (selectedCategory !== domainFilter) {
      setDomainFilter('all')
      updateSessionMemory({ lastCustomTopicId: undefined, lastDomain: 'all' })
    }
  }, [selectedCategory, domainFilter])

  useEffect(() => { setCategoryMenuOpen(false) }, [view, selectedCategory])
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() =>
    resolveInitialCollapsed(settings),
  )
  const [rightRailCollapsed, setRightRailCollapsed] = useState(() =>
    resolveInitialRightRailCollapsed(settings),
  )
  const [focusMode, setFocusMode] = useState(false)
  const [settingsRailCollapsed, setSettingsRailCollapsed] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId>('appearance')
  const [selectedClusterId, setSelectedClusterId] = useState('')
  const [drawer, setDrawer] = useState<DrawerState>(null)
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false)
  const [quickCaptureOpen, setQuickCaptureOpen] = useState(isCaptureWindow)
  const [exportOpen, setExportOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [briefingOpen, setBriefingOpen] = useState(false)
  const { alerts, dismissAlert, clearAlerts } = useAlertsState(showToast)
  const [probe, setProbe] = useState<LiquidGlassProbe | null>(null)
  const [ledgerQueueFilter, setLedgerQueueFilter] = useState<LedgerQueueFilter>('all')
  const [ledgerQueueToken, setLedgerQueueToken] = useState(0)
  const [backendClusters, setBackendClusters] = useState<TopicCluster[]>([])
  const [backendSyncStatuses, setBackendSyncStatuses] = useState<BackendSyncStatus[]>([])
  const [adapterStatuses, setAdapterStatuses] = useState<SourceAdapterStatus[]>([])
  const [backendSnapshots, setBackendSnapshots] = useState<BackendSnapshotRecord[]>([])
  const [backendChanges, setBackendChanges] = useState<BackendChangeRecord[]>([])
  const [backendSyncing, setBackendSyncing] = useState(false)
  const [syncingAdapterId, setSyncingAdapterId] = useState<Platform | null>(null)
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null)
  const [backendDebates, setBackendDebates] = useState<Record<string, DebateSession>>({})
  const [backendDebateRuns, setBackendDebateRuns] = useState<BackendDebateRun[]>([])
  const [debateRunning, setDebateRunning] = useState(false)
  const [debateError, setDebateError] = useState<string | undefined>()
  /** 防重入锁：同一时刻只允许一个研判请求在飞。 */
  const debateInFlightRef = useRef(false)
  /** 请求序号：切换专题或重新发起时自增，用于丢弃过期响应。 */
  const debateRequestSeqRef = useRef(0)

  const refreshBackendState = useCallback(
    async (modeOverride?: NetworkMode) => {
      const mode = modeOverride ?? settings.sources.networkMode
      const backend = getPlatformAdapter().backend
      const [items, snapshots, changes, statuses, adapters] = await Promise.all([
        backend.listClusters(),
        backend.listSnapshots(),
        backend.listChanges(),
        backend.getSyncStatus(),
        backend.listAdapterStatuses(mode),
      ])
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
      if (backendRefreshInFlightRef.current) return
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
          customRssUrls: settings.sources.customRssUrls.filter(Boolean),
          mutedKeywords: settings.sources.mutedKeywords,
          boostKeywords: settings.sources.boostKeywords,
          clusterSensitivity: settings.sources.clusterSensitivity,
        })
        await refreshBackendState(targetMode)
        setLastSyncedAt(result.syncedAt || new Date().toISOString())

        const totalAdapters = result.adapterResults.length
        const okAdapters = result.adapterResults.filter((item) => item.ok).length
        const totalErrors =
          result.adapterResults.filter((item) => !item.ok).length +
          result.feedResults.filter((item) => !item.ok).length

        if (!options?.silent) {
          if (totalErrors > 0) {
            showToast(
              `已更新 ${result.clusters} 个热点 · ${okAdapters}/${totalAdapters} 个源正常`,
            )
          } else {
            showToast(`已更新 ${result.clusters} 个实时热点`)
          }
        }
      } catch (error) {
        if (!options?.silent) {
          showToast(error instanceof Error ? error.message : '热点同步失败，请检查网络连接')
        }
      } finally {
        setBackendSyncing(false)
        backendRefreshInFlightRef.current = false
      }
    },
    [
      refreshBackendState,
      settings.sources.boostKeywords,
      settings.sources.clusterSensitivity,
      settings.sources.cnRssPresets,
      settings.sources.customRssUrls,
      settings.sources.enabledAdapters,
      settings.sources.globalRssPresets,
      settings.sources.mutedKeywords,
      settings.sources.networkMode,
      showToast,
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
        void refreshBackendState('cn-direct')
      }
    },
    [refreshBackendState, settings.sources.networkMode, showToast, syncAllSources],
  )

  const syncSingleAdapter = useCallback(
    async (adapterId: Platform) => {
      if (syncingAdapterId || backendRefreshInFlightRef.current) return
      setSyncingAdapterId(adapterId)
      try {
        const res = await getPlatformAdapter().backend.syncAdapter(adapterId)
        await refreshBackendState()
        setLastSyncedAt(new Date().toISOString())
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
    [refreshBackendState, showToast, syncingAdapterId],
  )

  const openChannelEntry = useCallback((entry: ChannelEntry, sourceUrl?: string) => {
    userInteractedRef.current = true
    setChannelTarget({ channelKey: entry.key, platform: entry.id, sourceLabel: entry.media, sourceUrl })
    setChannelMode('reader')
  }, [])

  const toggleChannelPin = useCallback((entry: ChannelEntry) => {
    updateSettings((current) => ({
      ...current,
      navigation: togglePinnedChannel(current.navigation, entry.key),
    }))
  }, [])

  const reorderChannelPin = useCallback((key: string, targetKey?: string, edge?: 'before' | 'after') => {
    updateSettings((current) => ({
      ...current,
      navigation: reorderPinnedChannels(current.navigation, key, targetKey, edge),
    }))
  }, [])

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
      setLastSyncedAt(new Date().toISOString())
      showToast(result?.ok
        ? `已刷新「${entry.label}」${result.imported} 条`
        : `「${entry.label}」刷新失败：${result?.error ?? '源暂时不可达'}`)
    } catch (error) {
      showToast(error instanceof Error ? error.message : `「${entry.label}」刷新失败`)
    } finally {
      setSyncingChannelKey(null)
    }
  }, [refreshBackendState, showToast, syncSingleAdapter, syncingChannelKey])

  const syncConfiguredFeeds = useCallback(async () => {
    const urls = settings.sources.customRssUrls.filter(Boolean)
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
  }, [refreshBackendState, settings.sources.customRssUrls, showToast])

  useEffect(() => {
    void hydrateWorkspaceStore([], [])
    void hydrateTranslationStore()
    let active = true
    const backend = getPlatformAdapter().backend
    void Promise.all([
      backend.listClusters(),
      backend.listSnapshots(),
      backend.listChanges(),
      backend.getSyncStatus(),
      backend.listDebateRuns(),
      backend.listAdapterStatuses(settings.sources.networkMode),
    ])
      .then(([items, snapshots, changes, statuses, runs, adapters]) => {
        if (!active) return
        setBackendClusters(items)
        setBackendSnapshots(snapshots)
        setBackendChanges(changes)
        setBackendSyncStatuses(statuses)
        setBackendDebateRuns(runs)
        setAdapterStatuses(adapters)
        setLastSyncedAt(computeLatestSyncTimestamp(adapters))
        const restored: Record<string, DebateSession> = {}
        for (const run of runs) {
          if (!restored[run.topicId]) {
            const session = debateSessionFromRun(run)
            if (session) restored[run.topicId] = session
          }
        }
        setBackendDebates(restored)

        if (items.length === 0 && !isCaptureWindow && !autoSyncedRef.current) {
          autoSyncedRef.current = true
          void syncAllSources({ silent: true })
        }
      })
      .catch(() => {
        if (active) showToast('本地信源数据库载入失败，请稍后重试')
      })
    return () => {
      active = false
    }
  }, [isCaptureWindow, settings.sources.networkMode, showToast, syncAllSources])

  useEffect(() => {
    const adapter = getPlatformAdapter()
    if (isCaptureWindow || !adapter.desktop?.onOpenUpdateCheck) return
    return adapter.desktop.onOpenUpdateCheck(() => {
      setDrawer(null)
      setSettingsSection('diagnostics')
      setSettingsOpen(true)
    })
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
      void syncAllSources({ silent: true })
    }, intervalMinutes * 60_000)
    return () => window.clearInterval(timer)
  }, [isCaptureWindow, refreshBackendState, settings.sources.refreshIntervalMin, syncAllSources])

  useEffect(() => {
    if (!hydrated || appliedHydratedDefaultsRef.current) return
    appliedHydratedDefaultsRef.current = true
    if (userInteractedRef.current) return
    setView(resolveInitialView(settings))
    setDomainFilter(resolveInitialCategory(settings))
    setSidebarCollapsed(resolveInitialCollapsed(settings))
    setRightRailCollapsed(resolveInitialRightRailCollapsed(settings))
  }, [hydrated, settings])

  useEffect(() => {
    if (settingsOpen) {
      setSettingsRailCollapsed(false)
    }
  }, [settingsOpen])

  const visibleSnapshots = useMemo<TopicSnapshot[]>(
    () => [
      ...workspace.snapshots,
      ...backendSnapshots.map((snapshot) => ({ ...snapshot, version: 1 as const })),
    ],
    [backendSnapshots, workspace.snapshots],
  )
  const visibleChanges = useMemo<TopicChange[]>(
    () => [...workspace.changes, ...backendChanges],
    [backendChanges, workspace.changes],
  )

  const effectiveClusters = useMemo(
    () => getEffectiveClusters(workspace, backendClusters),
    [backendClusters, workspace],
  )

  const networkScopedClusters = useMemo(() => {
    if (settings.sources.networkMode === 'global') return effectiveClusters
    return effectiveClusters.flatMap(cluster => {
      const sources = cluster.sources.filter(src => src.networkTier !== 'global' || src.platform === 'manual')
      if (!sources.length) return []
      if (sources.length === cluster.sources.length) return [cluster]
      // Do not auto-translate overseas items from an earlier global session in direct mode.
      const ids = new Set(sources.map(s => s.id))
      const localStances = (stances: TopicCluster['cnStances']) => stances.flatMap(stance => {
        const quotes = stance.representativeQuotes.filter(q => ids.has(q.sourceId))
        return quotes.length ? [{ ...stance, representativeQuotes: quotes, stanceSummary: quotes[0].text }] : []
      })
      return [{ ...cluster, sources, headline: sources[0].title, neutralSummary: sources[0].excerpt,
        cnStances: localStances(cluster.cnStances), enStances: localStances(cluster.enStances),
        temperatureGapScore: 0, temperatureGapLabel: '等待更多中英文信号' }]
    })
  }, [effectiveClusters, settings.sources.networkMode])

  const keywordFiltered = useMemo(
    () =>
      applyKeywordFilterToClustersClient(
        networkScopedClusters,
        settings.sources.mutedKeywords,
        settings.sources.boostKeywords,
      ),
    [networkScopedClusters, settings.sources.boostKeywords, settings.sources.mutedKeywords],
  )

  const shouldIndexTopics = customTopics.length > 0 || Boolean(topicEditor)
  const translationCacheRevision = useTranslationCacheRevision(shouldIndexTopics)
  const customTopicIndex = useMemo(() => shouldIndexTopics ? buildCustomTopicIndex(keywordFiltered.visible, settings) : [],
    [keywordFiltered.visible, settings, shouldIndexTopics, translationCacheRevision])
  const customTopicMatches = useMemo(() => new Map(customTopics.map((rule) => [
    customCategoryKey(rule.id), matchCustomTopic(rule, customTopicIndex),
  ])), [customTopics, customTopicIndex])

  const filteredClusters = useMemo(() => isCustomCategoryKey(domainFilter)
    ? customTopicMatches.get(domainFilter) ?? []
    : filterClustersByCategory(keywordFiltered.visible, domainFilter),
  [customTopicMatches, domainFilter, keywordFiltered.visible])

  const activeCluster = useMemo<TopicCluster | null>(
    () =>
      filteredClusters.find((c) => c.id === selectedClusterId) ??
      filteredClusters[0] ??
      (isCustomCategoryKey(domainFilter) ? null : keywordFiltered.visible[0]) ??
      null,
    [domainFilter, filteredClusters, keywordFiltered.visible, selectedClusterId],
  )

  const activeDebate = activeCluster ? backendDebates[activeCluster.id] : undefined

  const applyBackendDebate = useCallback((result: BackendDebateResult) => {
    const session = debateSessionFromResult(result)
    if (!session || !result.clusterId) return
    setBackendDebates((current) => ({ ...current, [result.clusterId!]: session }))
  }, [])

  /**
   * 按 topicId 增量合并运行历史：只替换该专题的记录再按时间倒序合并，
   * 绝不用单专题查询结果覆盖全局列表（否则切专题后其它专题历史会凭空消失）。
   */
  const mergeBackendDebateRuns = useCallback((topicId: string, runs: BackendDebateRun[]) => {
    setBackendDebateRuns((current) => {
      const others = current.filter((run) => run.topicId !== topicId)
      return [...runs, ...others].sort(
        (a, b) => (Date.parse(b.startedAt) || 0) - (Date.parse(a.startedAt) || 0),
      )
    })
  }, [])

  // 切换专题时立刻作废在飞请求并清空过期错误 / 忙碌态。
  useEffect(() => {
    debateRequestSeqRef.current += 1
    debateInFlightRef.current = false
    setDebateRunning(false)
    setDebateError(undefined)
  }, [activeCluster?.id])

  const runActiveDebate = useCallback(async () => {
    if (debateInFlightRef.current) return
    if (!activeCluster) {
      setDebateError('当前暂无可研判的热点专题')
      return
    }
    const providerSlot = settings.byok.slots.fastDebateModel
    const provider = settings.byok.providers.find((item) => item.id === providerSlot.providerId)
    if (!provider || !provider.enabled) {
      setDebateError('请先在「设置 → 模型配置」启用多方研判模型')
      return
    }
    const clusterId = activeCluster.id
    const seq = debateRequestSeqRef.current + 1
    debateRequestSeqRef.current = seq
    debateInFlightRef.current = true
    const isCurrent = () => debateRequestSeqRef.current === seq

    setDebateError(undefined)
    setDebateRunning(true)
    try {
      const result = await getPlatformAdapter().backend.runDebate({
        clusterId,
        providerId: provider.id,
        baseUrl: provider.baseUrl,
        model: providerSlot.model,
        kind: provider.kind,
        maxRounds: settings.byok.debateMaxRounds,
      })
      if (!isCurrent()) return
      if (!result.ok) {
        setDebateError(result.error ?? '研判请求失败')
      } else {
        applyBackendDebate(result)
      }
      const runs = await getPlatformAdapter().backend.listDebateRuns(clusterId)
      if (isCurrent()) mergeBackendDebateRuns(clusterId, runs)
    } catch (error) {
      if (isCurrent()) {
        setDebateError(error instanceof Error ? error.message : '研判请求失败')
      }
    } finally {
      if (isCurrent()) {
        debateInFlightRef.current = false
        setDebateRunning(false)
      }
    }
  }, [
    activeCluster,
    applyBackendDebate,
    mergeBackendDebateRuns,
    settings.byok.debateMaxRounds,
    settings.byok.providers,
    settings.byok.slots.fastDebateModel,
  ])

  const filteredCapsules = useMemo(
    () => filterCapsulesByCategory(workspace.capsules, keywordFiltered.visible, activeCustomTopic?.scope ?? (isCustomCategoryKey(domainFilter) ? 'all' : domainFilter)),
    [workspace.capsules, keywordFiltered.visible, domainFilter, activeCustomTopic?.scope],
  )

  const effectiveTrackings = useMemo(() => {
    const map: Record<string, TopicTracking> = {}
    for (const item of effectiveClusters) {
      map[item.id] = getEffectiveTracking(workspace, item.id)
    }
    return map
  }, [effectiveClusters, workspace])

  const unreadCountByTopic = useMemo(() => {
    const map: Record<string, number> = {}
    for (const item of effectiveClusters) {
      map[item.id] = getUnreadChangeCountForTopic(workspace, item.id)
    }
    return map
  }, [effectiveClusters, workspace])

  const unreadWatchingCount = useMemo(
    () => getTotalUnreadWatchingChanges(workspace),
    [workspace],
  )

  const savedArticles = workspace.savedArticles ?? []
  const savedUrlSet = useMemo(
    () => new Set(savedArticles.map((item) => item.url)),
    [savedArticles],
  )

  const dueReviewCapsules = useMemo(
    () => getDueReviewCapsules(workspace, settings),
    [settings, workspace],
  )

  const resolveEffectiveCluster = useCallback(
    (id: string) =>
      effectiveClusters.find((item) => item.id === id) ?? activeCluster,
    [effectiveClusters, activeCluster],
  )

  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
  const captureShortcutLabel = formatAcceleratorForDisplay(
    settings.shortcuts.globalCapture,
    isMac,
  )

  const categoryCounts = useMemo<Record<ActiveCategoryKey, number>>(() => {
    const counts: Record<ActiveCategoryKey, number> = {
      all: keywordFiltered.visible.length,
      ai: filterClustersByCategory(keywordFiltered.visible, 'ai').length,
      hot: 0,
      tech: 0,
      finance: 0,
      society: 0,
      culture: 0,
      sports: 0,
    }
    for (const c of keywordFiltered.visible) {
      const cat = resolveClusterCategory(c)
      if (cat !== 'ai') {
        counts[cat] += 1
      } else {
        // AI 专属来源已计入 counts.ai，不重复加
      }
    }
    for (const [id, matches] of customTopicMatches) counts[id] = matches.length
    return counts
  }, [customTopicMatches, keywordFiltered.visible])

  const hasConfiguredAiProvider = useMemo(
    () =>
      settings.byok.providers.some(
        (provider) =>
          provider.enabled &&
          (provider.kind === 'ollama' || Boolean(credentials[provider.id]?.configured)),
      ),
    [credentials, settings.byok.providers],
  )

  const refreshProbe = useCallback(() => {
    setProbe(probeLiquidGlass())
  }, [])

  useEffect(() => { refreshProbe() }, [refreshProbe])

  useEffect(() => {
    if (!settingsOpen || settingsSection !== 'diagnostics') return
    const fastTimer = window.setTimeout(refreshProbe, 120)
    const settleTimer = window.setTimeout(refreshProbe, 480)
    return () => {
      window.clearTimeout(fastTimer)
      window.clearTimeout(settleTimer)
    }
  }, [settingsOpen, settingsSection, refreshProbe])

  const hasDrawer = drawer !== null
  const hasBlockingModal = commandPaletteOpen || quickCaptureOpen || exportOpen || helpOpen || briefingOpen || Boolean(topicEditor)
  const hasAnyOverlay = hasDrawer || hasBlockingModal

  const settingsPresence = useAnimatedPresence(settingsOpen, 170)
  const drawerPresence = useAnimatedPresence(drawer !== null, 170)
  const commandPalettePresence = useAnimatedPresence(commandPaletteOpen, 160)
  const capturePresence = useAnimatedPresence(quickCaptureOpen, 160)
  const exportPresence = useAnimatedPresence(exportOpen, 160)
  const helpPresence = useAnimatedPresence(helpOpen, 160)

  const webViewSuppressed = utilityMenuOpen || categoryMenuOpen ||
    settingsOpen ||
    hasAnyOverlay ||
    settingsPresence.mounted ||
    drawerPresence.mounted ||
    commandPalettePresence.mounted ||
    capturePresence.mounted ||
    exportPresence.mounted ||
    helpPresence.mounted

  useEffect(() => {
    const readerWeb = getPlatformAdapter().desktop?.readerWeb
    if (!readerWeb) return
    if (view === 'ai_desk') {
      void readerWeb.close()
      return
    }
    // 报摊总览不留原貌网页子视图遮挡卡片墙。
    if (view === 'channels' && channelMode === 'overview') {
      void readerWeb.close()
      return
    }
    if (webViewSuppressed) {
      void readerWeb.setVisible(false)
    }
  }, [view, webViewSuppressed, channelMode])

  const lastDrawerRef = useRef<Exclude<DrawerState, null> | null>(null)
  if (drawer) {
    lastDrawerRef.current = drawer
  }
  const activeDrawerPayload = drawer ?? (drawerPresence.mounted ? lastDrawerRef.current : null)

  const exitFocusMode = useCallback(() => {
    const snap = focusSnapshotRef.current
    focusSnapshotRef.current = null
    setFocusMode(false)
    if (snap) {
      setSidebarCollapsed(snap.sidebar)
      setRightRailCollapsed(snap.rightRail)
    } else {
      setSidebarCollapsed(false)
      setRightRailCollapsed(false)
    }
  }, [])

  const toggleFocusMode = useCallback(() => {
    userInteractedRef.current = true
    if (focusMode) {
      exitFocusMode()
    } else {
      setSettingsOpen(false)
      focusSnapshotRef.current = {
        sidebar: sidebarCollapsed,
        rightRail: rightRailCollapsed,
      }
      setFocusMode(true)
      setSidebarCollapsed(true)
      setRightRailCollapsed(true)
    }
  }, [exitFocusMode, focusMode, rightRailCollapsed, sidebarCollapsed])

  useEffect(() => {
    if (view !== 'channels') return
    let active = true
    void getPlatformAdapter().backend.listFeeds().then((rows) => {
      if (active) setDirectoryFeeds(rows)
    }).catch(() => {
      if (active) setDirectoryFeeds([])
    })
    return () => { active = false }
  }, [view, adapterStatuses])

  useEffect(() => {
    if (aiDeskTab !== 'swarm') return
    setAiDeskTab('debate')
    showToast('趋势推演暂未开放，已返回多方研判')
  }, [aiDeskTab, showToast])

  const navigateView = useCallback((nextView: ViewId) => {
    if (nextView === 'github' && !getPlatformAdapter().desktop?.github) return
    userInteractedRef.current = true
    setSettingsOpen(false)
    setView(nextView)
    updateSessionMemory({ lastView: nextView })
  }, [])

  const openAiDeskDebate = useCallback(
    (clusterId: string) => {
      setSelectedClusterId(clusterId)
      setDrawer(null)
      setAiDeskTab('debate')
      navigateView('ai_desk')
    },
    [navigateView],
  )

  const openChannelsAt = useCallback(
    (platform?: Platform, sourceUrl?: string, sourceLabel?: string) => {
      setChannelTarget({ platform, sourceUrl, sourceLabel: platform === 'rss' ? sourceLabel : undefined })
      // 从实时热点 / Ctrl+K 指定媒体跳转时直达单源精读。
      setChannelMode('reader')
      setDrawer(null)
      navigateView('channels')
    },
    [navigateView],
  )

  const toggleWorkspaceRightRail = useCallback(() => {
    userInteractedRef.current = true
    setRightRailCollapsed((c) => {
      const next = !c
      if (!next && focusMode) {
        focusSnapshotRef.current = null
        setFocusMode(false)
      }
      updateSessionMemory({ lastRightRailCollapsed: next })
      return next
    })
  }, [focusMode])

  const toggleSidebar = useCallback(() => {
    userInteractedRef.current = true
    setSidebarCollapsed((c) => {
      const next = !c
      if (!next && focusMode) {
        focusSnapshotRef.current = null
        setFocusMode(false)
      }
      updateSessionMemory({ lastSidebarCollapsed: next })
      return next
    })
  }, [focusMode])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229 || topicEditor) return
      if (matchesAcceleratorEvent(event, settings.shortcuts.globalCapture)) {
        event.preventDefault()
        setDrawer(null)
        setCommandPaletteOpen(false)
        setQuickCaptureOpen(true)
        return
      }
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setQuickCaptureOpen(false)
        setExportOpen(false)
        setHelpOpen(false)
        setDrawer(null)
        setCommandPaletteOpen((prev) => !prev)
        return
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        event.shiftKey &&
        event.key.toLowerCase() === 'f'
      ) {
        if (!hasAnyOverlay && !settingsOpen) {
          event.preventDefault()
          toggleFocusMode()
        }
        return
      }
      if ((event.ctrlKey || event.metaKey) && event.key === ',') {
        event.preventDefault()
        setDrawer(null)
        setCommandPaletteOpen(false)
        setSettingsOpen((prev) => !prev)
        return
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        (event.code === 'Backslash' || event.key === '\\' || event.key === '|')
      ) {
        event.preventDefault()
        if (event.shiftKey) {
          if (settingsOpen) {
            setSettingsRailCollapsed((prev) => !prev)
          } else {
            toggleWorkspaceRightRail()
          }
        } else {
          toggleSidebar()
        }
        return
      }
      if (event.key === 'Escape') {
        if (hasAnyOverlay) {
          setDrawer(null)
          setCommandPaletteOpen(false)
          setExportOpen(false)
          setQuickCaptureOpen(false)
          setHelpOpen(false)
          setBriefingOpen(false)
          return
        }
        if (settingsOpen) {
          setSettingsOpen(false)
          return
        }
        if (focusMode) {
          exitFocusMode()
        }
        return
      }
      const target = event.target as HTMLElement | null
      const inInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable
      if (
        !inInput &&
        !settingsOpen &&
        !hasAnyOverlay &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.shiftKey
      ) {
        if (event.key === '1') navigateView('realtime')
        if (event.key === '2') navigateView('channels')
        if (event.key === '3') navigateView('github')
        if (event.key === '4') navigateView('watchlist')
        if (event.key === '5') navigateView('ai_desk')
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    activeCluster?.id,
    exitFocusMode,
    filteredClusters,
    focusMode,
    hasAnyOverlay,
    navigateView,
    settings.shortcuts.globalCapture,
    settingsOpen,
    toggleFocusMode,
    toggleSidebar,
    toggleWorkspaceRightRail,
    topicEditor,
    view,
  ])


  const handleDomainSelect = useCallback((category: ActiveCategoryKey) => {
    userInteractedRef.current = true
    setDomainFilter(category)
    setSettingsOpen(false)
    if (category !== 'all') {
      const subset = isCustomCategoryKey(category) ? customTopicMatches.get(category) ?? []
        : filterClustersByCategory(keywordFiltered.visible, category)
      if (subset.length > 0) {
        setSelectedClusterId((current) => subset.some((c) => c.id === current) ? current : subset[0]!.id)
      }
    }
    updateSessionMemory(isCustomCategoryKey(category)
      ? { lastCustomTopicId: category.slice('custom:'.length), lastDomain: 'all' }
      : { lastCustomTopicId: undefined, lastDomain: category })
  }, [customTopicMatches, keywordFiltered.visible])

  const openTopicEditor = useCallback((scope: CustomTopicRule['scope'], rule?: CustomTopicRule) => {
    setTopicEditor({ scope, rule })
  }, [])
  const closeTopicEditor = useCallback(() => setTopicEditor(null), [])
  const createTopicFromSidebar = useCallback(() => {
    openTopicEditor(activeCustomTopic?.scope ?? (isCustomCategoryKey(domainFilter) ? 'all' : domainFilter))
  }, [activeCustomTopic?.scope, domainFilter, openTopicEditor])
  const saveCustomTopic = (rule: CustomTopicRule) => {
    updateSettings((current) => {
      const topics = current.navigation.customTopics
      const customTopics = topics.some((item) => item.id === rule.id)
        ? topics.map((item) => item.id === rule.id ? rule : item)
        : [...topics, rule]
      return { ...current, navigation: { ...current.navigation, customTopics } }
    })
    closeTopicEditor()
  }
  const getTopicActions = (id: string) => {
    const rule = customTopics.find((item) => customCategoryKey(item.id) === id)
    if (!rule) return []
    return [
      { label: '编辑专题', run: () => openTopicEditor(rule.scope, rule) },
      { label: rule.promotedToSidebar ? '移出侧栏' : '显示在侧栏',
        run: () => updateSettings((current) => ({ ...current, navigation: { ...current.navigation,
          customTopics: current.navigation.customTopics.map((item) => item.id === rule.id
            ? { ...item, promotedToSidebar: !item.promotedToSidebar } : item) } })) },
      { label: '删除专题',
        run: () => {
          if (!window.confirm('删除专题「' + rule.label + '」？')) return
          updateSettings((current) => ({ ...current, navigation: { ...current.navigation,
            customTopics: current.navigation.customTopics.filter((item) => item.id !== rule.id) } }))
        } },
    ]
  }

  const expandWorkspaceRightRail = () => {
    userInteractedRef.current = true
    if (focusMode) {
      focusSnapshotRef.current = null
      setFocusMode(false)
    }
    setRightRailCollapsed((prev) => {
      if (!prev) return prev
      updateSessionMemory({ lastRightRailCollapsed: false })
      return false
    })
  }

  const handleSelectPaperTheme = (nextTheme: PaperThemeId) => {
    updateSettings((s) => ({
      ...s,
      appearance: { ...s.appearance, paperTheme: nextTheme },
    }))
    const spec = getPaperTheme(nextTheme)
    showToast(`已切换为「${spec.label} · ${spec.inkLabel}」`)
  }

  const effectiveRightRailCollapsed = settingsOpen ? settingsRailCollapsed : rightRailCollapsed
  const handleToggleRightRail = () => {
    if (settingsOpen) {
      setSettingsRailCollapsed((c) => !c)
    } else {
      toggleWorkspaceRightRail()
    }
  }

  const saveCapsule = (capsule: Omit<PredictionCapsule, 'id' | 'status' | 'createdAt'>) => {
    const created: PredictionCapsule = {
      ...capsule,
      id: `capsule-${Date.now()}`,
      status: 'pending',
      createdAt: new Date().toISOString(),
    }
    updateWorkspace((current) => ({ ...current, capsules: [created, ...current.capsules] }))
    showToast('已记入预测复盘')
  }

  const handleVerifyCapsule = (id: string, payload: VerificationPayload) => {
    if (!workspace.capsules.some((item) => item.id === id)) return
    updateWorkspace((current) => ({
      ...current,
      capsules: applyCapsuleVerification(current.capsules, id, payload),
    }))
    showToast('核验结果已更新至预测复盘')
  }

  const handleDeleteCapsule = (id: string) => {
    if (!workspace.capsules.some((item) => item.id === id)) return
    updateWorkspace((current) => ({
      ...current,
      capsules: current.capsules.filter((item) => item.id !== id),
    }))
    showToast('已删除该预测记录')
  }

  const handleSnoozeCapsule = (id: string, days: number) => {
    if (!workspace.capsules.some((item) => item.id === id)) return
    updateWorkspace((current) => snoozeWorkspaceCapsule(current, id, days))
    showToast(`已延后 ${days} 天复盘`)
  }

  const handleResumeCapsule = (id: string) => {
    if (!workspace.capsules.some((item) => item.id === id)) return
    updateWorkspace((current) => resumeWorkspaceCapsule(current, id))
    showToast('已恢复至待验证队列')
  }

  const handleMuteReminders7d = () => {
    const mutedUntil = new Date(Date.now() + 7 * 24 * 3_600_000).toISOString()
    updateSettings((prev) => ({
      ...prev,
      reminders: { ...prev.reminders, mutedUntil },
    }))
    showToast('已暂停到期提醒 7 天')
  }

  const handleSetTrackingStatus = useCallback((
    clusterId: string,
    status: TopicTrackingStatus,
    options?: { pauseDays?: number },
  ) => {
    updateWorkspace((current) => setTopicTrackingStatus(current, clusterId, status, options))
    if (status === 'watching') showToast('已设为关注中')
    else if (status === 'paused') showToast(`已暂停追踪 ${options?.pauseDays ?? 3} 天`)
    else if (status === 'resolved') showToast('已标记为已处理')
    else if (status === 'closed') showToast('已关闭该热点')
    else showToast('已取消关注')
  }, [])

  const handleTogglePin = (clusterId: string) => {
    const nextPinned = !effectiveTrackings[clusterId]?.pinned
    updateWorkspace((current) => toggleTopicPinnedState(current, clusterId))
    showToast(nextPinned ? '已标记为重点关注' : '已取消重点标记')
  }

  const handleSaveSnapshot = (clusterId: string) => {
    const target = resolveEffectiveCluster(clusterId)
    if (!target) return
    let diffCount = 0
    updateWorkspace((current) => {
      const res = saveManualTopicSnapshot(current, target)
      diffCount = res.changeCount
      return res.workspace
    })
    showToast(
      diffCount > 0 ? `已保存快照并记录 ${diffCount} 处变化` : '已保存热点快照（暂无指标变动）',
    )
  }

  const runOfflineSnapshotForArticle = useCallback(
    (source: { url: string; title: string; excerpt?: string; platform?: Platform }) => {
      updateWorkspace((current) =>
        updateSavedArticleMeta(current, source.url, { offlineStatus: 'saving' }),
      )
      void getPlatformAdapter()
        .offlineMedia.cacheArticle({
          url: source.url,
          title: source.title,
          fallbackExcerpt: source.excerpt,
        })
        .then((res) => {
          updateWorkspace((current) =>
            updateSavedArticleMeta(current, source.url, {
              offlineStatus: res.ok ? 'ready' : 'failed',
              offlineSavedAt: res.savedAt,
            }),
          )
        })
        .catch(() => {
          updateWorkspace((current) =>
            updateSavedArticleMeta(current, source.url, { offlineStatus: 'failed' }),
          )
        })
    },
    [],
  )

  const handleToggleSaveArticle = useCallback(
    (source: SourceItem, clusterId?: string) => {
      let savedNow = false
      updateWorkspace((current) => {
        const res = toggleSavedArticle(current, source, clusterId)
        savedNow = res.saved
        return res.workspace
      })
      if (savedNow) {
        runOfflineSnapshotForArticle(source)
        showToast('已收藏并开始后台离线快照，可在「关注与收藏」精读')
      } else {
        void getPlatformAdapter().offlineMedia.unpinArticle(source.url).catch(() => {})
        showToast('已移出收藏夹')
      }
    },
    [runOfflineSnapshotForArticle, showToast],
  )

  const handleUpdateSavedArticleMeta = useCallback(
    (url: string, patch: { tags?: string[]; note?: string }) => {
      updateWorkspace((current) => updateSavedArticleMeta(current, url, patch))
    },
    [],
  )

  const handleMarkArticleRead = useCallback((url: string) => {
    updateWorkspace((current) => markSavedArticleRead(current, url))
  }, [])

  const translationEngineReady = useMemo(() => {
    if (settings.translation.engine === 'free-direct') {
      return true
    }
    if (settings.translation.engine === 'deepl') {
      return Boolean(credentials.deepl?.configured)
    }
    const slot = settings.byok.slots.translateModel
    const provider =
      settings.byok.providers.find((p) => p.id === slot.providerId) ?? settings.byok.providers[0]
    if (!provider || !provider.enabled) return false
    return provider.kind === 'ollama' || Boolean(credentials[provider.id]?.configured)
  }, [credentials, settings])

  const openTranslationSettings = useCallback(() => {
    setDrawer(null)
    setSettingsSection('byok')
    setSettingsOpen(true)
  }, [])

  const openSourcesSettings = useCallback(() => {
    setDrawer(null)
    setSettingsSection('sources')
    setSettingsOpen(true)
  }, [])

  const handleCaptureSubmit = useCallback(
    (payload: CaptureSubmitPayload) => {
      let targetId = payload.clusterId ?? activeCluster?.id ?? ''
      let createdNew = false
      let capturedSource: SourceItem | undefined
      updateWorkspace((current) => {
        const res = captureMaterialToWorkspace(current, backendClusters, payload)
        targetId = res.targetClusterId
        createdNew = res.createdNewTopic
        capturedSource = res.capturedSource
        return res.workspace
      })
      setQuickCaptureOpen(false)
      void getPlatformAdapter()
        .backend.capture({
          rawInput: payload.rawInput,
          clusterId: payload.targetMode === 'existing' ? payload.clusterId : undefined,
        })
        .then(() => refreshBackendState())
        .catch(() => showToast('素材已保留在工作台，本地信源索引更新失败'))

      if (targetId) {
        setSelectedClusterId(targetId)
      }
      if (domainFilter !== 'all') {
        setDomainFilter('all')
        updateSessionMemory({ lastDomain: 'all', lastCustomTopicId: undefined })
      }

      if (payload.action === 'debate') {
        setAiDeskTab('debate')
        navigateView('ai_desk')
        showToast(createdNew ? '已新建本地专题并进入多方研判' : '素材已写入并进入多方研判')
      } else if (payload.action === 'swarm') {
        setAiDeskTab('swarm')
        navigateView('ai_desk')
        showToast('素材已导入；趋势推演当前处于冻结状态')
      } else {
        navigateView('realtime')
        showToast(createdNew ? '已新建本地热点专题' : '素材已写入实时热点')
      }

      if (payload.translateImmediately && capturedSource) {
        const src = capturedSource
        void translateUnits(
          [
            { unitId: `capture-title:${targetId}:${src.id}`, text: src.title, fieldKind: 'title' },
            {
              unitId: `capture-excerpt:${targetId}:${src.id}`,
              text: src.excerpt,
              fieldKind: 'excerpt',
            },
          ],
          settings,
        ).then((res) => {
          if (res.errorMessage) {
            showToast(
              res.errorCode === 'missing_credential'
                ? {
                    message: res.errorMessage,
                    actionLabel: '前往配置',
                    onAction: openTranslationSettings,
                  }
                : res.errorMessage,
            )
          } else if (res.translatedCount > 0) {
            showToast('导入的外文素材已完成翻译')
          }
        })
      }
    },
    [
      activeCluster?.id,
      backendClusters,
      domainFilter,
      navigateView,
      openTranslationSettings,
      refreshBackendState,
      settings,
      showToast,
    ],
  )

  useEffect(() => {
    if (isCaptureWindow) return
    const desktop = getPlatformAdapter().desktop
    if (!desktop) return

    const unsubCapture = desktop.onCaptureSubmitted((raw) => {
      if (!raw || typeof raw !== 'object') return
      const rec = raw as Partial<CaptureSubmitPayload>
      if (typeof rec.rawInput !== 'string' || !rec.rawInput.trim()) return
      handleCaptureSubmit({
        action: rec.action === 'swarm' || rec.action === 'save' ? rec.action : 'debate',
        targetMode: rec.targetMode === 'new' ? 'new' : 'existing',
        clusterId: typeof rec.clusterId === 'string' ? rec.clusterId : undefined,
        newTopicHeadline:
          typeof rec.newTopicHeadline === 'string' ? rec.newTopicHeadline : undefined,
        domainTheme: rec.domainTheme,
        rawInput: rec.rawInput,
        translateImmediately: Boolean(rec.translateImmediately),
      })
    })

    const unsubNavigate = desktop.onNavigateReviewQueue(() => {
      setDrawer(null)
      setQuickCaptureOpen(false)
      setExportOpen(false)
      setHelpOpen(false)
      setLedgerQueueFilter('due_today')
      setLedgerQueueToken((token) => token + 1)
      setAiDeskTab('ledger')
      navigateView('ai_desk')
      showToast('已定位至今日到期预测队列')
    })

    return () => {
      unsubCapture()
      unsubNavigate()
    }
  }, [handleCaptureSubmit, isCaptureWindow, navigateView, showToast])

  useEffect(() => {
    if (isCaptureWindow || !hydrated || !workspaceHydrated || startupNotifiedRef.current) return
    startupNotifiedRef.current = true
    if (
      !settings.reminders.desktopNotifications ||
      !settings.reminders.notifyOnStartup ||
      isReminderMuted(settings.reminders.mutedUntil)
    ) {
      return
    }
    const now = new Date()
    const todayKey = formatLocalDateKey(now)
    if (workspace.reminderLastNotifiedDate === todayKey) return
    const due = getDueReviewCapsules(workspace, settings, now)
    if (due.length === 0) return

    void getPlatformAdapter()
      .notifications.showDueReview({
        title: 'GlassNews 到期预测提醒',
        body: `今日有 ${due.length} 条预测待核验，点击查看详情。`,
      })
      .then((shown) => {
        if (shown) {
          updateWorkspace((current) => ({
            ...current,
            reminderLastNotifiedDate: todayKey,
          }))
        }
      })
  }, [hydrated, isCaptureWindow, settings, workspace, workspaceHydrated])

  if (isCaptureWindow) {
    return (
      <CaptureWindowView
        captureShortcutLabel={captureShortcutLabel}
        paperTheme={settings.appearance.paperTheme}
        targetLang={settings.translation.targetLang}
        translationEngineReady={translationEngineReady}
        clusters={effectiveClusters}
        defaultClusterId={activeCluster?.id ?? ''}
        onClose={() => {
          void getPlatformAdapter().desktop?.closeCapture()
        }}
        onSubmit={(payload) => {
          const desktop = getPlatformAdapter().desktop
          if (desktop) {
            void desktop.submitCapture(payload).then((sent) => {
              if (!sent) {
                void desktop.closeCapture()
                window.location.hash = ''
                setQuickCaptureOpen(false)
                handleCaptureSubmit(payload)
              }
            })
          } else {
            window.location.hash = ''
            setQuickCaptureOpen(false)
            handleCaptureSubmit(payload)
          }
        }}
      />
    )
  }

  const settingsSectionLabel =
    SETTINGS_SECTIONS.find((s) => s.id === settingsSection)?.label ?? '版面与排版'

  const handleExportRecoveryReport = useCallback(() => {
    const report = [
      'GlassNews 工作台恢复诊断报告',
      `生成时间：${new Date().toISOString()}`,
      `运行时：${getPlatformAdapter().runtime}`,
      `存储后端：${getPlatformAdapter().storageBackend}`,
      '',
      '读取错误：',
      persistence.recovery ?? '（未知错误）',
      '',
      '说明：原始存档文件保持保留，未做任何修改。桌面端“备份并重置”会将损坏文件另存为 workspace.json.bak.<时间戳> 后重建工作台。',
    ].join('\n')
    try {
      const blob = new Blob([report], { type: 'text/plain;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `glassnews-recovery-${Date.now()}.txt`
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
      showToast('已导出恢复诊断报告')
    } catch {
      showToast('导出失败，请手动记录上方错误信息')
    }
  }, [persistence.recovery, showToast])

  const handleBackupAndReset = useCallback(() => {
    void resetWorkspaceStore([], [])
      .then(() => window.location.reload())
      .catch(() => showToast('重置失败，原始存档仍已保留，请手动检查本地文件'))
  }, [showToast])

  const activeClusterHasBilingual = Boolean(
    activeCluster && activeCluster.cnStances.length > 0 && activeCluster.enStances.length > 0,
  )

  const channelDirectory: ChannelDirectoryModel = useMemo(
    () => view === 'channels'
      ? buildChannelDirectory(settings, adapterStatuses, directoryFeeds)
      : { groups: [], entries: [], pinned: [], customSubscriptions: [] },
    [view, settings, adapterStatuses, directoryFeeds],
  )
  const channels = [...channelDirectory.entries, ...channelDirectory.customSubscriptions]
  const activeChannel: ChannelEntry | undefined = channels.find((entry) => entry.key === channelTarget?.channelKey) ?? channels.find((entry) =>
    entry.id === (channelTarget?.platform ?? 'cls') && entry.media === channelTarget?.sourceLabel,
  ) ?? channels.find((entry) => entry.id === channelTarget?.platform && !entry.media) ?? channels[0]

  // 首次升级预置顶：只播种一次，用户清空后不再回灌。
  useEffect(() => {
    if (!hydrated || settings.navigation.pinnedChannelsSeeded) return
    const global = settings.sources.networkMode === 'global'
    const enabledKeys = [
      ...ALL_ADAPTER_CATALOG
        .filter((adapter) => (global || adapter.networkTier !== 'global') &&
          (settings.sources.enabledAdapters[adapter.id] ?? adapter.defaultEnabled))
        .map((adapter) => `adapter:${adapter.id}`),
      ...settings.sources.cnRssPresets.filter((preset) => preset.enabled).map((preset) => `rss:${preset.label}`),
      ...(global
        ? settings.sources.globalRssPresets.filter((preset) => preset.enabled).map((preset) => `rss:${preset.label}`)
        : []),
    ]
    updateSettings((current) => ({
      ...current,
      navigation: seedPinnedChannels(current.navigation, enabledKeys),
    }))
  }, [
    hydrated,
    settings.navigation.pinnedChannelsSeeded,
    settings.sources,
  ])
  const activeAiTab = aiDeskTab === 'ledger' ? 'ledger' : 'debate'

  return (
    <AppShell
      view={view}
      hideRailToggle={view === 'channels' && channelMode === 'overview'}
      contextLabel={view === 'channels' ? (
        channelMode === 'overview' ? '报摊总览' : (
          <>
            <button type="button" className="app-no-drag cursor-pointer hover:text-[var(--ink)] hover:underline"
              title="回到该分类的报摊"
              onClick={() => {
                if (activeChannel) setNewsstandFilter(activeChannel.category)
                setChannelMode('overview')
              }}>
              {activeChannel ? CATEGORY_LABELS[activeChannel.category] : '全部'}
            </button>
            <span aria-hidden> / </span>
            <span className="truncate text-[var(--ink)]">{activeChannel?.label ?? '频道'}</span>
          </>
        )
      )
        : view === 'ai_desk' ? (activeAiTab === 'debate' ? '多方研判' : '预测复盘') : undefined}
      contextNavigation={view === 'channels' ? (
        <ChannelDirectory
          model={channelDirectory}
          mode={channelMode}
          active={activeChannel}
          globalMode={settings.sources.networkMode === 'global'}
          motionOff={settings.motion.mode === 'off'}
          onOpenNewsstand={() => setChannelMode('overview')}
          onSelect={openChannelEntry}
          onTogglePin={toggleChannelPin}
          onReorderPinned={reorderChannelPin}
          onManage={openSourcesSettings}
        />
      ) : view === 'github' ? (
        <GitHubSidebarNav language={githubLanguage} topic={githubTopic}
          onLanguage={setGitHubLanguage} onTopic={setGitHubTopic} />
      ) : view === 'watchlist' ? (
        <ContextTabs label="关注与收藏切换" value={watchTab} onChange={setWatchTab}
          items={[
            ['topics', '关注议题'],
            ['saved', '收藏文章', savedArticles.length],
            ['highlights', '高亮摘录', highlightsCount],
          ]} />
      ) : view === 'ai_desk' ? (
        <ContextTabs label="AI 研判台子功能" value={activeAiTab} onChange={setAiDeskTab}
          items={[[ 'debate', '多方研判' ], [ 'ledger', '预测复盘', dueReviewCapsules.length ]]} />
      ) : undefined}
      onUtilityMenuOpenChange={setUtilityMenuOpen}
      onViewChange={navigateView}
      domainFilter={domainFilter}
      onDomainFilterChange={handleDomainSelect}
      domainCounts={categoryCounts}
      navigation={settings.navigation}
      onCreateTopic={createTopicFromSidebar}
      getTopicActions={getTopicActions}
      onCategoryMenuOpenChange={setCategoryMenuOpen}
      motionOff={settings.motion.mode === 'off'}
      sidebarCollapsed={sidebarCollapsed}
      onToggleSidebar={toggleSidebar}
      rightRailCollapsed={effectiveRightRailCollapsed}
      onToggleRightRail={handleToggleRightRail}
      focusMode={focusMode}
      onExitFocusMode={exitFocusMode}
      cluster={activeCluster}
      onOpenCommandPalette={() => {
        setDrawer(null)
        setCommandPaletteOpen(true)
      }}
      onOpenContrast={() => {
        if (!activeCluster) return
        setDrawer((prev) =>
          prev?.kind === 'contrast' ? null : { kind: 'contrast', clusterId: activeCluster.id },
        )
      }}
      onOpenCapture={() => {
        setDrawer(null)
        setQuickCaptureOpen(true)
      }}
      onOpenExport={() => {
        if (!activeCluster) return
        setDrawer(null)
        setExportOpen(true)
      }}
      onSyncAll={() => void syncAllSources()}
      syncing={backendSyncing}
      lastSyncedAt={lastSyncedAt}
      networkMode={settings.sources.networkMode}
      onToggleNetworkMode={() =>
        handleSwitchNetworkMode(
          settings.sources.networkMode === 'global' ? 'cn-direct' : 'global',
        )
      }
      adapterStatuses={adapterStatuses}
      onOpenHelp={() => {
        setDrawer(null)
        setHelpOpen(true)
      }}
      onOpenDiagnostics={() => {
        setDrawer(null)
        setSettingsSection('diagnostics')
        setSettingsOpen(true)
      }}
      onOpenSourcesSettings={openSourcesSettings}
      settingsOpen={settingsOpen}
      settingsSectionLabel={settingsSectionLabel}
      hasDrawer={hasDrawer}
      hasBlockingModal={hasBlockingModal}
      contrastOpen={drawer?.kind === 'contrast'}
      onToggleSettings={() => {
        setDrawer(null)
        setSettingsOpen((prev) => !prev)
      }}
      onCloseSettings={() => setSettingsOpen(false)}
      unreadWatchingCount={unreadWatchingCount}
      savedArticlesCount={savedArticles.length}
      dueReviewCount={dueReviewCapsules.length}
      probe={probe}
      mainOverlay={
        settingsPresence.mounted ? (
          <SettingsOverlay
            section={settingsSection}
            onSectionChange={setSettingsSection}
            settings={settings}
            credentials={credentials}
            storageBackend={storageBackend}
            shortcutStatus={shortcutStatus}
            cluster={activeCluster}
            probe={probe}
            rightRailCollapsed={settingsRailCollapsed}
            exiting={settingsPresence.exiting}
            onRefreshProbe={refreshProbe}
            onOpenContrast={() => {
              if (activeCluster) {
                setDrawer({ kind: 'contrast', clusterId: activeCluster.id })
              }
            }}
            onClose={() => setSettingsOpen(false)}
            onToast={showToast}
            onSyncAll={() => void syncAllSources()}
            onSyncAdapter={(id) => void syncSingleAdapter(id)}
            onSwitchNetworkMode={handleSwitchNetworkMode}
            onSyncFeeds={() => void syncConfiguredFeeds()}
            syncingAll={backendSyncing}
            syncingAdapterId={syncingAdapterId}
            syncingFeeds={backendSyncing}
            syncStatuses={backendSyncStatuses}
            adapterStatuses={adapterStatuses}
          />
        ) : null
      }
      overlays={
        <ErrorBoundary scope="浮层窗口" layout="overlay">
          {topicEditor && <CustomTopicPopover rule={topicEditor.rule} currentScope={topicEditor.scope}
            index={customTopicIndex} atLimit={customTopics.length >= 30}
            onOpenChange={(open) => { if (!open) closeTopicEditor() }} onSave={saveCustomTopic} />}
          {!persistence.recovery && (
            <PersistenceAlert workspaceError={persistence.status === 'error' ? persistence.error ?? '本地保存失败' : undefined} />
          )}

          {drawerPresence.mounted &&
            activeDrawerPayload?.kind === 'contrast' &&
            resolveEffectiveCluster(activeDrawerPayload.clusterId) && (
              <ContrastDrawer
                cluster={resolveEffectiveCluster(activeDrawerPayload.clusterId)!}
                settings={settings}
                exiting={drawerPresence.exiting}
                onClose={() => setDrawer(null)}
                onDebate={openAiDeskDebate}
                onSwarm={(clusterId) => {
                  setSelectedClusterId(clusterId)
                  setDrawer(null)
                  setAiDeskTab('swarm')
                  navigateView('ai_desk')
                }}
                onOpenTranslationSettings={openTranslationSettings}
                onToast={showToast}
              />
            )}

          {drawerPresence.mounted &&
            activeDrawerPayload?.kind === 'changelog' &&
            resolveEffectiveCluster(activeDrawerPayload.clusterId) && (
              <ChangeLogDrawer
                cluster={resolveEffectiveCluster(activeDrawerPayload.clusterId)!}
                changes={visibleChanges}
                snapshots={visibleSnapshots}
                exiting={drawerPresence.exiting}
                onClose={() => setDrawer(null)}
                onMarkRead={(changeId) =>
                  updateWorkspace((current) => markSingleChangeRead(current, changeId))
                }
                onMarkAllRead={() =>
                  updateWorkspace((current) =>
                    markAllTopicChangesRead(current, activeDrawerPayload.clusterId),
                  )
                }
              />
            )}

          {drawerPresence.mounted &&
            activeDrawerPayload?.kind === 'interview' &&
            resolveEffectiveCluster(activeDrawerPayload.clusterId) && (
              <InterviewDrawer
                cluster={resolveEffectiveCluster(activeDrawerPayload.clusterId)!}
                cohort={activeDrawerPayload.cohort}
                stepHour={activeDrawerPayload.stepHour}
                activeVariables={activeDrawerPayload.activeVariables}
                exiting={drawerPresence.exiting}
                onClose={() => setDrawer(null)}
              />
            )}

          {commandPalettePresence.mounted && (
            <CommandPaletteModal
              clusters={filteredClusters.length > 0 ? filteredClusters : keywordFiltered.visible}
              activeClusterId={activeCluster?.id ?? ''}
              view={view}
              paperTheme={settings.appearance.paperTheme}
              focusMode={focusMode}
              rightRailCollapsed={rightRailCollapsed}
              canOpenContrast={activeClusterHasBilingual}
              networkMode={settings.sources.networkMode}
              exiting={commandPalettePresence.exiting}
              onSelectCluster={setSelectedClusterId}
              onSelectSource={(hit) => {
                if (hit.platform) {
                  openChannelsAt(hit.platform, hit.url, hit.sourceLabel)
                } else if (hit.topicId) {
                  setSelectedClusterId(hit.topicId)
                  navigateView('realtime')
                }
              }}
              onSelectView={navigateView}
              onSelectPaperTheme={handleSelectPaperTheme}
              onSyncAll={() => void syncAllSources()}
              onToggleNetworkMode={() =>
                handleSwitchNetworkMode(
                  settings.sources.networkMode === 'global' ? 'cn-direct' : 'global',
                )
              }
              onToggleFocusMode={toggleFocusMode}
              onToggleRightRail={toggleWorkspaceRightRail}
              onOpenContrast={() => {
                if (activeCluster) {
                  setDrawer({ kind: 'contrast', clusterId: activeCluster.id })
                }
              }}
              onOpenBriefing={() => setBriefingOpen(true)}
              onOpenCapture={() => setQuickCaptureOpen(true)}
              onOpenExport={() => {
                if (activeCluster) setExportOpen(true)
              }}
              onOpenSettings={() => setSettingsOpen(true)}
              onOpenHelp={() => setHelpOpen(true)}
              onClose={() => setCommandPaletteOpen(false)}
            />
          )}

          {capturePresence.mounted && (
            <QuickCaptureModal
              captureShortcutLabel={captureShortcutLabel}
              paperTheme={settings.appearance.paperTheme}
              targetLang={settings.translation.targetLang}
              translationEngineReady={translationEngineReady}
              clusters={effectiveClusters}
              defaultClusterId={activeCluster?.id ?? ''}
              exiting={capturePresence.exiting}
              onClose={() => setQuickCaptureOpen(false)}
              onSubmit={handleCaptureSubmit}
            />
          )}

          {exportPresence.mounted && activeCluster && (
            <ExportPreviewModal
              cluster={activeCluster}
              debate={activeDebate}
              settings={settings}
              exportSettings={settings.export}
              paperTheme={settings.appearance.paperTheme}
              exiting={exportPresence.exiting}
              onClose={() => setExportOpen(false)}
              onToast={showToast}
            />
          )}

          {helpPresence.mounted && (
            <HelpGlossaryModal
              captureShortcutLabel={captureShortcutLabel}
              paperTheme={settings.appearance.paperTheme}
              exiting={helpPresence.exiting}
              onClose={() => setHelpOpen(false)}
            />
          )}

          {briefingOpen && (
            <DailyBriefingModal
              settings={settings}
              alerts={alerts}
              onDismissAlert={dismissAlert}
              onClearAlerts={clearAlerts}
              onJumpTopic={(topicId) => {
                setSelectedClusterId(topicId)
                navigateView('realtime')
              }}
              onJumpAlert={(alert) => {
                if (alert.targetView === 'briefing') return
                if (alert.targetView === 'watchlist') {
                  if (alert.targetId) setSelectedClusterId(alert.targetId)
                  navigateView('watchlist')
                } else if (alert.targetView === 'github') {
                  navigateView('github')
                } else if (alert.targetView === 'channels') {
                  if (alert.targetUrl) {
                    openChannelsAt(
                      alert.targetPlatform as Platform | undefined,
                      alert.targetUrl,
                      alert.targetSourceLabel,
                    )
                  } else {
                    navigateView('channels')
                  }
                } else if (alert.targetId) {
                  setSelectedClusterId(alert.targetId)
                  navigateView('realtime')
                }
              }}
              onToast={showToast}
              onClose={() => setBriefingOpen(false)}
            />
          )}

          <ToastViewport />
        </ErrorBoundary>
      }
    >
      <ErrorBoundary key={view} scope="主界面">
        {persistence.recovery ? (
          <ContentState
            title="工作台需要恢复"
            error
            action={
              <>
                <EditorialButton variant="primary" onClick={handleExportRecoveryReport}>
                  导出诊断报告
                </EditorialButton>
                <EditorialButton variant="secondary" onClick={handleBackupAndReset}>
                  备份并重置
                </EditorialButton>
                <EditorialButton variant="ghost" onClick={() => window.location.reload()}>
                  重新载入
                </EditorialButton>
              </>
            }
          >
            <p>{persistence.recovery}</p>
            <p className="mt-2">
              原始存档保持保留，当前处于只读状态。可先导出诊断报告留底，再备份并重置；桌面端会将损坏文件另存为备份后重建工作台。
            </p>
          </ContentState>
        ) : !workspaceHydrated ? (
          <ContentState title="正在载入本地工作台" />
        ) : (
          <div key={view} className="animate-content-fade h-full">
            {view === 'realtime' && (
              <PulseView
                clusters={filteredClusters}
                domainFilter={domainFilter}
                customTopic={activeCustomTopic}
                customTopicMatches={customTopicMatches}
                onEditTopic={openTopicEditor}
                getTopicActions={getTopicActions}
                onSubfilterMenuOpenChange={setCategoryMenuOpen}
                defaultLens={settings.reading.defaultLens}
                defaultSortMode={settings.reading.liveWireSort}
                rightRailCollapsed={rightRailCollapsed}
                webViewSuppressed={webViewSuppressed}
                settings={settings}
                credentials={credentials}
                trackings={effectiveTrackings}
                unreadCountByTopic={unreadCountByTopic}
                savedUrls={savedUrlSet}
                syncing={backendSyncing}
                mutedCount={keywordFiltered.mutedCount}
                onResetDomain={() => handleDomainSelect('all')}
                selectedClusterId={activeCluster?.id ?? ''}
                onSelectCluster={setSelectedClusterId}
                onSetTrackingStatus={handleSetTrackingStatus}
                onTogglePin={handleTogglePin}
                onSaveSnapshot={handleSaveSnapshot}
                onToggleSaveArticle={handleToggleSaveArticle}
                onSyncAll={() => void syncAllSources()}
                onOpenChangeLog={(id) => setDrawer({ kind: 'changelog', clusterId: id })}
                onContrast={(id) => setDrawer({ kind: 'contrast', clusterId: id })}
                onDebate={openAiDeskDebate}
                onOpenChannels={openChannelsAt}
                onOpenSourcesSettings={openSourcesSettings}
                onCapture={() => setQuickCaptureOpen(true)}
                onOpenTranslationSettings={openTranslationSettings}
                onToast={showToast}
                onOpenBriefing={() => setBriefingOpen(true)}
                unreadAlertCount={alerts.length}
                readState={readState}
              />
            )}

            {view === 'channels' && (
              <ChannelsView
                mode={channelMode}
                onModeChange={(next) => {
                  setChannelMode(next)
                  if (next === 'overview') {
                    const readerWeb = getPlatformAdapter().desktop?.readerWeb
                    if (readerWeb) void readerWeb.close()
                  }
                }}
                directory={channelDirectory}
                newsstandFilter={newsstandFilter}
                onNewsstandFilterChange={setNewsstandFilter}
                pinnedChannelKeys={settings.navigation.pinnedChannels}
                adapterStatuses={adapterStatuses}
                settings={settings}
                rightRailCollapsed={rightRailCollapsed}
                webViewSuppressed={webViewSuppressed}
                activeChannel={activeChannel}
                initialSourceUrl={channelTarget?.sourceUrl}
                savedUrls={savedUrlSet}
                syncingAdapterId={syncingAdapterId}
                syncingChannelKey={syncingChannelKey}
                onSyncAdapter={syncSingleAdapter}
                onRefreshChannel={refreshChannel}
                onTogglePinChannel={toggleChannelPin}
                onSelectChannel={openChannelEntry}
                onToggleSaveArticle={handleToggleSaveArticle}
                onOpenAiDeskForSource={(src) => {
                  const matchedCluster = effectiveClusters.find((c) =>
                    c.sources.some((item) => item.url === src.url),
                  )
                  if (matchedCluster) {
                    openAiDeskDebate(matchedCluster.id)
                  } else {
                    setAiDeskTab('debate')
                    navigateView('ai_desk')
                  }
                }}
                onOpenSourcesSettings={openSourcesSettings}
                onOpenTranslationSettings={openTranslationSettings}
                onToast={showToast}
                readState={readState}
              />
            )}

            {view === 'github' && (
              <GitHubView language={githubLanguage} topic={githubTopic}
                collapsed={rightRailCollapsed} suppressed={webViewSuppressed}
                settings={settings} onSources={openSourcesSettings} />
            )}
            {view === 'watchlist' && (
              <WatchlistView
                tab={watchTab}
                clusters={effectiveClusters}
                settings={settings}
                trackings={effectiveTrackings}
                changes={visibleChanges}
                unreadCountByTopic={unreadCountByTopic}
                savedArticles={savedArticles}
                readState={readState}
                rightRailCollapsed={rightRailCollapsed}
                webViewSuppressed={webViewSuppressed}
                onSelectClusterInRealtime={(id) => {
                  setSelectedClusterId(id)
                  navigateView('realtime')
                }}
                onSetTrackingStatus={handleSetTrackingStatus}
                onTogglePin={handleTogglePin}
                onSaveSnapshot={handleSaveSnapshot}
                onMarkChangeRead={(changeId) =>
                  updateWorkspace((current) => markSingleChangeRead(current, changeId))
                }
                onMarkAllTopicChangesRead={(topicId) =>
                  updateWorkspace((current) => markAllTopicChangesRead(current, topicId))
                }
                onToggleSaveArticle={handleToggleSaveArticle}
                onMarkArticleRead={handleMarkArticleRead}
                onUpdateSavedArticleMeta={handleUpdateSavedArticleMeta}
                onRetryOfflineSnapshot={runOfflineSnapshotForArticle}
                onOpenDebate={openAiDeskDebate}
                onOpenTranslationSettings={openTranslationSettings}
                onGoRealtime={() => navigateView('realtime')}
                onGoChannels={() => navigateView('channels')}
                onToast={showToast}
              />
            )}

            {view === 'ai_desk' && (
              <AiDeskView
                tab={activeAiTab}
                hasAiProvider={hasConfiguredAiProvider}
                onOpenModelSettings={openTranslationSettings}
                onGoRealtime={() => navigateView('realtime')}
                clusters={filteredClusters}
                activeCluster={activeCluster}
                activeDebate={activeDebate}
                rightRailCollapsed={rightRailCollapsed}
                onExpandRightRail={expandWorkspaceRightRail}
                onSelectCluster={setSelectedClusterId}
                onResetDomain={() => handleDomainSelect('all')}
                onSaveCapsule={saveCapsule}
                onRunDebate={() => void runActiveDebate()}
                debateRunning={debateRunning}
                debateError={debateError}
                debateRuns={backendDebateRuns}
                debateMaxRounds={settings.byok.debateMaxRounds}
                onRestoreDebateRun={(run) => {
                  const session = debateSessionFromRun(run)
                  if (session) {
                    setBackendDebates((current) => ({ ...current, [run.topicId]: session }))
                  }
                }}
                capsules={filteredCapsules}
                domainLabel={
                  domainFilter === 'all' ? undefined : activeCustomTopic?.label ?? CATEGORY_LABELS[isCustomCategoryKey(domainFilter) ? 'all' : domainFilter]
                }
                ledgerQueueFilter={ledgerQueueFilter}
                ledgerQueueToken={ledgerQueueToken}
                showDueBanner={
                  settings.reminders.inAppDueBanner &&
                  !isReminderMuted(settings.reminders.mutedUntil)
                }
                onMuteReminders7d={handleMuteReminders7d}
                onVerifyCapsule={handleVerifyCapsule}
                onSnoozeCapsule={handleSnoozeCapsule}
                onResumeCapsule={handleResumeCapsule}
                onDeleteCapsule={handleDeleteCapsule}
                onCorrectDueDate={(id, dueAt) =>
                  updateWorkspace((current) => ({
                    ...current,
                    capsules: current.capsules.map((capsule) =>
                      capsule.id === id ? { ...capsule, dueAt } : capsule,
                    ),
                  }))
                }
                onToast={showToast}
              />
            )}
          </div>
        )}
      </ErrorBoundary>
    </AppShell>
  )
}

import type { WatchTab } from '@/views/watchlist/WatchlistView'
import { customCategoryKey } from '@/lib/category-preferences'
import { reorderPinnedChannels, seedPinnedChannels, togglePinnedChannel, type ChannelEntry, type NewsstandFilter } from '@/lib/channel-directory'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ruleSidebarTopics } from '@/lib/automation-channels'
import type { Platform } from '@/contracts/glassnews'
import { useHighlightsCount } from '@/lib/use-article-highlights'
import { normalizeCategoryFilter, normalizeViewId, type AiDeskTab, type ActiveCategoryKey, isCustomCategoryKey, type ViewId } from '@/lib/workspace-filters'
import { getPlatformAdapter } from '@/platform'
import { ALL_ADAPTER_CATALOG } from '@/settings/schema'
import { updateSessionMemory, updateSettings, useDesktopSettings } from '@/settings/store'
import type { LedgerQueueFilter } from '@/views/ledger/LedgerModel'
import type { useShellOverlays } from './useShellOverlays'

function resolveInitialView(s: ReturnType<typeof useDesktopSettings>['settings']): ViewId {
  const saved = typeof sessionStorage==='undefined' ? null : sessionStorage.getItem('gn-view')
  const next = saved ? normalizeViewId(saved) : s.appearance.startupView === 'last'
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

type DesktopSettings = ReturnType<typeof useDesktopSettings>['settings']

export function useNavigationState({ settings, hydrated, setSettingsOpen, setDrawer }: {
  settings: DesktopSettings
  hydrated: boolean
  setSettingsOpen: ReturnType<typeof useShellOverlays>['setSettingsOpen']
  setDrawer: ReturnType<typeof useShellOverlays>['setDrawer']
}) {
  const userInteractedRef = useRef(false)
  const appliedHydratedDefaultsRef = useRef(false)
  const focusSnapshotRef = useRef<{ sidebar: boolean; rightRail: boolean } | null>(null)

  const [view, setView] = useState<ViewId>(() => resolveInitialView(settings))
  const [githubLanguage, setGitHubLanguage] = useState('')
  const [githubTopic, setGitHubTopic] = useState('')
  const [aiDeskTab, setAiDeskTab] = useState<AiDeskTab>('debate')
  const [watchTab, setWatchTab] = useState<WatchTab>('topics')
  const highlightsCount = useHighlightsCount()
  const [channelTarget, setChannelTarget] = useState<{
    channelKey?: string
    platform?: Platform
    sourceLabel?: string
    sourceUrl?: string
  } | null>(null)
  /** 平台与频道双态：会话内保留上次停留态；首次进入为报摊总览。 */
  const [channelMode, setChannelMode] = useState<'overview' | 'reader'>('overview')
  const [newsstandFilter, setNewsstandFilter] = useState<NewsstandFilter>('all')
  const [selectedCategory, setDomainFilter] = useState<ActiveCategoryKey>(() =>
    resolveInitialCategory(settings),
  )
  const baseCustomTopics = settings.navigation.customTopics
  const customTopics = useMemo(() => {
    const dynamicRuleTopics = ruleSidebarTopics(settings.automation)
      .filter((rule) => !baseCustomTopics.some((item) => item.id === rule.id))
    return [...baseCustomTopics, ...dynamicRuleTopics]
  }, [baseCustomTopics, settings.automation])
  const activeCustomTopic = customTopics.find((rule) => rule.promotedToSidebar && customCategoryKey(rule.id) === selectedCategory)
  const domainFilter = isCustomCategoryKey(selectedCategory) && !activeCustomTopic ? 'all' : selectedCategory
  const [prevDomainFilterSync, setPrevDomainFilterSync] = useState({ selectedCategory, domainFilter })
  if (prevDomainFilterSync.selectedCategory !== selectedCategory || prevDomainFilterSync.domainFilter !== domainFilter) {
    setPrevDomainFilterSync({ selectedCategory, domainFilter })
    if (selectedCategory !== domainFilter) {
      setDomainFilter('all')
      updateSessionMemory({ lastCustomTopicId: undefined, lastDomain: 'all' })
    }
  }

  const [sidebarOverride, setSidebarOverride] = useState<boolean | null>(null)
  const sidebarCollapsed = sidebarOverride ?? resolveInitialCollapsed(settings)
  const [rightRailOverride, setRightRailOverride] = useState<boolean | null>(null)
  const rightRailCollapsed = rightRailOverride ?? resolveInitialRightRailCollapsed(settings)
  const [focusMode, setFocusMode] = useState(false)
  const [selectedClusterId, setSelectedClusterId] = useState(()=>typeof sessionStorage==='undefined'?'':sessionStorage.getItem('gn-selection') ?? '')
  useEffect(()=>{
    if (!hydrated || typeof sessionStorage==='undefined') return
    sessionStorage.setItem('gn-view',view)
    sessionStorage.setItem('gn-selection',selectedClusterId)
  },[view,selectedClusterId,hydrated])
  const [ledgerQueueFilter, setLedgerQueueFilter] = useState<LedgerQueueFilter>('all')
  const [ledgerQueueToken, setLedgerQueueToken] = useState(0)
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

  useEffect(() => {
    if (!hydrated || appliedHydratedDefaultsRef.current) return
    appliedHydratedDefaultsRef.current = true
    if (userInteractedRef.current) return
    setView(resolveInitialView(settings))
    setDomainFilter(resolveInitialCategory(settings))
  }, [hydrated, settings])

  const exitFocusMode = useCallback(() => {
    const snap = focusSnapshotRef.current
    focusSnapshotRef.current = null
    setFocusMode(false)
    if (snap) {
      setSidebarOverride(snap.sidebar)
      setRightRailOverride(snap.rightRail)
    } else {
      setSidebarOverride(false)
      setRightRailOverride(false)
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
      setSidebarOverride(true)
      setRightRailOverride(true)
    }
  }, [exitFocusMode, focusMode, rightRailCollapsed, setSettingsOpen, sidebarCollapsed])

  const navigateView = useCallback((nextView: ViewId) => {
    if (nextView === 'github' && !getPlatformAdapter().desktop?.github) return
    userInteractedRef.current = true
    setSettingsOpen(false)
    setView(nextView)
    updateSessionMemory({ lastView: nextView })
  }, [setSettingsOpen])

  const openAiDeskDebate = useCallback(
    (clusterId: string) => {
      setSelectedClusterId(clusterId)
      setDrawer(null)
      setAiDeskTab('debate')
      navigateView('ai_desk')
    },
    [navigateView, setDrawer],
  )

  const openChannelsAt = useCallback(
    (platform?: Platform, sourceUrl?: string, sourceLabel?: string) => {
      setChannelTarget({ platform, sourceUrl, sourceLabel: platform === 'rss' ? sourceLabel : undefined })
      // 从实时热点 / Ctrl+K 指定媒体跳转时直达单源精读。
      setChannelMode('reader')
      setDrawer(null)
      navigateView('channels')
    },
    [navigateView, setDrawer],
  )

  const toggleWorkspaceRightRail = useCallback(() => {
    userInteractedRef.current = true
    const next = !rightRailCollapsed
    if (!next && focusMode) {
      focusSnapshotRef.current = null
      setFocusMode(false)
    }
    setRightRailOverride(next)
    updateSessionMemory({ lastRightRailCollapsed: next })
  }, [focusMode, rightRailCollapsed])

  const toggleSidebar = useCallback(() => {
    userInteractedRef.current = true
    const next = !sidebarCollapsed
    if (!next && focusMode) {
      focusSnapshotRef.current = null
      setFocusMode(false)
    }
    setSidebarOverride(next)
    updateSessionMemory({ lastSidebarCollapsed: next })
  }, [focusMode, sidebarCollapsed])

  const expandWorkspaceRightRail = () => {
    userInteractedRef.current = true
    if (focusMode) {
      focusSnapshotRef.current = null
      setFocusMode(false)
    }
    if (rightRailCollapsed) {
      setRightRailOverride(false)
      updateSessionMemory({ lastRightRailCollapsed: false })
    }
  }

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
  const activeAiTab: AiDeskTab = aiDeskTab
  return {
    userInteractedRef, view, githubLanguage, setGitHubLanguage, githubTopic, setGitHubTopic, setAiDeskTab,
    watchTab, setWatchTab, highlightsCount, channelTarget, channelMode, setChannelMode, newsstandFilter,
    setNewsstandFilter, selectedCategory, setDomainFilter, customTopics, activeCustomTopic, domainFilter, sidebarCollapsed,
    rightRailCollapsed, focusMode, selectedClusterId, setSelectedClusterId, ledgerQueueFilter, setLedgerQueueFilter, ledgerQueueToken,
    setLedgerQueueToken, openChannelEntry, toggleChannelPin, reorderChannelPin, exitFocusMode, toggleFocusMode, navigateView,
    openAiDeskDebate, openChannelsAt, toggleWorkspaceRightRail, toggleSidebar, expandWorkspaceRightRail, activeAiTab,
  }
}

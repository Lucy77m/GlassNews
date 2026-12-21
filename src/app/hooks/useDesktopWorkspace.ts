import { welcomeProgress } from '@/lib/welcome-progress'
import { saveGeneratedFile } from '@/platform/save-generated-file'
import {useTopicHistory} from './useTopicHistory'
import { useI18n } from '@/i18n/useI18n'
import { SETTINGS_SECTION_I18N_KEYS } from '@/i18n'
import { customCategoryKey } from '@/lib/category-preferences'
import { buildCustomTopicIndex, matchCustomTopic } from '@/lib/custom-topic-matcher'
import { matchRuleConditionsClient } from '@/lib/automation-channels'
import type { CustomTopicRule } from '@/settings/schema'
import { buildChannelDirectory, resolveActiveChannel, type ChannelDirectoryModel } from '@/lib/channel-directory'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { showToast } from '@/lib/toast-store'
import { useReadState } from '@/lib/use-read-state'
import { dismissEditorialMenu, isWindowsEditorialMenu, useEditorialMenuOpen } from '@/lib/editorial-context-menu'
import { filterCurationCategory, filterPersonalCuratedClusters, isCurationTopicExcluded, rankPersonalCuratedClusters, restrictCurationSourceToDirect } from '@/core/personal-curation-pure'
import type { TopicCluster, SwarmCohortSnapshot } from '@/contracts/glassnews'
import type { TopicChange, TopicSnapshot, TopicTracking } from '@/contracts/workspace'
import { probeLiquidGlass } from '@/lib/liquid-glass-probe'
import { useTranslationCacheRevision } from '@/lib/translation-store'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import { applyKeywordFilterToClustersClient, filterCapsulesByCategory, filterClustersByCategory, resolveClusterCategory, type ActiveCategoryKey, isCustomCategoryKey } from '@/lib/workspace-filters'
import { alignSnapshotBacktest, buildSwarmDigest } from '@/lib/swarm-engine'
import { resolveModelSlotReadiness } from '@/core/model-slot-pure'
import { isWindowsShellCommand } from '@/core/windows-shell-pure'
import { mergeTopicChanges } from '@/core/topic-change-identity'
import { getDueReviewCapsules, getEffectiveClusters, getEffectiveTracking, getWatchingTimelineUnreadCounts, resetWorkspaceStore, useWorkspace } from '@/lib/workspace-store'
import { getPlatformAdapter } from '@/platform'
import { formatAcceleratorForDisplay } from '@/settings/defaults'
import { resolveEffectivePaperTheme } from '@/settings/apply'
import { setWindowsTrayAutoSyncPaused, toggleWindowsTrayPaper } from '@/settings/windows-tray-settings'
import { SETTINGS_SECTIONS } from '@/settings/schema'
import { updateSessionMemory, updateSettings, useDesktopSettings } from '@/settings/store'
import { getPaperTheme, type PaperThemeId } from '@/styles/palette'
import { useBackendSync } from './useBackendSync'
import { useDebateRunner } from './useDebateRunner'
import { useSwarmRunner } from './useSwarmRunner'
import { useShellOverlays } from './useShellOverlays'
import { useNavigationState } from './useNavigationState'
import { useWorkspaceHandlers } from './useWorkspaceHandlers'
import { useGlobalShortcuts } from './useGlobalShortcuts'

const EMPTY_SAVED_ARTICLES: NonNullable<ReturnType<typeof useWorkspace>['workspace']['savedArticles']> = []

export function useDesktopWorkspace(isCaptureWindow: boolean) {
  const { t } = useI18n()
  const readState = useReadState()
  const {
    settings,
    hydrated,
    storageBackend,
    credentials,
    shortcutStatus,
  } = useDesktopSettings()
  const { workspace, hydrated: workspaceHydrated, persistence } = useWorkspace()

  const {
    utilityMenuOpen, setUtilityMenuOpen, topicEditor, setTopicEditor, categoryMenuOpen, setCategoryMenuOpen, settingsRailCollapsed, setSettingsRailCollapsed, settingsOpen, setSettingsOpen, settingsSection, setSettingsSection, settingsFocusRequest, openSettingsTarget, drawer, setDrawer, commandPaletteOpen, setCommandPaletteOpen, quickCaptureOpen, setQuickCaptureOpen, exportOpen, setExportOpen, helpOpen, setHelpOpen, briefingOpen, setBriefingOpen, alerts, dismissAlert, clearAlerts, probe, setProbe,
  } = useShellOverlays({ isCaptureWindow })

  const {
    userInteractedRef, view, githubLanguage, setGitHubLanguage, githubTopic, setGitHubTopic, setAiDeskTab, watchTab, setWatchTab, highlightsCount, channelTarget, channelMode, setChannelMode, newsstandFilter, setNewsstandFilter, selectedCategory, setDomainFilter, customTopics, activeCustomTopic, domainFilter, sidebarCollapsed, rightRailCollapsed, focusMode, selectedClusterId, setSelectedClusterId, ledgerQueueFilter, setLedgerQueueFilter, ledgerQueueToken, setLedgerQueueToken, openChannelEntry, toggleChannelPin, reorderChannelPin, exitFocusMode, toggleFocusMode, navigateView, openAiDeskDebate, openChannelsAt, toggleWorkspaceRightRail, toggleSidebar, expandWorkspaceRightRail, activeAiTab,
  } = useNavigationState({ settings, hydrated, setDrawer, setSettingsOpen })

  useEffect(() => {
    const desktop = getPlatformAdapter().desktop
    if (!desktop?.onMenuCommand) return
    return desktop.onMenuCommand((command) => {
      if (isWindowsShellCommand(command)) {
        if (isCaptureWindow || !hydrated) return false
        if (command === 'windows-shell:briefing') {
          if (topicEditor) return true
          setDrawer(null)
          setCommandPaletteOpen(false)
          setQuickCaptureOpen(false)
          setExportOpen(false)
          setHelpOpen(false)
          setSettingsOpen(false)
          setBriefingOpen(true)
        } else if (command === 'windows-shell:paper') {
          updateSettings(prev => toggleWindowsTrayPaper(prev, resolveEffectivePaperTheme(prev)))
        } else {
          updateSettings(prev => setWindowsTrayAutoSyncPaused(prev, command === 'windows-shell:pause-sync'))
        }
        return true
      }
      if (command === 'open-settings') {
        setDrawer(null)
        setSettingsOpen(true)
      } else if (command === 'open-search') {
        setCommandPaletteOpen(true)
      } else if (command === 'toggle-sidebar') {
        toggleSidebar()
      }
    })
  }, [hydrated, isCaptureWindow, setBriefingOpen, setCommandPaletteOpen, setDrawer, setExportOpen,
    setHelpOpen, setQuickCaptureOpen, setSettingsOpen, toggleSidebar, topicEditor])
  useEffect(() => { setCategoryMenuOpen(false) }, [view, selectedCategory, setCategoryMenuOpen])
  useEffect(() => {
    const adapter = getPlatformAdapter()
    if (isCaptureWindow || !adapter.desktop?.onOpenUpdateCheck) return
    return adapter.desktop.onOpenUpdateCheck(() => {
      setDrawer(null)
      setSettingsSection('diagnostics')
      setSettingsOpen(true)
    })
  }, [isCaptureWindow, setDrawer, setSettingsOpen, setSettingsSection])

  useEffect(() => {
    if (settingsOpen) {
      setSettingsRailCollapsed(false)
    }
  }, [settingsOpen, setSettingsRailCollapsed])

  useEffect(() => {
    const openAudioSettings = () => {
      setDrawer(null)
      setSettingsSection('reading')
      setSettingsOpen(true)
    }
    window.addEventListener('gn:open-audio-settings', openAudioSettings)
    return () => window.removeEventListener('gn:open-audio-settings', openAudioSettings)
  }, [setDrawer, setSettingsOpen, setSettingsSection])

  const {
    directoryFeeds, syncingChannelKey, backendClusters, clustersRevision, backendSyncStatuses, adapterStatuses, backendSyncing, syncProgress, syncingAdapterId, lastSyncedAt, hasMoreClusters, loadMoreBackendClusters, ensureBackendCluster, refreshBackendState, syncAllSources, handleSwitchNetworkMode, syncSingleAdapter, refreshChannel, syncConfiguredFeeds, syncFolderFeeds,
  } = useBackendSync({ settings, isCaptureWindow, view })

  const [readingTarget,setReadingTarget]=useState<{id:string;highlight?:import('@/contracts/r8').ArticleHighlight}>()
  const effectiveClusters = useMemo(
    () => getEffectiveClusters(workspace, backendClusters),
    [backendClusters, workspace],
  )

  const curatePulse = !isCaptureWindow && view === 'realtime' && isWindowsEditorialMenu()
  const networkScopedClusters = useMemo(() => {
    if (settings.sources.networkMode === 'global') return effectiveClusters
    return effectiveClusters.flatMap(cluster => {
      const direct = cluster.sources.filter(src => src.networkTier !== 'global' || src.platform === 'manual')
      if (!direct.length) return []
      const sources = curatePulse ? direct.map(restrictCurationSourceToDirect) : direct
      if (sources.length === cluster.sources.length) return sources.some((source, index) => source !== cluster.sources[index])
        ? [{ ...cluster, sources }] : [cluster]
      // Do not auto-translate overseas items from an earlier global session in direct mode.
      const ids = new Set(sources.map(s => s.id))
      const localStances = (stances: TopicCluster['cnStances']) => stances.flatMap(stance => {
        const quotes = stance.representativeQuotes.filter(q => ids.has(q.sourceId))
        return quotes.length ? [{ ...stance, representativeQuotes: quotes, stanceSummary: quotes[0].text }] : []
      })
      return [{ ...cluster, sources, headline: sources[0].title, neutralSummary: sources[0].excerpt,
        cnStances: localStances(cluster.cnStances), enStances: localStances(cluster.enStances),
        temperatureGapScore: 0, temperatureGapLabel: t('common.waitingForMoreSignalsIn') }]
    })
  }, [curatePulse, effectiveClusters, settings.sources.networkMode, t])
  const categoryExclusions = curatePulse ? settings.reading.categoryExclusions : undefined
  const curated = useMemo(() => filterPersonalCuratedClusters(
    networkScopedClusters,
    curatePulse ? settings.sources.mutedSources : undefined,
    curatePulse ? settings.reading.hiddenTopicIds : undefined,
    t('common.waitingForMoreSignalsIn'),
  ), [curatePulse, networkScopedClusters, settings.sources.mutedSources, settings.reading.hiddenTopicIds, t])

  const keywordFiltered = useMemo(() => {
    const filtered = applyKeywordFilterToClustersClient(
      curated.visible, settings.sources.mutedKeywords, settings.sources.boostKeywords,
    )
    const rules = settings.automation?.rules.filter((rule) => rule.enabled && (rule.actions.mute || rule.actions.pinBoost)) ?? []
    let muted = 0
    const visible = filtered.visible.flatMap((cluster) => {
      const matched = rules.filter((rule) => matchRuleConditionsClient(rule.conditions, cluster))
      if (matched.some((rule) => rule.actions.mute)) { muted++; return [] }
      return [{ ...cluster, ruleBoosted: matched.some((rule) => rule.actions.pinBoost) }]
    })
    return { visible, mutedCount: curated.mutedCount + filtered.mutedCount + muted }
  }, [curated, settings.sources.boostKeywords, settings.sources.mutedKeywords, settings.automation?.rules])

  const shouldIndexTopics = customTopics.length > 0 || Boolean(topicEditor)
  const translationCacheRevision = useTranslationCacheRevision(shouldIndexTopics)
  const customTopicIndex = useMemo(() => shouldIndexTopics ? buildCustomTopicIndex(keywordFiltered.visible, settings) : [],
    [keywordFiltered.visible, settings, shouldIndexTopics, translationCacheRevision])
  const customTopicMatches = useMemo(() => new Map(customTopics.map((rule) => {
    const automationRule = settings.automation?.rules.find((item) => `rule-${item.id}` === rule.id)
    return [
      customCategoryKey(rule.id),
      automationRule
        ? keywordFiltered.visible.filter((cluster) => matchRuleConditionsClient(automationRule.conditions, cluster))
        : matchCustomTopic(rule, customTopicIndex),
    ]
  })), [customTopics, customTopicIndex, keywordFiltered.visible, settings.automation?.rules])

  const includeBroadAi = settings.reading.aiCircleIncludeBroadMentions === true
  const filteredClusters = useMemo(() => {
    const matching = isCustomCategoryKey(domainFilter) ? customTopicMatches.get(domainFilter) ?? []
      : filterClustersByCategory(keywordFiltered.visible, domainFilter, { includeBroad: includeBroadAi })
    const eligible = filterCurationCategory(matching, domainFilter, categoryExclusions)
    return curatePulse ? rankPersonalCuratedClusters(
      eligible, settings.sources.demotedSources, settings.sources.mutedSources, (id) => workspace.trackings[id]?.pinned === true,
    ) : eligible
  }, [customTopicMatches, domainFilter, keywordFiltered.visible, includeBroadAi, categoryExclusions,
    curatePulse, settings.sources.demotedSources, settings.sources.mutedSources, workspace.trackings])

  const activeCluster = useMemo<TopicCluster | null>(
    () =>
      filteredClusters.find((c) => c.id === selectedClusterId) ??
      filteredClusters[0] ??
      (curatePulse || isCustomCategoryKey(domainFilter) ? null : keywordFiltered.visible[0]) ??
      null,
    [curatePulse, domainFilter, filteredClusters, keywordFiltered.visible, selectedClusterId],
  )

  const {
    setBackendDebates, backendDebateRuns, setBackendDebateRuns, debateRunning, debateError, activeDebate, runActiveDebate,
  } = useDebateRunner({ settings, activeCluster, credentials })

  const swarmRunner = useSwarmRunner({ settings, cluster: activeCluster, credentials })

  const historyId=drawer?.kind==='changelog'?drawer.clusterId:activeCluster?.id
  const watchedTopicIds = useMemo(
    () => Object.keys(workspace.trackings).filter((topicId) => {
      const tracking = getEffectiveTracking(workspace, topicId)
      return tracking.pinned || tracking.status !== 'untracked'
    }),
    [workspace],
  )
  const {backendSnapshots,backendChanges}=useTopicHistory(historyId,view==='watchlist',watchedTopicIds,clustersRevision)
  const ensuredTrackedRef = useRef(new Set<string>())
  useEffect(() => {
    if (view !== 'watchlist') return
    const present = new Set(effectiveClusters.map((cluster) => cluster.id))
    for (const topicId of watchedTopicIds) {
      if (present.has(topicId) || ensuredTrackedRef.current.has(topicId)) continue
      ensuredTrackedRef.current.add(topicId)
      void ensureBackendCluster(topicId)
    }
  }, [effectiveClusters, ensureBackendCluster, view, watchedTopicIds])
  const visibleSnapshots = useMemo<TopicSnapshot[]>(
    () => [
      ...workspace.snapshots,
      ...backendSnapshots.map((snapshot) => ({ ...snapshot, version: 1 as const })),
    ],
    [backendSnapshots, workspace.snapshots],
  )
  const visibleChanges = useMemo<TopicChange[]>(
    () => mergeTopicChanges([...backendChanges, ...workspace.changes], workspace.backendChangeReadAt),
    [backendChanges, workspace.changes, workspace.backendChangeReadAt],
  )

  const swarmDigest = useMemo(() => {
    const run = swarmRunner.activeRun ?? swarmRunner.baselineRun
    if (!run) return null
    return buildSwarmDigest(run)
  }, [swarmRunner.activeRun, swarmRunner.baselineRun])

  const swarmBacktest = useMemo(() => {
    const run = swarmRunner.activeRun ?? swarmRunner.baselineRun
    if (!run) return []
    const scoped = visibleSnapshots.filter((snapshot) => snapshot.topicId === run.topicId)
    return alignSnapshotBacktest(
      scoped.map((snapshot) => ({
        id: snapshot.id,
        createdAt: snapshot.createdAt,
        cnSentimentAvg: snapshot.cnSentimentAvg,
        enSentimentAvg: snapshot.enSentimentAvg,
        sourceIds: snapshot.sourceIds,
      })),
      run.startedAt,
    )
  }, [swarmRunner.activeRun, swarmRunner.baselineRun, visibleSnapshots])

  const openSwarmForCluster = useCallback((clusterId: string) => {
    setSelectedClusterId(clusterId)
    setDrawer(null)
    setAiDeskTab('swarm')
    navigateView('ai_desk')
  }, [navigateView, setAiDeskTab, setDrawer, setSelectedClusterId])

  const applySuggestedSwarmModel = useCallback(() => {
    const suggestion = swarmRunner.slot.suggestion
    if (!suggestion) return
    updateSettings((current) => ({
      ...current,
      byok: {
        ...current.byok,
        slots: {
          ...current.byok.slots,
          swarmAgentModel: { providerId: suggestion.providerId, model: suggestion.model },
        },
      },
    }))
    showToast(t('common.theDeductionModelHasBeen', { label: suggestion.label }))
  }, [swarmRunner.slot.suggestion, t])

  const openSwarmInterview = useCallback(
    (payload: {
      runId: string
      cohort: SwarmCohortSnapshot['cohorts'][number]
      stepHour: number
      activeVariables: string[]
    }) => {
      if (!activeCluster) return
      setDrawer({
        kind: 'interview',
        clusterId: activeCluster.id,
        cohort: payload.cohort,
        stepHour: payload.stepHour,
        activeVariables: payload.activeVariables,
        runId: payload.runId,
      })
    },
    [activeCluster, setDrawer],
  )

  const filteredCapsules = useMemo(
    () => filterCapsulesByCategory(workspace.capsules, keywordFiltered.visible, activeCustomTopic?.scope ?? (isCustomCategoryKey(domainFilter) ? 'all' : domainFilter), { includeBroad: includeBroadAi }),
    [workspace.capsules, keywordFiltered.visible, domainFilter, activeCustomTopic?.scope, includeBroadAi],
  )

  const effectiveTrackings = useMemo(() => {
    const map: Record<string, TopicTracking> = {}
    for (const item of effectiveClusters) {
      map[item.id] = getEffectiveTracking(workspace, item.id)
    }
    return map
  }, [effectiveClusters, workspace])

  const { byTopic: unreadCountByTopic, total: unreadWatchingCount } = useMemo(
    () => getWatchingTimelineUnreadCounts(workspace, visibleChanges),
    [workspace, visibleChanges],
  )

  const savedArticles = workspace.savedArticles ?? EMPTY_SAVED_ARTICLES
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
      ai: filterCurationCategory(filterClustersByCategory(keywordFiltered.visible, 'ai', { includeBroad: includeBroadAi }), 'ai', categoryExclusions).length,
      hot: 0,
      tech: 0,
      finance: 0,
      society: 0,
      culture: 0,
      sports: 0,
    }
    for (const c of keywordFiltered.visible) {
      const cat = resolveClusterCategory(c)
      if (cat !== 'ai' && !isCurationTopicExcluded(c.id, cat, categoryExclusions)) counts[cat] += 1
    }
    for (const [id, matches] of customTopicMatches) counts[id] = filterCurationCategory(matches, id, categoryExclusions).length
    return counts
  }, [customTopicMatches, keywordFiltered.visible, includeBroadAi, categoryExclusions])

  const hasConfiguredAiProvider = useMemo(
    () =>
      settings.byok.providers.some(
        (provider) =>
          provider.enabled &&
          (provider.kind === 'ollama' || Boolean(credentials[provider.id]?.configured)),
      ),
    [credentials, settings.byok.providers],
  )

  const debateSlotReadiness = useMemo(
    () => resolveModelSlotReadiness(settings.byok, credentials, 'fastDebateModel'),
    [credentials, settings.byok],
  )
  const debateModelReady = debateSlotReadiness.ready
  const debateModelBlockedReason = debateSlotReadiness.ready ? undefined : debateSlotReadiness.reason

  const refreshProbe = useCallback(() => {
    setProbe(probeLiquidGlass())
  }, [setProbe])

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
  const editorialMenuOpen = useEditorialMenuOpen()
  const hasAnyOverlay = hasDrawer || hasBlockingModal || editorialMenuOpen
  useEffect(() => {
    if (hasDrawer || hasBlockingModal || settingsOpen || persistence.recovery) dismissEditorialMenu()
  }, [hasDrawer, hasBlockingModal, settingsOpen, persistence.recovery])
  useEffect(() => () => dismissEditorialMenu(), [view])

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

  const [lastDrawer, setLastDrawer] = useState(drawer)
  if (drawer && drawer !== lastDrawer) setLastDrawer(drawer)
  const activeDrawerPayload = drawer ?? (drawerPresence.mounted ? lastDrawer : null)


  const handleDomainSelect = useCallback((category: ActiveCategoryKey) => {
    if (category !== domainFilter) welcomeProgress.navigate()
    userInteractedRef.current = true
    setDomainFilter(category)
    setSettingsOpen(false)
    if (category !== 'all') {
      const matching = isCustomCategoryKey(category) ? customTopicMatches.get(category) ?? []
        : filterClustersByCategory(keywordFiltered.visible, category, { includeBroad: includeBroadAi })
      const subset = filterCurationCategory(matching, category, categoryExclusions)
      if (subset.length > 0) {
        setSelectedClusterId((current) => subset.some((c) => c.id === current) ? current : subset[0]!.id)
      }
    }
    updateSessionMemory(isCustomCategoryKey(category)
      ? { lastCustomTopicId: category.slice('custom:'.length), lastDomain: 'all' }
      : { lastCustomTopicId: undefined, lastDomain: category })
  }, [domainFilter, customTopicMatches, keywordFiltered.visible, setDomainFilter, setSelectedClusterId, setSettingsOpen, userInteractedRef, includeBroadAi, categoryExclusions])

  const openTopicEditor = useCallback((scope: CustomTopicRule['scope'], rule?: CustomTopicRule) => {
    setTopicEditor({ scope, rule })
  }, [setTopicEditor])
  const closeTopicEditor = useCallback(() => setTopicEditor(null), [setTopicEditor])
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
      { label: t('common.editorialTopic'), run: () => openTopicEditor(rule.scope, rule) },
      { label: rule.promotedToSidebar ? t('common.moveOutSidebar') : t('common.showInSidebar'),
        run: () => updateSettings((current) => ({ ...current, navigation: { ...current.navigation,
          customTopics: current.navigation.customTopics.map((item) => item.id === rule.id
            ? { ...item, promotedToSidebar: !item.promotedToSidebar } : item) } })) },
      { label: t('common.deleteTopic'),
        run: () => {
          if (!window.confirm(t('common.deleteTopic2') + rule.label + '」？')) return
          updateSettings((current) => ({ ...current, navigation: { ...current.navigation,
            customTopics: current.navigation.customTopics.filter((item) => item.id !== rule.id) } }))
        } },
    ]
  }

  const handleSelectPaperTheme = (nextTheme: PaperThemeId) => {
    updateSettings((s) => ({
      ...s,
      appearance: { ...s.appearance, paperTheme: nextTheme },
    }))
    const spec = getPaperTheme(nextTheme)
    showToast(t('common.switchedTo', { label: spec.label, inkLabel: spec.inkLabel }))
  }

  const effectiveRightRailCollapsed = settingsOpen ? settingsRailCollapsed : rightRailCollapsed
  const handleToggleRightRail = () => {
    if (settingsOpen) {
      setSettingsRailCollapsed((c) => !c)
    } else {
      toggleWorkspaceRightRail()
    }
  }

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
  }, [setDrawer, setSettingsOpen, setSettingsSection])

  const openSourcesSettings = useCallback(() => {
    setDrawer(null)
    setSettingsSection('sources')
    setSettingsOpen(true)
  }, [setDrawer, setSettingsOpen, setSettingsSection])

  const {
    saveCapsule, handleVerifyCapsule, handleDeleteCapsule, handleSnoozeCapsule, handleResumeCapsule, handleMuteReminders7d, handleSetTrackingStatus, handleTogglePin, handleSaveSnapshot, runOfflineSnapshotForArticle, handleToggleSaveArticle, handleUpdateSavedArticleMeta, handleMarkArticleRead, handleCaptureSubmit,
  } = useWorkspaceHandlers({ isCaptureWindow, settings, hydrated, workspace, workspaceHydrated, setAiDeskTab, setDomainFilter, domainFilter, setSelectedClusterId, setQuickCaptureOpen, backendClusters, refreshBackendState, ensureBackendCluster, activeCluster, effectiveTrackings, resolveEffectiveCluster, navigateView, openTranslationSettings })
  useGlobalShortcuts({ isCaptureWindow, settings, view, setAiDeskTab, topicEditor, focusMode, setSettingsRailCollapsed, settingsOpen, setSettingsOpen, setDrawer, setCommandPaletteOpen, setQuickCaptureOpen, setExportOpen, setHelpOpen, setBriefingOpen, setLedgerQueueFilter, setLedgerQueueToken, filteredClusters, activeCluster, hasAnyOverlay, exitFocusMode, toggleFocusMode, navigateView, toggleWorkspaceRightRail, toggleSidebar, handleCaptureSubmit })

  const settingsSectionLabel = t(SETTINGS_SECTION_I18N_KEYS[settingsSection])

  const handleExportRecoveryReport = useCallback(async () => {
    const report = [
      t('common.glassnewsWorkbenchRecoveryDiagnosticReport'),
      t('common.generationTime', { v0: new Date().toISOString() }),
      t('common.runtime', { runtime: getPlatformAdapter().runtime }),
      t('common.storageBackend', { storageBackend: getPlatformAdapter().storageBackend }),
      '',
      t('common.readError'),
      persistence.recovery ?? t('common.unknownError'),
      '',
      t('common.noteTheOriginalArchiveFile'),
    ].join('\n')
    try {
      const filename = `glassnews-recovery-${Date.now()}.txt`
      const result = await saveGeneratedFile(filename, report)
      if (result === 'canceled') return
      if (result === 'failed') return showToast(t('common.exportFailedPleaseManuallyRecord'))
      showToast(t('common.recoveryDiagnosticReportExported'))
    } catch {
      showToast(t('common.exportFailedPleaseManuallyRecord'))
    }
  }, [persistence.recovery, t])

  const handleBackupAndReset = useCallback(() => {
    void resetWorkspaceStore([], [])
      .then(() => window.location.reload())
      .catch(() => showToast(t('common.resetFailedOriginalArchiveIs')))
  }, [t])

  const activeClusterHasBilingual = Boolean(
    activeCluster && activeCluster.cnStances.length > 0 && activeCluster.enStances.length > 0,
  )

  const channelDirectory: ChannelDirectoryModel = useMemo(
    () => view === 'channels'
      ? buildChannelDirectory(settings, adapterStatuses, directoryFeeds)
      : { groups: [], entries: [], pinned: [], customSubscriptions: [] },
    [view, settings, adapterStatuses, directoryFeeds],
  )
  const activeChannel = resolveActiveChannel(channelDirectory, channelTarget)

  return {
    refreshBackendState,
    settings, storageBackend, credentials, shortcutStatus, view, githubLanguage, setGitHubLanguage,
    githubTopic, setGitHubTopic, setAiDeskTab, watchTab, setWatchTab, highlightsCount, setUtilityMenuOpen,
    readingTarget,setReadingTarget,setDomainFilter,
    channelMode, setChannelMode, setNewsstandFilter, setCategoryMenuOpen, domainFilter, sidebarCollapsed, focusMode,
    settingsRailCollapsed, settingsOpen, setSettingsOpen, settingsSection, setSettingsSection, settingsFocusRequest, openSettingsTarget, drawer, setDrawer,
    setCommandPaletteOpen, setQuickCaptureOpen, setExportOpen, setHelpOpen, probe, backendSyncStatuses, adapterStatuses, directoryFeeds,
    backendSyncing, syncProgress, syncingAdapterId, lastSyncedAt, syncAllSources, handleSwitchNetworkMode, syncSingleAdapter, openChannelEntry,
    hasMoreClusters, loadMoreBackendClusters,
    toggleChannelPin, reorderChannelPin, syncConfiguredFeeds, syncFolderFeeds, activeCluster, unreadWatchingCount, savedArticles, dueReviewCapsules,
    categoryCounts, refreshProbe, hasDrawer, hasBlockingModal, settingsPresence, exitFocusMode, navigateView,
    toggleSidebar, handleDomainSelect, createTopicFromSidebar, getTopicActions, effectiveRightRailCollapsed, handleToggleRightRail, openSourcesSettings,
    settingsSectionLabel, channelDirectory, activeChannel, activeAiTab, effectiveClusters, captureShortcutLabel, translationEngineReady,
    clustersRevision, ensureBackendCluster, handleCaptureSubmit, persistence, topicEditor, customTopics, rightRailCollapsed, setSelectedClusterId, briefingOpen,
    setBriefingOpen, alerts, dismissAlert, clearAlerts, visibleSnapshots, visibleChanges, keywordFiltered,
    customTopicIndex, filteredClusters, activeDebate, resolveEffectiveCluster, drawerPresence, commandPalettePresence, capturePresence,
    exportPresence, helpPresence, activeDrawerPayload, toggleFocusMode, openAiDeskDebate, openChannelsAt, toggleWorkspaceRightRail,
    closeTopicEditor, saveCustomTopic, handleSelectPaperTheme, openTranslationSettings, activeClusterHasBilingual, readState, workspaceHydrated,
    channelTarget, newsstandFilter, syncingChannelKey, activeCustomTopic, ledgerQueueFilter, ledgerQueueToken, setBackendDebates,
    backendDebateRuns, debateRunning, debateError, refreshChannel, customTopicMatches, runActiveDebate, filteredCapsules, allLedgerCapsules: workspace.capsules,
    effectiveTrackings, unreadCountByTopic, savedUrlSet, hasConfiguredAiProvider, debateModelReady, debateModelBlockedReason, webViewSuppressed, openTopicEditor, expandWorkspaceRightRail,
    saveCapsule, handleVerifyCapsule, handleDeleteCapsule, handleSnoozeCapsule, handleResumeCapsule, handleMuteReminders7d, handleSetTrackingStatus,
    handleTogglePin, handleSaveSnapshot, runOfflineSnapshotForArticle, handleToggleSaveArticle, handleUpdateSavedArticleMeta, handleMarkArticleRead, handleExportRecoveryReport,
    handleBackupAndReset,
    swarmRunner, swarmDigest, swarmBacktest, openSwarmForCluster, applySuggestedSwarmModel, openSwarmInterview,
  }
}

export type DesktopWorkspace = ReturnType<typeof useDesktopWorkspace>

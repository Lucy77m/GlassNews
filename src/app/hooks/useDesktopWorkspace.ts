import { useReadState } from '@/lib/use-read-state'
import { useWorkspace } from '@/lib/workspace-store'
import { useDesktopSettings } from '@/settings/store'
import { useShellOverlays } from './useShellOverlays'
import { useNavigationState } from './useNavigationState'
import { useWorkspaceHandlers } from './useWorkspaceHandlers'
import { useGlobalShortcuts } from './useGlobalShortcuts'
import { useWorkspaceData } from './useWorkspaceData'
import { useWorkspaceReading } from './useWorkspaceReading'
import { useWorkspaceLayers } from './useWorkspaceLayers'
import { useWorkspaceNavigation } from './useWorkspaceNavigation'

/** Joins navigation, layers, reading and data into the one object the shell and views read. */
export function useDesktopWorkspace(isCaptureWindow: boolean) {
  const readState = useReadState()
  const desktop = useDesktopSettings()
  const store = useWorkspace()
  const { settings, hydrated, storageBackend, credentials, shortcutStatus } = desktop
  const { workspace, hydrated: workspaceHydrated, persistence } = store
  const overlays = useShellOverlays({ isCaptureWindow })
  const {
    topicEditor, settingsRailCollapsed, setSettingsRailCollapsed, settingsOpen, setSettingsOpen, settingsSection,
    setSettingsSection, settingsFocusRequest, openSettingsTarget, drawer, setDrawer, setCommandPaletteOpen,
    setQuickCaptureOpen, setExportOpen, setHelpOpen, briefingOpen, setBriefingOpen, alerts, dismissAlert, clearAlerts,
    probe,
  } = overlays
  const nav = useNavigationState({ settings, hydrated, setDrawer, setSettingsOpen })
  const {
    view, githubLanguage, setGitHubLanguage, githubTopic, setGitHubTopic, setAiDeskTab, watchTab, setWatchTab,
    highlightsCount, channelTarget, channelMode, setChannelMode, newsstandFilter, setNewsstandFilter, setDomainFilter,
    customTopics, activeCustomTopic, domainFilter, sidebarCollapsed, rightRailCollapsed, focusMode,
    setSelectedClusterId, ledgerQueueFilter, setLedgerQueueFilter, ledgerQueueToken, setLedgerQueueToken,
    openChannelEntry, toggleChannelPin, reorderChannelPin, exitFocusMode, toggleFocusMode, navigateView,
    openAiDeskDebate, openChannelsAt, toggleWorkspaceRightRail, toggleSidebar, expandWorkspaceRightRail, activeAiTab,
  } = nav

  const data = useWorkspaceData({ isCaptureWindow, desktop, store, overlays, nav })
  const {
    directoryFeeds, syncingChannelKey, backendClusters, clustersRevision, backendSyncStatuses, adapterStatuses,
    backendSyncing, syncProgress, syncingAdapterId, lastSyncedAt, hasMoreClusters, loadMoreBackendClusters,
    ensureBackendCluster, refreshBackendState, syncAllSources, handleSwitchNetworkMode, syncSingleAdapter,
    refreshChannel, syncConfiguredFeeds, syncFolderFeeds, topicVisibility, effectiveClusters, keywordFiltered, customTopicIndex,
    customTopicMatches, filteredClusters, activeCluster, categoryCounts, resolveEffectiveCluster, captureShortcutLabel,
    hasConfiguredAiProvider, debateModelReady, debateModelBlockedReason, translationEngineReady,
    handleExportRecoveryReport, handleBackupAndReset, activeClusterHasBilingual, channelDirectory, activeChannel,
  } = data

  const {
    readingTarget, setReadingTarget, setBackendDebates, backendDebateRuns, debateRunning, debateError, activeDebate,
    runActiveDebate, retryDebateHistory, swarmRunner, visibleSnapshots, visibleChanges, swarmDigest, swarmBacktest,
    openSwarmForCluster, applySuggestedSwarmModel, openSwarmInterview, filteredCapsules, effectiveTrackings,
    unreadCountByTopic, unreadWatchingCount, savedArticles, savedUrlSet, dueReviewCapsules,
  } = useWorkspaceReading({ desktop, store, overlays, nav, data })

  const {
    refreshProbe, hasDrawer, hasBlockingModal, hasAnyOverlay, webViewSuppressed, settingsPresence, drawerPresence,
    commandPalettePresence, capturePresence, exportPresence, helpPresence, activeDrawerPayload, handleSelectPaperTheme,
    openTranslationSettings, openSourcesSettings, settingsSectionLabel,
  } = useWorkspaceLayers({ store, overlays, nav })

  const {
    handleDomainSelect, openTopicEditor, closeTopicEditor, createTopicFromSidebar, saveCustomTopic, getTopicActions,
    effectiveRightRailCollapsed, handleToggleRightRail,
  } = useWorkspaceNavigation({ isCaptureWindow, desktop, overlays, nav, data })

  const {
    saveCapsule, handleVerifyCapsule, handleDeleteCapsule, handleSnoozeCapsule, handleResumeCapsule, handleMuteReminders7d, handleSetTrackingStatus, handleTogglePin, handleSaveSnapshot, runOfflineSnapshotForArticle, handleToggleSaveArticle, handleUpdateSavedArticleMeta, handleMarkArticleRead, handleCaptureSubmit,
  } = useWorkspaceHandlers({ isCaptureWindow, settings, hydrated, workspace, workspaceHydrated, setAiDeskTab, setDomainFilter, domainFilter, setSelectedClusterId, setQuickCaptureOpen, backendClusters, refreshBackendState, ensureBackendCluster, activeCluster, effectiveTrackings, resolveEffectiveCluster, navigateView, openTranslationSettings })
  useGlobalShortcuts({ isCaptureWindow, settings, view, setAiDeskTab, topicEditor, focusMode, setSettingsRailCollapsed, settingsOpen, setSettingsOpen, setDrawer, setCommandPaletteOpen, setQuickCaptureOpen, setExportOpen, setHelpOpen, setBriefingOpen, setLedgerQueueFilter, setLedgerQueueToken, filteredClusters, activeCluster, hasAnyOverlay, exitFocusMode, toggleFocusMode, navigateView, toggleWorkspaceRightRail, toggleSidebar, handleCaptureSubmit })

  return {
    refreshBackendState,
    settings, storageBackend, credentials, shortcutStatus, view, githubLanguage, setGitHubLanguage,
    githubTopic, setGitHubTopic, setAiDeskTab, watchTab, setWatchTab, highlightsCount,
    readingTarget,setReadingTarget,setDomainFilter,
    channelMode, setChannelMode, setNewsstandFilter, domainFilter, sidebarCollapsed, focusMode,
    settingsRailCollapsed, settingsOpen, setSettingsOpen, settingsSection, setSettingsSection, settingsFocusRequest, openSettingsTarget, drawer, setDrawer,
    setCommandPaletteOpen, setQuickCaptureOpen, setExportOpen, setHelpOpen, probe, backendSyncStatuses, adapterStatuses, directoryFeeds,
    backendSyncing, syncProgress, syncingAdapterId, lastSyncedAt, syncAllSources, handleSwitchNetworkMode, syncSingleAdapter, openChannelEntry,
    hasMoreClusters, loadMoreBackendClusters,
    toggleChannelPin, reorderChannelPin, syncConfiguredFeeds, syncFolderFeeds, activeCluster, unreadWatchingCount, savedArticles, dueReviewCapsules,
    categoryCounts, refreshProbe, hasDrawer, hasBlockingModal, settingsPresence, exitFocusMode, navigateView,
    toggleSidebar, handleDomainSelect, createTopicFromSidebar, getTopicActions, effectiveRightRailCollapsed, handleToggleRightRail, openSourcesSettings,
    settingsSectionLabel, channelDirectory, activeChannel, activeAiTab, effectiveClusters, captureShortcutLabel, translationEngineReady,
    clustersRevision, ensureBackendCluster, handleCaptureSubmit, persistence, topicEditor, customTopics, rightRailCollapsed, setSelectedClusterId, briefingOpen,
    setBriefingOpen, alerts, dismissAlert, clearAlerts, visibleSnapshots, visibleChanges, topicVisibility, keywordFiltered,
    customTopicIndex, filteredClusters, activeDebate, resolveEffectiveCluster, drawerPresence, commandPalettePresence, capturePresence,
    exportPresence, helpPresence, activeDrawerPayload, toggleFocusMode, openAiDeskDebate, openChannelsAt, toggleWorkspaceRightRail,
    closeTopicEditor, saveCustomTopic, handleSelectPaperTheme, openTranslationSettings, activeClusterHasBilingual, readState, workspaceHydrated,
    channelTarget, newsstandFilter, syncingChannelKey, activeCustomTopic, ledgerQueueFilter, ledgerQueueToken, setBackendDebates,
    backendDebateRuns, debateRunning, debateError, refreshChannel, customTopicMatches, runActiveDebate, retryDebateHistory, filteredCapsules, allLedgerCapsules: workspace.capsules,
    effectiveTrackings, unreadCountByTopic, savedUrlSet, hasConfiguredAiProvider, debateModelReady, debateModelBlockedReason, webViewSuppressed, openTopicEditor, expandWorkspaceRightRail,
    saveCapsule, handleVerifyCapsule, handleDeleteCapsule, handleSnoozeCapsule, handleResumeCapsule, handleMuteReminders7d, handleSetTrackingStatus,
    handleTogglePin, handleSaveSnapshot, runOfflineSnapshotForArticle, handleToggleSaveArticle, handleUpdateSavedArticleMeta, handleMarkArticleRead, handleExportRecoveryReport,
    handleBackupAndReset,
    swarmRunner, swarmDigest, swarmBacktest, openSwarmForCluster, applySuggestedSwarmModel, openSwarmInterview,
  }
}

export type DesktopWorkspace = ReturnType<typeof useDesktopWorkspace>

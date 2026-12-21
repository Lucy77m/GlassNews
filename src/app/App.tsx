import {sidebarHealth} from '@/lib/sidebar-health'
import { ChannelDirectory } from '@/components/shell/ChannelDirectory'
import { ContextTabs } from '@/components/shell/ContextTabs'
import { showToast } from '@/lib/toast-store'
import {lazy,Suspense} from 'react'
const CaptureWindowView=lazy(()=>import('@/components/modals/QuickCaptureModal').then(m=>({default:m.CaptureWindowView})))
const SettingsOverlay=lazy(()=>import('@/components/settings/SettingsOverlay').then(m=>({default:m.SettingsOverlay})))
import { AppShell } from '@/components/shell/AppShell'
import { CATEGORY_LABELS } from '@/lib/workspace-filters'
import { getPlatformAdapter } from '@/platform'
import { GitHubSidebarNav } from '@/views/github/GitHubSidebarNav'
import { useDesktopWorkspace } from './hooks/useDesktopWorkspace'
import { useWindowDropImport } from './hooks/useWindowDropImport'
import { DropImportOverlay } from '@/components/shell/DropImportOverlay'
import { submitStandaloneCapture } from '@/lib/capture-standalone'
import { QuickSetupStrip } from '@/components/pulse/QuickSetupStrip'
import { ActiveViewRouter } from './components/ActiveViewRouter'
import { resolveEffectivePaperTheme } from '@/settings/apply'
import { WorkspaceModals } from './components/WorkspaceModals'
import { useI18n } from '@/i18n/useI18n'

export type { ToastPayload } from '@/lib/toast-store'

export default function App() {
  return window.location.hash === '#capture' || window.location.hash === '#/capture'
    ? <CaptureWindowApp />
    : <MainDesktopApp />
}

function MainDesktopApp() {
  const { t } = useI18n()
  
  const workspace = useDesktopWorkspace(false)
  const {
    settings,
    storageBackend,
    credentials,
    shortcutStatus,
    view,
    githubLanguage,
    setGitHubLanguage,
    githubTopic,
    setGitHubTopic,
    setAiDeskTab,
    watchTab,
    setWatchTab,
    highlightsCount,
    setUtilityMenuOpen,
    channelMode,
    setChannelMode,
    setNewsstandFilter,
    setCategoryMenuOpen,
    domainFilter,
    sidebarCollapsed,
    focusMode,
    settingsRailCollapsed,
    settingsOpen,
    setSettingsOpen,
    settingsSection,
    setSettingsSection,
    settingsFocusRequest,
    openSettingsTarget,
    drawer,
    setDrawer,
    setCommandPaletteOpen,
    setQuickCaptureOpen,
    setExportOpen,
    setHelpOpen,
    probe,
    backendSyncStatuses,
    adapterStatuses, directoryFeeds,
    backendSyncing,
    syncProgress,
    syncingAdapterId,
    lastSyncedAt,
    syncAllSources,
    handleSwitchNetworkMode,
    syncSingleAdapter,
    openChannelEntry,
    toggleChannelPin,
    reorderChannelPin,
    syncConfiguredFeeds,
    activeCluster,
    unreadWatchingCount,
    savedArticles,
    dueReviewCapsules,
    categoryCounts,
    refreshProbe,
    hasDrawer,
    hasBlockingModal,
    settingsPresence,
    exitFocusMode,
    navigateView,
    toggleSidebar,
    handleDomainSelect,
    createTopicFromSidebar,
    getTopicActions,
    effectiveRightRailCollapsed,
    handleToggleRightRail,
    openSourcesSettings,
    settingsSectionLabel,
    channelDirectory,
    activeChannel,
    activeAiTab,
    rightRailCollapsed,
  } = workspace
  const drop = useWindowDropImport({
    enabled: getPlatformAdapter().desktop?.platform === 'win32',
    blocked: hasBlockingModal || hasDrawer || settingsPresence.mounted || workspace.capturePresence.mounted,
    openCapture: setQuickCaptureOpen,
  })
  const localDropOpen = Boolean(drop.localDocument)
  return (
    <AppShell
      view={view}
      hideRailToggle={view === 'channels' && channelMode === 'overview'}
      contextLabel={view === 'channels' ? (
        channelMode === 'overview' ? t('common.newsstandOverview') : (
          <>
            <button type="button" className="app-no-drag cursor-pointer hover:text-[var(--ink)] hover:underline"
              title={t('common.returnToTheNewsstandOf')}
              onClick={() => {
                if (activeChannel) setNewsstandFilter(activeChannel.category)
                setChannelMode('overview')
              }}>
              {activeChannel ? CATEGORY_LABELS[activeChannel.category] : t('common.all')}
            </button>
            <span aria-hidden> / </span>
            <span className="truncate text-[var(--ink)]">{activeChannel?.label ?? t('common.channel')}</span>
          </>
        )
      )
        : view === 'ai_desk' ? (
          activeAiTab === 'debate' ? t('common.multiPartyResearchAndJudgment') : activeAiTab === 'swarm' ? t('common.trendDeduction') : t('common.forecastReview')
        ) : undefined}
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
        <ContextTabs label={t('common.switchBetweenFollowingAndFavorites')} value={watchTab} onChange={setWatchTab}
          items={[
            ['topics', t('common.focusOnIssues')],
            ['saved', t('common.collectArticles'), savedArticles.length],
            ['highlights', t('common.highlightExcerpt'), highlightsCount],
            ['dossiers', t('dossier.tabLabel')],
          ]} />
      ) : view === 'ai_desk' ? (
        <ContextTabs label={t('common.aiResearchAndJudgmentOf')} value={activeAiTab} onChange={setAiDeskTab}
          items={[['debate', t('common.multiPartyResearchAndJudgment')], ['swarm', t('common.trendDeduction')], ['ledger', t('common.forecastReview'), dueReviewCapsules.length]]} />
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
      keymap={settings.shortcuts.keymap}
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
      syncProgress={syncProgress}
      lastSyncedAt={lastSyncedAt}
      networkMode={settings.sources.networkMode}
      onToggleNetworkMode={() =>
        handleSwitchNetworkMode(
          settings.sources.networkMode === 'global' ? 'cn-direct' : 'global',
        )
      }
      adapterStatuses={sidebarHealth(settings.sources,adapterStatuses,directoryFeeds)}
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
      hasBlockingModal={hasBlockingModal || localDropOpen}
      contrastOpen={drawer?.kind === 'contrast'}
      onToggleSettings={() => {
        setDrawer(null)
        setSettingsOpen((prev) => !prev)
      }}
      onCloseSettings={() => setSettingsOpen(false)}
      onOpenCopilotModelSettings={() => openSettingsTarget('model-providers')}
      unreadWatchingCount={unreadWatchingCount}
      savedArticlesCount={savedArticles.length}
      dueReviewCount={dueReviewCapsules.length}
      probe={probe}
      quickSetup={<QuickSetupStrip settings={settings} onSwitchNetworkMode={handleSwitchNetworkMode} />}
      mainOverlay={
        settingsPresence.mounted ? (
          <Suspense fallback={<p role="status">{t('common.loading')}</p>}><SettingsOverlay
            section={settingsSection}
            onSectionChange={setSettingsSection}
            externalFocusRequest={settingsFocusRequest}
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
            onRefreshBackend={workspace.refreshBackendState}
            onSyncAdapter={(id) => void syncSingleAdapter(id)}
            onSwitchNetworkMode={handleSwitchNetworkMode}
            onSyncFeeds={() => void syncConfiguredFeeds()}
            syncingAll={backendSyncing}
            syncingAdapterId={syncingAdapterId}
            syncingFeeds={backendSyncing}
            syncStatuses={backendSyncStatuses}
            adapterStatuses={adapterStatuses}
          /></Suspense>
        ) : null
      }
      overlays={
        <>
          <WorkspaceModals {...workspace} />
          <DropImportOverlay dragging={drop.dragging} localDocument={drop.localDocument} onClose={drop.closeDocument} />
        </>
      }
    >
      <ActiveViewRouter {...workspace} webViewSuppressed={workspace.webViewSuppressed || drop.dragging || localDropOpen} />
    </AppShell>
  )
}

function CaptureWindowApp() {
  const { settings, setQuickCaptureOpen, effectiveClusters, activeCluster, captureShortcutLabel, translationEngineReady, handleCaptureSubmit } = useDesktopWorkspace(true)
  return (
    <Suspense fallback={null}><CaptureWindowView
      captureShortcutLabel={captureShortcutLabel}
      paperTheme={resolveEffectivePaperTheme(settings)}
      targetLang={settings.translation.targetLang}
      translationEngineReady={translationEngineReady}
      clusters={effectiveClusters}
      defaultClusterId={activeCluster?.id ?? ''}
      onClose={() => {
        void getPlatformAdapter().desktop?.closeCapture()
      }}
      onSubmit={async (payload) => {
        const adapter = getPlatformAdapter()
        const desktop = adapter.desktop
        if (desktop) {
          const outcome = await submitStandaloneCapture(payload, { backend: adapter.backend, desktop })
          return { saved: true, notified: outcome.notified }
        }
        window.location.hash = ''
        setQuickCaptureOpen(false)
        await handleCaptureSubmit(payload, undefined, { suppressToast: true })
      }}
    /></Suspense>
  )
}

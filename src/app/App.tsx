import {sidebarHealth} from '@/lib/sidebar-health'
import { ChannelDirectory } from '@/components/shell/ChannelDirectory'
import { ContextTabs } from '@/components/shell/ContextTabs'
import { showToast } from '@/lib/toast-store'
import { CaptureWindowView } from '@/components/modals/QuickCaptureModal'
import {lazy,Suspense} from 'react'
const SettingsOverlay=lazy(()=>import('@/components/settings/SettingsOverlay').then(m=>({default:m.SettingsOverlay})))
import { AppShell } from '@/components/shell/AppShell'
import { CATEGORY_LABELS } from '@/lib/workspace-filters'
import { getPlatformAdapter } from '@/platform'
import { GitHubSidebarNav } from '@/views/github/GitHubSidebarNav'
import { useDesktopWorkspace } from './hooks/useDesktopWorkspace'
import { submitStandaloneCapture } from '@/lib/capture-standalone'
import { ActiveViewRouter } from './components/ActiveViewRouter'
import { resolveEffectivePaperTheme } from '@/settings/apply'
import { WorkspaceModals } from './components/WorkspaceModals'

export type { ToastPayload } from '@/lib/toast-store'

export default function App() {
  return window.location.hash === '#capture' || window.location.hash === '#/capture'
    ? <CaptureWindowApp />
    : <MainDesktopApp />
}

function MainDesktopApp() {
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
        : view === 'ai_desk' ? (
          activeAiTab === 'debate' ? '多方研判' : activeAiTab === 'swarm' ? '趋势推演' : '预测复盘'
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
        <ContextTabs label="关注与收藏切换" value={watchTab} onChange={setWatchTab}
          items={[
            ['topics', '关注议题'],
            ['saved', '收藏文章', savedArticles.length],
            ['highlights', '高亮摘录', highlightsCount],
          ]} />
      ) : view === 'ai_desk' ? (
        <ContextTabs label="AI 研判台子功能" value={activeAiTab} onChange={setAiDeskTab}
          items={[['debate', '多方研判'], ['swarm', '趋势推演'], ['ledger', '预测复盘', dueReviewCapsules.length]]} />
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
          <Suspense fallback={<p role="status">正在加载…</p>}><SettingsOverlay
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
        <WorkspaceModals {...workspace} />
      }
    >
      <ActiveViewRouter {...workspace} />
    </AppShell>
  )
}

function CaptureWindowApp() {
  const { settings, setQuickCaptureOpen, effectiveClusters, activeCluster, captureShortcutLabel, translationEngineReady, handleCaptureSubmit } = useDesktopWorkspace(true)
  return (
    <CaptureWindowView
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
    />
  )
}

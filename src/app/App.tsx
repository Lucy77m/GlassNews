import { aiDeskHasRail } from '@/views/ai-desk/ai-desk-rail'
import {sidebarHealth} from '@/lib/sidebar-health'
import { showToast } from '@/lib/toast-store'
import {lazy,Suspense,useState} from 'react'
const CaptureWindowView=lazy(()=>import('@/components/modals/QuickCaptureModal').then(m=>({default:m.CaptureWindowView})))
const SettingsOverlay=lazy(()=>import('@/components/settings/SettingsOverlay').then(m=>({default:m.SettingsOverlay})))
import { AppShell } from '@/components/shell/AppShell'
import { getPlatformAdapter } from '@/platform'
import { useDesktopWorkspace } from './hooks/useDesktopWorkspace'
import { useWindowDropImport } from './hooks/useWindowDropImport'
import { DropImportOverlay } from '@/components/shell/DropImportOverlay'
import { requestOpenLocalDoc } from '@/lib/watchlist-intent'
import { submitStandaloneCapture } from '@/lib/capture-standalone'
import { QuickSetupStrip } from '@/components/pulse/QuickSetupStrip'
import { ActiveViewRouter } from './components/ActiveViewRouter'
import { desktopContextLabel, desktopContextNavigation } from './components/DesktopWorkspaceContext'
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
  const [settingsNav, setSettingsNav] = useState<HTMLDivElement | null>(null)
  const {
    settings,
    view,
    channelMode,
    domainFilter,
    sidebarCollapsed,
    focusMode,
    settingsOpen,
    setSettingsOpen,
    setSettingsSection,
    openSettingsTarget,
    drawer,
    setDrawer,
    setCommandPaletteOpen,
    setQuickCaptureOpen,
    setExportOpen,
    setHelpOpen,
    probe,
    adapterStatuses, directoryFeeds,
    backendSyncing,
    syncProgress,
    lastSyncedAt,
    syncAllSources,
    handleSwitchNetworkMode,
    activeCluster,
    unreadWatchingCount,
    savedArticles,
    dueReviewCapsules,
    categoryCounts,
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
    settingsSection,
  } = workspace
  const drop = useWindowDropImport({
    enabled: getPlatformAdapter().desktop?.platform === 'win32',
    blocked: hasBlockingModal || hasDrawer || settingsPresence.mounted || workspace.capturePresence.mounted,
    openCapture: setQuickCaptureOpen,
    onOpenDocument: (doc) => requestOpenLocalDoc(doc.id),
  })
  const localDropOpen = Boolean(drop.localDocument)
  return (
    <AppShell
      view={view}
      hideRailToggle={view === 'channels' && channelMode === 'overview'}
      railEmpty={view === 'ai_desk' && !aiDeskHasRail({
        tab: workspace.activeAiTab, clusters: workspace.filteredClusters, cluster: activeCluster, debate: workspace.activeDebate,
        swarmRun: workspace.swarmRunner.activeRun, recordCount: workspace.allLedgerCapsules.length,
      })}
      contextLabel={desktopContextLabel(workspace, t)}
      contextNavigation={desktopContextNavigation(workspace, t, setSettingsNav)}
      onViewChange={navigateView}
      domainFilter={domainFilter}
      onDomainFilterChange={handleDomainSelect}
      calmMode={settings.reading.calmMode} domainCounts={categoryCounts}
      navigation={settings.navigation}
      onCreateTopic={createTopicFromSidebar}
      getTopicActions={getTopicActions}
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
      settingsPreview={settingsSection === 'appearance'}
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
      mainOverlay={settingsPresence.mounted ? <DesktopSettingsLayer settingsNav={settingsNav} workspace={workspace} /> : null}
      overlays={
        <>
          <WorkspaceModals {...workspace} />
          <DropImportOverlay dragging={drop.dragging} localDocument={drop.localDocument} onClose={drop.closeDocument} />
        </>
      }
    >
      <ActiveViewRouter {...workspace} webViewSuppressed={workspace.webViewSuppressed || drop.dragging} />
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

function DesktopSettingsLayer({ workspace, settingsNav }: { settingsNav: HTMLDivElement | null; workspace: ReturnType<typeof useDesktopWorkspace> }) {
  const { t } = useI18n()
  const {
    settings,
    settingsSection,
    setSettingsSection,
    settingsFocusRequest,
    credentials,
    storageBackend,
    shortcutStatus,
    activeCluster,
    probe,
    settingsRailCollapsed,
    settingsPresence,
    refreshProbe,
    setDrawer,
    setSettingsOpen,
    syncAllSources,
    syncSingleAdapter,
    handleSwitchNetworkMode,
    syncConfiguredFeeds,
    backendSyncing,
    syncingAdapterId,
    backendSyncStatuses,
    adapterStatuses,
  } = workspace
  return (
  <Suspense fallback={<p role="status">{t('common.loading')}</p>}><SettingsOverlay
    settingsNav={settingsNav}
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
  )
}

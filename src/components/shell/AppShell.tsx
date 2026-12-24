import type { ContextAction } from '@/components/common/ContextActions'
import type { NavigationSettings } from '@/settings/schema'
import { useCallback, useEffect, useRef, type ReactNode } from 'react'
import type { BackendSyncProgress, SourceAdapterStatus } from '@/contracts/backend'
import type { NetworkMode, TopicCluster } from '@/contracts/glassnews'
import type { LiquidGlassProbe } from '@/lib/liquid-glass-probe'
import type { ActiveCategoryKey, ViewId } from '@/lib/workspace-filters'
import { cn } from '@/lib/utils'
import { Sidebar } from './Sidebar'
import { TopUtilityBar } from './TopUtilityBar'
import { WindowControls } from './WindowControls'
import { StabilityBanner } from '@/app/components/StabilityBanner'
import { welcomeProgress } from '@/lib/welcome-progress'
import { LocaleNetworkNotice } from './LocaleNetworkNotice'
import { BroadsheetAudioBar } from '@/components/reader/BroadsheetAudioBar'
import { AudioQueueDrawer } from '@/components/audio/AudioQueueDrawer'
import { CopilotDrawer } from '@/components/drawers/CopilotDrawer'
import type { KeymapSettings } from '@/contracts/r20'
import { useEditorialNavigationKeys } from '@/lib/use-editorial-navigation-keys'

type AppShellProps = {
  view: ViewId
  contextLabel?: ReactNode
  hideRailToggle?: boolean
  /** The page has nothing to put in its side column, so there is no column to show or hide. */
  railEmpty?: boolean
  contextNavigation?: ReactNode
  onUtilityMenuOpenChange?: (open: boolean) => void
  onViewChange: (view: ViewId) => void
  domainFilter: ActiveCategoryKey
  onDomainFilterChange: (domain: ActiveCategoryKey) => void
  domainCounts: Partial<Record<ActiveCategoryKey, number>>
  navigation: NavigationSettings
  motionOff: boolean
  keymap?: KeymapSettings
  onCreateTopic: () => void
  getTopicActions: (id: ActiveCategoryKey) => ContextAction[]
  onCategoryMenuOpenChange: (open: boolean) => void
  sidebarCollapsed: boolean
  onToggleSidebar: () => void
  rightRailCollapsed: boolean
  onToggleRightRail: () => void
  focusMode?: boolean
  onExitFocusMode?: () => void
  cluster: TopicCluster | null
  onOpenCommandPalette: () => void
  onOpenContrast: () => void
  onOpenCapture: () => void
  onOpenExport: () => void
  onSyncAll?: () => void
  syncing?: boolean
  syncProgress?: BackendSyncProgress | null
  lastSyncedAt?: string | null
  networkMode?: NetworkMode
  onToggleNetworkMode?: () => void
  adapterStatuses?: SourceAdapterStatus[]
  onOpenHelp: () => void
  onOpenDiagnostics?: () => void
  onOpenSourcesSettings: () => void
  settingsOpen?: boolean
  settingsSectionLabel?: string
  hasDrawer?: boolean
  hasBlockingModal?: boolean
  contrastOpen?: boolean
  onToggleSettings?: () => void
  onCloseSettings?: () => void
  onOpenCopilotModelSettings?: () => void
  unreadWatchingCount?: number
  savedArticlesCount?: number
  dueReviewCount?: number
  quickSetup?: ReactNode
  mainOverlay?: ReactNode
  probe: LiquidGlassProbe | null
  children: ReactNode
  overlays?: ReactNode
}

const EMPTY_ADAPTER_STATUSES: SourceAdapterStatus[] = []

export function AppShell({
  view,
  contextLabel,
  hideRailToggle = false,
  railEmpty = false,
  contextNavigation,
  onUtilityMenuOpenChange,
  onViewChange,
  domainFilter,
  onDomainFilterChange,
  domainCounts,
  navigation,
  motionOff,
  keymap,
  onCreateTopic,
  getTopicActions,
  onCategoryMenuOpenChange,
  sidebarCollapsed,
  onToggleSidebar,
  rightRailCollapsed,
  onToggleRightRail,
  focusMode = false,
  onExitFocusMode,
  cluster,
  onOpenCommandPalette,
  onOpenContrast,
  onOpenCapture,
  onOpenExport,
  onSyncAll,
  syncing = false,
  syncProgress = null,
  lastSyncedAt = null,
  networkMode = 'cn-direct',
  onToggleNetworkMode,
  adapterStatuses = EMPTY_ADAPTER_STATUSES,
  onOpenHelp,
  onOpenDiagnostics,
  onOpenSourcesSettings,
  settingsOpen = false,
  settingsSectionLabel,
  hasDrawer = false,
  hasBlockingModal = false,
  contrastOpen = false,
  onToggleSettings = () => {},
  onCloseSettings,
  onOpenCopilotModelSettings,
  unreadWatchingCount = 0,
  savedArticlesCount = 0,
  dueReviewCount = 0,
  mainOverlay,
  quickSetup,
  probe,
  children,
  overlays,
}: AppShellProps) {
  const sidebarWrapRef = useRef<HTMLDivElement | null>(null)
  const topBarWrapRef = useRef<HTMLDivElement | null>(null)
  const mainRef = useRef<HTMLElement | null>(null)
  const settingsLayerRef = useRef<HTMLDivElement | null>(null)
  const savedScrollsRef = useRef<Array<{ el: HTMLElement; top: number }>>([])
  const prevSettingsOpenRef = useRef(settingsOpen)
  useEffect(() => {
    const anyOverlay = Boolean(hasDrawer || hasBlockingModal)
    const mainEl = mainRef.current
    if (mainEl) {
      mainEl.inert = Boolean(settingsOpen || anyOverlay)
    }
    if (sidebarWrapRef.current) {
      sidebarWrapRef.current.inert = anyOverlay
    }
    if (topBarWrapRef.current) {
      topBarWrapRef.current.inert = anyOverlay
    }
    if (settingsLayerRef.current) {
      settingsLayerRef.current.inert = anyOverlay
    }
  }, [settingsOpen, hasDrawer, hasBlockingModal])

  useEffect(() => {
    const mainEl = mainRef.current
    if (!mainEl) return
    const wasOpen = prevSettingsOpenRef.current
    prevSettingsOpenRef.current = settingsOpen

    if (!wasOpen && settingsOpen) {
      const scrollables = Array.from(mainEl.querySelectorAll<HTMLElement>('*')).filter(
        (node) => node.scrollTop > 0,
      )
      savedScrollsRef.current = scrollables.map((el) => ({ el, top: el.scrollTop }))
    } else if (wasOpen && !settingsOpen && savedScrollsRef.current.length > 0) {
      const snapshot = savedScrollsRef.current
      savedScrollsRef.current = []
      requestAnimationFrame(() => {
        for (const item of snapshot) {
          if (item.el.isConnected) {
            item.el.scrollTop = item.top
          }
        }
      })
    }
  }, [settingsOpen])

  const anyOverlay = Boolean(hasDrawer || hasBlockingModal)
  useEditorialNavigationKeys({
    enabled: true,
    blocked: settingsOpen || anyOverlay || contrastOpen,
    rootRef: mainRef,
    keymap,
    motionOff,
    actions: { scrollTop: true, scrollBottom: true, toggleDiscussions: true },
  })
  const resetDomain = useCallback(() => onDomainFilterChange('all'), [onDomainFilterChange])

  return (
    <div className="relative flex h-screen w-screen justify-center overflow-hidden bg-[var(--canvas)] text-[var(--ink)]">
      <div aria-hidden className="app-drag-region fixed inset-x-0 top-0 z-0 h-[var(--gn-titlebar-h)]" />

      <div className="relative z-10 flex h-full w-full max-w-[var(--gn-shell-max-w)] overflow-hidden">
        <div ref={sidebarWrapRef} className="h-full shrink-0">
          <Sidebar
            view={view}
            contextNavigation={contextNavigation}
            onViewChange={onViewChange}
            domainFilter={domainFilter}
            onDomainFilterChange={onDomainFilterChange}
            domainCounts={domainCounts}
            navigation={navigation}
            motionOff={motionOff}
            onCreateTopic={onCreateTopic}
            getTopicActions={getTopicActions}
            onCategoryMenuOpenChange={onCategoryMenuOpenChange}
            collapsed={sidebarCollapsed}
            onToggleCollapse={onToggleSidebar}
            onOpenCommandPalette={onOpenCommandPalette}
            onOpenHelp={onOpenHelp}
            onOpenDiagnostics={onOpenDiagnostics}
            onOpenSourcesSettings={onOpenSourcesSettings}
            settingsOpen={settingsOpen}
            onToggleSettings={onToggleSettings}
            unreadWatchingCount={unreadWatchingCount}
            savedArticlesCount={savedArticlesCount}
            dueReviewCount={dueReviewCount}
            networkMode={networkMode}
            onToggleNetworkMode={onToggleNetworkMode}
            adapterStatuses={adapterStatuses}
            syncing={syncing}
            syncProgress={syncProgress}
            probe={probe}
          />
        </div>

        <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
          <div ref={topBarWrapRef} className="relative z-20 shrink-0">
            <TopUtilityBar
              view={view}
              onOpenQuickSetup={!settingsOpen ? () => { onViewChange('realtime'); welcomeProgress.reopen() } : undefined}
              cluster={cluster}
              contextLabel={contextLabel}
              hideRailToggle={hideRailToggle || railEmpty}
              onMenuOpenChange={onUtilityMenuOpenChange}
              domainFilter={domainFilter}
              activeCategoryLabel={navigation.customTopics.find((rule) => `custom:${rule.id}` === domainFilter)?.label}
              onResetDomain={resetDomain}
              rightRailCollapsed={rightRailCollapsed}
              onToggleRightRail={onToggleRightRail}
              focusMode={focusMode}
              onExitFocusMode={onExitFocusMode}
              settingsOpen={settingsOpen}
              settingsSectionLabel={settingsSectionLabel}
              contrastOpen={contrastOpen}
              onCloseSettings={onCloseSettings}
              onOpenContrast={onOpenContrast}
              onOpenCapture={onOpenCapture}
              onOpenExport={onOpenExport}
              onSyncAll={onSyncAll}
              syncing={syncing}
              lastSyncedAt={lastSyncedAt}
            />
            <StabilityBanner fallback={<LocaleNetworkNotice networkMode={networkMode} onSwitchToGlobal={onToggleNetworkMode}
              fallback={!settingsOpen && view === 'realtime' ? quickSetup : null} />} />
          </div>

          <div className="relative min-h-0 flex-1 overflow-hidden bg-[var(--canvas)]">
            <main
              ref={mainRef}
              aria-hidden={settingsOpen || anyOverlay || undefined}
              data-background-hidden={settingsOpen || hasBlockingModal ? 'true' : undefined}
              className={cn(
                'h-full overflow-hidden bg-[var(--canvas)]',
                settingsOpen && 'invisible pointer-events-none',
              )}
            >
              {children}
            </main>

            <div
              ref={settingsLayerRef}
              aria-hidden={anyOverlay || undefined}
              className={cn(mainOverlay ? 'contents' : 'hidden')}
            >
              {mainOverlay}
            </div>
          </div>
        </div>
      </div>

      {overlays}

      <BroadsheetAudioBar />
      <AudioQueueDrawer />
      <CopilotDrawer onOpenModelSettings={onOpenCopilotModelSettings} />
      <WindowControls modalBackdropActive={hasBlockingModal} />
    </div>
  )
}

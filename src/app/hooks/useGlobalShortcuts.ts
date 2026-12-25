import { useEffect } from 'react'
import { showToast } from '@/lib/toast-store'
import { type CaptureSubmitPayload } from '@/components/modals/QuickCaptureModal'
import type { TopicCluster } from '@/contracts/glassnews'
import { isReaderShortcutView, readReaderShortcutMenuCommand, resolveReaderShortcut, type ReaderShortcut } from '@/core/reader-shortcuts-pure'
import { hasOpenLayer } from '@/lib/layer-stack'
import { getPlatformAdapter } from '@/platform'
import { matchesAcceleratorEvent } from '@/settings/defaults'
import { useDesktopSettings, updateSettings } from '@/settings/store'
import type { useShellOverlays } from './useShellOverlays'
import type { useNavigationState } from './useNavigationState'
import type { useWorkspaceHandlers } from './useWorkspaceHandlers'
import { useI18n } from '@/i18n/useI18n'

type DesktopSettings = ReturnType<typeof useDesktopSettings>['settings']

export function useGlobalShortcuts({ isCaptureWindow, settings, view, setAiDeskTab, topicEditor, focusMode, setSettingsRailCollapsed, settingsOpen, setSettingsOpen, setDrawer, setCommandPaletteOpen, setQuickCaptureOpen, setExportOpen, setHelpOpen, setBriefingOpen, setLedgerQueueFilter, setLedgerQueueToken, filteredClusters, activeCluster, hasAnyOverlay, exitFocusMode, toggleFocusMode, navigateView, toggleWorkspaceRightRail, toggleSidebar, handleCaptureSubmit }: {
  isCaptureWindow: boolean
  settings: DesktopSettings
  view: ReturnType<typeof useNavigationState>['view']
  setAiDeskTab: ReturnType<typeof useNavigationState>['setAiDeskTab']
  topicEditor: ReturnType<typeof useShellOverlays>['topicEditor']
  focusMode: ReturnType<typeof useNavigationState>['focusMode']
  setSettingsRailCollapsed: ReturnType<typeof useShellOverlays>['setSettingsRailCollapsed']
  settingsOpen: ReturnType<typeof useShellOverlays>['settingsOpen']
  setSettingsOpen: ReturnType<typeof useShellOverlays>['setSettingsOpen']
  setDrawer: ReturnType<typeof useShellOverlays>['setDrawer']
  setCommandPaletteOpen: ReturnType<typeof useShellOverlays>['setCommandPaletteOpen']
  setQuickCaptureOpen: ReturnType<typeof useShellOverlays>['setQuickCaptureOpen']
  setExportOpen: ReturnType<typeof useShellOverlays>['setExportOpen']
  setHelpOpen: ReturnType<typeof useShellOverlays>['setHelpOpen']
  setBriefingOpen: ReturnType<typeof useShellOverlays>['setBriefingOpen']
  setLedgerQueueFilter: ReturnType<typeof useNavigationState>['setLedgerQueueFilter']
  setLedgerQueueToken: ReturnType<typeof useNavigationState>['setLedgerQueueToken']
  filteredClusters: TopicCluster[]
  activeCluster: TopicCluster | null
  hasAnyOverlay: boolean
  exitFocusMode: ReturnType<typeof useNavigationState>['exitFocusMode']
  toggleFocusMode: ReturnType<typeof useNavigationState>['toggleFocusMode']
  navigateView: ReturnType<typeof useNavigationState>['navigateView']
  toggleWorkspaceRightRail: ReturnType<typeof useNavigationState>['toggleWorkspaceRightRail']
  toggleSidebar: ReturnType<typeof useNavigationState>['toggleSidebar']
  handleCaptureSubmit: ReturnType<typeof useWorkspaceHandlers>['handleCaptureSubmit']
}) {
  const { t } = useI18n()
  
  useEffect(() => {
    // Native original-page commands and host keydown share the same overlay/state guards.
    const runReaderShortcut = (shortcut: ReaderShortcut): boolean => {
      if (topicEditor) return false
      if (shortcut === 'search') {
        setQuickCaptureOpen(false)
        setExportOpen(false)
        setHelpOpen(false)
        setDrawer(null)
        setCommandPaletteOpen((prev) => !prev)
      } else if (shortcut === 'settings') {
        setDrawer(null)
        setCommandPaletteOpen(false)
        setSettingsOpen((prev) => !prev)
      } else if (shortcut === 'sidebar') {
        toggleSidebar()
      } else if (shortcut === 'right-rail') {
        if (settingsOpen) setSettingsRailCollapsed((prev) => !prev)
        else toggleWorkspaceRightRail()
      } else {
        if (settingsOpen || hasAnyOverlay) return false
        if (isReaderShortcutView(shortcut)) {
          navigateView(shortcut)
        } else {
          setDrawer(null)
          setCommandPaletteOpen(false)
          setQuickCaptureOpen(false)
          setExportOpen(false)
          setBriefingOpen(false)
          setHelpOpen(true)
        }
      }
      return true
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || topicEditor) return
      if (matchesAcceleratorEvent(event, settings.shortcuts.globalCapture)) {
        event.preventDefault()
        setDrawer(null)
        setCommandPaletteOpen(false)
        setQuickCaptureOpen(true)
        return
      }
      if ((event.ctrlKey || event.metaKey) && !event.altKey) {
        const zoomIn = event.key === '=' || event.key === '+' || event.code === 'NumpadAdd'
        const zoomOut = event.key === '-' || event.key === '_' || event.code === 'NumpadSubtract'
        const zoomReset = event.key === '0' || event.code === 'Numpad0'
        if (zoomIn || zoomOut || zoomReset) {
          event.preventDefault()
          updateSettings((prev) => {
            const current = prev.appearance.uiScale ?? 100
            const next = zoomReset ? 100 : Math.min(130, Math.max(90, current + (zoomIn ? 5 : -5)))
            if (next === current) return prev
            return { ...prev, appearance: { ...prev.appearance, uiScale: next } }
          })
          return
        }
      }
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'b') {
        event.preventDefault()
        setDrawer(null)
        setCommandPaletteOpen(false)
        setQuickCaptureOpen(false)
        setExportOpen(false)
        setHelpOpen(false)
        setSettingsOpen(false)
        setBriefingOpen((open) => !open)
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
      if (event.key === 'Escape') {
        if (event.repeat || hasOpenLayer()) return
        // A dialog that is still loading has not joined the layer stack yet.
        if (hasAnyOverlay) {
          setDrawer(null)
          setCommandPaletteOpen(false)
          setExportOpen(false)
          setQuickCaptureOpen(false)
          setHelpOpen(false)
          setBriefingOpen(false)
          return
        }
        if (focusMode) exitFocusMode()
        return
      }
      const target = event.target as HTMLElement | null
      const inInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable
      const shortcut = resolveReaderShortcut(event)
      if (!shortcut || (inInput && (shortcut === 'help' || isReaderShortcutView(shortcut)))) return
      if (runReaderShortcut(shortcut)) event.preventDefault()
    }
    const removeReaderShortcut = isCaptureWindow ? undefined : getPlatformAdapter().desktop?.onMenuCommand?.((command) => {
      const shortcut = readReaderShortcutMenuCommand(command)
      if (shortcut) runReaderShortcut(shortcut)
    })
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      removeReaderShortcut?.()
    }
  }, [
    activeCluster?.id,
    exitFocusMode,
    filteredClusters,
    focusMode,
    hasAnyOverlay,
    isCaptureWindow,
    navigateView,
    settings.appearance.uiScale,
    settings.shortcuts.globalCapture,
    settingsOpen,
    setBriefingOpen,
    setCommandPaletteOpen,
    setDrawer,
    setExportOpen,
    setHelpOpen,
    setQuickCaptureOpen,
    setSettingsOpen,
    setSettingsRailCollapsed,
    toggleFocusMode,
    toggleSidebar,
    toggleWorkspaceRightRail,
    topicEditor,
    view,
  ])

  useEffect(() => {
    if (isCaptureWindow) return
    const desktop = getPlatformAdapter().desktop
    if (!desktop) return

    const unsubCapture = desktop.onCaptureSubmitted((raw) => {
      if (!raw || typeof raw !== 'object') return
      const rec = raw as Partial<CaptureSubmitPayload> & {
        saved?: { clusterId?: unknown; source?: unknown; createdNew?: unknown }
      }
      if (typeof rec.rawInput !== 'string' || !rec.rawInput.trim()) return
      const saved =
        rec.saved && typeof rec.saved.clusterId === 'string'
          ? {
              clusterId: rec.saved.clusterId,
              source:
                rec.saved.source && typeof rec.saved.source === 'object'
                  ? (rec.saved.source as import('@/contracts/glassnews').SourceItem)
                  : undefined,
              createdNew: rec.saved.createdNew === true,
            }
          : undefined
      void handleCaptureSubmit({
        action: rec.action === 'swarm' || rec.action === 'save' ? rec.action : 'debate',
        targetMode: rec.targetMode === 'new' ? 'new' : 'existing',
        clusterId: typeof rec.clusterId === 'string' ? rec.clusterId : undefined,
        newTopicHeadline:
          typeof rec.newTopicHeadline === 'string' ? rec.newTopicHeadline : undefined,
        domainTheme: rec.domainTheme,
        rawInput: rec.rawInput,
        translateImmediately: Boolean(rec.translateImmediately),
      }, saved).catch(() => {})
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
      showToast(t('common.positionedToTodaySExpiration'), 'info')
    })

    return () => {
      unsubCapture()
      unsubNavigate()
    }
  }, [handleCaptureSubmit, isCaptureWindow, navigateView, setAiDeskTab, setDrawer, setExportOpen, setHelpOpen, setLedgerQueueFilter, setLedgerQueueToken, setQuickCaptureOpen, t])

  return {

  }
}

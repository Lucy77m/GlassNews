import { useEffect, useState } from 'react'
import { useCopilotDrawerOpen } from '@/components/drawers/copilot-visibility'
import { dismissEditorialMenu, useEditorialMenuOpen } from '@/lib/editorial-context-menu'
import { useConfirmRequest } from '@/lib/confirm-store'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { useWorkspace } from '@/lib/workspace-store'
import { getPlatformAdapter } from '@/platform'
import type { useShellOverlays } from './useShellOverlays'
import type { useNavigationState } from './useNavigationState'

type OverlayControls = Pick<ReturnType<typeof useShellOverlays>,
  'drawer' | 'commandPaletteOpen' | 'quickCaptureOpen' | 'exportOpen' | 'helpOpen'
  | 'briefingOpen' | 'topicEditor' | 'utilityMenuOpen' | 'categoryMenuOpen' | 'settingsOpen'>

interface OverlayInput extends OverlayControls {
  view: ReturnType<typeof useNavigationState>['view']
  channelMode: ReturnType<typeof useNavigationState>['channelMode']
  recovery: ReturnType<typeof useWorkspace>['persistence']['recovery']
}

/** Keep native reading views behind every actual top layer, including exit animations. */
export function useWorkspaceOverlayState(input: OverlayInput) {
  const { drawer, commandPaletteOpen, quickCaptureOpen, exportOpen, helpOpen, briefingOpen, topicEditor,
    utilityMenuOpen, categoryMenuOpen, settingsOpen, recovery, view, channelMode } = input
  const hasDrawer = drawer !== null
  const confirming = useConfirmRequest()
  const hasBlockingModal = [commandPaletteOpen, quickCaptureOpen, exportOpen, helpOpen, briefingOpen, topicEditor, confirming].some(Boolean)
  const editorialMenuOpen = useEditorialMenuOpen()
  // It covers the native page but closes itself, so it stays out of the workspace's close-everything set.
  const copilotOpen = useCopilotDrawerOpen()
  const hasAnyOverlay = hasDrawer || hasBlockingModal || editorialMenuOpen
  useEffect(() => {
    if (hasDrawer || hasBlockingModal || settingsOpen || recovery) dismissEditorialMenu()
  }, [hasDrawer, hasBlockingModal, settingsOpen, recovery])
  useEffect(() => () => dismissEditorialMenu(), [view])

  const settingsPresence = useAnimatedPresence(settingsOpen, 170)
  const drawerPresence = useAnimatedPresence(drawer !== null, 170)
  const commandPalettePresence = useAnimatedPresence(commandPaletteOpen, 160)
  const capturePresence = useAnimatedPresence(quickCaptureOpen, 160)
  const exportPresence = useAnimatedPresence(exportOpen, 160)
  const helpPresence = useAnimatedPresence(helpOpen, 160)

  const coveringLayers = [
    utilityMenuOpen, categoryMenuOpen, settingsOpen, hasAnyOverlay, copilotOpen,
    settingsPresence.mounted, drawerPresence.mounted, commandPalettePresence.mounted,
    capturePresence.mounted, exportPresence.mounted, helpPresence.mounted,
  ]
  const webViewSuppressed = coveringLayers.some(Boolean)

  useEffect(() => {
    const readerWeb = getPlatformAdapter().desktop?.readerWeb
    if (!readerWeb) return
    // Neither the AI desk nor the newsstand overview displays a native reading view.
    if (view === 'ai_desk' || (view === 'channels' && channelMode === 'overview')) {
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


  return { hasDrawer, hasBlockingModal, hasAnyOverlay, webViewSuppressed, settingsPresence,
    drawerPresence, commandPalettePresence, capturePresence, exportPresence, helpPresence, activeDrawerPayload }
}

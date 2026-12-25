import type { useWorkspace } from '@/lib/workspace-store'
import type { useDesktopSettings } from '@/settings/store'
import type { useNavigationState } from './useNavigationState'
import type { useShellOverlays } from './useShellOverlays'

/** The state every part of the desktop workspace is built on. */
export interface WorkspaceBase {
  isCaptureWindow: boolean
  desktop: ReturnType<typeof useDesktopSettings>
  store: ReturnType<typeof useWorkspace>
  overlays: ReturnType<typeof useShellOverlays>
  nav: ReturnType<typeof useNavigationState>
}

import type { usePulseNavigation } from './usePulseNavigation'
import type { usePulseRail } from './usePulseRail'

export type PulseWorkspaceModel = ReturnType<typeof usePulseNavigation>
export type PulseRailModel = ReturnType<typeof usePulseRail>

export interface PulseWorkspaceParts {
  model: PulseWorkspaceModel
  rail: PulseRailModel
}

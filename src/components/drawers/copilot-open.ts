import type { CopilotScopeKind } from '@/contracts/r20'

export interface CopilotOpenContext {
  query?: string
  selectionText?: string
  scopeKind?: CopilotScopeKind
  scopeEntityId?: string
  scopeUrl?: string
}

export const COPILOT_OPEN_EVENT = 'gn:open-copilot'

export function openCopilotDrawer(context: CopilotOpenContext = {}): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<CopilotOpenContext>(COPILOT_OPEN_EVENT, { detail: context }))
}

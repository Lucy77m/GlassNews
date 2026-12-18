import type { ViewId } from '@/lib/workspace-filters'

export type PulseViewModeIntent = 'front' | 'radar' | 'catch-up' | 'rumors' | 'entity-archive'

/** 跨视图脉冲模式跳转事件名（与 PulseView 监听约定一致）。 */
export const PULSE_VIEW_MODE_EVENT = 'gn-pulse-view-mode'
export const PULSE_VIEW_MODE_STORAGE = 'gn-pulse-view-mode'

/** 晨报弹窗挂载时消费：打开后直接落到周报页签。 */
export const BRIEFING_TAB_STORAGE = 'gn-briefing-tab'

export function requestPulseViewMode(mode: PulseViewModeIntent, selectView: (view: ViewId) => void): void {
  try {
    sessionStorage.setItem(PULSE_VIEW_MODE_STORAGE, mode)
  } catch { /* storage unavailable */ }
  selectView('realtime')
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<string>(PULSE_VIEW_MODE_EVENT, { detail: mode }))
  }
}

export function requestWeeklyReview(openBriefing: () => void): void {
  try {
    sessionStorage.setItem(BRIEFING_TAB_STORAGE, 'weekly')
  } catch { /* storage unavailable */ }
  openBriefing()
}

export function isPulseViewModeIntent(raw: unknown): raw is PulseViewModeIntent {
  return raw === 'front' || raw === 'radar' || raw === 'catch-up' || raw === 'rumors' || raw === 'entity-archive'
}

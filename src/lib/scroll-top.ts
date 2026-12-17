export const SCROLL_TOP_SHOW_THRESHOLD = 360
export const SCROLL_TOP_HIDE_THRESHOLD = 220
export const SCROLL_TOP_UNDO_WINDOW_MS = 6000
export const SCROLL_TOP_UNDO_DISMISS_DELTA = 120
export const SCROLL_TOP_PROGRESS_RADIUS = 12.5
const PROGRESS_CIRCUMFERENCE = 2 * Math.PI * SCROLL_TOP_PROGRESS_RADIUS

export function resolveScrollBehavior(motionOff: boolean, prefersReducedMotion = false): ScrollBehavior {
  return motionOff || prefersReducedMotion ? 'auto' : 'smooth'
}

export function hasReducedMotionPreference(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

export function nextScrollTopVisible(currentlyVisible: boolean, scrollTop: number): boolean {
  if (currentlyVisible) return scrollTop > SCROLL_TOP_HIDE_THRESHOLD
  return scrollTop >= SCROLL_TOP_SHOW_THRESHOLD
}

export function computeScrollProgress(scrollTop: number, scrollHeight: number, clientHeight: number): number {
  const range = scrollHeight - clientHeight
  if (!Number.isFinite(range) || range <= 0) return 0
  const ratio = Math.min(1, Math.max(0, scrollTop / range))
  return Math.round(ratio * 100)
}

export function computeProgressDashOffset(progress: number): number {
  const clamped = Math.min(100, Math.max(0, Number.isFinite(progress) ? progress : 0))
  return PROGRESS_CIRCUMFERENCE * (1 - clamped / 100)
}

export type ToastTone = 'success' | 'info' | 'warning' | 'error'

/** Signature shared by every component that reports an outcome through the notification layer. */
export type ToastFn = (message: string, tone?: ToastTone) => void

export type ToastPayload = {
  message: string
  tone?: ToastTone
  presentation?: 'paper'
  actionLabel?: string
  onAction?: () => void
  /** Reports when reading (hover or focus) stops the countdown, so a time-limited action can wait too. */
  onHoldChange?: (held: boolean) => void
  durationMs?: number
}

export type Toast = ToastPayload & { id: number; tone: ToastTone; durationMs: number }
type Lane = 'action' | 'problem' | 'notice'

let nextId = 0
let toasts: readonly Toast[] = []
const listeners = new Set<() => void>()

/** One slot per lane: an undo or a failure is never pushed out by an ordinary confirmation. */
function laneOf(toast: Toast): Lane {
  if (toast.actionLabel && toast.onAction) return 'action'
  return toast.tone === 'error' || toast.tone === 'warning' ? 'problem' : 'notice'
}

function defaultDuration(tone: ToastTone, hasAction: boolean): number {
  if (tone === 'error') return 8000
  return hasAction || tone === 'warning' ? 5000 : 2600
}

function publish(next: readonly Toast[]) {
  toasts = next
  listeners.forEach((listener) => listener())
}

export const getToasts = () => toasts
/** The most recent notification. */
export const getToast = (): Toast | null => toasts.at(-1) ?? null
export function subscribeToast(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function showToast(input: string | ToastPayload, tone?: ToastTone) {
  const payload = typeof input === 'string' ? { message: input } : input
  const resolvedTone = tone ?? payload.tone ?? 'info'
  const toast: Toast = {
    ...payload, id: ++nextId, tone: resolvedTone,
    durationMs: payload.durationMs ?? defaultDuration(resolvedTone, Boolean(payload.actionLabel)),
  }
  const lane = laneOf(toast)
  publish([...toasts.filter((item) => laneOf(item) !== lane), toast])
}

/** Dismisses one notification, or all of them when no id is given. */
export function dismissToast(id?: number) {
  if (id !== undefined && !toasts.some((item) => item.id === id)) return
  publish(id === undefined ? [] : toasts.filter((item) => item.id !== id))
}

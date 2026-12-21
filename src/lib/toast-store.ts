export type ToastPayload = {
  message: string
  presentation?: 'paper'
  actionLabel?: string
  onAction?: () => void
  durationMs?: number
}

let toast: (ToastPayload & { durationMs: number }) | null = null
const listeners = new Set<() => void>()

export const getToast = () => toast
export function subscribeToast(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function showToast(input: string | ToastPayload) {
  const next = typeof input === 'string' ? { message: input } : input
  toast = { ...next, durationMs: next.durationMs ?? (next.actionLabel ? 5000 : 2600) }
  listeners.forEach((listener) => listener())
}

export function dismissToast() {
  toast = null
  listeners.forEach((listener) => listener())
}

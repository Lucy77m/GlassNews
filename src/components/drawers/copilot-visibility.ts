import { useSyncExternalStore } from 'react'

let open = false
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
const getOpen = () => open

/** The drawer owns its context; the workspace only needs to know that it covers the page. */
export function setCopilotDrawerOpen(next: boolean): void {
  if (open === next) return
  open = next
  listeners.forEach((listener) => listener())
}

export const useCopilotDrawerOpen = () => useSyncExternalStore(subscribe, getOpen, getOpen)

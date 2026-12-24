import { useSyncExternalStore } from 'react'

const subscribe = (listener: () => void) => {
  window.addEventListener('online', listener)
  window.addEventListener('offline', listener)
  return () => {
    window.removeEventListener('online', listener)
    window.removeEventListener('offline', listener)
  }
}
/** Only an explicit "no" counts as offline; the system cannot promise that a yes reaches a source. */
const read = () => navigator.onLine !== false

export const useOnline = () => useSyncExternalStore(subscribe, read, read)

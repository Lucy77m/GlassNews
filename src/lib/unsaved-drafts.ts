import { useSyncExternalStore } from 'react'

const drafts = new Map<string, string>()
const listeners = new Set<() => void>()
const publish = () => listeners.forEach((listener) => listener())
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/**
 * Text the reader typed but has not saved. It outlives the component, so opening another article or tab
 * does not throw it away. It stays in memory only and is gone when the app closes.
 */
export function useUnsavedDraft(key: string, saved: string) {
  const draft = useSyncExternalStore(subscribe, () => drafts.get(key), () => undefined)
  const set = (text: string) => {
    if (text === saved) drafts.delete(key)
    else drafts.set(key, text)
    publish()
  }
  /** Call after a save. Text typed while the save was running is kept. */
  const settle = (savedText: string) => {
    if (drafts.get(key) !== savedText) return
    drafts.delete(key)
    publish()
  }
  return { value: draft ?? saved, dirty: draft !== undefined && draft !== saved, set, settle }
}

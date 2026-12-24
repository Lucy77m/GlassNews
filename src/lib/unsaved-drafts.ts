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

const NO_FORMS: Readonly<Record<string, never>> = {}
const forms = new Map<string, Readonly<Record<string, unknown>>>()

/** Forms that are open, by record. Like drafts they outlive the component, so going back shows them as they were left. */
export function useOpenForms<T>(scope: string) {
  const open = useSyncExternalStore(subscribe, () => forms.get(scope) ?? NO_FORMS, () => NO_FORMS) as Readonly<Record<string, T | undefined>>
  const setForm = (id: string, form: T | undefined) => {
    const { [id]: _closed, ...others } = forms.get(scope) ?? NO_FORMS
    forms.set(scope, form === undefined ? others : { ...others, [id]: form })
    publish()
  }
  return [open, setForm] as const
}

import { useEffect } from 'react'
import { tr } from '@/i18n/runtime'
import { requestConfirm } from './confirm-store'

const guards = new Map<symbol, string>()

/** Marks a form with typed but unsaved text, so whatever would close it asks first. */
export function useUnsavedGuard(name: string, dirty: boolean) {
  useEffect(() => {
    if (!dirty) return
    const key = Symbol(name)
    guards.set(key, name)
    return () => { guards.delete(key) }
  }, [dirty, name])
}

/** Names the form whose text is lost; the default answer keeps it. */
export const confirmDiscard = (name: string) => requestConfirm({
  title: tr('r31.confirm.discardTitle', { name }),
  body: tr('r31.confirm.discardBody'),
  confirmLabel: tr('r31.confirm.discard'),
  danger: true,
})

/** The close action of one form: closes at once, or asks first while `dirty` is true. */
export function useGuardedClose(name: string, dirty: boolean, onClose: () => void) {
  useUnsavedGuard(name, dirty)
  return () => {
    if (!dirty) return onClose()
    void confirmDiscard(name).then((confirmed) => { if (confirmed) onClose() })
  }
}

/** Runs `leave` at once, or after the reader gives up the unsaved text. */
export function leaveUnsaved(leave: () => void) {
  const name = Array.from(guards.values()).at(-1)
  if (name === undefined) return leave()
  void confirmDiscard(name).then((confirmed) => {
    if (!confirmed) return
    guards.clear()
    leave()
  })
}

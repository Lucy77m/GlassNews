import { normalizeReadItemKey } from './read-state-keys'
import { showToast } from './toast-store'
import type { ReadStateController } from './use-read-state'

/** Undo only this gesture's changes, not items that were already read. */
export function markListReadWithUndo(
  keys: string[], read: Pick<ReadStateController, 'readKeys' | 'markManyRead' | 'markManyUnread' | 'hydrated'>,
  message: string, actionLabel: string,
): void {
  if (!read.hydrated) return
  const delta = [...new Set(keys.flatMap(raw => {
    const key = normalizeReadItemKey(raw)?.key
    return key && !read.readKeys.has(key) ? [key] : []
  }))]
  if (!delta.length) return
  read.markManyRead(delta)
  showToast({ message, tone: 'success', actionLabel, durationMs: 5000, onAction: () => read.markManyUnread(delta) })
}

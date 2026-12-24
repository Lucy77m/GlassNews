import { useSyncExternalStore } from 'react'
import type { ProgressBridge } from '@/contracts/progress'
import { tr } from '@/i18n/runtime'
import { showToast } from './toast-store'
import { openUndoWindow, UNDO_MS } from './undo-window'

type Receipt = { topicId: string; version: number }
/** `revision` changes once a mark is stored, so lists can load what moved up. */
type Snapshot = { seen: ReadonlyMap<string, number>; revision: number }

let snapshot: Snapshot = { seen: new Map(), revision: 0 }
const listeners = new Set<() => void>()
const waiting = new Set<() => Promise<void>>()

function publish(next: Snapshot) {
  snapshot = next
  listeners.forEach((listener) => listener())
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
const getSnapshot = () => snapshot
export const useAcknowledgedProgress = () => useSyncExternalStore(subscribe, getSnapshot, getSnapshot)

/** A later version of the same topic is new progress and shows up again. */
function isAcknowledged({ topicId, version }: Receipt, { seen }: Snapshot): boolean {
  return (seen.get(topicId) ?? -1) >= version
}

export function withoutAcknowledged<T extends Receipt>(items: T[], current: Snapshot): T[] {
  return current.seen.size ? items.filter((item) => !isAcknowledged(item, current)) : items
}

/**
 * Stored marks cannot be taken back, so the mark is written only when the undo window closes.
 * Until then the items are just left out of the lists.
 */
export function acknowledgeWithUndo(bridge: Pick<ProgressBridge, 'acknowledgeProgress'>, batch: readonly Receipt[]): void {
  // Only the latest mark has an undo button, so an earlier one is settled first.
  void flushAcknowledgedProgress()
  const receipts = batch.filter((item) => !isAcknowledged(item, snapshot)).map(({ topicId, version }) => ({ topicId, version }))
  if (!receipts.length) return
  const before = new Map(receipts.map(({ topicId }) => [topicId, snapshot.seen.get(topicId)]))
  publish({ ...snapshot, seen: new Map([...snapshot.seen, ...receipts.map(({ topicId, version }) => [topicId, version] as const)]) })

  const restore = () => {
    const seen = new Map(snapshot.seen)
    for (const { topicId, version } of receipts) {
      if (seen.get(topicId) !== version) continue
      const earlier = before.get(topicId)
      if (earlier === undefined) seen.delete(topicId)
      else seen.set(topicId, earlier)
    }
    publish({ ...snapshot, seen })
  }
  const save = async () => {
    waiting.delete(save)
    undoWindow.undo()
    try {
      await bridge.acknowledgeProgress(receipts)
      publish({ ...snapshot, revision: snapshot.revision + 1 })
    } catch {
      restore()
      showToast(tr('r31.pulse.seenFailed'), 'error')
    }
  }
  const undoWindow = openUndoWindow(() => void save())
  waiting.add(save)
  showToast({
    presentation: 'paper', tone: 'success', durationMs: UNDO_MS,
    message: receipts.length > 1 ? tr('r31.pulse.seenMany', { count: receipts.length }) : tr('r31.pulse.seen'),
    actionLabel: tr('r30.curation.undo'), onHoldChange: undoWindow.hold,
    onAction: () => {
      if (!undoWindow.undo()) return
      waiting.delete(save)
      restore()
    },
  })
}

/** Closing the window ends every open undo window. */
export async function flushAcknowledgedProgress(): Promise<void> {
  await Promise.all([...waiting].map((save) => save()))
}

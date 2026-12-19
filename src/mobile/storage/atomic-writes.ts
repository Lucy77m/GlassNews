import type { MobileRepository } from './driver'

/** Supported mutations have no side effects outside the repository. Assemble first,
 * then let the storage backend commit all rows as a single unit. Do not read after
 * a staged write: driver reads in this callback observe the pre-batch state. */
export type MobileAtomicWriter = Pick<MobileRepository,
  | 'getSettings' | 'saveSettings' | 'getKv' | 'setKv' | 'markReadBatch' | 'upsertFeed'
  | 'upsertBookmark' | 'upsertTopicTracking' | 'upsertHighlight' | 'upsertAudioState'
  | 'upsertFeedGroup' | 'upsertFeedGroupMember' | 'upsertWeeklyReview' | 'upsertTopicDossier' | 'upsertDossierItem'
  | 'upsertWebWatchSource' | 'upsertSearchWatchFeed' | 'upsertSmartChannel' | 'upsertLocalAutomationRule'
  | 'deleteBookmark' | 'deleteTopicTracking' | 'recordTombstone' | 'clearTombstone' | 'listTombstones'>

/** Memory driver only: stage copies lazily, merge changed keys only, and reject a
 * concurrent modification to the same key before changing any live map. */
export async function atomicMemoryWrites<T>(target: MobileRepository, plan: (tx: MobileAtomicWriter) => Promise<T>): Promise<T> {
  type Rows = Map<unknown, unknown>
  const copied = new Map<Rows, { before: Rows; next: Rows }>()
  const view = new Proxy(target, { get(obj, key, receiver) {
    const value: unknown = Reflect.get(obj, key, receiver)
    if (!(value instanceof Map)) return value
    let entry = copied.get(value)
    if (!entry) { entry = { before: new Map(value), next: new Map(value) }; copied.set(value, entry) }
    return entry.next
  } })
  const result = await plan(view)
  const apply: Array<() => void> = []
  for (const [live, { before, next }] of copied) {
    for (const k of new Set([...before.keys(), ...next.keys()])) {
      if (next.has(k) === before.has(k) && next.get(k) === before.get(k)) continue
      if (live.has(k) !== before.has(k) || live.get(k) !== before.get(k)) throw Error('Concurrent mobile write; retry')
      apply.push(() => { if (next.has(k)) live.set(k, next.get(k)); else live.delete(k) })
    }
  }
  for (const commit of apply) commit()
  return result
}

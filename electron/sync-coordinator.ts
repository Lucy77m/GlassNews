/**
 * R27 C-03/C-05/C-06：主进程同步类任务（全量同步、本地跨设备同步、重聚类）共用的进程内互斥租约。
 * 所有租约均在 finally 中释放；失败或取消不会把系统卡在 in-flight 状态。
 */
export type SyncLeaseKind = 'full' | 'local' | 'recluster'

const inFlight: Record<SyncLeaseKind, boolean> = {
  full: false,
  local: false,
  recluster: false,
}

export function tryAcquireSyncLease(kind: SyncLeaseKind): (() => void) | null {
  if (isAnySyncLeaseInFlight()) return null
  inFlight[kind] = true
  let released = false
  return () => {
    if (released) return
    released = true
    inFlight[kind] = false
  }
}

export function isSyncLeaseInFlight(kind: SyncLeaseKind): boolean {
  return inFlight[kind]
}

export function isAnySyncLeaseInFlight(): boolean {
  return inFlight.full || inFlight.local || inFlight.recluster
}

export async function runExclusiveSync<T>(
  kind: SyncLeaseKind,
  onBusy: () => T,
  task: () => Promise<T>,
): Promise<T> {
  const release = tryAcquireSyncLease(kind)
  if (!release) return onBusy()
  try {
    return await task()
  } finally {
    release()
  }
}

export function resetSyncCoordinatorForTests(): void {
  inFlight.full = false
  inFlight.local = false
  inFlight.recluster = false
}

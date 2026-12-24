import { useEffect, useState } from 'react'
import type { BackendSnapshotRecord, BackendChangeRecord } from '@/contracts/backend'
import { getPlatformAdapter } from '@/platform'
import { showToast } from '@/lib/toast-store'
import { useI18n } from '@/i18n/useI18n'

/**
 * 读取当前专题或关注列表的快照与变化记录。
 * - 关注页通过单次批量 IPC `listChanges(watchedIds)` 拉取，避免 N 次往返；
 * - 刷新信号使用全局同步版本号，不再依赖专题是否恰好位于当前分页窗口内；
 * - 空集合/未选中专题时清空状态，避免残留上一个专题的历史。
 */
export function useTopicHistory(
  id: string | undefined,
  watchlist: boolean,
  watchedTopicIds: string[] = [],
  syncRevision: number | string = 0,
) {
  const { t } = useI18n()
  
  const [backendSnapshots, setSnapshots] = useState<BackendSnapshotRecord[]>([])
  const [backendChanges, setChanges] = useState<BackendChangeRecord[]>([])
  const watchedIdsKey = [...watchedTopicIds].sort().join(',')

  useEffect(() => {
    if (!id && !watchlist && !watchedIdsKey) {
      setSnapshots([])
      setChanges([])
      return
    }
    let active = true
    const backend = getPlatformAdapter().backend
    const watchedIds = watchedIdsKey ? watchedIdsKey.split(',') : []
    // The shell's unread counter remains visible outside Watchlist. Include watched topics in
    // the same bounded, scoped batch instead of letting the badge shrink to the current topic.
    const requested = [...new Set([...watchedIds, ...(!watchlist && id ? [id] : [])])]
    const changesPromise = !watchlist && id && !watchedIds.length ? backend.listChanges(id)
      : requested.length ? backend.listChanges(requested) : Promise.resolve([] as BackendChangeRecord[])
    void Promise.all([
      id ? backend.listSnapshots(id) : Promise.resolve([] as BackendSnapshotRecord[]),
      changesPromise,
    ])
      .then(([snapshots, changes]) => {
        if (!active) return
        setSnapshots(snapshots)
        setChanges(changes)
      })
      .catch(() => {
        if (active) showToast(t('common.failedToLoadTopicHistory'), 'error')
      })
    return () => {
      active = false
    }
  }, [id, watchlist, watchedIdsKey, syncRevision, t])

  return { backendSnapshots, backendChanges }
}

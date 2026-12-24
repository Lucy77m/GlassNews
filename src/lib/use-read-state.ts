import { useCallback, useEffect, useState } from 'react'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import {
  getClusterReadKeys,
  isClusterReadInSet,
  isSourceReadInSet,
  normalizeReadItemKey,
  toUrlReadKey,
} from '@/lib/read-state-keys'
import { getPlatformAdapter } from '@/platform'
import { showToast } from './toast-store'
import { tr } from '@/i18n/runtime'

export interface ReadStateController {
  readKeys: ReadonlySet<string>
  hydrated: boolean
  isClusterRead: (cluster: TopicCluster) => boolean
  isSourceRead: (source: Pick<SourceItem, 'url'>) => boolean
  markClusterRead: (cluster: TopicCluster) => void
  markClusterUnread: (cluster: TopicCluster) => void
  toggleClusterRead: (cluster: TopicCluster) => void
  markSourceRead: (source: Pick<SourceItem, 'url'>) => void
  markSourceUnread: (source: Pick<SourceItem, 'url'>) => void
  toggleSourceRead: (source: Pick<SourceItem, 'url'>) => void
  markManyRead: (keys: string[]) => void
  markManyUnread: (keys: string[]) => void
  reload: () => Promise<void>
}

function normalizeKeys(keys: string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of keys) {
    const parsed = normalizeReadItemKey(raw)
    if (!parsed || seen.has(parsed.key)) continue
    seen.add(parsed.key)
    out.push(parsed.key)
  }
  return out
}

export function useReadState(): ReadStateController {
  const [readKeys, setReadKeys] = useState<Set<string>>(() => new Set())
  const [hydrated, setHydrated] = useState(false)

  const reload = useCallback(async () => {
    try {
      const list = await getPlatformAdapter().readState.list()
      setReadKeys(new Set(normalizeKeys(list)))
    } catch {
      // Keep current optimistic set if IPC is transiently unavailable
    } finally {
      setHydrated(true)
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const markManyRead = useCallback((keys: string[]) => {
    const normalized = normalizeKeys(keys)
    if (normalized.length === 0) return
    setReadKeys((prev) => {
      let changed = false
      for (const k of normalized) {
        if (!prev.has(k)) {
          changed = true
          break
        }
      }
      if (!changed) return prev
      const next = new Set(prev)
      for (const k of normalized) next.add(k)
      return next
    })
    void getPlatformAdapter().readState.markRead(normalized).catch(() => {
      showToast(tr('pulse.r16.failure'), 'error')
      void reload()
    })
  }, [reload])

  const markManyUnread = useCallback((keys: string[]) => {
    const normalized = normalizeKeys(keys)
    if (normalized.length === 0) return
    setReadKeys((prev) => {
      let changed = false
      for (const k of normalized) {
        if (prev.has(k)) {
          changed = true
          break
        }
      }
      if (!changed) return prev
      const next = new Set(prev)
      for (const k of normalized) next.delete(k)
      return next
    })
    void getPlatformAdapter().readState.markUnread(normalized).catch(() => {
      showToast(tr('pulse.r16.failure'), 'error')
      void reload()
    })
  }, [reload])

  const isClusterRead = useCallback(
    (cluster: TopicCluster) => isClusterReadInSet(cluster, readKeys),
    [readKeys],
  )

  const isSourceRead = useCallback(
    (source: Pick<SourceItem, 'url'>) => isSourceReadInSet(source, readKeys),
    [readKeys],
  )

  const markClusterRead = useCallback(
    (cluster: TopicCluster) => {
      markManyRead(getClusterReadKeys(cluster))
    },
    [markManyRead],
  )

  const markClusterUnread = useCallback(
    (cluster: TopicCluster) => {
      markManyUnread(getClusterReadKeys(cluster))
    },
    [markManyUnread],
  )

  const toggleClusterRead = useCallback(
    (cluster: TopicCluster) => {
      if (isClusterReadInSet(cluster, readKeys)) {
        markClusterUnread(cluster)
      } else {
        markClusterRead(cluster)
      }
    },
    [markClusterRead, markClusterUnread, readKeys],
  )

  const markSourceRead = useCallback(
    (source: Pick<SourceItem, 'url'>) => {
      const key = toUrlReadKey(source.url)
      if (key) markManyRead([key])
    },
    [markManyRead],
  )

  const markSourceUnread = useCallback(
    (source: Pick<SourceItem, 'url'>) => {
      const key = toUrlReadKey(source.url)
      if (key) markManyUnread([key])
    },
    [markManyUnread],
  )

  const toggleSourceRead = useCallback(
    (source: Pick<SourceItem, 'url'>) => {
      if (isSourceReadInSet(source, readKeys)) {
        markSourceUnread(source)
      } else {
        markSourceRead(source)
      }
    },
    [markSourceRead, markSourceUnread, readKeys],
  )

  return {
    readKeys,
    hydrated,
    isClusterRead,
    isSourceRead,
    markClusterRead,
    markClusterUnread,
    toggleClusterRead,
    markSourceRead,
    markSourceUnread,
    toggleSourceRead,
    markManyRead,
    markManyUnread,
    reload,
  }
}

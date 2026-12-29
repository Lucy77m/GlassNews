import { useCallback, useEffect, useRef, useState } from 'react'
import type { LocalDocPassageTarget } from '@/lib/library-passage-jump'
import type { ToastFn } from '@/lib/toast-store'
import { consumePendingLocalDocTarget, peekPendingLocalDocTarget, subscribeOpenLocalDoc } from '@/lib/watchlist-intent'
import { useLocalDocsData } from './useLocalDocsData'

/** The open document, the import view and the list behind the 本地文档 tab. */
export function useWatchlistLocalDocs({ enabled, onOpenRequest, onToast }: {
  enabled: boolean
  /** Another part of the app asked for a document. */
  onOpenRequest: () => void
  onToast?: ToastFn
}) {
  const [target, setTarget] = useState<LocalDocPassageTarget | null>(() => peekPendingLocalDocTarget())
  const [importing, setImporting] = useState(false)
  const manualSeq = useRef(0)
  useEffect(() => {
    consumePendingLocalDocTarget()
    return subscribeOpenLocalDoc((_docId, next) => {
      consumePendingLocalDocTarget()
      onOpenRequest()
      setTarget(next)
    })
  }, [onOpenRequest])
  const select = useCallback((id: string | null) => {
    setTarget(id ? { docId: id, requestId: -(++manualSeq.current) } : null)
  }, [])
  const model = useLocalDocsData({
    readingId: target?.docId ?? null,
    targetRequestId: target?.requestId ?? 0,
    selectDoc: select,
    onToast,
    enabled,
  })
  const firstDoc = model.docs[0]?.id
  const showFirst = enabled && !target && !importing && !model.batchEntries.length
  useEffect(() => {
    if (showFirst && firstDoc) select(firstDoc)
  }, [showFirst, firstDoc, select])
  /** Opens a document, or the import view when there is none. */
  const open = (id: string | null) => {
    setImporting(!id)
    select(id)
  }
  return { model, target, open }
}

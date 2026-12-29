import { useCallback, useEffect, useState } from 'react'
import type { LocalImportedDocMeta } from '@/contracts/r23'
import { useI18n } from '@/i18n/useI18n'
import { arrayBufferToBase64, isBinaryLocalDocument, maxLocalDocBytesForName } from '@/app/hooks/window-drop-input'
import type { ToastFn } from '@/lib/toast-store'
import { getR23Bridge } from '@/platform/r23-bridge'

export interface ResolvedLocalDoc {
  id: string
  status: 'ready' | 'missing' | 'error'
  doc?: LocalImportedDocMeta
}

export function useLocalDocsData({
  readingId,
  targetRequestId,
  selectDoc,
  onToast,
}: {
  readingId: string | null
  targetRequestId: number
  selectDoc: (id: string | null) => void
  onToast?: ToastFn
}) {
  const { t } = useI18n()
  const [docs, setDocs] = useState<LocalImportedDocMeta[]>([])
  const [listStatus, setListStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [importing, setImporting] = useState(false)
  const [resolved, setResolved] = useState<ResolvedLocalDoc | null>(null)
  const [docRetryNonce, setDocRetryNonce] = useState(0)

  const refresh = useCallback(async (showSpinner = false) => {
    const bridge = getR23Bridge()?.localDocs
    if (!bridge) {
      setDocs([])
      setListStatus('error')
      return
    }
    if (showSpinner) setListStatus('loading')
    try {
      const list = await bridge.list()
      setDocs(Array.isArray(list) ? list : [])
      setListStatus('ready')
    } catch {
      setListStatus('error')
    }
  }, [])

  useEffect(() => {
    void refresh(true)
  }, [refresh])

  useEffect(() => {
    if (!readingId) return
    const bridge = getR23Bridge()?.localDocs
    let cancelled = false
    const load = bridge
      ? bridge.get(readingId)
      : Promise.reject(new Error('localDocs bridge unavailable'))
    void load
      .then((doc) => {
        if (cancelled) return
        setResolved(doc ? { id: readingId, status: 'ready', doc } : { id: readingId, status: 'missing' })
      })
      .catch(() => {
        if (!cancelled) setResolved({ id: readingId, status: 'error' })
      })
    return () => {
      cancelled = true
    }
  }, [readingId, targetRequestId, docRetryNonce])

  const handleImportFile = async (file: File) => {
    const bridge = getR23Bridge()?.localDocs
    if (!bridge) return onToast?.(t('r23.capture.localDocUnavailable'), 'error')
    if (file.size > maxLocalDocBytesForName(file.name)) {
      return onToast?.(t('r23.capture.localDocTooLarge'), 'error')
    }
    setImporting(true)
    try {
      const payload = isBinaryLocalDocument(file.name)
        ? { fileName: file.name, content: arrayBufferToBase64(await file.arrayBuffer()), encoding: 'base64' as const }
        : { fileName: file.name, content: await file.text() }
      const result = await bridge.import(payload)
      if (result.ok && result.doc) {
        onToast?.(t('r23.capture.localDocImported', { title: result.doc.title }), 'success')
        await refresh()
        setResolved({ id: result.doc.id, status: 'ready', doc: result.doc })
        selectDoc(result.doc.id)
      } else {
        onToast?.(result.error || t('r23.capture.localDocFailed'), 'error')
      }
    } catch {
      onToast?.(t('r23.capture.localDocFailed'), 'error')
    } finally {
      setImporting(false)
    }
  }

  const handleRemove = async (doc: LocalImportedDocMeta) => {
    const bridge = getR23Bridge()?.localDocs
    if (!bridge) return
    try {
      const res = await bridge.remove(doc.id)
      if (res.ok) {
        setDocs((prev) => prev.filter((item) => item.id !== doc.id))
        if (readingId === doc.id) {
          setResolved(null)
          selectDoc(null)
        }
        onToast?.(t('r34.localDocs.removed'), 'success')
      }
    } catch {
      onToast?.(t('r23.capture.localDocFailed'), 'error')
    }
  }

  const retryDoc = () => {
    setResolved(null)
    setDocRetryNonce((prev) => prev + 1)
  }

  return {
    docs,
    listStatus,
    importing,
    resolved,
    setResolved,
    refresh,
    retryDoc,
    handleImportFile,
    handleRemove,
  }
}

import { useCallback, useEffect, useRef, useState } from 'react'
import type { LocalDocFormat, LocalImportedDocMeta } from '@/contracts/r23'
import type { LocalDocFormatFilter, LocalDocsPageResult } from '@/contracts/r37'
import { useI18n } from '@/i18n/useI18n'
import { arrayBufferToBase64, isBinaryLocalDocument, maxLocalDocBytesForName } from '@/app/hooks/window-drop-input'
import { LocalDocBatchRunner, LOCAL_DOC_BATCH_PAGE_SIZE, type LocalDocBatchEntry } from '@/lib/local-doc-batch-import'
import type { ToastFn } from '@/lib/toast-store'
import { useRequestScope } from '@/lib/use-request-scope'
import { getR23Bridge } from '@/platform/r23-bridge'
import { getR37Bridge } from '@/platform/r37-bridge'

export interface ResolvedLocalDoc {
  id: string
  status: 'ready' | 'missing' | 'error'
  doc?: LocalImportedDocMeta
}

const EMPTY_FORMAT_COUNTS: Record<LocalDocFormat, number> = { md: 0, html: 0, txt: 0, pdf: 0, eml: 0 }
const FORMAT_ORDER: readonly LocalDocFormat[] = ['md', 'html', 'txt', 'pdf', 'eml']

/** 浏览器预览或旧桥缺失时的降级查询：按既有 list() 结果在内存中检索与计数。 */
function filterFallbackDocs(
  list: LocalImportedDocMeta[],
  query: string,
  format: LocalDocFormatFilter,
): LocalDocsPageResult {
  const formatCounts: Record<LocalDocFormat, number> = { ...EMPTY_FORMAT_COUNTS }
  for (const doc of list) {
    if (FORMAT_ORDER.includes(doc.format)) formatCounts[doc.format] += 1
  }
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const matched = list.filter((doc) => {
    if (format !== 'all' && doc.format !== format) return false
    const haystack = `${doc.title}\n${doc.fileName}\n${doc.author ?? ''}`.toLowerCase()
    return terms.every((term) => haystack.includes(term))
  })
  return {
    items: matched.slice(0, 200),
    total: matched.length,
    formatCounts,
    hasMore: false,
  }
}

async function queryLocalDocsFromBridge(
  query: string,
  format: LocalDocFormatFilter,
  offset: number,
): Promise<LocalDocsPageResult> {
  const r37 = getR37Bridge()?.localDocs
  if (r37?.queryPage) {
    return r37.queryPage({ query, format, limit: LOCAL_DOC_BATCH_PAGE_SIZE, offset })
  }
  const bridge = getR23Bridge()?.localDocs
  if (!bridge) throw new Error('local docs bridge unavailable')
  const list = await bridge.list()
  const fallback = filterFallbackDocs(Array.isArray(list) ? list : [], query, format)
  return {
    items: fallback.items.slice(offset, offset + LOCAL_DOC_BATCH_PAGE_SIZE),
    total: fallback.total,
    formatCounts: fallback.formatCounts,
    hasMore: offset + LOCAL_DOC_BATCH_PAGE_SIZE < fallback.total,
  }
}

export function useLocalDocsData({
  readingId,
  targetRequestId,
  selectDoc,
  onToast,
  enabled = true,
}: {
  readingId: string | null
  targetRequestId: number
  selectDoc: (id: string | null) => void
  onToast?: ToastFn
  enabled?: boolean
}) {
  const { t } = useI18n()
  const [docs, setDocs] = useState<LocalImportedDocMeta[]>([])
  const [listStatus, setListStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [query, setQueryState] = useState('')
  const [format, setFormatState] = useState<LocalDocFormatFilter>('all')
  const [total, setTotal] = useState(0)
  const [formatCounts, setFormatCounts] = useState<Record<LocalDocFormat, number>>(EMPTY_FORMAT_COUNTS)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [resolved, setResolved] = useState<ResolvedLocalDoc | null>(null)
  const [docRetryNonce, setDocRetryNonce] = useState(0)
  const [singleImporting, setSingleImporting] = useState(false)
  const [batchEntries, setBatchEntries] = useState<LocalDocBatchEntry[]>([])
  const [batchRunning, setBatchRunning] = useState(false)
  const [batchTruncated, setBatchTruncated] = useState(0)
  const requests = useRequestScope(enabled ? `${query}\n${format}` : 'idle')
  const queryRef = useRef<{ query: string; format: LocalDocFormatFilter }>({ query: '', format: 'all' })
  const docsLengthRef = useRef(0)
  const runnerRef = useRef<LocalDocBatchRunner<File> | null>(null)

  useEffect(() => {
    queryRef.current = { query, format }
  }, [query, format])

  useEffect(() => {
    docsLengthRef.current = docs.length
  }, [docs.length])

  const applyPage = useCallback((page: LocalDocsPageResult, append: boolean) => {
    const items = Array.isArray(page?.items) ? page.items : []
    setDocs((prev) => (append
      ? [...prev, ...items.filter((item) => !prev.some((existing) => existing.id === item.id))]
      : items))
    setTotal(Math.max(0, Number(page?.total) || 0))
    setFormatCounts(page?.formatCounts ?? EMPTY_FORMAT_COUNTS)
    setHasMore(Boolean(page?.hasMore))
    setListStatus('ready')
    if (!append) setLoadingMore(false)
  }, [])

  const fetchFirstPage = useCallback(async (
    targetQuery: string,
    targetFormat: LocalDocFormatFilter,
    showSpinner: boolean,
  ): Promise<void> => {
    const current = requests.begin()
    if (showSpinner) setListStatus('loading')
    try {
      const page = await queryLocalDocsFromBridge(targetQuery, targetFormat, 0)
      if (!current()) return
      applyPage(page, false)
    } catch {
      if (!current()) return
      setDocs([])
      setLoadingMore(false)
      setListStatus('error')
    }
  }, [applyPage, requests])

  const refresh = useCallback(async (showSpinner = false) => {
    const current = queryRef.current
    await fetchFirstPage(current.query, current.format, showSpinner)
  }, [fetchFirstPage])

  useEffect(() => {
    if (!enabled) return
    void fetchFirstPage(query, format, true)
  }, [enabled, query, format, fetchFirstPage])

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

  useEffect(() => () => {
    runnerRef.current?.cancel()
  }, [])

  const setQuery = useCallback((value: string) => {
    setQueryState(String(value ?? '').slice(0, 200))
  }, [])

  const setFormat = useCallback((value: LocalDocFormatFilter) => {
    setFormatState(value === 'md' || value === 'html' || value === 'txt' || value === 'pdf' || value === 'eml' ? value : 'all')
  }, [])

  const loadMore = useCallback(async () => {
    if (loadingMore) return
    const currentReq = queryRef.current
    const current = requests.begin()
    setLoadingMore(true)
    try {
      const page = await queryLocalDocsFromBridge(currentReq.query, currentReq.format, docsLengthRef.current)
      if (current()) applyPage(page, true)
    } catch {
      // 追加页失败时保留已加载列表，按钮可再次重试。
    } finally {
      requests.finish(setLoadingMore, current)
    }
  }, [applyPage, loadingMore, requests])

  const handleImportFile = async (file: File) => {
    const bridge = getR23Bridge()?.localDocs
    if (!bridge) return onToast?.(t('r23.capture.localDocUnavailable'), 'error')
    if (file.size > maxLocalDocBytesForName(file.name)) {
      return onToast?.(t('r23.capture.localDocTooLarge'), 'error')
    }
    setSingleImporting(true)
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
      setSingleImporting(false)
    }
  }

  const startBatch = useCallback(async (files: File[]) => {
    const bridge = getR23Bridge()?.localDocs
    if (!bridge) {
      onToast?.(t('r23.capture.localDocUnavailable'), 'error')
      return
    }
    if (!Array.isArray(files) || files.length === 0 || runnerRef.current) return
    const runner = new LocalDocBatchRunner<File>({
      files,
      onUpdate: (entries, truncated) => {
        setBatchEntries(entries)
        setBatchTruncated(truncated)
      },
    })
    runnerRef.current = runner
    setBatchRunning(true)
    setBatchEntries(runner.getEntries())
    setBatchTruncated(runner.truncated)
    try {
      const finalEntries = await runner.run({ import: (input) => bridge.import(input) })
      const succeeded = finalEntries.filter((entry) => entry.status === 'imported' || entry.status === 'updated')
      if (succeeded.length > 0) {
        onToast?.(t('r37.batch.summaryToast', { count: succeeded.length }), 'success')
        await refresh()
      }
    } catch {
      onToast?.(t('r23.capture.localDocFailed'), 'error')
    } finally {
      runnerRef.current = null
      setBatchRunning(false)
    }
  }, [onToast, refresh, t])

  const cancelBatch = useCallback(() => {
    runnerRef.current?.cancel()
  }, [])

  const dismissBatch = useCallback(() => {
    if (runnerRef.current) return
    setBatchEntries([])
    setBatchTruncated(0)
  }, [])

  const handleRemove = async (doc: LocalImportedDocMeta) => {
    const bridge = getR23Bridge()?.localDocs
    if (!bridge) return
    try {
      const res = await bridge.remove(doc.id)
      if (res.ok) {
        setDocs((prev) => prev.filter((item) => item.id !== doc.id))
        setTotal((prev) => Math.max(0, prev - 1))
        setFormatCounts((prev) => ({
          ...prev,
          [doc.format]: Math.max(0, (prev[doc.format] ?? 0) - 1),
        }))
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
    query,
    setQuery,
    format,
    setFormat,
    total,
    formatCounts,
    hasMore,
    loadingMore,
    loadMore,
    importing: batchRunning || singleImporting,
    resolved,
    setResolved,
    refresh,
    retryDoc,
    handleImportFile,
    handleRemove,
    batchEntries,
    batchRunning,
    batchTruncated,
    startBatch,
    cancelBatch,
    dismissBatch,
  }
}

export type LocalDocsDataModel = ReturnType<typeof useLocalDocsData>

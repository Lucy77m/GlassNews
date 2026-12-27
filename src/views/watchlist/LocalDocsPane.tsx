import { useCallback, useEffect, useRef, useState } from 'react'
import { FileText, Trash2, Upload } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { PaneState } from '@/components/common/PaneState'
import { ArticleReaderPane } from '@/components/reader/ArticleReaderPane'
import type { SourceItem } from '@/contracts/glassnews'
import type { LocalImportedDocMeta } from '@/contracts/r23'
import { useI18n } from '@/i18n/useI18n'
import { arrayBufferToBase64, isBinaryLocalDocument, maxLocalDocBytesForName } from '@/app/hooks/window-drop-input'
import { formatDateZh } from '@/lib/format'
import type { ToastFn } from '@/lib/toast-store'
import { getR23Bridge } from '@/platform/r23-bridge'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'

function localDocToSourceItem(doc: LocalImportedDocMeta): SourceItem {
  return {
    id: `localdoc-${doc.id}`,
    platform: 'manual',
    sourceLabel: doc.fileName,
    region: 'cn',
    title: doc.title,
    excerpt: doc.author ? `${doc.author} · ${doc.fileName}` : doc.fileName,
    authorHandle: doc.author,
    url: doc.docUrl,
    publishedAt: doc.publishedAt ?? '',
    timeBasis: doc.publishedAt ? 'source-published' : 'unknown',
    engagementScore: 0,
    sentiment: 'neutral',
  }
}

/** 内容日期、文件日期与导入日期含义不同，分别标明。 */
function localDocDate(doc: LocalImportedDocMeta, t: ReturnType<typeof useI18n>['t']): string {
  if (doc.publishedAt) return formatDateZh(doc.publishedAt)
  const fileDate = doc.sourceMeta?.fileDate
  return typeof fileDate === 'string'
    ? t('r35.localDocs.fileDate', { date: formatDateZh(fileDate) })
    : t('r35.localDocs.importedAt', { date: formatDateZh(doc.updatedAt) })
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  if (bytes >= 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${bytes} B`
}

export interface LocalDocsPaneProps {
  selectedDocId?: string | null
  onSelectDocId?: (id: string | null) => void
  settings?: SettingsV1
  savedUrlSet?: Set<string>
  webViewSuppressed?: boolean
  onToggleSaveArticle?: (source: SourceItem, clusterId?: string) => void
  onOpenTranslationSettings?: () => void
  onToast?: ToastFn
}

export function LocalDocsPane({
  selectedDocId,
  onSelectDocId,
  settings,
  savedUrlSet,
  webViewSuppressed,
  onToggleSaveArticle,
  onOpenTranslationSettings,
  onToast,
}: LocalDocsPaneProps) {
  const { t } = useI18n()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [docs, setDocs] = useState<LocalImportedDocMeta[]>([])
  const [loading, setLoading] = useState(true)
  const [importing, setImporting] = useState(false)
  const [readingId, setReadingId] = useState<string | null>(selectedDocId ?? null)

  const refresh = useCallback(async () => {
    const bridge = getR23Bridge()?.localDocs
    if (!bridge) {
      setDocs([])
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const list = await bridge.list()
      setDocs(Array.isArray(list) ? list : [])
    } catch {
      setDocs([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh, selectedDocId])

  useEffect(() => {
    if (selectedDocId) setReadingId(selectedDocId)
  }, [selectedDocId])

  const handleImportFile = async (file: File) => {
    const bridge = getR23Bridge()?.localDocs
    if (!bridge) {
      onToast?.(t('r23.capture.localDocUnavailable'), 'error')
      return
    }
    if (file.size > maxLocalDocBytesForName(file.name)) {
      onToast?.(t('r23.capture.localDocTooLarge'), 'error')
      return
    }
    setImporting(true)
    try {
      const result = isBinaryLocalDocument(file.name)
        ? await bridge.import({
            fileName: file.name,
            content: arrayBufferToBase64(await file.arrayBuffer()),
            encoding: 'base64',
          })
        : await bridge.import({ fileName: file.name, content: await file.text() })
      if (result.ok && result.doc) {
        onToast?.(t('r23.capture.localDocImported', { title: result.doc.title }), 'success')
        await refresh()
        setReadingId(result.doc.id)
        onSelectDocId?.(result.doc.id)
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
          setReadingId(null)
          onSelectDocId?.(null)
        }
        onToast?.(t('r34.localDocs.removed'), 'success')
      }
    } catch {
      onToast?.(t('r23.capture.localDocFailed'), 'error')
    }
  }

  const activeDoc = readingId ? docs.find((item) => item.id === readingId) ?? null : null
  if (activeDoc) {
    const source = localDocToSourceItem(activeDoc)
    return (
      <ArticleReaderPane
        source={source}
        settings={settings}
        webViewSuppressed={webViewSuppressed}
        onBack={() => {
          setReadingId(null)
          onSelectDocId?.(null)
        }}
        backLabel={t('r34.localDocs.title')}
        isSaved={savedUrlSet?.has(source.url) ?? false}
        savedUrls={savedUrlSet}
        onToggleSave={(item) => onToggleSaveArticle?.(item)}
        onOpenTranslationSettings={onOpenTranslationSettings}
        onToast={onToast}
      />
    )
  }

  return (
    <div className="gn-section-py min-h-0 flex-1 overflow-y-auto px-8 pb-10 lg:px-10" data-r34-local-docs-pane="">
      <div className="mx-auto max-w-[760px] space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--rule)] pb-4">
          <div className="space-y-1">
            <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">
              {t('r34.localDocs.title')}
            </h1>
            <p className="gn-meta text-[var(--ink-muted)]">
              {t('r34.localDocs.subtitle', { count: docs.length })}
            </p>
          </div>
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".md,.markdown,.html,.htm,.txt,.pdf,.eml,application/pdf,message/rfc822,text/markdown,text/html,text/plain"
              aria-label={t('r23.capture.importLocalDoc')}
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) void handleImportFile(file)
              }}
            />
            <EditorialButton
              variant="primary"
              size="sm"
              disabled={importing}
              icon={<Upload size={14} />}
              onClick={() => fileInputRef.current?.click()}
            >
              {t('r23.capture.importLocalDoc')}
            </EditorialButton>
          </div>
        </header>

        {loading ? (
          <PaneState kind="loading" title={t('common.loading')} />
        ) : docs.length === 0 ? (
          <PaneState kind="empty" title={t('r34.localDocs.emptyTitle')}>
            {t('r34.localDocs.emptyHint')}
          </PaneState>
        ) : (
          <ul className="divide-y divide-[var(--rule)] border-t border-[var(--rule)]">
            {docs.map((doc) => (
              <li key={doc.id} className="group flex items-start justify-between gap-3 py-3">
                <button
                  type="button"
                  data-local-doc-id={doc.id}
                  onClick={() => {
                    setReadingId(doc.id)
                    onSelectDocId?.(doc.id)
                  }}
                  className="min-w-0 flex-1 cursor-pointer text-left"
                >
                  <div className="flex items-center gap-2">
                    <FileText size={14} className="shrink-0 text-[var(--accent)]" aria-hidden />
                    <span className="gn-ui truncate font-semibold text-[var(--ink)] group-hover:text-[var(--accent)]">
                      {doc.title}
                    </span>
                    <span className="gn-meta shrink-0 rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface-subtle)] px-1.5 py-0.5 uppercase text-[var(--ink-muted)]">
                      {doc.format}
                    </span>
                  </div>
                  <div className="gn-meta mt-1 flex flex-wrap items-center gap-2 text-[var(--ink-subtle)]">
                    <span>{doc.fileName}</span>
                    {doc.author && <span>· {doc.author}</span>}
                    {doc.pageCount != null && <span>· {t('r34.localDocs.pages', { count: doc.pageCount })}</span>}
                    <span>· {formatBytes(doc.byteSize)}</span>
                    <span>· {localDocDate(doc, t)}</span>
                  </div>
                </button>
                <button
                  type="button"
                  aria-label={t('r34.localDocs.removeAria', { title: doc.title })}
                  onClick={() => void handleRemove(doc)}
                  className="gn-icon-btn size-7 shrink-0 text-[var(--ink-subtle)] hover:text-[var(--vermilion)]"
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

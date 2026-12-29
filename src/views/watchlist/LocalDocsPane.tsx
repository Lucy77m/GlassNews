import { useEffect, useRef, useState, type DragEvent as ReactDragEvent } from 'react'
import { Upload } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { ArticleReaderPane } from '@/components/reader/ArticleReaderPane'
import type { SourceItem } from '@/contracts/glassnews'
import type { LocalImportedDocMeta } from '@/contracts/r23'
import { useI18n } from '@/i18n/useI18n'
import { passageTargetToFindIntent, type LocalDocPassageTarget } from '@/lib/library-passage-jump'
import { registerLocalDocDropZone } from '@/lib/local-doc-drop-zone'
import type { ToastFn } from '@/lib/toast-store'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { LocalDocsBatchPanel } from './LocalDocsBatchPanel'
import { LocalDocsListContent, LocalDocStatusView } from './LocalDocsViews'
import type { LocalDocsDataModel, ResolvedLocalDoc } from './useLocalDocsData'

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

interface LocalDocsReadingProps {
  readingId: string
  resolved: ResolvedLocalDoc | null
  selectedTarget?: LocalDocPassageTarget | null
  onRetry: () => void
  onBack: () => void
  settings?: SettingsV1
  savedUrlSet?: Set<string>
  webViewSuppressed?: boolean
  onToggleSaveArticle?: (source: SourceItem, clusterId?: string) => void
  onOpenTranslationSettings?: () => void
  onToast?: ToastFn
}

function LocalDocsReadingView({
  readingId,
  resolved,
  selectedTarget,
  onRetry,
  onBack,
  settings,
  savedUrlSet,
  webViewSuppressed,
  onToggleSaveArticle,
  onOpenTranslationSettings,
  onToast,
}: LocalDocsReadingProps) {
  const { t } = useI18n()
  if (resolved?.id === readingId && resolved.status === 'ready' && resolved.doc) {
    const source = localDocToSourceItem(resolved.doc)
    const findIntent = selectedTarget?.docId === readingId
      ? passageTargetToFindIntent(selectedTarget)
      : null
    return (
      <ArticleReaderPane
        source={source}
        settings={settings}
        webViewSuppressed={webViewSuppressed}
        findIntent={findIntent}
        onBack={onBack}
        backLabel={t('r34.localDocs.title')}
        isSaved={savedUrlSet?.has(source.url) ?? false}
        savedUrls={savedUrlSet}
        onToggleSave={(item) => onToggleSaveArticle?.(item)}
        onOpenTranslationSettings={onOpenTranslationSettings}
        onToast={onToast}
      />
    )
  }
  const status = resolved?.id === readingId && resolved.status !== 'ready'
    ? resolved.status
    : 'loading'
  return <LocalDocStatusView status={status} onRetry={onRetry} onBack={onBack} />
}

/** 文档页专属批量拖放区：整批文件交给受控队列，全窗拖拽仍保持既有单文件规则。 */
function LocalDocsDropZone({ onFiles }: { onFiles: (files: File[]) => Promise<void> }) {
  const { t } = useI18n()
  const zoneRef = useRef<HTMLDivElement>(null)
  const [dropActive, setDropActive] = useState(false)

  useEffect(() => {
    const zone = zoneRef.current
    if (!zone) return
    return registerLocalDocDropZone(zone, (files) => {
      void onFiles(files)
    })
  }, [onFiles])

  const handleDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDropActive(false)
    const files = Array.from(event.dataTransfer?.files ?? [])
    if (files.length > 0) void onFiles(files)
  }

  return (
    <div
      ref={zoneRef}
      data-local-doc-dropzone=""
      data-drop-active={dropActive ? 'true' : 'false'}
      className="gn-local-dropzone rounded-[var(--r-md)] border border-dashed border-[var(--rule-strong)] px-4 py-3"
      onDragOver={(event) => {
        event.preventDefault()
      }}
      onDragEnter={() => setDropActive(true)}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropActive(false)
      }}
      onDrop={handleDrop}
    >
      <p className="gn-caption flex items-center gap-1.5 font-medium text-[var(--ink)]">
        <Upload size={14} className="shrink-0 text-[var(--accent)]" aria-hidden />
        <span>{dropActive ? t('r37.batch.dropzoneActive') : t('r37.batch.dropzoneTitle')}</span>
      </p>
      <p className="gn-meta mt-1 text-[var(--ink-muted)]">{t('r37.batch.dropzoneHint')}</p>
    </div>
  )
}

function LocalDocsLibrary({
  model,
  onSelectDocId,
}: {
  model: LocalDocsDataModel
  onSelectDocId?: (id: string | null) => void
}) {
  const { t } = useI18n()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const {
    docs, listStatus, importing, setResolved, refresh, handleRemove,
    query, setQuery, format, setFormat, formatCounts, hasMore, loadingMore, loadMore,
    batchEntries, batchRunning, batchTruncated, startBatch, cancelBatch, dismissBatch,
  } = model

  const allCount = (['md', 'html', 'txt', 'pdf', 'eml'] as const)
    .reduce((sum, key) => sum + (formatCounts[key] ?? 0), 0)
  const filtered = Boolean(query.trim()) || format !== 'all'

  return (
    <div className="gn-section-py min-h-0 flex-1 overflow-y-auto px-8 pb-10 lg:px-10" data-r34-local-docs-pane="">
      <div className="mx-auto max-w-[760px] space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--rule)] pb-4">
          <div className="space-y-1">
            <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">
              {t('r34.localDocs.title')}
            </h1>
            <p className="gn-meta text-[var(--ink-muted)]">
              {t('r34.localDocs.subtitle', { count: allCount })}
            </p>
          </div>
          <div>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".md,.markdown,.html,.htm,.txt,.pdf,.eml,application/pdf,message/rfc822,text/markdown,text/html,text/plain"
              aria-label={t('r23.capture.importLocalDoc')}
              data-local-docs-file-input=""
              className="hidden"
              onChange={(event) => {
                const files = Array.from(event.target.files ?? [])
                event.target.value = ''
                if (files.length > 0) void startBatch(files)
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

        <LocalDocsDropZone onFiles={startBatch} />

        {batchEntries.length > 0 && (
          <LocalDocsBatchPanel
            entries={batchEntries}
            running={batchRunning}
            truncated={batchTruncated}
            onCancel={cancelBatch}
            onDismiss={dismissBatch}
            onOpenDoc={(docId) => {
              setResolved(null)
              onSelectDocId?.(docId)
            }}
          />
        )}

        <LocalDocsListContent
          docs={docs}
          listStatus={listStatus}
          hasMore={hasMore}
          loadingMore={loadingMore}
          onLoadMore={() => void loadMore()}
          filtered={filtered}
          onClearFilters={() => {
            setQuery('')
            setFormat('all')
          }}
          onRetryList={() => void refresh(true)}
          onOpen={(doc) => {
            setResolved({ id: doc.id, status: 'ready', doc })
            onSelectDocId?.(doc.id)
          }}
          onRemove={(doc) => void handleRemove(doc)}
        />
      </div>
    </div>
  )
}

export interface LocalDocsPaneProps {
  model: LocalDocsDataModel
  selectedDocId?: string | null
  selectedTarget?: LocalDocPassageTarget | null
  onSelectDocId?: (id: string | null) => void
  settings?: SettingsV1
  savedUrlSet?: Set<string>
  webViewSuppressed?: boolean
  onToggleSaveArticle?: (source: SourceItem, clusterId?: string) => void
  onOpenTranslationSettings?: () => void
  onToast?: ToastFn
}

export function LocalDocsPane({
  model,
  selectedDocId,
  selectedTarget,
  onSelectDocId,
  settings,
  savedUrlSet,
  webViewSuppressed,
  onToggleSaveArticle,
  onOpenTranslationSettings,
  onToast,
}: LocalDocsPaneProps) {
  const readingId = selectedTarget?.docId ?? selectedDocId ?? null
  const handleBack = () => {
    model.setResolved(null)
    onSelectDocId?.(null)
    void model.refresh()
  }
  if (readingId) {
    return (
      <LocalDocsReadingView
        readingId={readingId}
        resolved={model.resolved}
        selectedTarget={selectedTarget}
        onRetry={model.retryDoc}
        onBack={handleBack}
        settings={settings}
        savedUrlSet={savedUrlSet}
        webViewSuppressed={webViewSuppressed}
        onToggleSaveArticle={onToggleSaveArticle}
        onOpenTranslationSettings={onOpenTranslationSettings}
        onToast={onToast}
      />
    )
  }
  return <LocalDocsLibrary model={model} onSelectDocId={onSelectDocId} />
}

import { useCallback, useRef, useState } from 'react'
import { Upload } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { ArticleReaderPane } from '@/components/reader/ArticleReaderPane'
import type { SourceItem } from '@/contracts/glassnews'
import type { LocalImportedDocMeta } from '@/contracts/r23'
import { useI18n } from '@/i18n/useI18n'
import { passageTargetToFindIntent, type LocalDocPassageTarget } from '@/lib/library-passage-jump'
import type { ToastFn } from '@/lib/toast-store'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { LocalDocsListContent, LocalDocStatusView } from './LocalDocsViews'
import { useLocalDocsData } from './useLocalDocsData'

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

export interface LocalDocsPaneProps {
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
  const { t } = useI18n()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [localReadingId, setLocalReadingId] = useState<string | null>(
    selectedTarget?.docId ?? selectedDocId ?? null,
  )

  const readingId = onSelectDocId
    ? (selectedTarget?.docId ?? selectedDocId ?? null)
    : localReadingId

  const selectDoc = useCallback((id: string | null) => {
    if (onSelectDocId) onSelectDocId(id)
    else setLocalReadingId(id)
  }, [onSelectDocId])

  const {
    docs, listStatus, importing, resolved, setResolved,
    refresh, retryDoc, handleImportFile, handleRemove,
  } = useLocalDocsData({
    readingId,
    targetRequestId: selectedTarget?.requestId ?? 0,
    selectDoc,
    onToast,
  })

  const handleBack = () => {
    setResolved(null)
    selectDoc(null)
    void refresh()
  }

  if (readingId) {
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
          onBack={handleBack}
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
    return <LocalDocStatusView status={status} onRetry={retryDoc} onBack={handleBack} />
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

        <LocalDocsListContent
          docs={docs}
          listStatus={listStatus}
          onRetryList={() => void refresh(true)}
          onOpen={(doc) => {
            setResolved({ id: doc.id, status: 'ready', doc })
            selectDoc(doc.id)
          }}
          onRemove={(doc) => void handleRemove(doc)}
        />
      </div>
    </div>
  )
}

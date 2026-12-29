import { openExternalUrl } from '@/lib/format'
import { ShieldAlert } from 'lucide-react'
import type { ArticleDocument } from '@/contracts/backend'
import { useI18n } from '@/i18n/useI18n'
import { articleBlockIdentity, withContentKeys } from '@/lib/reader-content-keys'
import { ArticleBlockRenderer } from './ArticleBlockList'
import type { ArticleReaderBodyModel } from './ArticleReaderBody'

export function ArticleReaderContent({ model }: { model: ArticleReaderBodyModel }) {
  const { doc, loading, fallbackSummary } = model
  if (loading) return <ReaderBodySkeleton />
  if (doc?.status === 'login_wall') return <ReaderBodyUnavailable model={model} needsLogin summary={fallbackSummary} />
  if (!doc || doc.status === 'failed' || doc.blocks.length === 0) return <ReaderBodyUnavailable model={model} summary={fallbackSummary} error={doc?.error} />
  return <>{doc.selectorMissed && <SelectorNotice />}<ReaderArticleBlocks model={model} doc={doc} /></>
}

function SelectorNotice() {
  const { t } = useI18n()
  return <p role="status">{t('r33.missed')}</p>
}

function ReaderBodySkeleton() {
  const { t } = useI18n()
  return (
    <div className="mt-6 space-y-3" aria-busy="true" aria-label={t('common.extractingText')}>
      <div className="h-4 w-5/6 animate-pulse rounded bg-[var(--surface-subtle)]" />
      <div className="h-4 w-full animate-pulse rounded bg-[var(--surface-subtle)]" />
      <div className="h-4 w-11/12 animate-pulse rounded bg-[var(--surface-subtle)]" />
      <div className="h-4 w-4/5 animate-pulse rounded bg-[var(--surface-subtle)]" />
      <div className="mt-4 h-36 w-full animate-pulse rounded-[var(--r-md)] bg-[var(--surface-tint)]" />
    </div>
  )
}

function ReaderBodyUnavailable({ model, needsLogin, summary: fallbackSummary, error }: {
  model: ArticleReaderBodyModel
  needsLogin?: boolean; summary: ArticleReaderBodyModel['fallbackSummary']; error?: string
}) {
  const { t } = useI18n()
  return (
    <div className="mt-6 space-y-5">
      {needsLogin ? (
        <div className="flex items-start gap-3 rounded-[var(--r-md)] border border-[var(--amber-border)] bg-[var(--amber-soft)] px-4 py-3.5 text-[var(--ink)]">
          <ShieldAlert size={16} className="mt-0.5 shrink-0 text-[var(--amber)]" aria-hidden />
          <div className="space-y-1">
            <div className="gn-caption font-semibold text-[var(--amber)]">{t('common.thisSiteRequiresLoginTo')}</div>
            <p className="gn-meta text-[var(--ink-muted)]">{t('common.glassnewsDoesNotBypassAny')}</p>
          </div>
        </div>
      ) : (
        <div className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-4 py-3.5">
          <div className="gn-caption font-semibold text-[var(--ink)]">{t('common.theTextOfThisPage')}</div>
          <p className="gn-meta mt-1 text-[var(--ink-muted)]">
            {error || t('common.theHotListEntryMay')}
          </p>
        </div>
      )}
      <div className="flex flex-wrap gap-4">
        {model.hasValidExternalUrl && <button type="button" onClick={() => model.switchToMode('web')}>{t('r33.web')}</button>}
        <button type="button" onClick={model.handleForceRefresh}>{t('r33.retry')}</button>
        {model.hasValidExternalUrl && <button type="button" onClick={() => void openExternalUrl(model.activeSource.url)}>{t('common.openOriginalTextInBrowser')}</button>}
        {!needsLogin && model.configureSite && <button type="button" onClick={model.configureSite}>{t('r33.selector')}</button>}
      </div>
      {fallbackSummary && (
        <p className="gn-body rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper)] p-5 leading-[var(--leading-body)] text-[var(--ink)]">
          {fallbackSummary}
        </p>
      )}
    </div>
  )
}

function ReaderArticleBlocks({ doc, model }: { doc: ArticleDocument; model: ArticleReaderBodyModel }) {
  const {
    activeSource, displayTitle, settings, bilingualActive, highlightsByBlock, findSpansByBlock, listFindSpansByBlock,
    flashHighlightId, handleClickHighlight, handleOpenLightbox, handleImageResolved, onOpenTranslationSettings,
    onToast, spotlightKeywords, activeReadBlockIndex,
  } = model
  return (
    <div className="mt-2 border-t border-[var(--rule)] pt-1">
      {withContentKeys(doc.blocks, articleBlockIdentity).map(({ item: block, key }, index) => (
        <ArticleBlockRenderer
          key={key}
          block={block}
          blockIndex={index}
          unitIdPrefix={`article:${activeSource.id}:block:${index}`}
          articleTitle={displayTitle}
          settings={settings}
          bilingualActive={bilingualActive}
          highlights={highlightsByBlock.get(index) ?? []}
          findSpans={findSpansByBlock.get(index) ?? []}
          listFindSpans={listFindSpansByBlock.get(index)}
          flashHighlightId={flashHighlightId}
          onClickHighlight={handleClickHighlight}
          onOpenLightbox={handleOpenLightbox}
          onImageResolved={handleImageResolved}
          onOpenTranslationSettings={onOpenTranslationSettings}
          onToast={onToast}
          spotlightKeywords={spotlightKeywords}
          activeReadBlockIndex={activeReadBlockIndex}
        />
      ))}
    </div>
  )
}

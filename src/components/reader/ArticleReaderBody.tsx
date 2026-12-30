import type { ToastFn } from '@/lib/toast-store'
import type { EditorialTriggerProps } from '@/lib/editorial-context-menu'
import type { ReactNode, RefObject } from 'react'
import { decodeDisplayEntities } from '@/lib/editorial-display'
import { resolveReaderTypography } from '@/lib/reader-typography'
import { BilingualText } from '@/components/common/BilingualText'
import { EditorialButton } from '@/components/common/EditorialButton'
import { SourceMark } from '@/components/common/SourceMark'
import { displaySourceName } from '@/lib/format'
import { sourceMark } from '@/lib/source-mark'
import { CATEGORY_LABELS } from '@/lib/workspace-filters'
import type { SourceItem } from '@/contracts/glassnews'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { useI18n } from '@/i18n/useI18n'
import { ArticleReaderContent, ReaderInlineNotice } from './ArticleReaderContent'
import { ArticleMediaMetadata, RelatedArticleSources } from './ArticleReaderMetadata'
import { ArticleNotesPanel } from './ArticleNotesPanel'
import { ContextRecallStrip } from '@/components/recall/ContextRecallStrip'
import { ExternalCommentsPanel } from '@/components/comments/ExternalCommentsPanel'
import type { useArticleDocument } from './hooks/useArticleDocument'
import type { useArticleHighlightsController } from './hooks/useArticleHighlightsController'
import type { useArticleReaderTools } from './hooks/useArticleReaderTools'
import type { useReaderWebHost } from './hooks/useReaderWebHost'

type ArticleDocModel = ReturnType<typeof useArticleDocument>
type HighlightModel = ReturnType<typeof useArticleHighlightsController>
type ReaderToolModel = ReturnType<typeof useArticleReaderTools>
type ReaderWebHostModel = ReturnType<typeof useReaderWebHost>

export type ArticleReaderBodyModel = {
  handleForceRefresh: () => void
  configureSite?: () => void
  metaBar?: ReactNode
  titleMenu?: EditorialTriggerProps
  activeSource: SourceItem
  settings?: SettingsV1
  displayTitle: string
  articleByline: string
  durationLabel: ArticleDocModel['durationLabel']
  doc: ArticleDocModel['doc']
  loading: boolean
  fallbackSummary: ArticleDocModel['fallbackSummary']
  bilingualActive: boolean
  canResume: boolean
  savedPercent: number
  resumeReading: () => void
  dismissResume: () => void
  bodyScrollRef: RefObject<HTMLDivElement | null>
  handleBodyMouseUp: HighlightModel['handleBodyMouseUp']
  handleOpenLightbox: ReaderToolModel['handleOpenLightbox']
  handleImageResolved: ReaderToolModel['handleImageResolved']
  highlights: HighlightModel['highlights']
  highlightsByBlock: HighlightModel['highlightsByBlock']
  flashHighlightId: HighlightModel['flashHighlightId']
  findSpansByBlock: ReaderToolModel['findSpansByBlock']
  listFindSpansByBlock: ReaderToolModel['listFindSpansByBlock']
  handleClickHighlight: HighlightModel['handleClickHighlight']
  onOpenTranslationSettings?: () => void
  onToast?: ToastFn
  spotlightKeywords: string[]
  activeReadBlockIndex: number | null
  jumpToHighlight: HighlightModel['jumpToHighlight']
  updateHighlight: HighlightModel['updateHighlight']
  handleCopyCitation: HighlightModel['handleCopyCitation']
  handleDeleteHighlight: HighlightModel['handleDeleteHighlight']
  hasValidExternalUrl: boolean
  switchToMode: ReaderWebHostModel['switchToMode']
  relatedSources: ArticleDocModel['relatedSources']
  openRelatedArticle: (item: SourceItem) => void
}

/**
 * 精读正文渲染体（由 ArticleReaderPane 抽离以控制行数上限）：
 * 纯正文块、富媒体元信息、恢复阅读横幅、批注面板与相关报道，不改变原渲染输出。
 */
export function ArticleReaderBody({ model }: { model: ArticleReaderBodyModel }) {
  const { t } = useI18n()
  const {
    activeSource, settings, displayTitle, articleByline, doc, bilingualActive,
    canResume, savedPercent, resumeReading, dismissResume, bodyScrollRef, handleBodyMouseUp,
    highlights, jumpToHighlight, updateHighlight, handleCopyCitation, handleDeleteHighlight,
    hasValidExternalUrl, switchToMode, onToast, relatedSources, openRelatedArticle, titleMenu, metaBar,
  } = model
  const readerTypography = resolveReaderTypography(settings)
  const category = activeSource.category ?? sourceMark(activeSource.platform, activeSource.sourceLabel).category

  return (
    <div data-reader-body="" role="document" aria-label={displayTitle}
      ref={bodyScrollRef}
      style={readerTypography.style}
      onMouseUp={handleBodyMouseUp}
      className="min-h-0 flex-1 overflow-y-auto px-[var(--gn-pane-x)] pt-3 pb-[var(--gn-pane-b)]"
    >
      <div className="mx-auto w-full max-w-[var(--measure-body)]">
        {canResume && (
          <div className="gn-resume-banner mb-4" role="status">
            <span>{t('common.lastRead')}{' '}{savedPercent}%</span>
            <div className="flex items-center gap-2">
              <EditorialButton onClick={resumeReading}>{t('common.continueReading')}</EditorialButton>
              <button
                type="button"
                className="gn-reader-mini-btn"
                aria-label={t('common.ignoreThePromptToContinue')}
                onClick={dismissResume}
              >{t('common.neglect')}</button>
            </div>
          </div>
        )}
        <header className="gn-article-head" data-cat={category}>
        <div className="gn-article-eyebrow">
          <SourceMark platform={activeSource.platform} label={activeSource.sourceLabel} category={category} />
          <span>{displaySourceName(activeSource)}</span>
          <strong>{CATEGORY_LABELS[category]}</strong>
        </div>
        <h1 {...titleMenu} tabIndex={titleMenu ? 0 : undefined} className="font-editorial gn-headline font-semibold tracking-[-0.025em] text-[var(--ink)]">
          {bilingualActive && settings ? (
            <BilingualText
              text={displayTitle}
              unitId={`article:${activeSource.id}:title`}
              fieldKind="title"
              contextHeadline={displayTitle}
              settings={settings}
              variant="title"
              inline
            />
          ) : (
            decodeDisplayEntities(displayTitle)
          )}
        </h1>
        <p className="gn-meta mt-2 text-[var(--ink-subtle)]">{articleByline}</p>
        {metaBar}
        </header>
        <ContextRecallStrip
          articleUrl={activeSource.url}
          headline={displayTitle}
          summary={activeSource.excerpt}
        />

        {doc?.status === 'ok' && doc.error && <ReaderInlineNotice>{doc.error}</ReaderInlineNotice>}
        <ArticleMediaMetadata richMeta={doc?.richMeta} durationLabel={model.durationLabel} displayTitle={displayTitle}
          handleOpenLightbox={model.handleOpenLightbox} handleImageResolved={model.handleImageResolved} />

        <ArticleReaderContent model={model} />

        <ArticleNotesPanel
          highlights={highlights}
          onJumpTo={jumpToHighlight}
          onUpdate={(id, patch) => {
            void updateHighlight({ id, ...patch }).then((updated) => {
              if (updated) onToast?.(t('common.excerptUpdated'), 'success')
            })
          }}
          onCopyCitation={(hl) => handleCopyCitation(hl.quoteText)}
          onDelete={(id) => void handleDeleteHighlight(id)}
        />
        <ExternalCommentsPanel
          scope="article" onToast={onToast} onOpenWebMode={hasValidExternalUrl ? () => switchToMode('web') : undefined}
          article={{ url: activeSource.url, title: activeSource.title, sourceId: activeSource.id, platform: activeSource.platform, externalItemId: activeSource.externalItemId, commentRssUrl: activeSource.commentRssUrl, sourceLabel: activeSource.sourceLabel }} />

        <RelatedArticleSources relatedSources={relatedSources} openRelatedArticle={openRelatedArticle} />
      </div>
    </div>
  )
}

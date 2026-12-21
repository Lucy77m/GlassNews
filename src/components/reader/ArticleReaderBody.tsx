import type { EditorialTriggerProps } from '@/lib/editorial-context-menu'
import type { RefObject } from 'react'
import { Clock, ShieldAlert } from 'lucide-react'
import { decodeDisplayEntities, resolveDistinctSummary } from '@/lib/editorial-display'
import { resolveReaderTypography } from '@/lib/reader-typography'
import { BilingualText } from '@/components/common/BilingualText'
import { PlatformBadge } from '@/components/common/PlatformBadge'
import type { SourceItem } from '@/contracts/glassnews'
import { formatRelativeTimeZh } from '@/lib/format'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { useI18n } from '@/i18n/useI18n'
import { ArticleBlockRenderer, ProxiedArticleImage } from './ArticleBlockList'
import { ArticleNotesPanel } from './ArticleNotesPanel'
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
  onToast?: (message: string) => void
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
    activeSource, settings, displayTitle, articleByline, durationLabel, doc, loading, fallbackSummary,
    bilingualActive, canResume, savedPercent, resumeReading, dismissResume, bodyScrollRef,
    handleBodyMouseUp, handleOpenLightbox, handleImageResolved, highlights, highlightsByBlock,
    flashHighlightId, findSpansByBlock, listFindSpansByBlock, handleClickHighlight,
    onOpenTranslationSettings, onToast, spotlightKeywords, activeReadBlockIndex, jumpToHighlight,
    updateHighlight, handleCopyCitation, handleDeleteHighlight, hasValidExternalUrl, switchToMode,
    relatedSources, openRelatedArticle, titleMenu,
  } = model
  const readerTypography = resolveReaderTypography(settings)

  const renderRelatedSources = () => (
    relatedSources.length > 0 && (
      <section
        aria-label={t('common.relatedReportsOnTheSame')}
        className="mt-8 border-t border-[var(--rule)] pt-4"
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="gn-caption font-semibold text-[var(--ink)]">{t('common.fullTextReportOnThe')}{relatedSources.length})
          </h2>
        </div>
        <div className="divide-y divide-[var(--rule)]">
          {relatedSources.map((rel) => (
            <button
              key={rel.id}
              type="button"
              onClick={() => openRelatedArticle(rel)}
              className="gn-feed-row"
            >
              <div className="gn-meta flex flex-wrap items-center gap-2 text-[var(--ink-subtle)]">
                <PlatformBadge platform={rel.platform} label={rel.sourceLabel} size="sm" />
                <span>{formatRelativeTimeZh(rel.publishedAt)}</span>
                {rel.articleCached && (
                  <span className="rounded-[var(--r-xs)] bg-[var(--pine-soft)] px-1.5 py-0.5 text-[var(--pine)]">{t('common.fullTextCached')}</span>
                )}
              </div>
              <div className="gn-ui mt-1 font-semibold text-[var(--ink)]">{rel.title}</div>
              {resolveDistinctSummary(rel.title, rel.excerpt) && (
                <p className="gn-meta mt-1 line-clamp-2 text-[var(--ink-muted)]">
                  {rel.excerpt}
                </p>
              )}
            </button>
          ))}
        </div>
      </section>
    )
  )

  const renderArticleMetadata = () => (
    doc?.richMeta && (
      <section
        aria-label={t('common.mediaMetadataCard')}
        className="mt-5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper)] p-4"
      >
        <div className="flex flex-wrap items-center gap-2 gn-meta text-[var(--ink-subtle)]">
          {doc.richMeta.platformHint && (
            <span className="rounded-[var(--r-xs)] bg-[var(--accent-soft)] px-2 py-0.5 font-semibold text-[var(--accent)]">
              {doc.richMeta.platformHint}
            </span>
          )}
          {durationLabel && (
            <span className="inline-flex items-center gap-1 rounded-[var(--r-xs)] bg-[var(--surface-subtle)] px-2 py-0.5 tabular-nums text-[var(--ink)]">
              <Clock size={11} aria-hidden />
              <span>{t('common.duration')}{' '}{durationLabel}</span>
            </span>
          )}
          {doc.richMeta.tags?.map((tag) => (
            <span
              key={tag}
              className="rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface-tint)] px-2 py-0.5 text-[var(--ink-muted)]"
            >
              {tag}
            </span>
          ))}
        </div>

        {doc.richMeta.coverUrl && (
          <ProxiedArticleImage
            proxyUrl=""
            originalUrl={doc.richMeta.coverUrl}
            alt={displayTitle}
            compact showOriginalOnFailure
            onOpenLightbox={handleOpenLightbox}
            onImageResolved={handleImageResolved}
          />
        )}

        {doc.richMeta.stats && doc.richMeta.stats.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-3 border-t border-[var(--rule)] pt-2.5 gn-meta tabular-nums">
            {doc.richMeta.stats.map((st) => (
              <div key={st.label} className="text-[var(--ink-muted)]">
                <span>{st.label}：</span>
                <strong className="font-semibold text-[var(--ink)]">{st.value}</strong>
              </div>
            ))}
          </div>
        )}
      </section>
    )
  )

  return (
    <div data-reader-body="" role="document" aria-label={displayTitle}
      ref={bodyScrollRef}
      style={readerTypography.style}
      onMouseUp={handleBodyMouseUp}
      className="gn-scroll-fade min-h-0 flex-1 overflow-y-auto px-8 py-7 pb-12 lg:px-10"
    >
      <div className="mx-auto w-full max-w-[var(--measure-body)]">
        {canResume && (
          <div className="gn-resume-banner mb-4" role="status">
            <span>{t('common.lastRead')}{' '}{savedPercent}%</span>
            <div className="flex items-center gap-2">
              <button type="button" className="gn-resume-btn" onClick={resumeReading}>{t('common.continueReading')}</button>
              <button
                type="button"
                className="gn-reader-mini-btn"
                aria-label={t('common.ignoreThePromptToContinue')}
                onClick={dismissResume}
              >{t('common.neglect')}</button>
            </div>
          </div>
        )}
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
        <p className="gn-meta mt-3 text-[var(--ink-subtle)]">{articleByline}</p>

        {doc?.status === 'ok' && doc.error && <p role="status">{doc.error}</p>}
        {renderArticleMetadata()}

        {loading ? (
          <div className="mt-6 space-y-3" aria-busy="true" aria-label={t('common.extractingText')}>
            <div className="h-4 w-5/6 animate-pulse rounded bg-[var(--surface-subtle)]" />
            <div className="h-4 w-full animate-pulse rounded bg-[var(--surface-subtle)]" />
            <div className="h-4 w-11/12 animate-pulse rounded bg-[var(--surface-subtle)]" />
            <div className="h-4 w-4/5 animate-pulse rounded bg-[var(--surface-subtle)]" />
            <div className="mt-4 h-36 w-full animate-pulse rounded-[var(--r-md)] bg-[var(--surface-tint)]" />
          </div>
        ) : doc?.status === 'login_wall' ? (
          <div className="mt-6 space-y-5">
            <div className="flex items-start gap-3 rounded-[var(--r-md)] border border-[var(--amber-border)] bg-[var(--amber-soft)] px-4 py-3.5 text-[var(--ink)]">
              <ShieldAlert size={17} className="mt-0.5 shrink-0 text-[var(--amber)]" aria-hidden />
              <div className="space-y-1">
                <div className="gn-caption font-semibold text-[var(--amber)]">{t('common.thisSiteRequiresLoginTo')}</div>
                <p className="gn-meta text-[var(--ink-muted)]">{t('common.glassnewsDoesNotBypassAny')}</p>
              </div>
            </div>

            {fallbackSummary && (
              <p className="gn-body rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper)] p-5 leading-[var(--leading-body)] text-[var(--ink)]">
                {fallbackSummary}
              </p>
            )}

          </div>
        ) : doc?.status === 'failed' || !doc || doc.blocks.length === 0 ? (
          <div className="mt-6 space-y-5">
            <div className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-4 py-3.5">
              <div className="gn-caption font-semibold text-[var(--ink)]">{t('common.theTextOfThisPage')}</div>
              <p className="gn-meta mt-1 text-[var(--ink-muted)]">
                {doc?.error || t('common.theHotListEntryMay')}
              </p>
            </div>

            {fallbackSummary && (
              <p className="gn-body rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper)] p-5 leading-[var(--leading-body)] text-[var(--ink)]">
                {fallbackSummary}
              </p>
            )}

          </div>
        ) : (
          <div className="mt-5 border-t border-[var(--rule)] pt-4">
            {doc.blocks.map((block, index) => (
              <ArticleBlockRenderer
                key={block.type === 'image' ? `image:${index}:${block.originalUrl}` : `${block.type}:${block.type === 'list' ? block.items.join('|') : block.text}`}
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
        )}

        <ArticleNotesPanel
          highlights={highlights}
          onJumpTo={jumpToHighlight}
          onUpdate={(id, patch) => {
            void updateHighlight({ id, ...patch }).then((updated) => {
              if (updated) onToast?.(t('common.excerptUpdated'))
            })
          }}
          onCopyCitation={(hl) => handleCopyCitation(hl.quoteText)}
          onDelete={(id) => void handleDeleteHighlight(id)}
        />
        <ExternalCommentsPanel
          scope="article" onToast={onToast} onOpenWebMode={hasValidExternalUrl ? () => switchToMode('web') : undefined}
          article={{ url: activeSource.url, title: activeSource.title, sourceId: activeSource.id, platform: activeSource.platform, externalItemId: activeSource.externalItemId, commentRssUrl: activeSource.commentRssUrl, sourceLabel: activeSource.sourceLabel }} />

        {renderRelatedSources()}
      </div>
    </div>
  )
}

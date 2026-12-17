import { useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Clock, ExternalLink, ShieldAlert } from 'lucide-react'
import { decodeDisplayEntities, resolveDistinctSummary } from '@/lib/editorial-display'
import { BilingualText } from '@/components/common/BilingualText'
import { EditorialButton } from '@/components/common/EditorialButton'
import { PlatformBadge } from '@/components/common/PlatformBadge'
import type { SourceItem } from '@/contracts/glassnews'
import { displaySourceName, formatDateZh, formatRelativeTimeZh, openExternalUrl } from '@/lib/format'
import { useReadingProgress } from '@/lib/use-reading-progress'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { ReaderFindLayer } from './ReaderFindLayer'
import { ArticleNotesPanel } from './ArticleNotesPanel'
import { ArticleTocPopover } from './ArticleTocPopover'
import { HighlightToolbar } from './HighlightToolbar'
import { ImageLightbox } from './ImageLightbox'
import { ArticleBlockRenderer, ProxiedArticleImage } from './ArticleBlockList'
import { ArticleToolbar } from './ArticleToolbar'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { FeedDiscoveryButton } from './FeedDiscoveryButton'
import { AddToDossierButton } from '@/components/dossier/AddToDossierButton'
import { ExternalCommentsPanel } from '@/components/comments/ExternalCommentsPanel'
import { useArticleAutoTranslation, useArticleDocument } from './hooks/useArticleDocument'
import { useArticleHighlightsController } from './hooks/useArticleHighlightsController'
import { useArticleReaderTools, useReaderFindShortcut } from './hooks/useArticleReaderTools'
import { useReaderWebHost } from './hooks/useReaderWebHost'
import { useI18n } from '@/i18n/useI18n'
import { tr } from '@/i18n/runtime'
import { getBroadsheetAudio } from '@/lib/broadsheet-audio'
import { collectSpotlightKeywords } from '@/lib/spotlight-match'

export type ArticleReaderPaneProps = {
  source: SourceItem
  settings?: SettingsV1
  webViewSuppressed?: boolean
  extraActions?: ReactNode
  startInPureMode?: boolean
  onBack?: () => void
  backLabel?: string
  isSaved: boolean
  savedUrls?: Set<string>
  onToggleSave: (source: SourceItem) => void
  onOpenAiDesk?: (source: SourceItem) => void
  onOpenTranslationSettings?: () => void
  onToast?: (message: string) => void
  savedNote?: string
  savedTags?: string[]
  scrollToHighlightId?: string | null
  onHighlightScrolled?: () => void
}

export { ProxiedArticleImage } from './ArticleBlockList'

export function ArticleReaderPane(props: ArticleReaderPaneProps) {
  return <ArticleReaderSession key={JSON.stringify([props.source.id, props.source.url])} {...props} />
}

function ArticleReaderSession({
  source, settings,
  webViewSuppressed = false,
  extraActions,
  startInPureMode = false,
  onBack,
  backLabel = tr('common.return'),
  isSaved,
  savedUrls,
  onToggleSave,
  onOpenAiDesk,
  onOpenTranslationSettings,
  onToast,
  savedNote, savedTags,
  scrollToHighlightId,
  onHighlightScrolled,
}: ArticleReaderPaneProps) {
  const { t } = useI18n()
  const audioSnapshot = useSyncExternalStore((listener) => getBroadsheetAudio().subscribe(listener), () => getBroadsheetAudio().getSnapshot(), () => getBroadsheetAudio().getSnapshot())
  const activeReadSegmentId = audioSnapshot.active ? audioSnapshot.segments[audioSnapshot.currentIndex]?.id : undefined
  const activeReadBlockIndex = activeReadSegmentId && activeReadSegmentId.startsWith('article-') ? Number(activeReadSegmentId.split('-')[1]) : null
  const spotlightKeywords = collectSpotlightKeywords(settings?.sources.boostKeywords, settings?.navigation.personalTracks, settings?.reading.spotlightKeywords)

  const [sourceStack, setSourceStack] = useState<SourceItem[]>([source])
  const bodyScrollRef = useRef<HTMLDivElement | null>(null)
  const articleRootRef = useRef<HTMLElement | null>(null)
  const activeSource = sourceStack[sourceStack.length - 1] ?? source
  const activeSaved = savedUrls ? savedUrls.has(activeSource.url) : isSaved
  const article = useArticleDocument(activeSource, settings, onToast, onOpenTranslationSettings)
  const {
    doc, loading, displayTitle, byline, siteName, durationLabel, fallbackSummary, relatedSources,
    isForeignArticle, titleTranslation, displayMode, showOriginal, bilingualActive,
    hasFreeOrSampleInArticle, translatingArticle, translationExpanded, setTranslationExpanded,
    handleTranslateArticle, handleForceRefresh, resetDocument,
  } = article
  const {
    readerMenuOpen, setReaderMenuOpen, tocOpen, setTocOpen, findOpen, setFindOpen, findQuery,
    setFindQuery, setFindActiveIndex, lightboxIndex, closeLightbox, resolvedImages, tocItems,
    readingMinutes, findMatches, safeFindActiveIndex, findSpansByBlock, listFindSpansByBlock,
    handleImageResolved, handleOpenLightbox, handleJumpToc,
  } = useArticleReaderTools({ doc, fallbackSummary, bodyScrollRef })
  const effectiveWebViewSuppressed = webViewSuppressed || readerMenuOpen || tocOpen || lightboxIndex !== null
  const {
    inWebMode, pageDomain, webHostRef, webState, readerWebApi, hasValidExternalUrl, switchToMode, resetWebMode, clearWebSession, clearingWebSession, suppressAutoTranslation,
  } = useReaderWebHost({ activeSource, doc, loading, settings, startInPureMode, effectiveWebViewSuppressed })
  useArticleAutoTranslation(settings, suppressAutoTranslation, article)
  useReaderFindShortcut({
    inWebMode, articleRootRef, setTocOpen, setFindOpen, captureShortcut: settings?.shortcuts.globalCapture,
    blocked: webViewSuppressed || readerMenuOpen || lightboxIndex !== null || (!inWebMode && !doc?.blocks.length),
  })
  const {
    highlights, highlightsByBlock, flashHighlightId, toolbarState, setToolbarState, updateHighlight,
    jumpToHighlight, handleCopyCitation, handleClickHighlight, handleBodyMouseUp, handleCommitHighlight, handleDeleteHighlight,
  } = useArticleHighlightsController({
    activeSource, articleRootRef, bodyScrollRef, displayTitle, doc, inWebMode, loading,
    onHighlightScrolled, onToast, scrollToHighlightId: scrollToHighlightId ?? undefined,
  })

  const openRelatedArticle = (item: SourceItem) => {
    resetDocument()
    setSourceStack((previous) => [...previous, item])
    resetWebMode()
  }

  const handleBackNavigation = () => {
    if (sourceStack.length > 1) {
      resetDocument()
      setSourceStack((previous) => previous.slice(0, -1))
      resetWebMode()
      return
    }
    void readerWebApi?.close()
    onBack?.()
  }

  const { scrollRatio, canResume, savedPercent, resumeReading, dismissResume } = useReadingProgress(
    activeSource.url,
    bodyScrollRef,
    !inWebMode && !loading && Boolean(doc && doc.blocks.length > 0),
  )

  const articleByline = [displaySourceName(activeSource), byline, siteName,
    formatDateZh(activeSource.publishedAt), !inWebMode && readingMinutes > 0 && t('common.aboutMinutes', { readingMinutes }),
    activeSource.sourceRank && '#' + activeSource.sourceRank,
    activeSource.heatRaw].filter(Boolean).filter((part, index, parts) => parts.indexOf(part) === index).join(' · ')

  return (
    <article
      ref={articleRootRef}
      aria-label={t('common.localTextReader')}
      data-content-source={doc?.contentSource === 'fast_path' ? 'api-direct' : doc?.contentSource ?? ''}
      className="relative flex h-full min-h-0 flex-col overflow-hidden bg-[var(--sheet)]"
    >
      <ArticleToolbar
        onBack={onBack}
        backLabel={backLabel}
        sourceStack={sourceStack}
        handleBackNavigation={handleBackNavigation}
        inWebMode={inWebMode}
        readerWebApi={readerWebApi} clearWebSession={clearWebSession} clearingWebSession={clearingWebSession}
        webState={webState}
        pageDomain={pageDomain}
        activeSource={activeSource}
        tocItems={tocItems}
        tocOpen={tocOpen}
        setTocOpen={setTocOpen}
        setFindOpen={setFindOpen}
        findOpen={findOpen}
        hasValidExternalUrl={hasValidExternalUrl}
        switchToMode={switchToMode}
        isForeignArticle={isForeignArticle}
        settings={settings}
        bilingualActive={bilingualActive}
        translatingArticle={translatingArticle}
        loading={loading}
        showOriginal={showOriginal}
        titleTranslation={titleTranslation}
        handleTranslateArticle={handleTranslateArticle}
        activeSaved={activeSaved}
        onToggleSave={onToggleSave}
        setReaderMenuOpen={setReaderMenuOpen}
        displayMode={displayMode}
        onOpenAiDesk={onOpenAiDesk}
        hasFreeOrSampleInArticle={hasFreeOrSampleInArticle}
        handleForceRefresh={handleForceRefresh}
        doc={doc}
        highlights={highlights}
        savedNote={savedNote}
        savedTags={savedTags}
        onToast={onToast}
        extraActions={<>{extraActions}<AddToDossierButton itemKind="saved" entityId={activeSource.url} title={activeSource.title} url={activeSource.url} excerpt={activeSource.excerpt} compact /><FeedDiscoveryButton articleUrl={activeSource.url} settings={settings} onToast={onToast} /></>}
      />

      {!inWebMode && <ScrollToTopButton scrollRef={bodyScrollRef} showProgressRing resetKey={activeSource.id} />}

      {!inWebMode && !loading && doc && doc.blocks.length > 0 && (
        <div
          className="gn-reading-progress-track"
          role="progressbar"
          aria-label={t('common.readingProgress')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(scrollRatio * 100)}
        >
          <div
            className="gn-reading-progress-fill"
            style={{ transform: `scaleX(${scrollRatio})` }}
          />
        </div>
      )}

      {tocOpen && !inWebMode && (
        <ArticleTocPopover
          items={tocItems}
          onSelect={handleJumpToc}
          onClose={() => setTocOpen(false)}
        />
      )}

      {findOpen && (
        <ReaderFindLayer
          open={findOpen} inWebMode={inWebMode} webApi={readerWebApi}
          query={findQuery} matchCount={findMatches.length} activeIndex={safeFindActiveIndex}
          onQueryChange={setFindQuery}
          onNext={() => setFindActiveIndex((i) => i + 1)}
          onPrev={() => setFindActiveIndex((i) => i - 1)}
          onClose={() => { setFindOpen(false); setFindQuery('') }}
        />
      )}

      {inWebMode && readerWebApi ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--paper)]">
          <div
            ref={webHostRef}
            aria-label={t('common.originalWebHostingContainer')}
            className="relative min-h-0 flex-1 overflow-hidden bg-[var(--sheet)]"
          >
            {effectiveWebViewSuppressed ? (
              <div className="flex h-full items-center justify-center p-8 text-center gn-caption text-[var(--ink-muted)]">{t('common.theOverlayPanelIsBeing')}</div>
            ) : webState?.error ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
                <p className="gn-body text-[var(--vermilion)]">{t('common.pageLoadingFailed')}{webState.error}</p>
                <div className="flex items-center gap-2">
                  <EditorialButton
                    variant="secondary"
                    size="sm"
                    onClick={() => void readerWebApi.reload()}
                  >{t('common.reload2')}</EditorialButton>
                  <EditorialButton
                    variant="ghost"
                    size="sm"
                    icon={<ExternalLink size={13} />}
                    onClick={() => void openExternalUrl(activeSource.url)}
                  >{t('common.openInSystemBrowser')}</EditorialButton>
                </div>
              </div>
            ) : (
              <div className="flex h-full items-center justify-center p-8 gn-caption text-[var(--ink-subtle)]">
                {webState?.loading ? t('common.loadingTheOriginalPage') : t('common.theOriginalPageIsReady')}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div data-reader-body="" role="document" aria-label={displayTitle}
          ref={bodyScrollRef}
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
            <h1 className="font-editorial gn-headline font-semibold tracking-[-0.025em] text-[var(--ink)]">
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
            {doc?.richMeta && (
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
                    compact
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
            )}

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
                    key={`${block.type}:${block.type === 'image' ? block.proxyUrl : block.type === 'list' ? block.items.join('|') : block.text}`}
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
                    activeReadBlockIndex={Number.isFinite(activeReadBlockIndex) ? activeReadBlockIndex : null}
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

            {relatedSources.length > 0 && (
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
            )}
          </div>
        </div>
      )}

      {toolbarState && (
        <HighlightToolbar
          top={toolbarState.top}
          left={toolbarState.left}
          quoteText={toolbarState.quoteText}
          existing={toolbarState.existing}
          onSelectColor={(color, note) => void handleCommitHighlight(color, note)}
          onSaveNote={(color, note) => void handleCommitHighlight(color, note)}
          onCopyCitation={() => handleCopyCitation(toolbarState.quoteText)}
          onDelete={toolbarState.existing ? (id) => void handleDeleteHighlight(id) : undefined}
          onClose={() => setToolbarState(null)}
        />
      )}

      {lightboxIndex !== null && resolvedImages.length > 0 && (
        <ImageLightbox
          images={resolvedImages}
          initialIndex={lightboxIndex}
          onClose={closeLightbox}
        />
      )}
    </article>
  )
}

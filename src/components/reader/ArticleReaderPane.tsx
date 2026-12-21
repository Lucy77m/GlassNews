import { editorialTriggerProps, isWindowsEditorialMenu } from '@/lib/editorial-context-menu'
import { editorialArticleSubject, useEditorialWorkspace } from '@/lib/editorial-workspace'
import { readerTopicHeat } from '@/core/r29-source-metrics'
import { welcomeProgress } from '@/lib/welcome-progress'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { ExternalLink } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { SourceItem } from '@/contracts/glassnews'
import { displaySourceName, formatDateZh, openExternalUrl } from '@/lib/format'
import { useReadingProgress } from '@/lib/use-reading-progress'
import type { ReadingResumeIntent } from '@/lib/continue-reading'
import { useReaderFlowKeys } from './hooks/useReaderFlowKeys'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { ReaderFindLayer } from './ReaderFindLayer'
import { ArticleTocPopover } from './ArticleTocPopover'
import { HighlightToolbar } from './HighlightToolbar'
import { ImageLightbox } from './ImageLightbox'
import { ArticleImageRetryContext, createArticleImageRetryScope } from './article-image-retries'
import { ArticleToolbar } from './ArticleToolbar'
import { ArticleReaderBody } from './ArticleReaderBody'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { FeedDiscoveryButton } from './FeedDiscoveryButton'
import { AddToDossierButton } from '@/components/dossier/AddToDossierButton'
import { useArticleAutoTranslation, useArticleDocument } from './hooks/useArticleDocument'
import { useArticleHighlightsController } from './hooks/useArticleHighlightsController'
import { useArticleReaderTools, useReaderFindShortcut } from './hooks/useArticleReaderTools'
import { useReaderWebHost } from './hooks/useReaderWebHost'
import { useI18n } from '@/i18n/useI18n'
import type { I18nKey } from '@/i18n'
import { tr } from '@/i18n/runtime'
import { classifyReaderWebError, type ReaderWebErrorCategory } from '@/core/state-honesty-pure'
import { getBroadsheetAudio } from '@/lib/broadsheet-audio'
import { collectSpotlightKeywords } from '@/lib/spotlight-match'
import { useReadingHistoryRecorder } from '@/lib/use-reading-history-recorder'

export type ArticleReaderPaneProps = {
  source: SourceItem
  onEditorialOpenTab?: (source: SourceItem) => void
  topicMetrics?: {heatIndex: number; sourceUrls: readonly string[]}
  settings?: SettingsV1
  webViewSuppressed?: boolean
  extraActions?: ReactNode
  startInPureMode?: boolean
  onBack?: () => void
  onKeyboardExit?: () => void
  resumeIntent?: ReadingResumeIntent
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

const READER_WEB_ERROR_KEYS: Record<ReaderWebErrorCategory, I18nKey> = {
  certificate: 'common.readerWebErrorCertificate',
  timeout: 'common.readerWebErrorTimeout',
  proxy: 'common.readerWebErrorProxy',
  connection: 'common.readerWebErrorConnection',
  dns: 'common.readerWebErrorDns',
  offline: 'common.readerWebErrorOffline',
  blocked: 'common.readerWebErrorBlocked',
  unknown: 'common.readerWebErrorUnknown',
}

const READER_WEB_ERROR_HINT_KEYS: Record<ReaderWebErrorCategory, I18nKey> = {
  certificate: 'common.readerWebErrorCertificateHint',
  timeout: 'common.readerWebErrorTimeoutHint',
  proxy: 'common.readerWebErrorProxyHint',
  connection: 'common.readerWebErrorConnectionHint',
  dns: 'common.readerWebErrorDnsHint',
  offline: 'common.readerWebErrorOfflineHint',
  blocked: 'common.readerWebErrorBlockedHint',
  unknown: 'common.readerWebErrorUnknownHint',
}

export function ArticleReaderPane(props: ArticleReaderPaneProps) {
  return <ArticleReaderSession key={JSON.stringify([props.source.id, props.source.url])} {...props} />
}

function ArticleReaderSession({
  source, settings, topicMetrics, onEditorialOpenTab,
  webViewSuppressed = false,
  extraActions,
  startInPureMode = false,
  onBack,
  onKeyboardExit,
  resumeIntent,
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
  const imageRetries = useMemo(createArticleImageRetryScope, [activeSource.id, activeSource.url])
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
    resumeIntent,
  )

  const readable = inWebMode ? Boolean(webState?.visible && !webState.loading && !webState.error)
    : !loading && Boolean(doc?.blocks.length || fallbackSummary?.trim())
  useEffect(() => {
    if (effectiveWebViewSuppressed || !readable || !activeSource.url) return
    const timer = window.setTimeout(() => welcomeProgress.article(activeSource.url), 1200)
    return () => window.clearTimeout(timer)
  }, [activeSource.url, readable, effectiveWebViewSuppressed])

  useReadingHistoryRecorder({
    url: activeSource.url,
    title: displayTitle || activeSource.title,
    platform: activeSource.platform,
    sourceLabel: displaySourceName(activeSource),
    progressRatio: scrollRatio,
    enabled: settings?.reading.recordHistory !== false && !inWebMode && !loading,
  })

  const editorial = useEditorialWorkspace()
  const windowsFlow = isWindowsEditorialMenu()
  const contextSubject = () => editorialArticleSubject(activeSource, editorial, {
    title: displayTitle,
    openTab: onEditorialOpenTab ? () => onEditorialOpenTab(activeSource) : undefined,
    bookmark: editorial ? undefined : { value: activeSaved, set: () => onToggleSave(activeSource) },
    syncSingleTopicRead: windowsFlow,
  })
  const closeFind = () => { setFindOpen(false); setFindQuery('') }
  const editActiveArticle = () => {
    const bookmark = contextSubject().bookmark
    if (bookmark) bookmark.set()
    else onToggleSave(activeSource)
  }
  useReaderFlowKeys(articleRootRef, webViewSuppressed, () => {
    const subject = editorial ? contextSubject() : undefined
    return { save: editActiveArticle, follow: subject?.follow?.set, read: subject?.read?.set }
  }, {
    find: findOpen ? closeFind : undefined,
    toc: tocOpen ? () => setTocOpen(false) : undefined,
    highlight: toolbarState ? () => setToolbarState(null) : undefined,
    original: inWebMode ? () => switchToMode('pure') : undefined,
    related: sourceStack.length > 1 ? handleBackNavigation : undefined,
    exit: onKeyboardExit ?? (onBack ? handleBackNavigation : undefined),
  })
  const dossierAction = <AddToDossierButton itemKind="saved" entityId={activeSource.url}
    title={activeSource.title} url={activeSource.url} excerpt={activeSource.excerpt} compact readerFlow={windowsFlow} />
  const score = readerTopicHeat(activeSource.url, topicMetrics)
  const articleByline = [displaySourceName(activeSource), byline, siteName,
    formatDateZh(activeSource.publishedAt), !inWebMode && readingMinutes > 0 && t('common.aboutMinutes', { readingMinutes }),
    activeSource.sourceRank && '#' + activeSource.sourceRank,
    score !== undefined && t('r29.heat.topic', { score }), activeSource.heatRaw && t('r29.heat.raw', { value: activeSource.heatRaw })].filter(Boolean).filter((part, index, parts) => parts.indexOf(part) === index).join(' · ')

  const renderReaderStatus = () => (
    !inWebMode && !loading && doc && doc.blocks.length > 0 && (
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
    )
  )

  const renderHighlightToolbar = () => (
    toolbarState && (
      <HighlightToolbar
        top={toolbarState.top}
        left={toolbarState.left}
        quoteText={toolbarState.quoteText}
        existing={toolbarState.existing}
        onSelectColor={(color, note, category) => void handleCommitHighlight(color, note, category)}
        onSaveNote={(color, note, category) => void handleCommitHighlight(color, note, category)}
        onSelectCategory={toolbarState.existing ? (category) => {
          const existing = toolbarState.existing
          if (!existing) return
          void updateHighlight({ id: existing.id, category }).then((updated) => {
            if (updated) onToast?.(t('r23.highlight.categoryUpdated'))
          })
        } : undefined}
        onCopyCitation={() => handleCopyCitation(toolbarState.quoteText)}
        onDelete={toolbarState.existing ? (id) => void handleDeleteHighlight(id) : undefined}
        onClose={() => setToolbarState(null)}
      />
    )
  )

  const renderContentsPanel = () => (
    tocOpen && !inWebMode && (
      <ArticleTocPopover
        items={tocItems}
        onSelect={handleJumpToc}
        onClose={() => setTocOpen(false)}
      />
    )
  )

  const renderWebReader = () => (
    inWebMode && readerWebApi ? (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--paper)]">
        <div
          ref={webHostRef}
          aria-label={t('common.originalWebHostingContainer')}
          className="relative min-h-0 flex-1 overflow-hidden bg-[var(--sheet)]"
        >
          {effectiveWebViewSuppressed ? (
            <div className="flex h-full items-center justify-center p-8 text-center gn-caption text-[var(--ink-muted)]">{t('common.theOverlayPanelIsBeing')}</div>
          ) : webState?.error ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center" role="alert">
              {(() => {
                const info = classifyReaderWebError(webState.error)
                return (
                  <>
                    <p className="gn-body text-[var(--vermilion)]">{t(READER_WEB_ERROR_KEYS[info.category])}</p>
                    <p className="gn-caption max-w-[440px] text-[var(--ink-muted)]">{t(READER_WEB_ERROR_HINT_KEYS[info.category])}</p>
                    {info.code && (
                      <p className="gn-meta font-mono text-[var(--ink-subtle)]">
                        {t('common.readerWebErrorCode')} · {info.code}
                      </p>
                    )}
                  </>
                )
              })()}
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
      <ArticleReaderBody
        model={{
          activeSource, settings, displayTitle, articleByline, durationLabel, doc, loading, fallbackSummary,
          bilingualActive, canResume, savedPercent, resumeReading, dismissResume, bodyScrollRef,
          handleBodyMouseUp, handleOpenLightbox, handleImageResolved, highlights, highlightsByBlock,
          flashHighlightId, findSpansByBlock, listFindSpansByBlock, handleClickHighlight,
          onOpenTranslationSettings, onToast, spotlightKeywords, activeReadBlockIndex, jumpToHighlight,
          updateHighlight, handleCopyCitation, handleDeleteHighlight, hasValidExternalUrl, switchToMode,
          relatedSources, openRelatedArticle, titleMenu: editorialTriggerProps('title', contextSubject),
        }}
      />
    )
  )

  return (
    <article
      ref={articleRootRef}
      tabIndex={windowsFlow ? -1 : undefined}
      data-r30-reading-flow={windowsFlow ? '' : undefined}
      data-r30-reading-source={windowsFlow ? activeSource.id : undefined}
      aria-label={t('common.localTextReader')}
      data-content-source={doc?.contentSource === 'fast_path' ? 'api-direct' : doc?.contentSource ?? ''}
      className="relative flex h-full min-h-0 flex-col overflow-hidden bg-[var(--sheet)]"
    >
      <ArticleToolbar contextMenu={editorialTriggerProps('toolbar', contextSubject)}
        imageRetries={imageRetries}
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
        onToggleSave={windowsFlow ? editActiveArticle : onToggleSave}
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
        dossierAction={windowsFlow ? dossierAction : undefined}
        extraActions={<>{extraActions}{!windowsFlow && dossierAction}<FeedDiscoveryButton articleUrl={activeSource.url} settings={settings} onToast={onToast} /></>}
      />

      {!inWebMode && <ScrollToTopButton scrollRef={bodyScrollRef} showProgressRing resetKey={activeSource.id} />}

      {renderReaderStatus()}

      {renderContentsPanel()}

      {findOpen && (
        <ReaderFindLayer
          open={findOpen} inWebMode={inWebMode} webApi={readerWebApi}
          query={findQuery} matchCount={findMatches.length} activeIndex={safeFindActiveIndex}
          onQueryChange={setFindQuery}
          onNext={() => setFindActiveIndex((i) => i + 1)}
          onPrev={() => setFindActiveIndex((i) => i - 1)}
          onClose={closeFind}
        />
      )}

      <ArticleImageRetryContext.Provider value={imageRetries}>{renderWebReader()}</ArticleImageRetryContext.Provider>

      {renderHighlightToolbar()}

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

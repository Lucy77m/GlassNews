import { saveSiteRule } from './site-selector-rule'
import { validSite } from '@/settings/site-selectors'
import { MenuItem } from '@/components/common/MoreActions'
import type { ToastFn } from '@/lib/toast-store'
import { editorialTriggerProps, isWindowsEditorialMenu } from '@/lib/editorial-context-menu'
import { editorialArticleSubject, useEditorialWorkspace } from '@/lib/editorial-workspace'
import { readerTopicHeat } from '@/core/r29-source-metrics'
import { lazy, Suspense, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { SourceItem } from '@/contracts/glassnews'
import type { ArticleDocument } from '@/contracts/backend'
import { displaySourceName, formatDateZh } from '@/lib/format'
import type { ReadingResumeIntent } from '@/lib/continue-reading'
import type { ReaderFindIntent } from '@/lib/library-passage-jump'
import { useReaderFlowKeys } from './hooks/useReaderFlowKeys'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { ReaderFindLayer } from './ReaderFindLayer'
import { ArticleTocPopover } from './ArticleTocPopover'
import { ImageLightbox } from './ImageLightbox'
import { ArticleImageRetryContext, createArticleImageRetryScope } from './article-image-retries'
import { ArticleToolbar } from './ArticleToolbar'
import { ArticleReaderBody } from './ArticleReaderBody'
import { ArticleOriginalFrame, ReaderHighlightOverlay, ReaderProgressTrack } from './ArticleReaderPresentation'
import { useArticleReadingActivity } from './hooks/useArticleReadingActivity'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { FeedDiscoveryButton } from './FeedDiscoveryButton'
import { AddToDossierButton } from '@/components/dossier/AddToDossierButton'
import { useArticleAutoTranslation, useArticleDocument } from './hooks/useArticleDocument'
import { useArticleHighlightsController } from './hooks/useArticleHighlightsController'
import { useArticleReaderTools, useReaderFindShortcut } from './hooks/useArticleReaderTools'
import { useReaderWebHost } from './hooks/useReaderWebHost'
import { useI18n, type UseI18nResult } from '@/i18n/useI18n'
import { tr } from '@/i18n/runtime'
import { getBroadsheetAudio } from '@/lib/broadsheet-audio'
import { collectSpotlightKeywords } from '@/lib/spotlight-match'

const SiteSelectorModal = lazy(() => import('./SiteSelectorModal').then((m) => ({ default: m.SiteSelectorModal })))

export type ArticleReaderPaneProps = {
  source: SourceItem
  onEditorialOpenTab?: (source: SourceItem) => void
  topicMetrics?: {heatIndex: number; sourceUrls: readonly string[]}
  settings?: SettingsV1
  webViewSuppressed?: boolean
  coverage?: ReactNode
  /** Status, tags and note of a saved article, shown under the byline. */
  metaBar?: ReactNode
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
  onToast?: ToastFn
  savedNote?: string
  savedTags?: string[]
  scrollToHighlightId?: string | null
  onHighlightScrolled?: () => void
  findIntent?: ReaderFindIntent | null
}

export { ProxiedArticleImage } from './ArticleBlockList'

export function ArticleReaderPane(props: ArticleReaderPaneProps) {
  return <ArticleReaderSession key={JSON.stringify([props.source.id, props.source.url])} {...props} />
}

function ArticleReaderSession({
  source, settings, topicMetrics, onEditorialOpenTab,
  webViewSuppressed = false,
  coverage, metaBar, extraActions,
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
  findIntent,
}: ArticleReaderPaneProps) {
  const { t } = useI18n()
  const audioSnapshot = useSyncExternalStore((listener) => getBroadsheetAudio().subscribe(listener), () => getBroadsheetAudio().getSnapshot(), () => getBroadsheetAudio().getSnapshot())
  const { activeReadBlockIndex, spotlightKeywords } = describeReadingFocus(audioSnapshot, settings)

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
    tocOpen, setTocOpen, findOpen, setFindOpen, findQuery, findFocusNonce,
    setFindQuery, closeFind, setFindActiveIndex, lightboxIndex, closeLightbox, resolvedImages, tocItems,
    readingMinutes, findMatches, safeFindActiveIndex, findSpansByBlock, listFindSpansByBlock,
    handleImageResolved, handleOpenLightbox, handleJumpToc,
  } = useArticleReaderTools({ doc, loading, fallbackSummary, bodyScrollRef, findIntent })
  const [editingSite, setEditingSite] = useState('')
  const isHttpSource = /^https?:\/\//i.test(activeSource.url)
  const site = isHttpSource ? (URL.parse(activeSource.url)?.hostname ?? '') : ''
  const rules = settings?.reading.customSiteSelectors ?? {}
  const configureSite = isHttpSource && validSite(site) && doc?.status !== 'login_wall' ? () => setEditingSite(site) : undefined
  const hasReaderOverlay = Boolean(editingSite) || webViewSuppressed || lightboxIndex !== null
  const effectiveWebViewSuppressed = hasReaderOverlay || tocOpen
  const {
    inWebMode, pageDomain, webHostRef, webState, readerWebApi, hasValidExternalUrl, switchToMode, resetWebMode, clearWebSession, clearingWebSession, suppressAutoTranslation,
  } = useReaderWebHost({ activeSource, doc, loading, settings, startInPureMode, effectiveWebViewSuppressed })
  useArticleAutoTranslation(settings, suppressAutoTranslation, article)
  useReaderFindShortcut({
    inWebMode, articleRootRef, setTocOpen, setFindOpen, captureShortcut: settings?.shortcuts.globalCapture,
    blocked: readerFindBlocked(hasReaderOverlay, inWebMode, doc),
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

  const { scrollRatio, canResume, savedPercent, resumeReading, dismissResume } = useArticleReadingActivity({
    activeSource, bodyScrollRef, doc, inWebMode, loading, resumeIntent, fallbackSummary,
    webState, effectiveWebViewSuppressed, settings, displayTitle,
  })

  const { windowsFlow, contextSubject, editActiveArticle } = useReaderEditorialActions(
    activeSource, displayTitle, activeSaved, onToggleSave, onEditorialOpenTab,
  )
  useReaderFlowKeys(articleRootRef, webViewSuppressed, editActiveArticle.actions, readerEscapeActions({
    inWebMode, hasRelatedArticle: sourceStack.length > 1, onBack, onKeyboardExit, handleBackNavigation,
    closeOriginal: () => switchToMode('pure'),
  }))
  const dossierAction = <AddToDossierButton itemKind="saved" entityId={activeSource.url}
    title={activeSource.title} url={activeSource.url} excerpt={activeSource.excerpt} compact readerFlow={windowsFlow} />
  const articleByline = describeReaderByline(activeSource, topicMetrics, { byline, siteName, inWebMode, readingMinutes }, t, settings?.reading.calmMode)
  const show = describeVisibleReaderParts({ inWebMode, loading, doc, tocOpen, findOpen, lightboxIndex, resolvedImages })
  const rootAttributes = readerRootAttributes(windowsFlow, activeSource.id, doc)
  async function saveRule(rule: string) {
    try {
      await saveSiteRule(site, rule)
      setEditingSite('')
      if (inWebMode) switchToMode('pure')
      handleForceRefresh()
    } catch { onToast?.(t('common.failedToSaveSettings'), 'error') }
  }
  const toolbarDossier = distributeDossierAction(windowsFlow, dossierAction)

  return (
    <article
      ref={articleRootRef}
      {...rootAttributes}
      aria-label={t('common.localTextReader')}
      className="relative flex h-full min-h-0 flex-col overflow-hidden bg-[var(--sheet)]"
    >
      {editingSite && editingSite === site && <Suspense fallback={null}><SiteSelectorModal host={site} initial={rules[site]}
        full={!rules[site] && Object.keys(rules).length >= 100} onClose={() => setEditingSite('')} onSave={saveRule} /></Suspense>}
      <ArticleToolbar coverage={coverage} contextMenu={editorialTriggerProps('toolbar', contextSubject)}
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
        onToggleSave={editActiveArticle.bookmark}
        displayMode={displayMode}
        onOpenAiDesk={onOpenAiDesk}
        hasFreeOrSampleInArticle={hasFreeOrSampleInArticle}
        handleForceRefresh={handleForceRefresh}
        doc={doc}
        highlights={highlights}
        savedNote={savedNote}
        savedTags={savedTags}
        onToast={onToast}
        dossierAction={toolbarDossier.primary}
        extraActions={<>
          {configureSite && <MenuItem checked={Boolean(rules[site])} onClick={configureSite}>{t('r33.selector')}</MenuItem>}
          {configureSite && rules[site] && <MenuItem onClick={() => void saveRule('')}>{t('r33.clear')}</MenuItem>}
          {extraActions}{toolbarDossier.extra}<FeedDiscoveryButton articleUrl={activeSource.url} settings={settings} onToast={onToast} /></>}
      />

      {!inWebMode && <ScrollToTopButton scrollRef={bodyScrollRef} showProgressRing resetKey={activeSource.id} />}

      {show.progress && <ReaderProgressTrack scrollRatio={scrollRatio} />}

      {show.contents && <ArticleTocPopover items={tocItems} onSelect={handleJumpToc} onClose={() => setTocOpen(false)} />}

      {show.find && (
        <ReaderFindLayer
          open={findOpen} inWebMode={inWebMode} webApi={readerWebApi}
          query={findQuery} matchCount={findMatches.length} activeIndex={safeFindActiveIndex}
          focusNonce={findFocusNonce}
          onQueryChange={setFindQuery}
          onNext={() => setFindActiveIndex((i) => i + 1)}
          onPrev={() => setFindActiveIndex((i) => i - 1)}
          onClose={closeFind}
        />
      )}

      <ArticleImageRetryContext.Provider value={imageRetries}>
        {inWebMode && readerWebApi ? (
          <ArticleOriginalFrame effectiveWebViewSuppressed={effectiveWebViewSuppressed} readerWebApi={readerWebApi}
            webHostRef={webHostRef} webState={webState} url={activeSource.url} />
        ) : (
          <ArticleReaderBody
            model={{ handleForceRefresh, configureSite, metaBar: sourceStack.length === 1 ? metaBar : undefined,
              activeSource, settings, displayTitle, articleByline, durationLabel, doc, loading, fallbackSummary,
              bilingualActive, canResume, savedPercent, resumeReading, dismissResume, bodyScrollRef,
              handleBodyMouseUp, handleOpenLightbox, handleImageResolved, highlights, highlightsByBlock,
              flashHighlightId, findSpansByBlock, listFindSpansByBlock, handleClickHighlight,
              onOpenTranslationSettings, onToast, spotlightKeywords, activeReadBlockIndex, jumpToHighlight,
              updateHighlight, handleCopyCitation, handleDeleteHighlight, hasValidExternalUrl, switchToMode,
              relatedSources, openRelatedArticle, titleMenu: editorialTriggerProps('title', contextSubject),
            }}
          />
        )}
      </ArticleImageRetryContext.Provider>

      <ReaderHighlightOverlay toolbarState={toolbarState} setToolbarState={setToolbarState}
        handleCommitHighlight={handleCommitHighlight} updateHighlight={updateHighlight}
        handleCopyCitation={handleCopyCitation} handleDeleteHighlight={handleDeleteHighlight} onToast={onToast} />

      {show.lightboxIndex !== null && (
        <ImageLightbox
          images={resolvedImages}
          initialIndex={show.lightboxIndex}
          onClose={closeLightbox}
        />
      )}
    </article>
  )
}

function describeReaderByline(
  activeSource: SourceItem, topicMetrics: ArticleReaderPaneProps['topicMetrics'],
  { byline, siteName, inWebMode, readingMinutes }: {
    byline: string | undefined; siteName: string | undefined; inWebMode: boolean; readingMinutes: number
  },
  t: UseI18nResult['t'], calmMode = false,
) {
  const score = readerTopicHeat(activeSource.url, topicMetrics)
  const sourceName = displaySourceName(activeSource)
  return [byline, siteName,
    formatDateZh(activeSource.publishedAt), !inWebMode && readingMinutes > 0 && t('common.aboutMinutes', { readingMinutes }),
    activeSource.sourceRank && '#' + activeSource.sourceRank,
    !calmMode && score !== undefined && t('r29.heat.topic', { score }), !calmMode && activeSource.heatRaw && t('r29.heat.raw', { value: activeSource.heatRaw })].filter(Boolean).filter((part, index, parts) => part !== sourceName && parts.indexOf(part) === index).join(' · ')
}

function describeReadingFocus(audioSnapshot: ReturnType<ReturnType<typeof getBroadsheetAudio>['getSnapshot']>, settings?: SettingsV1) {
  const activeReadSegmentId = audioSnapshot.active ? audioSnapshot.segments[audioSnapshot.currentIndex]?.id : undefined
  const activeReadBlockIndex = activeReadSegmentId && activeReadSegmentId.startsWith('article-') ? Number(activeReadSegmentId.split('-')[1]) : null
  const spotlightKeywords = collectSpotlightKeywords(settings?.sources.boostKeywords, settings?.navigation.personalTracks, settings?.reading.spotlightKeywords)
  return { activeReadBlockIndex, spotlightKeywords }
}

function readerFindBlocked(blockedByOverlay: boolean, inWebMode: boolean, doc: ArticleDocument | null) {
  return blockedByOverlay || (!inWebMode && !doc?.blocks.length)
}

function describeVisibleReaderParts({ inWebMode, loading, doc, tocOpen, findOpen, lightboxIndex, resolvedImages }: {
  inWebMode: boolean; loading: boolean; doc: ArticleDocument | null; tocOpen: boolean; findOpen: boolean
  lightboxIndex: number | null; resolvedImages: readonly unknown[]
}) {
  return {
    progress: !inWebMode && !loading && Boolean(doc?.blocks.length),
    contents: tocOpen && !inWebMode,
    find: findOpen,
    lightboxIndex: resolvedImages.length > 0 ? lightboxIndex : null,
  }
}

function readerRootAttributes(windowsFlow: boolean, sourceId: string, doc: ArticleDocument | null) {
  return {
    tabIndex: -1,
    ...(windowsFlow ? { 'data-r30-reading-flow': '', 'data-r30-reading-source': sourceId } : {}),
    'data-content-source': doc?.contentSource === 'fast_path' ? 'api-direct' : doc?.contentSource ?? '',
  }
}

function distributeDossierAction(windowsFlow: boolean, action: ReactNode) {
  return windowsFlow ? { primary: action } : { extra: action }
}

function useReaderEditorialActions(
  activeSource: SourceItem, displayTitle: string, activeSaved: boolean,
  onToggleSave: ArticleReaderPaneProps['onToggleSave'], onEditorialOpenTab?: ArticleReaderPaneProps['onEditorialOpenTab'],
) {
  const editorial = useEditorialWorkspace()
  const windowsFlow = isWindowsEditorialMenu()
  const contextSubject = () => editorialArticleSubject(activeSource, editorial, {
    title: displayTitle,
    openTab: onEditorialOpenTab ? () => onEditorialOpenTab(activeSource) : undefined,
    bookmark: editorial ? undefined : { value: activeSaved, set: () => onToggleSave(activeSource) },
    syncSingleTopicRead: windowsFlow,
  })
  function bookmark() {
    const current = contextSubject().bookmark
    if (current) current.set()
    else onToggleSave(activeSource)
  }
  function actions() {
    const subject = editorial ? contextSubject() : undefined
    return { save: bookmark, follow: subject?.follow?.set, read: subject?.read?.set }
  }
  return { windowsFlow, contextSubject, editActiveArticle: { actions, bookmark: windowsFlow ? bookmark : onToggleSave } }
}

function readerEscapeActions({
  inWebMode, hasRelatedArticle, onBack, onKeyboardExit, handleBackNavigation, closeOriginal,
}: {
  inWebMode: boolean; hasRelatedArticle: boolean; onBack?: () => void; onKeyboardExit?: () => void
  handleBackNavigation: () => void; closeOriginal: () => void
}) {
  return {
    original: inWebMode ? closeOriginal : undefined,
    related: hasRelatedArticle ? handleBackNavigation : undefined,
    exit: onKeyboardExit ?? (onBack ? handleBackNavigation : undefined),
  }
}

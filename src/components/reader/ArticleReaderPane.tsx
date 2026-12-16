import { useRef, useState, type ReactNode } from 'react'
import { Clock, ExternalLink, ShieldAlert } from 'lucide-react'
import { decodeDisplayEntities, resolveDistinctSummary } from '@/lib/editorial-display'
import { BilingualText } from '@/components/common/BilingualText'
import { EditorialButton } from '@/components/common/EditorialButton'
import { PlatformBadge } from '@/components/common/PlatformBadge'
import type { SourceItem } from '@/contracts/glassnews'
import { displaySourceName, formatDateZh, formatRelativeTimeZh, openExternalUrl } from '@/lib/format'
import { useReadingProgress } from '@/lib/use-reading-progress'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { ArticleFindBar } from './ArticleFindBar'
import { ArticleNotesPanel } from './ArticleNotesPanel'
import { ArticleTocPopover } from './ArticleTocPopover'
import { HighlightToolbar } from './HighlightToolbar'
import { ImageLightbox } from './ImageLightbox'
import { ArticleBlockRenderer, ProxiedArticleImage } from './ArticleBlockList'
import { ArticleToolbar } from './ArticleToolbar'
import { useArticleAutoTranslation, useArticleDocument } from './hooks/useArticleDocument'
import { useArticleHighlightsController } from './hooks/useArticleHighlightsController'
import { useArticleReaderTools, useReaderFindShortcut } from './hooks/useArticleReaderTools'
import { useReaderWebHost } from './hooks/useReaderWebHost'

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
  backLabel = '返回',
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
  const effectiveWebViewSuppressed =
    webViewSuppressed || readerMenuOpen || tocOpen || findOpen || lightboxIndex !== null
  const {
    inWebMode, pageDomain, webHostRef, webState, readerWebApi, hasValidExternalUrl, switchToMode, resetWebMode, clearWebSession, clearingWebSession, suppressAutoTranslation,
  } = useReaderWebHost({ activeSource, doc, loading, settings, startInPureMode, effectiveWebViewSuppressed })
  useArticleAutoTranslation(settings, suppressAutoTranslation, article)
  useReaderFindShortcut({
    inWebMode, articleRootRef, setTocOpen, setFindOpen, captureShortcut: settings?.shortcuts.globalCapture,
    blocked: webViewSuppressed || readerMenuOpen || lightboxIndex !== null || !doc?.blocks.length,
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
    formatDateZh(activeSource.publishedAt), !inWebMode && readingMinutes > 0 && `约 ${readingMinutes} 分钟`,
    activeSource.sourceRank && '#' + activeSource.sourceRank,
    activeSource.heatRaw].filter(Boolean).filter((part, index, parts) => parts.indexOf(part) === index).join(' · ')

  return (
    <article
      ref={articleRootRef}
      aria-label="本地正文阅读器"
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
        extraActions={extraActions}
      />

      {!inWebMode && !loading && doc && doc.blocks.length > 0 && (
        <div
          className="gn-reading-progress-track"
          role="progressbar"
          aria-label="阅读进度"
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

      {findOpen && !inWebMode && (
        <ArticleFindBar
          query={findQuery}
          matchCount={findMatches.length}
          activeIndex={safeFindActiveIndex}
          onQueryChange={setFindQuery}
          onNext={() => setFindActiveIndex((i) => i + 1)}
          onPrev={() => setFindActiveIndex((i) => i - 1)}
          onClose={() => {
            setFindOpen(false)
            setFindQuery('')
          }}
        />
      )}

      {inWebMode && readerWebApi ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--paper)]">
          <div
            ref={webHostRef}
            aria-label="原貌网页宿主容器"
            className="relative min-h-0 flex-1 overflow-hidden bg-[var(--sheet)]"
          >
            {effectiveWebViewSuppressed ? (
              <div className="flex h-full items-center justify-center p-8 text-center gn-caption text-[var(--ink-muted)]">
                正在操作浮层面板，原貌网页已自动暂隐，关闭浮层后恢复显示。
              </div>
            ) : webState?.error ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
                <p className="gn-body text-[var(--vermilion)]">页面加载失败：{webState.error}</p>
                <div className="flex items-center gap-2">
                  <EditorialButton
                    variant="secondary"
                    size="sm"
                    onClick={() => void readerWebApi.reload()}
                  >
                    重新加载
                  </EditorialButton>
                  <EditorialButton
                    variant="ghost"
                    size="sm"
                    icon={<ExternalLink size={13} />}
                    onClick={() => void openExternalUrl(activeSource.url)}
                  >
                    在系统浏览器打开
                  </EditorialButton>
                </div>
              </div>
            ) : (
              <div className="flex h-full items-center justify-center p-8 gn-caption text-[var(--ink-subtle)]">
                {webState?.loading ? '正在载入原貌网页…' : '原貌网页已在独立沙箱视图中就绪。'}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div data-reader-body=""
          ref={bodyScrollRef}
          onMouseUp={handleBodyMouseUp}
          className="gn-scroll-fade min-h-0 flex-1 overflow-y-auto px-8 py-7 pb-12 lg:px-10"
        >
          <div className="mx-auto w-full max-w-[var(--measure-body)]">
            {canResume && (
              <div className="gn-resume-banner mb-4" role="status">
                <span>上次读到 {savedPercent}%</span>
                <div className="flex items-center gap-2">
                  <button type="button" className="gn-resume-btn" onClick={resumeReading}>
                    继续阅读
                  </button>
                  <button
                    type="button"
                    className="gn-reader-mini-btn"
                    aria-label="忽略继续阅读提示"
                    onClick={dismissResume}
                  >
                    忽略
                  </button>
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
                aria-label="媒体元数据卡片"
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
                      <span>时长 {durationLabel}</span>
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
              <div className="mt-6 space-y-3" aria-busy="true" aria-label="正在提取正文">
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
                    <div className="gn-caption font-semibold text-[var(--amber)]">
                      该站点需要登录查看完整内容，已展示公开摘要
                    </div>
                    <p className="gn-meta text-[var(--ink-muted)]">
                      GlassNews 不绕过任何站点登录墙。你可以阅读下方公开摘要与关联全文报道，或点击「原貌网页」在独立沙箱内交互浏览与自行登录。
                    </p>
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
                  <div className="gn-caption font-semibold text-[var(--ink)]">
                    暂未能自动提取该页面正文
                  </div>
                  <p className="gn-meta mt-1 text-[var(--ink-muted)]">
                    {doc?.error || '该热榜条目可能仅提供外链聚合页或正文结构过短。'}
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
                    key={`${index}-${block.type}`}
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
                  />
                ))}
              </div>
            )}

            <ArticleNotesPanel
              highlights={highlights}
              onJumpTo={jumpToHighlight}
              onUpdate={(id, patch) => {
                void updateHighlight({ id, ...patch }).then((updated) => {
                  if (updated) onToast?.('已更新摘录')
                })
              }}
              onCopyCitation={(hl) => handleCopyCitation(hl.quoteText)}
              onDelete={(id) => void handleDeleteHighlight(id)}
            />

            {relatedSources.length > 0 && (
              <section
                aria-label="站内同事件关联报道"
                className="mt-8 border-t border-[var(--rule)] pt-4"
              >
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h2 className="gn-caption font-semibold text-[var(--ink)]">
                    站内同事件关联全文报道 ({relatedSources.length})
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
                          <span className="rounded-[var(--r-xs)] bg-[var(--pine-soft)] px-1.5 py-0.5 text-[var(--pine)]">
                            已缓存全文
                          </span>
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

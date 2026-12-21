import { saveGeneratedFile } from '@/platform/save-generated-file'
import { GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator, GlassTabs } from '@/components/liquid-glass'
import { ArrowLeft, ArrowUp, Bookmark, BookmarkCheck, Languages, ListTree, RotateCw, Search, Volume2, VolumeX } from 'lucide-react'
import { MoreActions } from '@/components/common/MoreActions'
import type { ArticleDocument, ReaderWebBilingualEngine } from '@/contracts/backend'
import type { SourceItem } from '@/contracts/glassnews'
import type { ArticleHighlight } from '@/contracts/r8'
import type { EditorialTriggerProps } from '@/lib/editorial-context-menu'
import { buildArticleMarkdown } from '@/lib/export-markdown'
import { displaySourceName, formatDateZh, formatRelativeTimeZh, openExternalUrl } from '@/lib/format'
import { resolveTranslationEntry, setSessionDisplayMode } from '@/lib/translation-store'
import { getPlatformAdapter } from '@/platform'
import { startArticleListening } from '@/lib/audio-queues'
import { PodcastListenButton } from '@/components/audio/PodcastListenButton'
import { getR21Bridge } from '@/platform/r21-bridge'
import { getR23Bridge } from '@/platform/r23-bridge'
import { updateSettings } from '@/settings/store'
import { READER_FONT_FAMILIES, READER_MEASURES } from '@/lib/reader-typography'
import { buildSingleArticleHtml, buildSingleArticleMarkdown } from '@/lib/single-article-export'
import { openCopilotDrawer } from '@/components/drawers/copilot-open'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import type { ArticleReaderPaneProps } from './ArticleReaderPane'
import type { useArticleDocument } from './hooks/useArticleDocument'
import type { useArticleReaderTools } from './hooks/useArticleReaderTools'
import type { useReaderWebHost } from './hooks/useReaderWebHost'
import { useReaderWebBilingual } from './hooks/useReaderWebBilingual'
import { RetryArticleImagesButton } from './RetryArticleImagesButton'
import type { ArticleImageRetryScope } from './article-image-retries'
import { useI18n } from '@/i18n/useI18n'
import type { I18nKey } from '@/i18n'

type ArticleData = ReturnType<typeof useArticleDocument>
type ReaderWebHost = ReturnType<typeof useReaderWebHost>
type ReaderTools = ReturnType<typeof useArticleReaderTools>

interface ArticleToolbarProps {
  contextMenu?: EditorialTriggerProps
  imageRetries?: ArticleImageRetryScope
  onBack: ArticleReaderPaneProps['onBack']
  backLabel: string
  sourceStack: SourceItem[]
  handleBackNavigation: () => void
  inWebMode: boolean
  readerWebApi: ReaderWebHost['readerWebApi']
  clearWebSession: ReaderWebHost['clearWebSession']
  clearingWebSession: boolean
  webState: ReaderWebHost['webState']
  pageDomain: string | undefined
  activeSource: SourceItem
  tocItems: ReaderTools['tocItems']
  tocOpen: boolean
  setTocOpen: ReaderTools['setTocOpen']
  setFindOpen: ReaderTools['setFindOpen']
  findOpen: boolean
  hasValidExternalUrl: boolean
  switchToMode: ReaderWebHost['switchToMode']
  isForeignArticle: boolean
  settings: SettingsV1 | undefined
  bilingualActive: boolean
  translatingArticle: boolean
  loading: boolean
  showOriginal: boolean
  titleTranslation: ArticleData['titleTranslation']
  handleTranslateArticle: ArticleData['handleTranslateArticle']
  activeSaved: boolean
  onToggleSave: ArticleReaderPaneProps['onToggleSave']
  setReaderMenuOpen: ReaderTools['setReaderMenuOpen']
  displayMode: ArticleData['displayMode']
  onOpenAiDesk: ArticleReaderPaneProps['onOpenAiDesk']
  hasFreeOrSampleInArticle: boolean
  handleForceRefresh: () => void
  doc: ArticleDocument | null
  highlights: ArticleHighlight[]
  savedNote: ArticleReaderPaneProps['savedNote']
  savedTags: ArticleReaderPaneProps['savedTags']
  onToast: ArticleReaderPaneProps['onToast']
  extraActions: ArticleReaderPaneProps['extraActions']
  dossierAction?: ArticleReaderPaneProps['extraActions']
}

export function ArticleToolbar({
  imageRetries, dossierAction,
  contextMenu, onBack, backLabel, sourceStack, handleBackNavigation, inWebMode, readerWebApi, clearWebSession, clearingWebSession, webState, pageDomain, activeSource, tocItems, tocOpen, setTocOpen, setFindOpen, findOpen, hasValidExternalUrl, switchToMode, isForeignArticle, settings, bilingualActive, translatingArticle, loading, showOriginal, titleTranslation, handleTranslateArticle, activeSaved, onToggleSave, setReaderMenuOpen, displayMode, onOpenAiDesk, hasFreeOrSampleInArticle, handleForceRefresh, doc, highlights, savedNote, savedTags, onToast, extraActions,
}: ArticleToolbarProps) {
  const { t } = useI18n()
  const webBilingual = useReaderWebBilingual({ readerWebApi, webState, inWebMode, onToast })
  const exportBroadsheetHtml = async () => {
    const bridge = getR21Bridge()
    if (!bridge) return
    const res = await bridge.briefing.exportBroadsheetHtml({
      kind: 'article',
      articleUrl: activeSource.url,
      ...(settings?.appearance.paperTheme ? { paperTheme: settings.appearance.paperTheme } : {}),
    })
    if (!res.ok || !res.html) {
      onToast?.(res.error ?? t('r21.export.failed'))
      return
    }
    try {
      const filename = `${(res.title ?? 'glassnews-article').replace(/[<>:"/\\|?*]+/g, ' ').trim().slice(0, 60) || 'glassnews-article'}.html`
      const result = await saveGeneratedFile(filename, res.html)
      if (result === 'canceled') return
      if (result === 'failed') return onToast?.(t('r21.export.failed'))
      onToast?.(t('r21.export.htmlSaved'))
    } catch {
      onToast?.(t('r21.export.failed'))
    }
  }
  const exportBroadsheetPdf = async () => {
    const bridge = getR21Bridge()
    if (!bridge) return
    const res = await bridge.briefing.exportArticlePdf({
      kind: 'article',
      articleUrl: activeSource.url,
      ...(settings?.appearance.paperTheme ? { paperTheme: settings.appearance.paperTheme } : {}),
    })
    if (res.ok) onToast?.(t('r21.export.pdfSaved'))
    else if (res.error) onToast?.(res.error)
  }

  const exportBlocks = doc?.blocks ?? []
  const exportTitle = doc?.title || activeSource.title
  const exportSubtitle = [displaySourceName(activeSource), formatDateZh(activeSource.publishedAt)]
    .filter(Boolean)
    .join(' · ')
  const exportBaseName =
    (exportTitle || 'glassnews-article').replace(/[<>:"/\\|?*]+/g, ' ').trim().slice(0, 60) ||
    'glassnews-article'
  const handleExportCleanMd = async () => {
    if (exportBlocks.length === 0) {
      onToast?.(t('r23.export.cleanEmpty'))
      return
    }
    try {
      const markdown = buildSingleArticleMarkdown({
        title: exportTitle,
        subtitle: exportSubtitle,
        blocks: exportBlocks,
        sourceUrl: activeSource.url,
      })
      const result = await saveGeneratedFile(`${exportBaseName}.md`, markdown)
      if (result === 'canceled') return
      if (result === 'failed') return onToast?.(t('r23.export.cleanFailed'))
      onToast?.(t('r23.export.cleanMdSaved'))
    } catch {
      onToast?.(t('r23.export.cleanFailed'))
    }
  }
  const handleExportCleanHtml = async () => {
    if (exportBlocks.length === 0) {
      onToast?.(t('r23.export.cleanEmpty'))
      return
    }
    try {
      const html = buildSingleArticleHtml({
        title: exportTitle,
        subtitle: exportSubtitle,
        blocks: exportBlocks,
        sourceUrl: activeSource.url,
        exportedAt: new Date().toISOString(),
      })
      const result = await saveGeneratedFile(`${exportBaseName}.html`, html)
      if (result === 'canceled') return
      if (result === 'failed') return onToast?.(t('r23.export.cleanFailed'))
      onToast?.(t('r23.export.cleanHtmlSaved'))
    } catch {
      onToast?.(t('r23.export.cleanFailed'))
    }
  }
  const handleExportCleanPdf = async () => {
    if (exportBlocks.length === 0) {
      onToast?.(t('r23.export.cleanEmpty'))
      return
    }
    const bridge = getR23Bridge()
    if (!bridge?.articleExport) {
      onToast?.(t('r23.export.cleanFailed'))
      return
    }
    try {
      const res = await bridge.articleExport.exportPdf({
        title: exportTitle,
        subtitle: exportSubtitle,
        blocks: exportBlocks,
        sourceUrl: activeSource.url,
      })
      if (res.ok) onToast?.(t('r23.export.cleanPdfSaved'))
      else if (res.error !== 'canceled') onToast?.(res.error || t('r23.export.cleanFailed'))
    } catch {
      onToast?.(t('r23.export.cleanFailed'))
    }
  }
  const currentFont = settings?.reading.readerFontFamily ?? 'serif'
  const currentMeasure = settings?.reading.readerMeasure ?? 'standard'
  const renderReaderMeta = () => (
    <div className="gn-meta flex min-w-0 items-center gap-1.5 text-[var(--ink-muted)]">
      {(onBack || sourceStack.length > 1) && (
        <button type="button" className="gn-icon-btn size-7 shrink-0"
          aria-label={sourceStack.length > 1 ? t('common.returnToPreviousArticle') : backLabel}
          title={sourceStack.length > 1 ? t('common.returnToPreviousArticle') : backLabel}
          onClick={handleBackNavigation}><ArrowLeft size={15} /></button>
      )}
      {inWebMode && readerWebApi && (
        <>
          <button type="button" aria-label={t('common.webPageBack')} title={t('common.webPageBack')} className="gn-icon-btn size-7 shrink-0"
            disabled={clearingWebSession || !webState?.canGoBack} onClick={() => void readerWebApi.goBack()}><ArrowLeft size={14} /></button>
          <button type="button" aria-label={t('common.refreshWebPage')} title={t('common.refreshWebPage')} className="gn-icon-btn size-7 shrink-0"
            disabled={clearingWebSession} onClick={() => void readerWebApi.reload()}><RotateCw size={14} className={webState?.loading ? 'animate-spin' : undefined} /></button>
          <button type="button" aria-label={t('r22.scroll.webTop')} title={t('r22.scroll.webTop')} className="gn-icon-btn size-7 shrink-0"
            disabled={clearingWebSession} onClick={() => void readerWebApi.scrollToTop()}><ArrowUp size={14} aria-hidden /></button>
        </>
      )}
      <span className="min-w-0 truncate" title={inWebMode ? pageDomain : formatDateZh(activeSource.publishedAt)}>
        {clearingWebSession ? t('common.cleaningWebLoginSession') : inWebMode ? pageDomain : displaySourceName(activeSource) + ' · ' + formatRelativeTimeZh(activeSource.publishedAt)}
      </span>
    </div>
  )

  const renderBilingualControls = () => (
    webBilingual.visible && webBilingual.hasBilingualApi && (
      <>
        <button type="button" data-r30-reader-bilingual="" className="gn-reader-mini-btn"
          aria-label={webBilingual.active ? t('reader.restoreOriginal') : t('reader.bilingual')}
          aria-pressed={webBilingual.active}
          title={webBilingual.error ?? (webBilingual.active ? t('reader.restoreOriginal') : t('reader.bilingualTitle'))}
          disabled={clearingWebSession || webBilingual.pending}
          onClick={() => void webBilingual.toggleBilingual()}>
          <Languages size={14} aria-hidden className={webBilingual.running ? 'animate-pulse text-[var(--accent)]' : webBilingual.active ? 'text-[var(--accent)]' : undefined} />
        </button>
        {webBilingual.active && (
          <span className="gn-meta hidden items-center gap-1 text-[var(--ink-muted)] lg:inline-flex"
            title={t('reader.bilingualProgress', { translated: webBilingual.progress.translated, total: webBilingual.progress.total })}>
            {webBilingual.running
              ? `${webBilingual.progress.translated}/${webBilingual.progress.total || '…'}`
              : webBilingual.bilingual.status === 'complete' ? t('reader.bilingualComplete') : t('reader.bilingualShort')}
          </span>
        )}
        <select aria-label={t('reader.bilingualEngine')}
          className="gn-select h-7 rounded border border-[var(--rule)] bg-[var(--sheet)] px-1 text-[12px] text-[var(--ink-muted)]"
          value={webBilingual.engine}
          disabled={clearingWebSession || webBilingual.pending}
          onChange={(event) => void webBilingual.switchEngine(event.target.value as ReaderWebBilingualEngine)}>
          {(Object.keys(webBilingual.engineLabels) as ReaderWebBilingualEngine[]).map((engine) => (
            <option key={engine} value={engine}>{t(`engine.${engine}` as I18nKey)}</option>
          ))}
        </select>
        {webBilingual.showMute && webBilingual.hasMuteApi && (
          <button type="button" className="gn-reader-mini-btn"
            aria-label={webBilingual.muted ? t('reader.unmute') : t('reader.mute')}
            aria-pressed={webBilingual.muted}
            title={t('reader.muteTitle')}
            onClick={() => void webBilingual.toggleMute()}>
            {webBilingual.muted ? <VolumeX size={14} aria-hidden /> : <Volume2 size={14} aria-hidden />}
          </button>
        )}
      </>
    )
  )

  return (
      <div role="toolbar" aria-label={t('common.textReadingTools')} {...contextMenu} tabIndex={contextMenu ? 0 : undefined}
        className="relative z-10 flex h-12 shrink-0 items-center justify-between gap-1.5 border-b border-[var(--rule)] px-2.5 lg:px-4">
        {renderReaderMeta()}

        <div className="flex shrink-0 items-center gap-1">
          {!inWebMode && imageRetries && <RetryArticleImagesButton scope={imageRetries} />}
          {!inWebMode && tocItems.length > 0 && (
            <button
              type="button"
              className="gn-reader-mini-btn"
              aria-label={t('common.articleDirectory')}
              aria-expanded={tocOpen}
              title={t('common.articleDirectory')}
              onClick={() => {
                setFindOpen(false)
                setTocOpen((prev) => !prev)
              }}
            >
              <ListTree size={14} aria-hidden />
            </button>
          )}
          {(inWebMode || (doc && doc.blocks.length > 0)) && (
            <button
              type="button"
              className="gn-reader-mini-btn"
              aria-label={t('common.searchWithinTheText')}
              aria-expanded={findOpen}
              title={t('common.searchWithinTextCtrlF')}
              onClick={() => {
                setTocOpen(false)
                setFindOpen((prev) => !prev)
              }}
            >
              <Search size={14} aria-hidden />
            </button>
          )}
          {hasValidExternalUrl && readerWebApi && (
            <GlassTabs size="xs" aria-label={t('reader.modeSwitch')} value={inWebMode ? 'web' : 'pure'}
              onValueChange={switchToMode} options={[
                { value: 'pure', label: t('reader.pureMode') }, { value: 'web', label: t('reader.webMode') },
              ]} />
          )}
          {renderBilingualControls()}
          {activeSource.audioUrl && (
            <PodcastListenButton
              audioUrl={activeSource.audioUrl}
              title={activeSource.title}
              durationSec={activeSource.audioDurationSec}
            />
          )}
          <GlassButtonGroup material="tinted" size="sm" tint={0.48} tempo="quick" aria-label={t('common.articleOperation')} className="gn-tinted-capsule">
            {!inWebMode && isForeignArticle && settings && (
              <GlassButtonGroupItem data-r30-reader-bilingual="" aria-label={t('common.translate2')} title={bilingualActive ? t('common.showOriginalText') : t('common.translate2')}
                aria-pressed={bilingualActive} className="!px-0 w-7"
                disabled={translatingArticle || loading} onClick={() => {
                  if (bilingualActive) setSessionDisplayMode('original')
                  else if (showOriginal && titleTranslation) setSessionDisplayMode('bilingual')
                  else void handleTranslateArticle()
                }}>
                <Languages size={15} className={bilingualActive ? 'text-[var(--accent)]' : undefined} />
              </GlassButtonGroupItem>
            )}
            <GlassButtonGroupItem aria-label={activeSaved ? t('common.cancelFavorites') : t('modals.collect')} title={activeSaved ? t('common.cancelFavorites') : t('modals.collect')}
              aria-pressed={activeSaved} className="!px-0 w-7" onClick={() => onToggleSave(activeSource)}>
              {activeSaved ? <BookmarkCheck size={15} className="text-[var(--accent)]" /> : <Bookmark size={15} />}
            </GlassButtonGroupItem>
            <GlassButtonGroupSeparator />
            <MoreActions label={t('common.readMore')} triggerVariant="glass-group-item" onOpenChange={setReaderMenuOpen} readerFlow>
              {!inWebMode && isForeignArticle && (
                <div role="group" aria-label={t('common.translationDisplayMode')}>
                  {([['bilingual', t('reader.bilingualShort')], ['translated', t('common.translation2')], ['original', t('common.original')]] as const).map(([mode, label]) => (
                    <button key={mode} type="button" aria-pressed={displayMode === mode}
                      onClick={() => setSessionDisplayMode(mode)}>{label}</button>
                  ))}
                </div>
              )}
              {onOpenAiDesk && <button type="button" onClick={() => onOpenAiDesk(activeSource)}>{t('common.aiInDepthResearchAnd')}</button>}
              {!inWebMode && hasFreeOrSampleInArticle && (
                <button type="button" disabled={translatingArticle || loading}
                  onClick={() => void handleTranslateArticle('byok-llm')}>{t('common.switchToAiRefinedTranslation')}</button>
              )}
              {!inWebMode && <button type="button" disabled={loading} onClick={handleForceRefresh}>{t('common.reCrawlTheText')}</button>}
              {renderHighlightTools({ activeSource, doc, highlights, savedNote, savedTags, settings, onToast, t })}
              {renderHighlightActions({ activeSource, doc, highlights, savedNote, savedTags, settings, onToast, t })}
              {getR21Bridge() && (
                <>
                  <button type="button" onClick={() => void exportBroadsheetHtml()}>{t('r21.export.broadsheetHtml')}</button>
                  <button type="button" onClick={() => void exportBroadsheetPdf()}>{t('r21.export.broadsheetPdf')}</button>
                </>
              )}
              <button type="button" onClick={handleExportCleanMd}>{t('r23.export.cleanMd')}</button>
              <button type="button" onClick={handleExportCleanHtml}>{t('r23.export.cleanHtml')}</button>
              <button type="button" onClick={() => void handleExportCleanPdf()}>{t('r23.export.cleanPdf')}</button>
              <div role="group" aria-label={t('r23.typography.fontFamily')}>
                {READER_FONT_FAMILIES.map((font) => (
                  <button
                    key={font}
                    type="button"
                    aria-pressed={currentFont === font}
                    onClick={() =>
                      updateSettings((prev) => ({
                        ...prev,
                        reading: { ...prev.reading, readerFontFamily: font },
                      }))
                    }
                  >{t(`r23.typography.${font}` as I18nKey)}</button>
                ))}
              </div>
              <div role="group" aria-label={t('r23.typography.measure')}>
                {READER_MEASURES.map((measure) => (
                  <button
                    key={measure}
                    type="button"
                    aria-pressed={currentMeasure === measure}
                    onClick={() =>
                      updateSettings((prev) => ({
                        ...prev,
                        reading: { ...prev.reading, readerMeasure: measure },
                      }))
                    }
                  >{t(`r23.typography.${measure}` as I18nKey)}</button>
                ))}
              </div>
              {renderReaderSettings({ settings, onToast, t, activeSource, doc, highlights, savedNote, savedTags })}
              {inWebMode && readerWebApi && (
                <button type="button" disabled={clearingWebSession} onClick={() => {
                  void clearWebSession()
                    .then((ok) => onToast?.(
                      ok ? t('common.theEmbeddedWebLoginSession') : t('common.failedToClearEmbeddedWeb'),
                    ))
                    .catch(() => onToast?.(t('common.failedToClearEmbeddedWeb')))
                }}>{t('common.cleanLoginSession')}</button>
              )}
              {hasValidExternalUrl && <button type="button" onClick={() => void openExternalUrl(activeSource.url)}>{t('common.openOriginalTextInBrowser')}</button>}
              {!inWebMode && doc && doc.blocks.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const started = startArticleListening(activeSource.title || activeSource.sourceLabel || activeSource.url, doc.blocks)
                    if (!started) onToast?.(t('r20.audio.noSegments'))
                  }}
                >{t('r20.audio.listenArticle')}</button>
              )}
              <button
                type="button"
                onClick={() => openCopilotDrawer({ query: activeSource.title, scopeKind: 'article', scopeUrl: activeSource.url })}
              >{t('r20.copilot.title')}</button>
              {extraActions}
            </MoreActions>
          </GlassButtonGroup>
          {dossierAction}
        </div>
      </div>
  )
}

function renderHighlightTools({
  activeSource,
  doc,
  highlights,
  savedNote,
  savedTags,
  settings,
  onToast,
  t,
}: {
  activeSource: SourceItem
  doc: ArticleDocument | null
  highlights: ArticleHighlight[]
  savedNote: string | undefined
  savedTags: string[] | undefined
  settings: SettingsV1 | undefined
  onToast: ((message: string) => void) | undefined
  t: ReturnType<typeof useI18n>['t']
}) {
  return (
    <button
      type="button"
      onClick={() => {
        const built = buildArticleMarkdown({
          source: activeSource,
          doc,
          highlights,
          note: savedNote,
          tags: savedTags,
          includeBody: settings?.vault.includeBodyInExport ?? true,
          includeTranslation: settings?.vault.includeTranslationInExport ?? false,
          resolveTranslation: settings
            ? (text) => resolveTranslationEntry(text, settings)
            : undefined,
        })
        void navigator.clipboard
          ?.writeText(built.markdown)
          .then(() => onToast?.(t('common.markdownNoteCopied')))
          .catch(() => onToast?.(t('modals.copyFailedPleaseCheckClipboard')))
      }}
    >{t('common.copyMarkdown')}</button>
  )
}

function renderReaderSettings({
  settings,
  onToast,
  t,
  activeSource,
  doc,
  highlights,
  savedNote,
  savedTags,
}: {
  settings: SettingsV1 | undefined
  onToast: ((message: string) => void) | undefined
  t: ReturnType<typeof useI18n>['t']
  activeSource: SourceItem
  doc: ArticleDocument | null
  highlights: ArticleHighlight[]
  savedNote: string | undefined
  savedTags: string[] | undefined
}) {
  return (
    <button
      type="button"
      onClick={() => {
        if (!settings?.vault.directory) {
          onToast?.(t('modals.pleaseFirstBindTheLocal'))
          return
        }
        const built = buildArticleMarkdown({
          source: activeSource,
          doc,
          highlights,
          note: savedNote,
          tags: savedTags,
          includeBody: settings.vault.includeBodyInExport,
          includeTranslation: settings.vault.includeTranslationInExport,
          resolveTranslation: (text) => resolveTranslationEntry(text, settings),
        })
        void getPlatformAdapter()
          .vault.exportMarkdown({
            kind: 'article',
            glassnewsId: built.glassnewsId,
            title: doc?.title || activeSource.title,
            markdown: built.markdown,
          })
          .then((res) => {
            if (res.ok) {
              const verb =
                res.action === 'updated'
                  ? t('modals.updated')
                  : res.action === 'suffixed'
                    ? t('modals.newArticleSavedAs')
                    : t('modals.hasBeenWritten')
              onToast?.(t('modals.localNoteLibrary', { verb, v1: res.relativePath || res.filePath || '' }))
            } else if (res.error) {
              onToast?.(res.error)
            }
          })
          .catch(() => onToast?.(t('common.failedToWriteToLocal')))
      }}
    >{t('modals.writeToLocalNoteLibrary')}</button>
  )
}

function renderHighlightActions({
  activeSource,
  doc,
  highlights,
  savedNote,
  savedTags,
  settings,
  onToast,
  t,
}: {
  activeSource: SourceItem
  doc: ArticleDocument | null
  highlights: ArticleHighlight[]
  savedNote: string | undefined
  savedTags: string[] | undefined
  settings: SettingsV1 | undefined
  onToast: ((message: string) => void) | undefined
  t: ReturnType<typeof useI18n>['t']
}) {
  return (
    <button
      type="button"
      onClick={() => {
        const built = buildArticleMarkdown({
          source: activeSource,
          doc,
          highlights,
          note: savedNote,
          tags: savedTags,
          includeBody: settings?.vault.includeBodyInExport ?? true,
          includeTranslation: settings?.vault.includeTranslationInExport ?? false,
          resolveTranslation: settings
            ? (text) => resolveTranslationEntry(text, settings)
            : undefined,
        })
        void getPlatformAdapter()
          .vault.saveAsMarkdown({
            title: doc?.title || activeSource.title,
            markdown: built.markdown,
          })
          .then((res) => {
            if (res.ok) onToast?.(t('common.markdownNoteSaved'))
            else if (!res.canceled && res.error) onToast?.(res.error)
          })
          .catch(() => onToast?.(t('common.failedToSaveMarkdownPlease')))
      }}
    >{t('common.saveAsMd')}</button>
  )
}

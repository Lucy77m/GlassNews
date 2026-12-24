import type { ToastFn } from '@/lib/toast-store'
import { GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator, GlassTabs } from '@/components/liquid-glass'
import { ArrowLeft, ArrowUp, Bookmark, BookmarkCheck, Languages, ListTree, RotateCw, Search } from 'lucide-react'
import { MoreActions } from '@/components/common/MoreActions'
import type { ArticleDocument } from '@/contracts/backend'
import type { SourceItem } from '@/contracts/glassnews'
import type { ArticleHighlight } from '@/contracts/r8'
import type { EditorialTriggerProps } from '@/lib/editorial-context-menu'
import { buildArticleMarkdown } from '@/lib/export-markdown'
import { displaySourceName, formatDateZh, formatRelativeTimeZh } from '@/lib/format'
import { resolveTranslationEntry, setSessionDisplayMode } from '@/lib/translation-store'
import { PodcastListenButton } from '@/components/audio/PodcastListenButton'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import type { ArticleReaderPaneProps } from './ArticleReaderPane'
import type { useArticleDocument } from './hooks/useArticleDocument'
import type { useArticleReaderTools } from './hooks/useArticleReaderTools'
import type { useReaderWebHost } from './hooks/useReaderWebHost'
import { ArticleToolbarMenu } from './ArticleToolbarMenu'
import { ReaderWebTranslationControls } from './ReaderWebTranslationControls'
import { RetryArticleImagesButton } from './RetryArticleImagesButton'
import type { ArticleImageRetryScope } from './article-image-retries'
import { useI18n } from '@/i18n/useI18n'

type ArticleData = ReturnType<typeof useArticleDocument>
type ReaderWebHost = ReturnType<typeof useReaderWebHost>
type ReaderTools = ReturnType<typeof useArticleReaderTools>

export interface ArticleToolbarProps {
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

type ToolbarTranslate = ReturnType<typeof useI18n>['t']

export function ArticleToolbar(props: ArticleToolbarProps) {
  const { t } = useI18n()
  const { contextMenu, inWebMode, readerWebApi, webState, onToast, clearingWebSession, dossierAction } = props
  return (
    <div role="toolbar" aria-label={t('common.textReadingTools')} {...contextMenu} tabIndex={contextMenu ? 0 : undefined}
      className="relative z-10 flex h-12 shrink-0 items-center justify-between gap-1.5 border-b border-[var(--rule)] px-2.5 lg:px-4">
      <ReaderToolbarMeta {...props} t={t} />
      <div className="flex shrink-0 items-center gap-1">
        <ReaderToolbarNavigation {...props} t={t} />
        <ReaderWebTranslationControls inWebMode={inWebMode} readerWebApi={readerWebApi} webState={webState}
          onToast={onToast} clearingWebSession={clearingWebSession} />
        <ReaderPodcastAction activeSource={props.activeSource} />
        <ReaderQuickActions {...props} t={t} />
        {dossierAction}
      </div>
    </div>
  )
}

function ReaderToolbarNavigation({ inWebMode, imageRetries, tocItems, tocOpen, setFindOpen, setTocOpen, doc, findOpen,
  hasValidExternalUrl, readerWebApi, switchToMode, t }:
  Pick<ArticleToolbarProps, 'inWebMode' | 'imageRetries' | 'tocItems' | 'tocOpen' | 'setFindOpen' | 'setTocOpen' | 'doc' |
    'findOpen' | 'hasValidExternalUrl' | 'readerWebApi' | 'switchToMode'> & { t: ToolbarTranslate }) {
  return (
    <>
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
    </>
  )
}

function ReaderPodcastAction({ activeSource }: Pick<ArticleToolbarProps, 'activeSource'>) {
  if (!activeSource.audioUrl) return null
  return <PodcastListenButton audioUrl={activeSource.audioUrl} title={activeSource.title} durationSec={activeSource.audioDurationSec} />
}

function ReaderQuickActions({
  inWebMode, isForeignArticle, settings, bilingualActive, translatingArticle, loading, showOriginal, titleTranslation,
  handleTranslateArticle, activeSaved, activeSource, onToggleSave, setReaderMenuOpen, doc, onOpenAiDesk,
  hasFreeOrSampleInArticle, handleForceRefresh, displayMode, readerWebApi, clearWebSession, clearingWebSession, hasValidExternalUrl,
  highlights, savedNote, savedTags, onToast, extraActions, t,
}: ArticleToolbarProps & { t: ToolbarTranslate }) {
  return (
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
        <ArticleToolbarMenu
          inWebMode={inWebMode} doc={doc} isForeignArticle={isForeignArticle} onOpenAiDesk={onOpenAiDesk}
          activeSource={activeSource} hasFreeOrSampleInArticle={hasFreeOrSampleInArticle}
          translatingArticle={translatingArticle} loading={loading} handleTranslateArticle={handleTranslateArticle}
          handleForceRefresh={handleForceRefresh} displayMode={displayMode} settings={settings} readerWebApi={readerWebApi}
          clearWebSession={clearWebSession} clearingWebSession={clearingWebSession} hasValidExternalUrl={hasValidExternalUrl}
          highlights={highlights} savedNote={savedNote} savedTags={savedTags} onToast={onToast} extraActions={extraActions}
          copyMarkdown={renderHighlightTools({ activeSource, doc, highlights, savedNote, savedTags, settings, onToast, t })}
        />
      </MoreActions>
    </GlassButtonGroup>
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
  onToast: ToastFn | undefined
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
          .then(() => onToast?.(t('common.markdownNoteCopied'), 'success'))
          .catch(() => onToast?.(t('modals.copyFailedPleaseCheckClipboard'), 'error'))
      }}
    >{t('common.copyMarkdown')}</button>
  )
}

function ReaderToolbarMeta({ onBack, sourceStack, backLabel, handleBackNavigation, inWebMode, readerWebApi,
  clearingWebSession, webState, pageDomain, activeSource, t }:
  Pick<ArticleToolbarProps, 'onBack' | 'sourceStack' | 'backLabel' | 'handleBackNavigation' | 'inWebMode' |
    'readerWebApi' | 'clearingWebSession' | 'webState' | 'pageDomain' | 'activeSource'> & { t: ReturnType<typeof useI18n>['t'] }) {
  return (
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
}
